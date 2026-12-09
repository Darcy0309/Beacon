"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps a table's header row in view as the page scrolls (Sean, Dec 2026, on Appointment Updates and Projects: "lock the
 * header row on the table so it doesn't go away scrolling down… it's easy to forget what each column represents"). The
 * table scrolls in its own box, its headings pinned to that box's top (table.jsx); but a box lower on the page went up
 * past the top bar as the page scrolled, its headings with it. They follow it down now, just under the top bar, as far as
 * the box's last row. Placed in the table's box; draws nothing. `head`: where the header row is in the box, for a list
 * laid out without a <table> (the clients' Appointment Updates).
 */
export default function TableHeadFollow({ head: selector = ":scope > table > thead" }) {
  const ref = useRef(null);
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    let frame = 0;
    let shift = 0; // how far the head is moved now
    const place = () => {
      frame = 0;
      const head = box.querySelector(selector);
      if (!head) return;
      const bar = document.querySelector("[data-topbar-frame]");
      const top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
      const r = box.getBoundingClientRect();
      // Where the head sits in the box unmoved: not always its top (Appointments has its title above the filters).
      const at = head.getBoundingClientRect().top - shift - r.top;
      const by = Math.min(Math.max(0, top - r.top - at), Math.max(0, r.height - at - head.offsetHeight));
      shift = by > 0 ? Math.round(by) : 0;
      const next = by > 0 ? `translateY(${Math.round(by)}px)` : "";
      if (head.style.transform !== next) head.style.transform = next;
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(place); };
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    soon();
    return () => {
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [selector]);
  return <span ref={ref} hidden data-table-head-follow />;
}
