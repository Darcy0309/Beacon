"use client";

import { useEffect, useRef } from "react";
import { gatedLoop } from "@/lib/motion-gate";

export default function SnowBackdrop() {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    let w = 0;
    let h = 0;
    let stop = null;
    let flakes = [];
    const COUNT = 55;

    function resize() {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }
    function seed() {
      flakes = Array.from({ length: COUNT }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 2 + 0.6,
        sp: Math.random() * 0.55 + 0.22,
        drift: Math.random() * 0.5 - 0.25,
        o: Math.random() * 0.45 + 0.18,
      }));
    }
    // `step`: how far it falls in a frame (2 at 30 frames a second, as 1 at 60).
    function render(moving, step = 1) {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        if (moving) {
          f.y += f.sp * step;
          f.x += (f.drift + Math.sin(f.y / 60) * 0.15) * step;
          if (f.y > h + 6) {
            f.y = -6;
            f.x = Math.random() * w;
          }
          if (f.x > w + 6) f.x = -6;
          else if (f.x < -6) f.x = w + 6;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(148, 163, 184, ${f.o})`;
        ctx.fill();
      }
    }

    resize();
    seed();

    // A still frame is enough when the user prefers reduced motion. Otherwise it falls at 30 frames a second, and
    // stops while the tab is hidden or someone is scrolling or typing (motion-gate.js), so it never slows the page.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) render(false);
    else stop = gatedLoop(() => render(true, 2));

    const onResize = () => {
      resize();
      seed();
      if (reduced) render(false);
    };
    window.addEventListener("resize", onResize);
    return () => {
      stop?.();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={ref} data-snow className="absolute inset-0 block h-full w-full" />;
}
