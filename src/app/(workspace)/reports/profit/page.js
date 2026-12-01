import { notFound } from "next/navigation";
import { Banknote, HandCoins, Hourglass, PiggyBank, Receipt, TrendingUp, Users, Wallet } from "lucide-react";
import Link from "@/components/shared/intent-link";
import Topbar from "@/components/layout/topbar";
import StatTile from "@/components/shared/stat-tile";
import SectionHeader from "@/components/shared/section-header";
import CsvButton from "@/components/shared/csv-button";
import ParamSelect from "@/components/shared/param-select";
import DateRangePicker from "@/components/shared/date-range-picker";
import ToneBadge from "@/components/shared/tone-badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getProfitData } from "@/features/reports/profit-queries";
import { addUp, projectProfit } from "@/lib/profit";
import { formatIso, formatRange, isIsoDate } from "@/lib/dates";
import { getBusinessToday } from "@/lib/server/business-day";
import { getCurrentUser } from "@/lib/server/session";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const usd = (n) => Number(n ?? 0).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const hours = (m) => (Number(m) / 60).toLocaleString("en-US", { maximumFractionDigits: 1 });
const PLAN = { monthly: "Monthly", installments: "Installments", advance: "Paid in advance" };
const csvCell = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
const tone = (n) => (n < 0 ? "text-rose-600 dark:text-rose-400" : n > 0 ? "text-emerald-600 dark:text-emerald-400" : "");

/**
 * Contracts & Profit (Sean, Dec 2026: "the values under contract for paid in advance lead and appt projects (amounts
 * separately), what's owed on those projects… what's been paid out to deliver the work to managers, profitability total
 * and by project, etc… and by time period/custom date range"). Each client and its projects over the days chosen
 * (this year to begin with; a range; or from its projects' start), then each manager: their hours, what they were paid
 * and what they delivered, to see who is costing more than they bring. Administrators only.
 */
export default async function ProfitReport({ searchParams }) {
  const sp = await searchParams;
  const me = await getCurrentUser();
  if (me?.role !== "admin") notFound();
  const today = await getBusinessToday();
  const companyId = /^[1-9]\d{0,17}$/.test(sp?.client ?? "") ? Number(sp.client) : null;
  const chosen = isIsoDate(sp?.from) && isIsoDate(sp?.to) && sp.from <= sp.to;
  const from = chosen ? sp.from : `${today.slice(0, 4)}-01-01`;
  const to = chosen ? sp.to : today;

  const data = await getProfitData({ from, to, companyId });
  const sumBy = (list, key) => list.reduce((m, x) => {
    const k = x[key];
    const a = m.get(k) ?? { production: 0, other: 0, minutes: 0, calls: 0, leads: 0, appts: 0 };
    for (const f of ["production", "other", "minutes", "calls", "leads", "appts"]) a[f] += Number(x[f] ?? 0);
    return m.set(k, a);
  }, new Map());
  const payBy = sumBy(data.pay, "projectId");
  const deliveredBy = sumBy(data.delivered, "projectId");
  const paymentsBy = data.payments.reduce((m, p) => m.set(p.projectId, [...(m.get(p.projectId) ?? []), p]), new Map());

  // Each project with something to show: active, or with money or work in the range, or a fixed plan still owed.
  const rows = data.projects.map((p) => ({
    ...projectProfit({ project: p, payments: paymentsBy.get(p.id) ?? [], delivered: deliveredBy.get(p.id), pay: payBy.get(p.id), from, to }),
    client: p.client, clientId: p.clientId, type: p.type, status: p.status,
  })).filter((r) => r.status === "Active" || r.received || r.owed || r.deliveredValue || r.pay || r.setup || r.list);

  const subscriptionBy = data.charges.reduce((m, c) => m.set(c.clientId, (m.get(c.clientId) ?? 0) + c.amount), new Map());
  const clients = [...rows.reduce((m, r) => m.set(r.clientId, [...(m.get(r.clientId) ?? []), r]), new Map())]
    .map(([id, list]) => ({ id, name: list[0].client, rows: list, total: addUp(list, { subscription: subscriptionBy.get(id) ?? 0 }) }))
    .sort((a, b) => b.total.earned - a.total.earned || a.name.localeCompare(b.name));
  // Pay with no calls to share it by (hourly time on no project), in the total; all clients' only.
  const unassigned = companyId ? 0 : data.pay.filter((x) => x.projectId == null).reduce((n, x) => n + x.other, 0);
  const subscriptions = companyId ? subscriptionBy.get(companyId) ?? 0 : [...subscriptionBy.values()].reduce((n, v) => n + v, 0);
  const total = addUp(rows, { subscription: subscriptions, unassigned });

  // Each manager: their hours, pay and what they delivered (on the projects shown).
  const shownProjects = new Set(rows.map((r) => r.id));
  const keep = (x) => !companyId || shownProjects.has(x.projectId);
  const people = [...sumBy([...data.pay.filter(keep), ...data.delivered.filter(keep)], "userId")]
    .map(([id, a]) => ({ id, ...a, name: data.users[id]?.name ?? "—", role: data.users[id]?.role ?? null, pay: a.production + a.other,
      projects: new Set(data.pay.filter((x) => x.userId === id && x.projectId != null && keep(x)).map((x) => x.projectId)).size }))
    .filter((p) => p.pay || p.leads || p.appts || p.minutes)
    .sort((a, b) => b.pay - a.pay);

  // From the projects' start (Sean: "the start date of the project… as starting point"): the earliest shown.
  const since = rows.map((r) => r.start).filter((d) => d && d <= today).sort()[0] ?? null;
  const href = (p) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ client: companyId, from: chosen ? from : null, to: chosen ? to : null, ...p })) if (v != null && v !== "") q.set(k, String(v));
    return `/reports/profit${q.size ? `?${q}` : ""}`;
  };
  const pills = [
    ["This year", { from: null, to: null }, !chosen],
    ...(since ? [[`Since start (${formatIso(since, "medium")})`, { from: since, to: today }, chosen && from === since && to === today]] : []),
  ];
  const clientOptions = [...new Map(data.projects.map((p) => [p.clientId, p.client])).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const csv = [["Client", "Project", "Plan", "Start", "Contract", "Received", "Owed", "Leads", "Appointments", "Delivered value", "Setup fee", "List fee",
    "Production pay", "Hourly & bonus pay", "Profit (delivered)", "Profit (received)", "Margin %"].join(","),
    ...clients.flatMap((c) => c.rows.map((r) => [csvCell(c.name), csvCell(r.name), PLAN[r.plan] ?? "", r.start ?? "", r.contract?.total ?? "", r.received, r.owed, r.leads, r.appts,
      r.deliveredValue, r.setup, r.list, r.production, r.other, r.profitDelivered, r.profitReceived, r.margin ?? ""].join(","))),
  ].join("\r\n");

  return (
    <>
      <Topbar title="Contracts & Profit" sub={formatRange(from, to)} />
      <div className="flex-1 space-y-4 p-4 sm:p-6" data-profit-report>
        <Card>
          <div className="flex flex-wrap items-center gap-2 p-3">
            <form action="/reports/profit" className="flex items-center gap-2">
              {companyId ? <input type="hidden" name="client" value={String(companyId)} /> : null}
              <DateRangePicker key={`${from}:${to}`} defaultFrom={from} defaultTo={to} max="today" maxDays={3650} active={chosen} />
            </form>
            {pills.map(([label, p, on]) => (
              <Link key={label} href={href(p)} aria-current={on ? "true" : undefined} data-profit-period={label.split(" (")[0]}
                className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  on ? "border-primary bg-primary/15 text-primary" : "border-[var(--panel-border)] text-muted-foreground hover:border-primary/40 hover:text-primary")}>
                {label}
              </Link>
            ))}
            <div className="ml-auto">
              <ParamSelect name="client" label="Client" placeholder="All clients" value={companyId ? String(companyId) : ""}
                options={clientOptions.map(([id, name]) => ({ value: String(id), label: name }))} />
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" data-profit-tiles>
          <StatTile label="Under contract" value={usd(total.contract)} note="Paid in advance & installments: the whole programs" icon={Receipt} accent="var(--neon-cyan)" />
          <StatTile label="Received" value={usd(total.received + total.subscription)} note={`${usd(total.owed)} still owed`} icon={Wallet} accent="var(--neon-emerald)" />
          <StatTile label="Delivered + fees" value={usd(total.earned)}
            note={`${usd(total.deliveredValue)} work · ${usd(total.setup + total.list)} fees · ${usd(total.subscription)} subscription`} icon={HandCoins} accent="var(--neon-violet)" />
          <StatTile label="Paid to managers" value={usd(total.pay)} note={`${usd(total.production)} production · ${usd(total.other)} hourly & bonus`} icon={Banknote} accent="var(--neon-amber)" />
          <StatTile label="Profit on delivered" value={usd(total.profitDelivered)} note={total.margin == null ? "Nothing delivered yet" : `${total.margin}% margin`} icon={TrendingUp} accent="var(--neon-emerald)" />
          <StatTile label="Profit on received" value={usd(total.profitReceived)} note="Payments in, less pay" icon={PiggyBank} accent="var(--neon-cyan)" />
          <StatTile label="Hours paid" value={hours(people.reduce((n, p) => n + p.minutes, 0))} note={`${people.length} manager${people.length === 1 ? "" : "s"}`} icon={Hourglass} accent="var(--neon-blue)" />
          <StatTile label="Hourly on no project" value={usd(total.unassigned)} note="Paid time with no calls to put it on" icon={Users} accent="var(--neon-rose)" />
        </div>

        <Card data-profit-projects>
          <SectionHeader label={`By client and project · ${rows.length}`} icon={Receipt}
            action={<CsvButton csv={csv} fileName={`contracts-profit_${from}_${to}.csv`} disabled={!rows.length} />} />
          <p className="border-b border-[var(--panel-border)] px-5 py-2 text-xs text-muted-foreground">
            Contract: a paid-in-advance or installment plan&apos;s whole program. Received: payments marked paid in these days. Owed: billed and unpaid by the
            last day, and on a fixed plan the rest of its program. Delivered: leads and appointments (not invalid) at the project&apos;s billing rates.
            Fees count when their payment falls due. Hourly &amp; bonus pay is shared across projects by each manager&apos;s calls on them.
          </p>
          <div className="overflow-x-auto">
            <Table className="text-sm [&_td.text-right]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead className="text-right">Contract</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="text-right">Owed</TableHead>
                  <TableHead className="text-right">Delivered</TableHead>
                  <TableHead className="text-right">Fees</TableHead>
                  <TableHead className="text-right">Production pay</TableHead>
                  <TableHead className="text-right">Hourly &amp; bonus</TableHead>
                  <TableHead className="text-right">Profit (delivered)</TableHead>
                  <TableHead className="text-right">Profit (received)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.map((c) => [
                  <TableRow key={`c${c.id}`} className="bg-muted/40" data-profit-client={c.id}>
                    <TableCell className="font-semibold">{c.name}{c.total.subscription ? <span className="ml-2 text-xs font-normal text-muted-foreground">Signature Select {usd(c.total.subscription)}</span> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.total.contract ? usd(c.total.contract) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(c.total.received + c.total.subscription)}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(c.total.owed)}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(c.total.deliveredValue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(c.total.setup + c.total.list + c.total.subscription)}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(c.total.production)}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(c.total.other)}</TableCell>
                    <TableCell className={cn("text-right font-semibold tabular-nums", tone(c.total.profitDelivered))}>{usd(c.total.profitDelivered)}</TableCell>
                    <TableCell className={cn("text-right font-semibold tabular-nums", tone(c.total.profitReceived))}>{usd(c.total.profitReceived)}</TableCell>
                  </TableRow>,
                  ...c.rows.map((r) => (
                    <TableRow key={r.id} data-profit-project={r.id}>
                      <TableCell className="min-w-64 pl-8">
                        <Link href={`/projects/${r.id}`} className="font-medium hover:text-primary">{r.name}</Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          {r.type ? <ToneBadge tone={r.type === "DBDV" ? "cyan" : "violet"}>{r.type}</ToneBadge> : null}
                          {r.plan ? <span>{PLAN[r.plan]}</span> : <span>No funding plan</span>}
                          {r.start ? <span>· started {formatIso(r.start, "medium")}</span> : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.contract ? (
                          <>
                            {usd(r.contract.total)}
                            <div className="text-xs text-muted-foreground">{[r.contract.leads ? `${usd(r.contract.leads)} leads` : null, r.contract.appts ? `${usd(r.contract.appts)} appts` : null,
                              r.contract.fees ? `${usd(r.contract.fees)} fees` : null].filter(Boolean).join(" · ")}</div>
                          </>
                        ) : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{usd(r.received)}</TableCell>
                      <TableCell className="text-right tabular-nums">{usd(r.owed)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {usd(r.deliveredValue)}
                        <div className="text-xs text-muted-foreground">{r.leads.toLocaleString()} leads · {r.appts.toLocaleString()} appts</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {usd(r.setup + r.list)}
                        {r.setup || r.list ? <div className="text-xs text-muted-foreground">{[r.setup ? `setup ${usd(r.setup)}` : null, r.list ? `list ${usd(r.list)}` : null].filter(Boolean).join(" · ")}</div> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{usd(r.production)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {usd(r.other)}
                        {r.minutes ? <div className="text-xs text-muted-foreground">{hours(r.minutes)} h</div> : null}
                      </TableCell>
                      <TableCell className={cn("text-right tabular-nums", tone(r.profitDelivered))}>
                        {usd(r.profitDelivered)}
                        {r.margin != null ? <div className="text-xs text-muted-foreground">{r.margin}%</div> : null}
                      </TableCell>
                      <TableCell className={cn("text-right tabular-nums", tone(r.profitReceived))}>{usd(r.profitReceived)}</TableCell>
                    </TableRow>
                  )),
                ])}
              </TableBody>
            </Table>
            {rows.length === 0 ? <p className="p-5 text-sm text-muted-foreground">No projects with work or money in these days.</p> : null}
          </div>
        </Card>

        <Card data-profit-people>
          <SectionHeader label={`By manager · ${people.length}`} icon={Users} />
          <p className="border-b border-[var(--panel-border)] px-5 py-2 text-xs text-muted-foreground">
            What each was paid and what they delivered in these days: a manager paid for hours that bring few leads or appointments shows a high cost for each.
          </p>
          <div className="overflow-x-auto">
            <Table className="text-sm [&_td.text-right]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <TableHeader>
                <TableRow>
                  <TableHead>Manager</TableHead>
                  <TableHead className="text-right">Hours paid</TableHead>
                  <TableHead className="text-right">Calls</TableHead>
                  <TableHead className="text-right">Leads</TableHead>
                  <TableHead className="text-right">Appts</TableHead>
                  <TableHead className="text-right">Production pay</TableHead>
                  <TableHead className="text-right">Hourly &amp; bonus</TableHead>
                  <TableHead className="text-right">Total pay</TableHead>
                  <TableHead className="text-right">Cost a lead</TableHead>
                  <TableHead className="text-right">Cost an appt</TableHead>
                  <TableHead className="text-right">Projects</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {people.map((p) => (
                  <TableRow key={p.id} data-profit-person={p.id}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{hours(p.minutes)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.calls.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.leads.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.appts.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(p.production)}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(p.other)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{usd(p.pay)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.leads ? usd(p.pay / p.leads) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.appts ? usd(p.pay / p.appts) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.projects}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {people.length === 0 ? <p className="p-5 text-sm text-muted-foreground">Nobody was paid in these days.</p> : null}
          </div>
        </Card>
      </div>
    </>
  );
}
