import { ArrowRight, CalendarRange } from "lucide-react";
import Link from "@/components/shared/intent-link";
import CalendarView from "@/features/appointments/components/calendar-view";
import { getCalendarMonth, getCalendarRange } from "@/features/appointments/queries";
import BlockedTime from "@/features/calendar/components/blocked-time";
import CalendarSync from "@/features/calendar/components/calendar-sync";
import { AddNoteButton } from "@/features/calendar/components/project-calendar";
import { getBlocksAcross, getMyCalendarFeed, getNotesAcross, getProjectCalendar } from "@/features/calendar/queries";
import { CALENDAR_VIEWS, calendarFrame } from "@/lib/calendar-frame";
import { addMonths, isIsoDate, monthEnd, monthGrid, monthStart } from "@/lib/dates";
import { dayMarks } from "@/lib/project-calendar";

/**
 * A project's or a client's calendar on its own page, as the Calendar page has it (Sean, Dec 2026: the small one "just doesn't tell me
 * anything… this calendar, show here instead", then the client page's too): each day's businesses by name, the day picked beside it, its time
 * blocked out and noted, by day, week or month. The month and view are in the page's address (?cv=, ?cd=), with the
 * page's other choices kept (`params`). The month's list is left out: the panel beside it has the whole month.
 *
 *   kind        "project" or "client"
 *   base        the page's path
 *   query       "project=12" or "client=5": the full calendar's
 *   ids         the projects whose appointments show
 *   calendarId  the one calendar to block out and note time on (a DB dev project's is its appointment project's); null
 *               for several together, each block and note named by its project
 */
export default async function CalendarSection({ kind, label, note, base: page, query, ids, calendarId = null, today, timeZone, params, cv, cd }) {
  const view = CALENDAR_VIEWS.includes(cv) ? cv : "month";
  const anchor = isIsoDate(cd) ? cd : today;
  const base = (v) => `${page}?${new URLSearchParams({ ...params, cv: v })}&cd=`;
  const frame = calendarFrame({ view, anchor, today, href: (v, d) => `${base(v)}${d}` });
  const shown = { from: anchor < today ? monthStart(anchor) : today, to: monthEnd(addMonths(monthStart(anchor > today ? anchor : today), 3)) };
  const span = { from: monthGrid(shown.from)[0], to: shown.to };
  // No project at all: nobody's appointments (an empty list, not everyone's).
  const whose = ids.length ? ids : [0];
  const [data, calendar, feed, together, notesTogether] = await Promise.all([
    view === "month" ? getCalendarMonth(frame.year, frame.month, whose) : getCalendarRange(frame.start, frame.end, whose),
    calendarId ? getProjectCalendar({ projectId: calendarId, ...span }) : null,
    calendarId ? getMyCalendarFeed(calendarId) : null,
    !calendarId && ids.length ? getBlocksAcross({ projectIds: ids, ...span }) : null,
    !calendarId && ids.length ? getNotesAcross({ projectIds: ids, ...span }) : null,
  ]);
  const blocks = calendar?.blocks ?? together;
  const upcoming = (blocks ?? []).filter((b) => b.endsOn >= today).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const blockedDays = blocks
    ? Object.fromEntries(Object.entries(dayMarks({ blocks }, span.from, span.to)).map(([d, m]) => [d, m.blocked]))
    : null;

  return (
    <section id={`${kind}-calendar`} className="space-y-4" {...{ [`data-${kind}-calendar`]: "" }}>
      {/* The blocked time and its buttons take a line of their own when there isn't room beside the heading; on a phone they wrap. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--panel-border)] surface-chip px-4 py-2.5 [&>[data-blocked-time]]:basis-[46rem] max-sm:[&>[data-blocked-time]]:flex-wrap max-sm:[&>[data-blocked-time]]:justify-start max-sm:[&>[data-blocked-time]>*:first-child]:basis-full max-sm:[&>[data-blocked-time]>*:first-child]:justify-start">
        <span className="flex items-center gap-2 text-sm font-semibold"><CalendarRange className="size-4 text-primary" /> {label}</span>
        <span className="text-xs text-muted-foreground" data-calendar-note>
          {note}
        </span>
        {calendar ? (
          <BlockedTime projectId={calendar.projectId} blocks={upcoming} today={today}>
            <AddNoteButton projectId={calendar.projectId} day={anchor < today ? today : anchor} />
            <CalendarSync projectId={calendar.projectId} feed={feed} />
          </BlockedTime>
        ) : together ? <BlockedTime blocks={upcoming} today={today} /> : null}
        <Link href={`/calendar?${query}&view=${view}&d=${anchor}`} className="flex shrink-0 items-center gap-0.5 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-primary hover:underline" data-open-calendar>
          Open <ArrowRight className="size-3" />
        </Link>
      </div>
      <CalendarView {...frame} view={view} count={data.count} rows={data.rows} byDate={data.byDate ?? null} byDay={data.byDay ?? null} today={today} timeZone={timeZone}
        dayHrefBase={base("day")} monthHrefBase={base("month")} blockedDays={blockedDays} blocks={blocks} notes={calendar?.notes ?? notesTogether}
        noteProjectId={calendar?.projectId ?? null} monthList={false} />
    </section>
  );
}
