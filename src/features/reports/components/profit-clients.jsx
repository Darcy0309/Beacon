"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableHeader } from "@/components/ui/table";

/**
 * Contracts & Profit's clients, found by typing (Sean, Dec 2026: "a search box to type in a client to easily jump to
 * what we're looking for"): every word typed, in the client's name or one of its projects'.
 *   head     the headings' row
 *   groups   [{ id, search, rows }]: each client's rows, drawn by the page
 */
export default function ProfitClients({ head, groups, className }) {
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? groups.filter((g) => words.every((w) => g.search.toLowerCase().includes(w))) : groups;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--panel-border)] px-5 py-2.5">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client or project" aria-label="Find a client or project" className="pl-8" data-profit-search />
        </div>
        {words.length ? (
          <button type="button" onClick={() => setQ("")} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><X className="size-3.5" /> Clear</button>
        ) : null}
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{shown.length}{words.length ? ` of ${groups.length}` : ""} client{groups.length === 1 ? "" : "s"}</span>
      </div>
      <Table className={className}>
        <TableHeader>{head}</TableHeader>
        <TableBody>{shown.map((g) => g.rows)}</TableBody>
      </Table>
      {shown.length === 0 ? <p className="p-5 text-sm text-muted-foreground">{words.length ? "No client or project matches." : "No projects with work or money in these days."}</p> : null}
    </>
  );
}
