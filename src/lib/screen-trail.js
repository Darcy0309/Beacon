/**
 * The screens someone has been on in this tab, for going back (Sean, Dec 2026: "just a back to the previous screen
 * option… I don't wanna have to keep going back to redo everything"; a right-button drag to the left since, Dec 2026).
 * A screen is a path: its filters, dates and pages are the same screen, its address kept up to date, so Back leaves it whole rather than undoing them one by one.
 * Pure, for the component and its tests.
 *
 *   screen   { path, url, kept: { [name]: value }, scroll: { y, tables } | null }
 */
export const MAX_SCREENS = 30;

/** An address of ours to go back to: a path on this site, nothing else. */
export const ourAddress = (url) => typeof url === "string" && /^\/(?![/\\])/.test(url) && !/[\s\\]/.test(url) && url.length < 3000;

/** The trail with `path` (at `url`) now on screen. `back`: gone back to (our button, or the browser's), not opened afresh. */
export function arrive(trail, { path, url, back = false }) {
  const top = trail.at(-1);
  if (top?.path === path) return top.url === url ? trail : [...trail.slice(0, -1), { ...top, url }];
  if (back) {
    const i = trail.slice(0, -1).findLastIndex((s) => s.path === path);
    if (i >= 0) return [...trail.slice(0, i), { ...trail[i], url }];
  }
  return [...trail, { path, url, kept: {}, scroll: null }].slice(-MAX_SCREENS);
}

/** A trail read back from the tab's storage, anything not a screen of ours left out. */
export function readTrail(text) {
  try {
    const list = JSON.parse(text ?? "[]");
    return Array.isArray(list)
      ? list.filter((s) => ourAddress(s?.url) && ourAddress(s?.path)).slice(-MAX_SCREENS).map((s) => ({ path: s.path, url: s.url, kept: s.kept ?? {}, scroll: s.scroll ?? null }))
      : [];
  } catch {
    return [];
  }
}
