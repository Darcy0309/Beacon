"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { arrive, readTrail } from "@/lib/screen-trail";

// One for the tab: the trail, whether the next screen is gone back to (or forward to again), and the screen gone back
// to (what it kept is given to it until something is opened afresh); the screens gone back from, to go forward to.
let trail = [];
let ahead = [];
let owner = null;
let backing = false;
let returned = null;
// Where each screen is scrolled to, by its path: the next one's first scroll can come before the one left is noted.
const scrolled = new Map();
const keyOf = (id) => `lh:trail:${id}`;

const set = (next) => {
  if (next === trail) return;
  trail = next;
  try {
    sessionStorage.setItem(keyOf(owner), JSON.stringify(trail));
  } catch { /* a private window: the trail lasts until a reload */ }
};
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
  const router = useRouter();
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
      // Something opened afresh: nothing to go forward to any more.
      if (!back) { returned = null; ahead = []; }
    }
    // The screen left, where it was.
    const left = changed ? [...trail.slice(0, -1), { ...top, scroll: scrolled.get(top.path) ?? top.scroll }] : trail;
    set(arrive(left, { path, url, back: back === true || back === "gesture" }));
    if (changed) scrolled.delete(top.path);
    if (changed && back === "gesture") scrollBack(trail.at(-1).scroll);
    if (changed && back === "forward") scrollBack(returned?.scroll);
  }, [path, url, userId]);

  const hint = useGesture(router);
  if (!hint) return null;
  const Arrow = hint === "back" ? ArrowLeft : ArrowRight;
  return (
    <div role="status" aria-live="polite" data-gesture-hint={hint}
      className="pointer-events-none fixed inset-x-0 top-1/2 z-[100] flex -translate-y-1/2 justify-center">
      <span className="surface-chip inline-flex items-center gap-2 rounded-full border border-primary/40 px-4 py-2 text-xs font-bold uppercase tracking-[0.14em] text-primary shadow-lg">
        {hint === "back" ? <Arrow className="size-4" /> : null}
        {hint === "back" ? "Back" : "Forward"}
        {hint === "forward" ? <Arrow className="size-4" /> : null}
      </span>
    </div>
  );
}

/** Back to the screen before this one, as it was left: its filters, its search, where it was scrolled. */
function goBack(router) {
  const before = trail.at(-2);
  if (!before) return false;
  const now = trail.at(-1);
  ahead = [...ahead, { ...now, scroll: scrolled.get(now.path) ?? now.scroll }].slice(-30);
  backing = "gesture";
  returned = before;
  router.push(before.url, { scroll: false });
  return true;
}

/** Forward again to the screen gone back from, as it was left. */
function goForward(router) {
  const next = ahead.at(-1);
  if (!next) return false;
  ahead = ahead.slice(0, -1);
  backing = "forward";
  returned = next;
  router.push(next.url, { scroll: false });
  return true;
}

// How far the mouse goes, mostly sideways, with the right button held, to count as going back or forward.
const GESTURE_PX = 80;
const MOVED_PX = 10;

/**
 * Back and forward by the mouse (Dec 2026, in place of the Back button): the right button held and the mouse drawn
 * to the left goes back a screen, to the right forward again; a hint in the middle of the screen says which while it is
 * drawn. A right click that isn't drawn still opens the browser's menu; one that is, doesn't. Where the browser opens
 * its menu as the button goes down (macOS, Linux) the menu comes first, as always. Returns the hint: "back",
 * "forward" or null.
 */
function useGesture(router) {
  const [hint, setHint] = useState(null);
  useEffect(() => {
    let g = null;
    let swallow = false;
    const show = (h) => setHint((was) => (was === h ? was : h));
    const dirOf = (e) => {
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (Math.abs(dx) < GESTURE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
      if (dx < 0) return trail.length > 1 ? "back" : null;
      return ahead.length ? "forward" : null;
    };
    const onDown = (e) => {
      g = e.button === 2 ? { x: e.clientX, y: e.clientY, moved: false } : null;
      swallow = false;
    };
    const onMove = (e) => {
      if (!g) return;
      if (!(e.buttons & 2)) { g = null; show(null); return; }
      if (Math.abs(e.clientX - g.x) > MOVED_PX || Math.abs(e.clientY - g.y) > MOVED_PX) g.moved = true;
      show(dirOf(e));
    };
    const onUp = (e) => {
      if (e.button !== 2 || !g) return;
      const dir = dirOf(e);
      swallow = g.moved;
      g = null;
      show(null);
      if (dir === "back") goBack(router);
      else if (dir === "forward") goForward(router);
    };
    // Drawn, not clicked: no menu after it.
    const onMenu = (e) => {
      if (swallow || g?.moved) { e.preventDefault(); swallow = false; }
    };
    const onLeave = () => { g = null; show(null); };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("contextmenu", onMenu, true);
    window.addEventListener("blur", onLeave);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("contextmenu", onMenu, true);
      window.removeEventListener("blur", onLeave);
    };
  }, [router]);
  return hint;
}
