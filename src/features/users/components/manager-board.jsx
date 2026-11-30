"use client";

import { useState } from "react";
import Link from "@/components/shared/intent-link";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * The account managers ranked by one figure at a time (Sean, Nov 2026: "too many numbers, make it easy to see, don't
 * miss any feature"). The tabs are the team's totals, one for each figure (appointments set, leads developed, leads
 * called, appointments and leads marked invalid over the days chosen; leads held and clients covered now); the one
 * picked ranks everyone as a bar with its number, best first, a zero faded.
 * `metrics`: [{ key, label, total, color, now?, hint }]; `rows`: [{ id, name, initials, region, active, [metric key]: n }].
 */
export default function ManagerBoard({ metrics, rows, periodLabel }) {
  const [key, setKey] = useState(metrics[0].key);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0];
  const ranked = [...rows].sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name));
  const top = Math.max(1, ...rows.map((r) => r[key]));

  return (
    <Card data-manager-board>
      {/* The tabs: a figure each, with the team's total. */}
      <div role="tablist" aria-label="Rank the team by" className="grid grid-cols-2 border-b border-[var(--panel-border)] sm:grid-cols-4 xl:grid-cols-7">
        {metrics.map((m) => {
          const on = m.key === key;
          return (
            <button key={m.key} type="button" role="tab" aria-selected={on} onClick={() => setKey(m.key)} data-metric-tab={m.key} data-total={m.total}
              className={cn("relative px-4 py-3 text-left transition-colors hover:bg-muted/50", on && "bg-muted/40")}>
              <span className="block text-2xl font-bold leading-tight tabular-nums" style={{ color: m.total ? m.color : undefined }}>
                <span className={cn(!m.total && "text-muted-foreground/50")}>{m.total.toLocaleString()}</span>
              </span>
              <span className={cn("block text-xs font-medium", on ? "text-foreground" : "text-muted-foreground")}>{m.label}</span>
              <span className="block text-[0.65rem] text-muted-foreground/80">{m.now ? "now" : periodLabel}</span>
              {on ? <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full" style={{ background: m.color }} /> : null}
            </button>
          );
        })}
      </div>

      <div className="px-5 pb-4 pt-3" role="tabpanel" data-metric-shown={key}>
        <p className="mb-3 text-xs text-muted-foreground">{metric.hint}</p>
        <ol className="space-y-1">
          {ranked.map((r) => {
            const n = r[key];
            return (
              <li key={r.id} className={cn("grid grid-cols-[minmax(9rem,14rem)_1fr_3.5rem] items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/40", !n && "opacity-60")}
                data-manager-row={r.id} data-clients={r.clients} data-held={r.held} data-developed={r.developed} data-called={r.called}
                data-appts={r.appts} data-invalid-leads={r.invalidLeads} data-invalid-appts={r.invalidAppts}>
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-[0.7rem] font-bold text-muted-foreground">{r.initials}</span>
                  <span className="min-w-0">
                    {r.active ? <Link href={`/?view=${r.id}`} className="block truncate text-sm font-medium hover:text-primary hover:underline" data-manager-link>{r.name}</Link>
                      : <span className="block truncate text-sm font-medium">{r.name}</span>}
                    <span className="block text-[0.7rem] text-muted-foreground">{r.region === "—" ? "No region" : `${r.region} region`}</span>
                  </span>
                </span>
                <span className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(n / top) * 100}%`, background: metric.color }} />
                </span>
                <span className={cn("text-right text-base font-bold tabular-nums", !n && "font-medium text-muted-foreground")} data-manager-value>{n.toLocaleString()}</span>
              </li>
            );
          })}
        </ol>
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No account managers yet.</p> : null}
      </div>
    </Card>
  );
}
