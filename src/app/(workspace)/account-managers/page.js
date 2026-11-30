import Topbar from "@/components/layout/topbar";
import DateRangePicker from "@/components/shared/date-range-picker";
import PeriodSwitch from "@/features/dashboard/components/period-switch";
import ViewNav from "@/features/dashboard/components/view-nav";
import { otherParams, readView } from "@/features/dashboard/views";
import { getPayRules } from "@/features/pay/queries";
import ManagerBoard from "@/features/users/components/manager-board";
import { getAccountManagers, getManagerPeriod } from "@/features/users/queries";
import { addDays, daysBetween, formatRange, isIsoDate } from "@/lib/dates";
import { VIEW_PERIODS } from "@/lib/pay";
import { getBusinessToday } from "@/lib/server/business-day";

export const dynamic = "force-dynamic";

const BASE = "/account-managers";
// The pay period to begin with (Sean, Oct 2026), or a day, a week or a month.
const KEYS = ["period", "day", "week", "month"];

/**
 * The account managers, in one place for administrators (Sean, Oct 2026):
 * what each holds now (clients, leads) and what each did over days chosen,
 * the current pay period to begin with (or a day, a week, a month, or days
 * of one's own): leads developed, leads called, appointments set, and the
 * appointments and leads of theirs marked invalid. One figure at a time
 * (Sean, Nov 2026: "too many numbers, make it easy to see"): the team's
 * total of each a tab, the one picked ranking everyone as bars.
 */
export default async function AccountManagersPage({ searchParams }) {
  const sp = await searchParams;
  const [today, rules] = await Promise.all([getBusinessToday(), getPayRules()]);
  let view;
  if (sp?.p === "custom" && isIsoDate(sp?.pf) && isIsoDate(sp?.pt)) {
    const to = sp.pt <= today ? sp.pt : today;
    const from = sp.pf > to ? to : daysBetween(sp.pf, to) > 366 ? addDays(to, -366) : sp.pf;
    view = { key: "custom", anchor: to, range: { key: "custom", from, to }, label: formatRange(from, to), today };
  } else {
    view = readView(sp, { keyParam: "p", dateParam: "d", keys: KEYS, today, time: rules.time });
  }
  const custom = view.key === "custom";
  const [managers, period] = await Promise.all([getAccountManagers(), getManagerPeriod({ from: view.range.from, to: view.range.to, today })]);
  const did = (m) => period.byUser.get(m.id) ?? { developed: 0, appts: 0, called: 0, invalidAppts: 0, invalidLeads: 0 };
  const span = custom ? "in these days" : view.key === "day" ? (view.anchor === today ? "today" : "that day") : `this ${view.key === "period" ? "pay period" : view.key}`;
  const periodLabel = custom ? view.label : view.label.replace(/^Today · /, "Today, ");
  const rows = managers.map((m) => {
    const d = did(m);
    return { id: m.id, name: m.name, initials: m.initials, region: m.region, active: m.active, clients: m.clients, held: m.leads,
      developed: d.developed, called: d.called, appts: d.appts, invalidAppts: d.invalidAppts, invalidLeads: d.invalidLeads };
  });
  const total = (key) => rows.reduce((n, r) => n + r[key], 0);
  const metric = (key, label, color, hint, now = false) => ({ key, label, color, hint, now, total: total(key) });
  const metrics = [
    metric("appts", "Appointments set", "var(--neon-amber)", `Appointments each one set ${span}.`),
    metric("developed", "Leads developed", "var(--neon-cyan)", `Leads each one developed (DB dev) ${span}.`),
    metric("called", "Leads called", "var(--neon-violet)", `Leads at appointment setting each one called ${span}, each lead once.`),
    metric("invalidAppts", "Invalid appts", "var(--neon-rose)", `Appointments each one set that were marked invalid ${span}.`),
    metric("invalidLeads", "Invalid leads", "var(--neon-magenta)", `Leads each one developed that were marked invalid ${span}.`),
    metric("held", "Leads held", "var(--neon-emerald)", "Leads at appointment setting assigned to each one now.", true),
    metric("clients", "Clients", "var(--primary)", "Clients each one covers now.", true),
  ];

  return (
    <>
      <Topbar title="Account Managers" sub="Team performance and book of business" />
      <div className="flex-1 space-y-4 p-4 sm:p-6">
        {/* The days the figures count: the pay period to begin with. */}
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-[var(--panel-border)] surface-chip px-4 py-2.5" data-manager-period>
          <span className="mr-auto text-xs text-muted-foreground"><span className="font-semibold text-foreground" data-manager-count>{managers.length} account {managers.length === 1 ? "manager" : "managers"}</span> · clients and leads held as they stand now; the rest count the days chosen.</span>
          <PeriodSwitch param="p" current={view.key} params={otherParams(sp, "p", "pf", "pt")} options={VIEW_PERIODS} base={BASE} />
          {/* Days of one's own: the picker submits these with the rest of the address. */}
          <form method="get" action={BASE} className="inline-flex" data-manager-custom>
            {Object.entries(otherParams(sp, "p", "pf", "pt", "d")).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <input type="hidden" name="p" value="custom" />
            <DateRangePicker fromName="pf" toName="pt" defaultFrom={custom ? view.range.from : undefined}
              defaultTo={custom ? view.range.to : undefined} max={today} maxDays={366} active={custom} />
          </form>
          {custom ? (
            <span className="text-xs tabular-nums text-muted-foreground" data-manager-range>{view.label}</span>
          ) : (
            <ViewNav params={otherParams(sp, "d")} dateParam="d" anchor={view.anchor} label={view.label} prev={view.prev} next={view.next}
              today={view.today} showsToday={view.showsToday} name={view.key === "period" ? "pay period" : view.key} base={BASE} />
          )}
        </div>

        <ManagerBoard metrics={metrics} rows={rows} periodLabel={periodLabel} />
      </div>
    </>
  );
}
