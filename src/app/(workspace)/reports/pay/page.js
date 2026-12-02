import Link from "@/components/shared/intent-link";
import { Banknote, Clock, Download, ListChecks, Sparkles, Timer, Trophy, Users } from "lucide-react";
import Topbar from "@/components/layout/topbar";
import StatTile from "@/components/shared/stat-tile";
import SectionHeader from "@/components/shared/section-header";
import ToneBadge from "@/components/shared/tone-badge";
import DateRangePicker from "@/components/shared/date-range-picker";
import TipLayer from "@/components/shared/tip-layer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getPayBonuses, getPayReport, getPayRules, getWorkDays } from "@/features/pay/queries";
import PaySchedule from "@/features/pay/components/pay-schedule";
import { getBusinessToday } from "@/lib/server/business-day";
import { getCurrentUser } from "@/lib/server/session";
import { formatIso } from "@/lib/dates";
import { hourLabel, hoursLabel, PERIOD_PRESETS, readPayPeriod, ROUNDING, usd } from "@/lib/pay";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const idParam = (v) => (/^[1-9]\d{0,17}$/.test(v ?? "") ? Number(v) : null);
const ROUNDING_TEXT = Object.fromEntries(ROUNDING);

/** Each hour's tooltip: the hour, the minutes worked in it, and the minutes paid after rounding. */
const hourTips = (hours) =>
  Object.fromEntries(hours.map((h) => [h.hour, {
    title: `${hourLabel(h.hour)} – ${hourLabel((h.hour + 1) % 24)}`,
    rows: [
      { key: "worked", label: "Worked", value: `${h.minutes} min` },
      { key: "paid", label: "Paid", value: `${h.paid} min` },
    ],
  }]));

/**
 * Pay & hours for a pay period: for each account manager, the time they
 * worked in Lighthouse (the timer stops after a few idle minutes), what that
 * comes to at their hourly rate, their commission, and what they are due.
 * Hybrid pay is the higher of the two. An administrator sees everyone and
 * can open anyone's days; everyone else sees their own.
 */
export default async function PayReport({ searchParams }) {
  const sp = await searchParams;
  const [me, rules, today] = await Promise.all([getCurrentUser(), getPayRules(), getBusinessToday()]);
  const admin = me?.role === "admin";
  const range = readPayPeriod(sp, today, rules.time);
  // An administrator opens anyone's days; everyone else always sees their own.
  const openId = admin ? idParam(sp?.user) : me?.id ?? null;
  // One manager asked for alone: only their pay worked out (a year of everyone's is the slow part).
  const people = await getPayReport({ from: range.from, to: range.to, userId: admin && openId && sp?.only === "1" ? openId : null });
  const open = people.find((p) => p.id === openId) ?? null;
  // Opened from Daily Production's Pay & Hours link (Sean, Nov 2026): that manager alone, list and totals.
  const only = Boolean(admin && open && sp?.only === "1");
  const shown = only ? [open] : people;
  const [days, bonuses] = open
    ? await Promise.all([getWorkDays({ from: range.from, to: range.to, userId: open.id }), getPayBonuses({ from: range.from, to: range.to, userId: open.id })])
    : [[], []];

  const sum = (key) => shown.reduce((n, p) => n + p[key], 0);
  const paidMinutes = sum("paidMinutes");
  const tiles = [
    { label: admin ? "Pay Due" : "My Pay", value: usd(sum("pay")), note: admin ? `${shown.length} ${shown.length === 1 ? "person" : "people"}` : open?.model === "hybrid" ? "the higher of hourly and commission" : "commission",
      icon: Banknote, accent: "var(--neon-amber)" },
    { label: "Hours Paid", value: hoursLabel(paidMinutes), note: `${hoursLabel(sum("workedMinutes"))} worked`, icon: Clock, accent: "var(--neon-cyan)" },
    { label: "Commission", value: usd(sum("commission")), note: "lead, appointment and confirmation pay, less chargebacks", icon: Users, accent: "var(--neon-emerald)" },
    { label: "Special Pay", value: usd(sum("specialPay")), note: sum("specials") ? `${sum("specials")} lead${sum("specials") === 1 ? "" : "s"} or appointment${sum("specials") === 1 ? "" : "s"} on a project goal hit` : "a project's lead or appointment goal hit in the period",
      icon: Sparkles, accent: "var(--neon-magenta)" },
    { label: "Hourly Pay", value: usd(sum("hourlyPay")), note: "hours paid × hourly rate", icon: Timer, accent: "var(--neon-violet)" },
    { label: "Extras & Bonuses", value: usd(sum("extras") + sum("bonus")), note: `dec sheets, corrected leads, Special Pay asked for; ${usd(sum("bonus"))} in bonuses`,
      icon: Trophy, accent: "var(--neon-lime, var(--neon-emerald))" },
  ];

  const keep = (extra) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v != null && v !== "") p.set(k, String(v));
    return p.toString();
  };
  const periodParams = { period: range.period, from: range.period === "custom" ? range.from : "", to: range.period === "custom" ? range.to : "" };
  const csv = `/api/reports/pay?${keep(periodParams)}`;
  const t = rules.time;
  const rulesText = [
    `The timer stops after ${t.idle_minutes} minute${t.idle_minutes === 1 ? "" : "s"} with no click or key press`,
    t.call_minutes ? `a call counts up to ${t.call_minutes} minutes, from Call now to saving the result` : "calls count only their clicks",
    t.rounding === "none" ? "time is not rounded" : `${ROUNDING_TEXT[t.rounding]?.toLowerCase()} to ${t.round_to} minutes`,
  ].join("; ");

  return (
    <>
      <Topbar title="Pay & Hours" sub={`${range.label} · ${only ? open.name : admin ? "every account manager" : "your pay"}`} />
      <div className="flex-1 space-y-4 p-4 sm:p-6">
        <Card>
          <div className="flex flex-wrap items-center gap-2 px-5 py-3">
            {PERIOD_PRESETS.map(([key, label]) => (
              <Link
                key={key}
                href={`/reports/pay?${keep({ period: key, user: admin ? openId : null, only: only ? 1 : null })}`}
                aria-current={range.period === key ? "true" : undefined}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  range.period === key ? "border-primary bg-primary/15 text-primary" : "border-[var(--panel-border)] text-muted-foreground hover:border-primary/40 hover:text-primary"
                )}
              >
                {label}
              </Link>
            ))}
            <form action="/reports/pay">
              <input type="hidden" name="period" value="custom" />
              {admin && openId ? <input type="hidden" name="user" value={openId} /> : null}
              {only ? <input type="hidden" name="only" value="1" /> : null}
              <DateRangePicker key={`${range.from}:${range.to}`} defaultFrom={range.from} defaultTo={range.to} active={range.period === "custom"} />
            </form>
            {only ? (
              <Link href={`/reports/pay?${keep({ ...periodParams, user: open.id })}`} data-show-everyone
                className="ml-auto rounded-full border border-[var(--panel-border)] px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary">
                Show every account manager
              </Link>
            ) : null}
            <Button asChild size="sm" variant="outline" className={only ? "" : "ml-auto"}>
              <a href={csv} download data-export="people"><Download /> Export CSV</a>
            </Button>
          </div>
          <p className="border-t border-[var(--panel-border)] px-5 py-3 text-xs text-muted-foreground" data-rules>
            {rulesText}.{" "}
            {admin ? <Link href="/settings" className="text-primary hover:underline">Change in Settings</Link> : null}
          </p>
          {range.error ? <p role="alert" className="border-t border-[var(--panel-border)] px-5 py-2 text-sm text-destructive">{range.error} Showing this pay period instead.</p> : null}
        </Card>

        <div className="expand-row grid grid-cols-1 gap-4 sm:grid-cols-2 xl:flex" data-from="xl">
          {tiles.map((tile, i) => (
            <StatTile key={tile.label} {...tile} className="animate-pop-in" style={{ animationDelay: `${i * 50}ms` }} />
          ))}
        </div>

        <Card>
          <SectionHeader label={admin ? "Pay for the Period" : "My Pay"} icon={Banknote} />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account manager</TableHead>
                <TableHead>Pay</TableHead>
                <TableHead className="text-right">Worked</TableHead>
                <TableHead className="text-right">Paid hours</TableHead>
                <TableHead className="text-right">Hourly pay</TableHead>
                <TableHead className="text-right">Commission</TableHead>
                <TableHead className="text-right">Special Pay</TableHead>
                <TableHead className="text-right" title="Dec Sheet Pay, Lead-Corrected and Special Pay requests approved">Extras</TableHead>
                <TableHead className="text-right">Bonus</TableHead>
                <TableHead className="text-right">Pay due</TableHead>
                <TableHead className="text-right">Per hour</TableHead>
                <TableHead className="text-right">Calls</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((p) => (
                <TableRow key={p.id} data-person={p.id} className={cn(p.id === openId && "bg-primary/5")}>
                  <TableCell>
                    {admin ? (
                      <Link href={`/reports/pay?${keep({ ...periodParams, user: p.id })}`} className="font-medium transition-colors hover:text-primary">{p.name}</Link>
                    ) : (
                      <span className="font-medium">{p.name}</span>
                    )}
                    <div className="text-xs text-muted-foreground">{p.email}</div>
                  </TableCell>
                  <TableCell>
                    {p.model === "hybrid" ? (
                      <ToneBadge tone="violet">Hybrid · {usd(p.rate)}/hr</ToneBadge>
                    ) : (
                      <ToneBadge tone="slate">Commission</ToneBadge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{hoursLabel(p.workedMinutes)}</TableCell>
                  <TableCell className="text-right tabular-nums">{hoursLabel(p.paidMinutes)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", p.model === "hybrid" && p.paidBy === "hourly" && "font-semibold text-primary")}>
                    {p.model === "hybrid" ? usd(p.hourlyPay) : "—"}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", p.model === "hybrid" && p.paidBy === "commission" && "font-semibold text-primary")}>
                    {usd(p.commission)}
                    {p.parts && p.commission ? (
                      <div className="text-[0.7rem] font-normal text-muted-foreground" data-commission-parts>
                        {[["lead", "lead"], ["appt", "appointment"], ["conf", "confirmation"], ["charged back", "chargeback"]]
                          .filter(([, k]) => p.parts[k]).map(([label, k]) => `${usd(p.parts[k])} ${label}`).join(" · ")}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", p.model === "hybrid" && p.paidBy === "commission" && p.specialPay && "font-semibold text-primary")} data-special-pay>
                    {p.specialPay ? usd(p.specialPay) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums" data-extras>
                    {p.extras ? usd(p.extras) : "—"}
                    {p.extras ? (
                      <div className="text-[0.7rem] text-muted-foreground">
                        {[p.decSheets ? `${p.decSheets} dec` : null, p.corrected ? `${p.corrected} corrected` : null, p.requests ? `${p.requests} asked` : null].filter(Boolean).join(" · ")}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", p.bonus && "font-semibold text-emerald-500")} data-bonus>{p.bonus ? usd(p.bonus) : "—"}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums" data-pay-due>{usd(p.pay)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{p.perHour == null ? "—" : usd(p.perHour)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.calls.toLocaleString()}</TableCell>
                </TableRow>
              ))}
              {shown.length > 1 ? (
                <TableRow className="border-t-2 font-semibold">
                  <TableCell colSpan={2}>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{hoursLabel(sum("workedMinutes"))}</TableCell>
                  <TableCell className="text-right tabular-nums">{hoursLabel(paidMinutes)}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(sum("hourlyPay"))}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(sum("commission"))}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(sum("specialPay"))}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(sum("extras"))}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(sum("bonus"))}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(sum("pay"))}</TableCell>
                  <TableCell />
                  <TableCell className="text-right tabular-nums">{sum("calls").toLocaleString()}</TableCell>
                </TableRow>
              ) : null}
              {shown.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={12} className="py-10 text-center text-muted-foreground">Nobody to pay in this period.</TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
          <p className="border-t border-[var(--panel-border)] px-5 py-3 text-xs text-muted-foreground">
            Hybrid pay is the higher of the hourly pay and the commission with any Special Pay and extras, shown in colour; a bonus is on top. {admin ? "Open a name to see the hours behind it." : ""}
          </p>
        </Card>

        {open ? <PaySummary person={open} bonuses={bonuses} /> : null}

        {open ? (
          <Card data-days={open.id}>
            <SectionHeader
              label={admin ? `${open.name} · Day by Day` : "My Days"}
              icon={ListChecks}
              action={
                <a href={`/api/reports/pay?${keep({ ...periodParams, user: open.id })}`} download data-export="days"
                  className="flex items-center gap-1.5 text-[0.66rem] font-bold uppercase tracking-[0.14em] text-primary transition-opacity hover:opacity-75">
                  <Download className="size-3" /> CSV
                </a>
              }
            />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">Worked</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead>Hour by hour (worked → paid)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.map((d) => (
                  <TableRow key={d.day} data-day={d.day}>
                    <TableCell className="whitespace-nowrap">{formatIso(d.day, "long")}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{hoursLabel(d.worked)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{hoursLabel(d.paid)}</TableCell>
                    <TableCell>
                      <TipLayer tips={hourTips(d.hours)} className="flex flex-wrap gap-1.5">
                        {d.hours.map((h) => (
                          <span key={h.hour} data-tip={h.hour} className="rounded border border-[var(--panel-border)] px-1.5 py-0.5 text-[0.7rem] tabular-nums text-muted-foreground">
                            {hourLabel(h.hour)} · {h.minutes}m{h.paid !== h.minutes ? ` → ${h.paid}m` : ""}
                          </span>
                        ))}
                      </TipLayer>
                    </TableCell>
                  </TableRow>
                ))}
                {days.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No time worked in this period.</TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </Card>
        ) : null}

        {/* The year's pay periods, when the business plans its own: for every manager to see. */}
        {rules.time.pay_period === "custom" && rules.time.schedule.length ? <PaySchedule periods={rules.time.schedule} today={today} /> : null}
      </div>
    </>
  );
}

const PLAN_LABEL = { lead: "Lead manager", appointment: "Appointment manager" };
// lead_adjust: an earlier half's units bonus taken back, its leads found invalid since (a minus amount).
const BONUS_LABEL = { lead: "Units", lead_adjust: "Units bonus taken back", appt_weekly: "Valid appointments", appt_monthly: "Monthly valid appointments" };

/**
 * One person's production for the period (Sean, Nov 2026): what they were paid for, counted, with
 * Lead-Corrected, dec sheets and Special Pay requests; and each bonus, with the days it counts. Each with what it was
 * paid (Sean, Dec 2026: "Confirmations shows a 1 and next to it would be $5"), the commission's adding up to it, down to
 * the pay due; a manager sees their own the same.
 */
function PaySummary({ person: p, bonuses }) {
  const lines = [
    ["Leads", p.leads, p.parts?.lead],
    ["Appointments", p.appointments, p.parts?.appointment],
    ["Confirmations", p.confirmations, p.parts?.confirmation],
    ["Chargebacks", p.parts ? p.parts.chargebacks : p.chargebacks, p.parts?.chargeback],
    ["Total commission", null, p.commission, true],
    ["Special Pay (goal hit)", p.specials, p.specialPay],
    ["Lead-Corrected", p.corrected, p.correctedPay],
    ["Dec sheets", p.decSheets, p.decSheetPay],
    ["Special Pay asked for", p.requests, p.requestPay],
    ["Bonuses", null, p.bonus],
    ...(p.model === "hybrid" ? [["Hourly pay", null, p.hourlyPay]] : []),
    ["Pay due", null, p.pay, true],
  ];
  const range = (b) => `${formatIso(b.from, "short")}–${formatIso(b.to, "short")}`;
  return (
    <Card data-pay-summary={p.id}>
      <SectionHeader label={`${p.name} · Summary`} icon={Trophy} action={p.plan ? <ToneBadge tone="emerald">{PLAN_LABEL[p.plan]}</ToneBadge> : null} />
      <div className="grid gap-5 p-5 md:grid-cols-2">
        <dl className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1.5 text-sm">
          {lines.map(([label, count, amount, total]) => (
            <div key={label} className="contents" data-summary-line={label}>
              <dt className={total ? "border-t border-[var(--panel-border)] pt-1.5 font-semibold" : "text-muted-foreground"}>{label}</dt>
              <dd className={cn("text-right font-semibold tabular-nums", total && "border-t border-[var(--panel-border)] pt-1.5")}>{count == null ? "" : Number(count).toLocaleString()}</dd>
              <dd className={cn("text-right tabular-nums", total ? "border-t border-[var(--panel-border)] pt-1.5 font-semibold" : "text-muted-foreground")}>{amount == null ? "" : usd(amount)}</dd>
            </div>
          ))}
          {p.model === "hybrid" ? (
            <p className="col-span-3 mt-1 text-xs text-muted-foreground" data-summary-hybrid>
              Hybrid: the pay due is the higher of the hourly pay and the commission with Special Pay and extras{p.paidBy ? ` (this period, ${p.paidBy === "hourly" ? "the hourly pay" : "the commission"})` : ""}, with any bonus on top.
            </p>
          ) : null}
        </dl>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Bonuses this period</div>
          {bonuses.length ? (
            <ul className="space-y-1.5 text-sm">
              {bonuses.map((b) => (
                <li key={`${b.plan}:${b.from}:${b.counted}`} className="flex items-baseline justify-between gap-3" data-bonus-line={b.plan}>
                  <span>
                    {b.plan === "appt_monthly" ? b.label : BONUS_LABEL[b.plan]} <span className="text-muted-foreground">· {range(b)} · {b.counted.toLocaleString()}{b.plan === "lead_adjust" ? " units now" : ""}</span>
                  </span>
                  <span className={`font-semibold tabular-nums ${b.amount < 0 ? "text-destructive" : "text-emerald-500"}`}>{usd(b.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{p.plan ? "No bonus reached in this period yet." : "No bonus plan (set on their user form)."}</p>
          )}
        </div>
      </div>
    </Card>
  );
}
