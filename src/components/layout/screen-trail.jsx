"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "@/components/shared/intent-link";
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
  changed();
};
// The back links on the page follow the trail.
const changed = () => window.dispatchEvent(new Event("lh:trail"));

// Each screen's name by its path, as its top bar gives it ("Capital Insurance Services", "Projects"), for the back
// links: kept for the tab, the most recent few.
const NAMES_KEY = "lh:screen-names";
let names = null;
const namesOf = () => {
  if (!names) {
    try { names = new Map(Object.entries(JSON.parse(sessionStorage.getItem(NAMES_KEY) ?? "{}"))); } catch { names = new Map(); }
  }
  return names;
};

/** The top bar names the screen on now. */
export function ScreenName({ name }) {
  const path = usePathname();
  useEffect(() => {
    if (!name) return;
    const all = namesOf();
    if (all.get(path) === name) return;
    all.delete(path);
    all.set(path, String(name).slice(0, 120));
    while (all.size > 60) all.delete(all.keys().next().value);
    try { sessionStorage.setItem(NAMES_KEY, JSON.stringify(Object.fromEntries(all))); } catch { /* as above */ }
    changed();
  }, [path, name]);
  return null;
}

/**
 * A page's back link (Sean, Dec 2026: "it should just be one back button to the section I was in"): back to the screen
 * they came from, by its name ("Back to Capital Insurance Services"), as they left it, as the right-button drag goes
 * back. Opened afresh (a link from outside, a new tab), to `href` as `label` says.
 */
export function BackLink({ href, label, className = "" }) {
  const path = usePathname();
  const router = useRouter();
  const [before, setBefore] = useState(null);
  useEffect(() => {
    const read = () => {
      // Before the trail has this screen on it, the screen before is its last.
      const at = trail.at(-1)?.path === path ? trail.length - 2 : trail.length - 1;
      const screen = at >= 0 ? trail[at] : null;
      setBefore(screen && screen.path !== path ? { url: screen.url, name: namesOf().get(screen.path) ?? null } : null);
    };
    read();
    window.addEventListener("lh:trail", read);
    return () => window.removeEventListener("lh:trail", read);
  }, [path]);
  const cls = `back-link inline-flex items-center gap-1.5 text-[0.66rem] font-bold uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-primary ${className}`;
  if (!before) {
    return <Link href={href} className={cls} data-back-link=""><ArrowLeft className="size-3.5" /> {label}</Link>;
  }
  const go = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (trail.at(-1)?.path !== path || !goBack(router)) router.push(before.url);
  };
  return (
    <a href={before.url} onClick={go} className={cls} data-back-link={before.url}>
      <ArrowLeft className="size-3.5" /> {before.name ? `Back to ${before.name}` : "Back"}
    </a>
  );
}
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

  const gesture = useGesture(router);
  return <GestureOverlay gesture={gesture} />;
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
const GESTURE_PX = 120;
const MOVED_PX = 10;
// How long the sweep across the screen plays once it goes.
const GO_MS = 700;

/**
 * Back and forward by the mouse (Dec 2026, in place of the Back button): the right button held and the mouse drawn
 * to the left goes back a screen, to the right forward again. As it is drawn, the side it is drawn to lights up and a
 * ring fills around an arrow; full, it is ready, and let go, a light sweeps across the screen as it goes. A right click
 * that isn't drawn still opens the browser's menu; one that is, doesn't. Where the browser opens its menu as the button
 * goes down (macOS, Linux) the menu comes first, as always.
 *
 * Returns null, or { dir: "back" | "forward", progress: 0–1, ready, can (a screen to go to), going }.
 */
function useGesture(router) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let g = null;
    let swallow = false;
    let done = 0;
    const read = (e) => {
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (Math.abs(dx) < MOVED_PX || Math.abs(dx) < Math.abs(dy)) return null;
      const dir = dx < 0 ? "back" : "forward";
      const can = dir === "back" ? trail.length > 1 : ahead.length > 0;
      const progress = Math.min(1, Math.abs(dx) / GESTURE_PX);
      return { dir, progress, can, ready: can && progress >= 1 && Math.abs(dx) >= Math.abs(dy) * 1.5, going: false };
    };
    const onDown = (e) => {
      g = e.button === 2 ? { x: e.clientX, y: e.clientY, moved: false } : null;
      swallow = false;
    };
    const onMove = (e) => {
      if (!g) return;
      if (!(e.buttons & 2)) { g = null; setState(null); return; }
      if (Math.abs(e.clientX - g.x) > MOVED_PX || Math.abs(e.clientY - g.y) > MOVED_PX) g.moved = true;
      setState(read(e));
    };
    const onUp = (e) => {
      if (e.button !== 2 || !g) return;
      const now = read(e);
      swallow = g.moved;
      g = null;
      if (now?.ready && (now.dir === "back" ? goBack(router) : goForward(router))) {
        setState({ ...now, progress: 1, going: true });
        clearTimeout(done);
        done = setTimeout(() => setState(null), GO_MS);
      } else setState(null);
    };
    // Drawn, not clicked: no menu after it.
    const onMenu = (e) => {
      if (swallow || g?.moved) { e.preventDefault(); swallow = false; }
    };
    const onLeave = () => { g = null; setState((s) => (s?.going ? s : null)); };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onLeave, true);
    window.addEventListener("contextmenu", onMenu, true);
    window.addEventListener("blur", onLeave);
    return () => {
      clearTimeout(done);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onLeave, true);
      window.removeEventListener("contextmenu", onMenu, true);
      window.removeEventListener("blur", onLeave);
    };
  }, [router]);
  return state;
}

const RING = 2 * Math.PI * 54;

/** The gesture on screen, over everything (globals.css, .nav-gesture): the lit side, the ring and its arrow, the sweep. */
function GestureOverlay({ gesture }) {
  if (!gesture || typeof document === "undefined") return null;
  const { dir, progress, ready, can, going } = gesture;
  const Arrow = dir === "back" ? ArrowLeft : ArrowRight;
  const label = !can ? (dir === "back" ? "Nothing to go back to" : "Nothing to go forward to") : dir === "back" ? "Back" : "Forward";
  return createPortal(
    <div className="nav-gesture" aria-hidden data-dir={dir} data-ready={ready || undefined} data-can={can || undefined}
      data-going={going || undefined} data-gesture-hint={ready || going ? dir : undefined} style={{ "--p": progress }}>
      <div className="nav-gesture-edge" />
      {going ? <div className="nav-gesture-sweep" /> : null}
      <div className="nav-gesture-orb">
        <svg viewBox="0 0 120 120" className="nav-gesture-ring">
          <circle cx="60" cy="60" r="54" className="nav-gesture-track" />
          <circle cx="60" cy="60" r="54" className="nav-gesture-fill" strokeDasharray={RING} strokeDashoffset={RING * (1 - progress)} />
        </svg>
        <Arrow className="nav-gesture-arrow" strokeWidth={2.5} />
        <span className="nav-gesture-label">{label}</span>
      </div>
    </div>,
    document.body,
  );
}
