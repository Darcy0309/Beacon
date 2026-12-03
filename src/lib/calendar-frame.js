import { addDays, addMonths, formatIso, formatRange, monthStart, weekdayOf } from "./dates.js";

export const CALENDAR_VIEWS = ["day", "week", "month"];

/**
 * What a calendar's view shows around its appointments: its heading, its days (a week's or a day's; null for a month),
 * and the addresses of the one before, the one after, today and the other views. `href(view, date)`: the page's own.
 * For the Calendar page and a project's calendar on its page.
 */
export function calendarFrame({ view, anchor, today, href }) {
  const viewHrefs = Object.fromEntries(CALENDAR_VIEWS.map((v) => [v, href(v, anchor)]));
  const shared = { viewHrefs, todayHref: href(view, today), year: Number(anchor.slice(0, 4)), month: Number(anchor.slice(5, 7)) - 1,
    todayDay: anchor.slice(0, 7) === today.slice(0, 7) ? Number(today.slice(8, 10)) : null };
  if (view === "month") {
    return { ...shared, title: formatIso(anchor, "month"), days: null, start: monthStart(anchor),
      prev: href("month", addMonths(monthStart(anchor), -1)), next: href("month", addMonths(monthStart(anchor), 1)) };
  }
  const span = view === "day" ? 1 : 7;
  // Weeks start on Sunday, matching the month grid's columns.
  const start = view === "day" ? anchor : addDays(anchor, -weekdayOf(anchor));
  const end = addDays(start, span - 1);
  const days = Array.from({ length: span }, (_, i) => {
    const d = addDays(start, i);
    return { date: d, dow: formatIso(d, "weekday"), dayNum: Number(d.slice(8, 10)), isToday: d === today, href: href("day", d) };
  });
  return { ...shared, title: view === "day" ? formatIso(anchor, "full") : formatRange(start, end), days, start, end,
    prev: href(view, addDays(start, -span)), next: href(view, addDays(start, span)) };
}
