import DateRangePicker from "@/components/shared/date-range-picker";
import PeriodSwitch from "@/features/dashboard/components/period-switch";
import ViewNav from "@/features/dashboard/components/view-nav";
import { otherParams } from "@/features/dashboard/views";
import { VIEW_PERIODS } from "@/lib/pay";
import { cn } from "@/lib/utils";

export const MANAGERS_BASE = "/account-managers";

/**
 * The days the Account Managers page counts (Sean, Oct 2026): the pay period to begin with, or a day, a week, a
 * month, or days of one's own. On the page, and on a manager's card (Sean, Nov 2026: "to change the time period, we
 * go back to the main page?": no, the card has them too, and stays open as they change: `params` carries `m`).
 *
 *   params  the address's other parameters, kept on every link
 *   view    { key, anchor, label, prev, next, today, showsToday, range }, as the page read it
 */
export default function ManagerPeriodBar({ params, view, today, note, className }) {
  const custom = view.key === "custom";
  return (
    <div className={cn("flex flex-wrap items-center justify-end gap-2", className)} data-manager-period>
      {note}
      <PeriodSwitch param="p" current={view.key} params={otherParams(params, "p", "pf", "pt")} options={VIEW_PERIODS} base={MANAGERS_BASE} />
      {/* Days of one's own: the picker submits these with the rest of the address. */}
      <form method="get" action={MANAGERS_BASE} className="inline-flex" data-manager-custom>
        {Object.entries(otherParams(params, "p", "pf", "pt", "d")).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="hidden" name="p" value="custom" />
        <DateRangePicker fromName="pf" toName="pt" defaultFrom={custom ? view.range.from : undefined}
          defaultTo={custom ? view.range.to : undefined} max={today} maxDays={366} active={custom} />
      </form>
      {custom ? (
        <span className="text-xs tabular-nums text-muted-foreground" data-manager-range>{view.label}</span>
      ) : (
        <ViewNav params={otherParams(params, "d")} dateParam="d" anchor={view.anchor} label={view.label} prev={view.prev} next={view.next}
          today={view.today} showsToday={view.showsToday} name={view.key === "period" ? "pay period" : view.key} base={MANAGERS_BASE} />
      )}
    </div>
  );
}
