"use client";

/**
 * The browser tab tells of new notifications too (Sean, Dec 2026: "make sure I see notifications when I'm not in this
 * tab"): "(3) Leads · Lighthouse" while three are unread, and while someone is in another tab or window, a new one's
 * title takes turns with it until they come back. Works without desktop notifications being allowed.
 *
 * Next.js sets the title on each page change; the count goes back on in front of whatever it sets.
 *
 *   setTabCount(n)    the unread count (0: none shown)
 *   flashTab(title)   a new one, flashed while nobody is looking at this tab
 */

const FLASH_MS = 1200;

let count = 0;
let base = null; // the page's own title
let written = null; // the last title set here, so our own changes aren't taken for the page's
let flash = null;
let phase = false;
let timer = null;
let watching = false;

const looking = () => document.visibilityState === "visible" && document.hasFocus();

function write(title) {
  if (document.title === title) return;
  written = title;
  document.title = title;
}

function paint() {
  if (base === null) base = document.title;
  const prefix = count ? `(${count > 99 ? "99+" : count}) ` : "";
  write(flash && phase ? `🔔 ${flash}` : prefix + base);
}

function stopFlash() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  flash = null;
  phase = false;
  paint();
}

function watch() {
  if (watching || typeof document === "undefined") return;
  watching = true;
  base = document.title;
  // The page's title changed (a page change): keep it, and put the count back on.
  new MutationObserver(() => {
    if (document.title === written) return;
    base = document.title.replace(/^\(\d+\+?\) /, "");
    paint();
  }).observe(document.head, { subtree: true, childList: true, characterData: true });
  window.addEventListener("focus", stopFlash);
  document.addEventListener("visibilitychange", () => looking() && stopFlash());
}

export function setTabCount(n) {
  if (typeof document === "undefined") return;
  watch();
  count = Math.max(0, n | 0);
  paint();
}

export function flashTab(title) {
  if (typeof document === "undefined" || looking()) return;
  watch();
  flash = String(title || "New notification");
  if (timer) return;
  phase = true;
  paint();
  timer = setInterval(() => {
    if (looking()) return stopFlash();
    phase = !phase;
    paint();
  }, FLASH_MS);
}
