"use client";

import { useLayoutEffect } from "react";

/**
 * A text box as tall as what's written in it (Dec 2026: a long message no longer scrolls inside a two-line box), up
 * to `max` pixels, then it scrolls. `value` is what's in it, so it is measured again as it changes (and shrinks back
 * once sent and cleared).
 */
export function useGrowingBox(ref, value, max = 192) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight + 2, max)}px`;
  }, [ref, value, max]);
}
