"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Clock, LayoutDashboard, PhoneForwarded } from "lucide-react";
import Link from "@/components/shared/intent-link";
import ReportChart from "@/components/shared/report-chart";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { managerList } from "@/features/users/manager-actions";
import { callLogHref } from "@/lib/call-log";
import { MONTHS } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** A figure as it reads: hours from minutes ("12.5 h"), else a count. */
const show = (metric, n) => (metric.hours ? `${(Math.round((n / 60) * 10) / 10).toLocaleString()} h` : Number(n).toLocaleString());
/** "11/3/2026". */
const mdy = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(0, 4)}` : "");
/** "Nov 3", a day on the trend's tooltip. */
const dayLabel = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${Number(iso.slice(8, 10))}`;

const TREND = [
  { key: "developed", label: "Leads developed", color: "var(--neon-cyan)" },
  { key: "called", label: "Leads called", color: "var(--neon-violet)" },
  { key: "appts", label: "Appointments", color: "var(--neon-amber)" },
  { key: "invalid", label: "Marked invalid", color: "var(--neon-rose)" },
];

/**
 * The account managers ranked by one figure at a time (Sean, Nov 2026: "too many numbers, make it easy to see, don't
 * miss any feature"). The tabs are the team's totals, one for each figure; the one picked ranks everyone as a bar
 * with its number, best first (projects not worked: the most first), a zero faded. A number opens the list it
 * counts; a name, that manager's card: their figures (each opening its list), their activity a day at a time, and
 * their dashboard, Pay & Hours and Call Log (Sean: "the manager's detailed card pops up when clicking on their name").
 *
 *   metrics  [{ key, label, total, color, now?, hint, hours? }]
 *   rows     [{ id, name, initials, region, active, [metric key]: n, staleProjects: [], series: { [trend key]: [n] } }]
 *   days     the days shown, for the trend; range { from, to }
 */
export default function ManagerBoard({ metrics, rows, periodLabel, range, days }) {
  const [key, setKey] = useState(metrics[0].key);
  const [open, setOpen] = useState(null); // { id, view: "card" | metric key }
  const metric = metrics.find((m) => m.key === key) ?? metrics[0];
  const ranked = [...rows].sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name));
  const top = Math.max(1, ...rows.map((r) => r[key]));
  const person = open ? rows.find((r) => r.id === open.id) : null;

  return (
    <Card data-manager-board>
      {/* The tabs: a figure each, with the team's total. */}
      <div role="tablist" aria-label="Rank the team by" className="grid grid-cols-2 border-b border-[var(--panel-border)] sm:grid-cols-4 xl:grid-cols-8">
        {metrics.map((m) => {
          const on = m.key === key;
          return (
            <button key={m.key} type="button" role="tab" aria-selected={on} onClick={() => setKey(m.key)} data-metric-tab={m.key} data-total={m.total}
              className={cn("relative px-4 py-3 text-left transition-colors hover:bg-muted/50", on && "bg-muted/40")}>
              <span className={cn("block text-2xl font-bold leading-tight tabular-nums", !m.total && "text-muted-foreground/50")} style={{ color: m.total ? m.color : undefined }}>
                {show(m, m.total)}
              </span>
              <span className={cn("block text-xs font-medium", on ? "text-foreground" : "text-muted-foreground")}>{m.label}</span>
              <span className="block text-[0.65rem] text-muted-foreground/80">{m.now ? "now" : periodLabel}</span>
              {on ? <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full" style={{ background: m.color }} /> : null}
            </button>
          );
        })}
      </div>

      <div className="px-5 pb-4 pt-3" role="tabpanel" data-metric-shown={key}>
        <p className="mb-3 text-xs text-muted-foreground">{metric.hint} Click a name for their card, a number for its list.</p>
        <ol className="space-y-1">
          {ranked.map((r) => {
            const n = r[key];
            return (
              <li key={r.id} className={cn("grid grid-cols-[minmax(9rem,14rem)_1fr_4.5rem] items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/40", !n && "opacity-60")}
                data-manager-row={r.id} data-clients={r.clients} data-held={r.held} data-developed={r.developed} data-called={r.called} data-appts={r.appts}
                data-invalid-leads={r.invalidLeads} data-invalid-appts={r.invalidAppts} data-hours={r.hours} data-stale={r.stale} data-active={r.active || undefined}>
                <button type="button" onClick={() => setOpen({ id: r.id, view: "card" })} className="group flex min-w-0 items-center gap-2.5 text-left" data-manager-name={r.id}>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-[0.7rem] font-bold text-muted-foreground">{r.initials}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium group-hover:text-primary group-hover:underline">{r.name}</span>
                    <span className="block text-[0.7rem] text-muted-foreground">{r.region === "—" ? "No region" : `${r.region} region`}</span>
                  </span>
                </button>
                <span className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(n / top) * 100}%`, background: metric.color }} />
                </span>
                <button type="button" onClick={() => setOpen({ id: r.id, view: key })} disabled={!n} title={n ? `See the list: ${metric.label.toLowerCase()}` : undefined}
                  className={cn("rounded-md px-1.5 py-0.5 text-right text-base font-bold tabular-nums transition-colors enabled:hover:bg-muted enabled:hover:text-primary enabled:hover:underline",
                    !n && "font-medium text-muted-foreground")} data-manager-value={r.id}>
                  {show(metric, n)}
                </button>
              </li>
            );
          })}
        </ol>
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No account managers yet.</p> : null}
      </div>

      <Dialog open={Boolean(person)} onOpenChange={(o) => !o && setOpen(null)}>
        {person ? (
          <DialogContent className="max-w-3xl" data-manager-dialog={person.id}>
            {open.view === "card"
              ? <ManagerCard person={person} metrics={metrics} periodLabel={periodLabel} range={range} days={days} onList={(view) => setOpen({ id: person.id, view })} />
              : <ManagerList person={person} metric={metrics.find((m) => m.key === open.view)} periodLabel={periodLabel} range={range} onBack={() => setOpen({ id: person.id, view: "card" })} />}
          </DialogContent>
        ) : null}
      </Dialog>
    </Card>
  );
}

/** A manager's card: who they are, their figures (each opening its list), their days, and where to go next. */
function ManagerCard({ person, metrics, periodLabel, range, days, onList }) {
  const every = Math.max(1, Math.ceil(days.length / 12));
  const points = days.map((d, i) => ({
    key: d, title: dayLabel(d), label: i % every === 0 ? String(Number(d.slice(8, 10))) : "",
    values: { developed: person.series.developed[i], called: person.series.called[i], appts: person.series.appts[i], invalid: person.series.invalid[i] },
  }));
  const go = "inline-flex items-center gap-1.5 rounded-md border border-[var(--panel-border)] px-3 py-1.5 text-xs font-semibold transition-colors hover:border-primary/40 hover:text-primary";
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{person.initials}</span>
          <span>
            {person.name}
            <span className="block text-xs font-normal text-muted-foreground">{person.region === "—" ? "No region" : `${person.region} region`} · {periodLabel}</span>
          </span>
        </DialogTitle>
        <DialogDescription className="sr-only">{person.name}&apos;s figures and activity</DialogDescription>
      </DialogHeader>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-manager-figures>
        {metrics.map((m) => {
          const n = person[m.key];
          return (
            <button key={m.key} type="button" disabled={!n} onClick={() => onList(m.key)} data-manager-figure={m.key}
              className="rounded-lg border border-[var(--panel-border)] px-3 py-2 text-left transition-colors enabled:hover:border-primary/40 enabled:hover:bg-muted/40">
              <span className={cn("block text-xl font-bold tabular-nums", !n && "text-muted-foreground/50")} style={{ color: n ? m.color : undefined }}>{show(m, n)}</span>
              <span className="block text-[0.7rem] font-medium text-muted-foreground">{m.label}{m.now ? " · now" : ""}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-2" data-manager-trend>
        <p className="mb-1 text-[0.66rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Activity trend</p>
        {points.length ? <ReportChart id={`manager-trend-${person.id}`} points={points} series={TREND} defaultType="line" height="h-52" looseLabels />
          : <p className="py-10 text-center text-sm text-muted-foreground">No days to show yet.</p>}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {person.active ? <Link href={`/?view=${person.id}`} className={go} data-manager-link><LayoutDashboard className="size-3.5" /> Their dashboard</Link> : null}
        <Link href={`/reports/pay?user=${person.id}&only=1`} className={go}><Clock className="size-3.5" /> Pay &amp; Hours</Link>
        <Link href={callLogHref({ user: person.id, from: range.from, to: range.to })} className={go}><PhoneForwarded className="size-3.5" /> Call Log</Link>
      </div>
    </>
  );
}

/** What one of a manager's figures counts, a row each: leads, projects, or the days they worked. */
function ManagerList({ person, metric, periodLabel, range, onBack }) {
  const stale = metric.key === "stale";
  const [state, setState] = useState(stale ? { rows: person.staleProjects } : { loading: true });
  useEffect(() => {
    if (stale) return undefined;
    let gone = false;
    managerList({ userId: person.id, kind: metric.key, from: range.from, to: range.to }).then((res) => {
      if (!gone) setState(res.ok ? { rows: res.data.rows } : { error: res.error });
    }, () => !gone && setState({ error: "The list didn't load. Try again." }));
    return () => {
      gone = true;
    };
  }, [stale, person.id, metric.key, range.from, range.to]);

  const cell = "px-3 py-2";
  return (
    <>
      <DialogHeader>
        <button type="button" onClick={onBack} className="mb-1 inline-flex w-fit items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary" data-manager-back>
          <ArrowLeft className="size-3.5" /> {person.name}
        </button>
        <DialogTitle>{metric.label}: {show(metric, person[metric.key])}</DialogTitle>
        <DialogDescription>{person.name} · {metric.now ? "now" : periodLabel}</DialogDescription>
      </DialogHeader>
      <div className="max-h-[60vh] overflow-auto rounded-lg border border-[var(--panel-border)]" data-manager-list={metric.key}>
        {state.loading ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading…</p>
          : state.error ? <p className="px-4 py-8 text-center text-sm text-destructive">{state.error}</p>
          : !state.rows.length ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing to list.</p>
          : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                {stale ? <tr><th className={cell}>Project</th><th className={cell}>Client</th><th className={cell}>Last worked</th></tr>
                  : metric.hours ? <tr><th className={cell}>Day</th><th className={cn(cell, "text-right")}>Hours worked</th></tr>
                  : <tr><th className={cell}>Lead</th><th className={cell}>Project</th><th className={cell}>Date</th>{state.rows.some((r) => r.note) ? <th className={cell}>Result</th> : null}</tr>}
              </thead>
              <tbody>
                {state.rows.map((r, i) => (
                  <tr key={i} className="border-t border-[var(--panel-border)]" data-manager-list-row>
                    {stale ? (
                      <>
                        <td className={cell}><Link href={`/projects/${r.id}`} className="font-medium hover:text-primary hover:underline">{r.name}</Link></td>
                        <td className={cn(cell, "text-muted-foreground")}>{r.client ?? "—"}</td>
                        <td className={cn(cell, "tabular-nums", "text-rose-500")}>{r.lastWorked ? mdy(new Date(r.lastWorked).toLocaleDateString("en-CA")) : "Never"}</td>
                      </>
                    ) : metric.hours ? (
                      <>
                        <td className={cn(cell, "tabular-nums")}>{mdy(r.day)}</td>
                        <td className={cn(cell, "text-right tabular-nums")}>{show(metric, r.minutes)}</td>
                      </>
                    ) : (
                      <>
                        <td className={cell}>{r.leadId ? <Link href={`/leads/${r.leadId}`} className="font-medium hover:text-primary hover:underline">{r.company || "—"}</Link> : (r.company || "—")}</td>
                        <td className={cn(cell, "text-muted-foreground")}>{r.projectId ? <Link href={`/projects/${r.projectId}`} className="hover:text-primary hover:underline">{r.project}</Link> : (r.project ?? "—")}</td>
                        <td className={cn(cell, "tabular-nums text-muted-foreground")}>{mdy(r.day) || "—"}</td>
                        {state.rows.some((x) => x.note) ? <td className={cn(cell, "text-muted-foreground")}>{r.note ?? ""}</td> : null}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
      {state.rows?.length === 1000 ? <p className="text-xs text-muted-foreground">The first 1,000 shown.</p> : null}
    </>
  );
}
