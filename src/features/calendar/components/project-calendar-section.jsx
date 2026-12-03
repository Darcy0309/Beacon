import { ArrowRight, CalendarRange } from "lucide-react";
import Link from "@/components/shared/intent-link";
import CalendarView from "@/features/appointments/components/calendar-view";
import { getCalendarMonth, getCalendarRange } from "@/features/appointments/queries";
import BlockedTime from "@/features/calendar/components/blocked-time";
import CalendarSync from "@/features/calendar/components/calendar-sync";
import { AddNoteButton } from "@/features/calendar/components/project-calendar";
import { getMyCalendarFeed, getProjectCalendar } from "@/features/calendar/queries";
import { CALENDAR_VIEWS, calendarFrame } from "@/lib/calendar-frame";
import { addMonths, isIsoDate, monthEnd, monthGrid, monthStart } from "@/lib/dates";
import { dayMarks } from "@/lib/project-calendar";

/**
 * A project's calendar on its own page, as the Calendar page has it (Sean, Dec 2026: the small one "just doesn't tell me
 * anything… this calendar, show here instead"): each day's businesses by name, the day picked beside it, its time
 * blocked out and noted, by day, week or month. The month and view are in the page's address (?cv=, ?cd=), with the
 * page's other choices kept (`params`). The month's list is left out: the panel beside it has the whole month.
 *
 *   scope   getCalendarScope()'s: the project whose calendar it is (a DB dev project's is its appointment project's)
 */
export default async function ProjectCalendarSection({ projectId, scope, today, timeZone, params, cv, cd }) {
  const view = CALENDAR_VIEWS.includes(cv) ? cv : "month";
  const anchor = isIsoDate(cd) ? cd : today;
  const calendarId = scope?.ids?.[0] ?? projectId;
  const ids = scope?.ids ?? [projectId];
  const base = (v) => `/projects/${projectId}?${new URLSearchParams({ ...params, cv: v })}&cd=`;
  const frame = calendarFrame({ view, anchor, today, href: (v, d) => `${base(v)}${d}` });
  const shown = { from: anchor < today ? monthStart(anchor) : today, to: monthEnd(addMonths(monthStart(anchor > today ? anchor : today), 3)) };
  const [data, calendar, feed] = await Promise.all([
    view === "month" ? getCalendarMonth(frame.year, frame.month, ids) : getCalendarRange(frame.start, frame.end, ids),
    getProjectCalendar({ projectId: calendarId, from: monthGrid(shown.from)[0], to: shown.to }),
    getMyCalendarFeed(calendarId),
  ]);
  const blocks = calendar?.blocks ?? null;
  const upcoming = (blocks ?? []).filter((b) => b.endsOn >= today).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const blockedDays = blocks
    ? Object.fromEntries(Object.entries(dayMarks({ blocks }, monthGrid(shown.from)[0], shown.to)).map(([d, m]) => [d, m.blocked]))
    : null;

  return (
    <section id="project-calendar" className="space-y-4" data-project-calendar>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--panel-border)] surface-chip px-4 py-2.5">
        <span className="flex items-center gap-2 text-sm font-semibold"><CalendarRange className="size-4 text-primary" /> Project Calendar</span>
        <span className="text-xs text-muted-foreground" data-calendar-note>
          {scope?.shared ? `Shared with ${scope.label}, where this project's appointments go.` : "Only this project's appointments."}
        </span>
        {calendar ? (
          <BlockedTime projectId={calendar.projectId} blocks={upcoming} today={today}>
            <AddNoteButton projectId={calendar.projectId} day={anchor < today ? today : anchor} />
            <CalendarSync projectId={calendar.projectId} feed={feed} />
          </BlockedTime>
        ) : null}
        <Link href={`/calendar?project=${projectId}&view=${view}&d=${anchor}`} className="flex shrink-0 items-center gap-0.5 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-primary hover:underline" data-open-calendar>
          Open <ArrowRight className="size-3" />
        </Link>
      </div>
      <CalendarView {...frame} view={view} count={data.count} rows={data.rows} byDate={data.byDate ?? null} byDay={data.byDay ?? null} today={today} timeZone={timeZone}
        dayHrefBase={base("day")} monthHrefBase={base("month")} blockedDays={blockedDays} blocks={blocks} notes={calendar?.notes ?? null}
        noteProjectId={calendar?.projectId ?? null} monthList={false} />
    </section>
  );
}
