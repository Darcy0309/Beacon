"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { arrive, readTrail } from "@/lib/screen-trail";

// One for the tab: the trail, whether the next screen is gone back to, and the screen gone back to (what it kept is
// given to it until something is opened afresh).
let trail = [];
let owner = null;
let backing = false;
let returned = null;
// Where each screen is scrolled to, by its path: the next one's first scroll can come before the one left is noted.
const scrolled = new Map();
const listeners = new Set();
const keyOf = (id) => `lh:trail:${id}`;

const set = (next) => {
  if (next === trail) return;
  trail = next;
  try {
    sessionStorage.setItem(keyOf(owner), JSON.stringify(trail));
  } catch { /* a private window: the trail lasts until a reload */ }
  for (const l of listeners) l();
};
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const tables = () => [...document.querySelectorAll("[data-table-scroll]")].map((t) => t.scrollTop);

/** What a screen kept under `name` (a list's search and filters), when it has been gone back to; else undefined. */
export const keptOnReturn = (path, name) => (returned?.path === path ? returned.kept?.[name] : undefined);
/** Kept on the screen on now, for when it is gone back to. */
export const keepOnScreen = (path, name, value) => {
  const top = trail.at(-1);
  if (top?.path === path) set([...trail.slice(0, -1), { ...top, kept: { ...top.kept, [name]: value } }]);
};

/** Back to where a screen was scrolled, once it is tall enough; given up after a few seconds, or as soon as they scroll. */
function scrollBack(scroll) {
  if (!scroll) return;
  const until = Date.now() + 4000;
  let stop = false;
  const end = () => { stop = true; };
  const events = ["wheel", "touchstart", "keydown", "pointerdown"];
  for (const e of events) window.addEventListener(e, end, { once: true, passive: true });
  const step = () => {
    const lists = [...document.querySelectorAll("[data-table-scroll]")];
    const ready = document.documentElement.scrollHeight >= scroll.y + window.innerHeight - 4 && lists.length >= scroll.tables.length
      && scroll.tables.every((y, i) => lists[i].scrollHeight - lists[i].clientHeight >= y - 4);
    if (!stop && !ready && Date.now() < until) return void requestAnimationFrame(step);
    for (const e of events) window.removeEventListener(e, end);
    if (stop) return;
    window.scrollTo(0, scroll.y);
    scroll.tables.forEach((y, i) => { if (lists[i]) lists[i].scrollTop = y; });
  };
  requestAnimationFrame(step);
}

/** Follows the screens as they change; in the shell, once. Another person signed in on the tab starts their own. */
export default function ScreenTrail({ userId }) {
  const path = usePathname();
  const query = useSearchParams().toString();
  const url = query ? `${path}?${query}` : path;

  useEffect(() => {
    const onPop = () => {
      const at = window.location.pathname;
      if (trail.at(-1)?.path === at) return;
      backing = true;
      returned = trail.slice(0, -1).findLast((s) => s.path === at) ?? null;
    };
    const onScroll = () => scrolled.set(window.location.pathname, { y: window.scrollY, tables: tables() });
    window.addEventListener("popstate", onPop);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, []);

  useEffect(() => {
    if (owner !== userId) {
      owner = userId;
      let saved = null;
      try { saved = sessionStorage.getItem(keyOf(userId)); } catch { /* as above */ }
      trail = readTrail(saved);
    }
    const top = trail.at(-1);
    const changed = top && top.path !== path;
    const back = backing;
    if (changed) {
      backing = false;
      if (!back) returned = null;
    }
    // The screen left, where it was.
    const left = changed ? [...trail.slice(0, -1), { ...top, scroll: scrolled.get(top.path) ?? top.scroll }] : trail;
    set(arrive(left, { path, url, back }));
    if (changed) scrolled.delete(top.path);
    if (changed && back === "button") scrollBack(trail.at(-1).scroll);
  }, [path, url, userId]);

  return null;
}

/** Back to the screen before this one, as it was left: its filters, its search, where it was scrolled. None before: no button. */
export function BackButton() {
  const router = useRouter();
  const before = useSyncExternalStore(subscribe, () => trail.at(-2) ?? null, () => null);
  if (!before) return null;
  return (
    <button type="button" data-back title="Back to the previous screen" aria-label="Back to the previous screen"
      onClick={() => {
        backing = "button";
        returned = before;
        router.push(before.url, { scroll: false });
      }}
      className="surface-chip inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--panel-border)] px-2 text-[0.66rem] font-bold uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary sm:px-2.5">
      <ArrowLeft className="size-3.5" /> <span className="hidden sm:inline">Back</span>
    </button>
  );
}
