import { Upload, Rows3, CheckCheck, AlertTriangle } from "lucide-react";
import Topbar from "@/components/layout/topbar";
import Link from "@/components/shared/intent-link";
import ToneBadge from "@/components/shared/tone-badge";
import CsvImport from "@/features/imports/components/csv-import";
import { getProjectCampaigns } from "@/features/campaign-types/queries";
import StatTile from "@/components/shared/stat-tile";
import SectionHeader from "@/components/shared/section-header";
import { Card } from "@/components/ui/card";
import { TableCell, TableRow } from "@/components/ui/table";
import FilterTable from "@/components/shared/filter-table";
import { getCheckProjects, listImports, IMPORT_STATUS_OPTIONS } from "@/features/imports/queries";
import { getLookups } from "@/lib/server/lookups";
import { readListParams, pageInfo } from "@/lib/paging";

export const dynamic = "force-dynamic";
// A long list on the full database: its import (a server action on this page) can take minutes (Sean, Dec 2026).
export const maxDuration = 300;

const statusTone = { Complete: "emerald", Processing: "cyan", Failed: "rose" };

export default async function ImportsPage({ searchParams }) {
  const params = readListParams(await searchParams, ["status", "project"]);
  const [{ rows: pageRows, total, stats: recentImports, projects }, lookups, checkProjects, campaigns] = await Promise.all([listImports(params), getLookups(), getCheckProjects(), getProjectCampaigns()]);

  // Tiles total every batch; the table shows one page of them.
  const rows = recentImports.reduce((s, r) => s + r.rows, 0);
  const imported = recentImports.reduce((s, r) => s + r.imported, 0);
  const errors = recentImports.reduce((s, r) => s + r.errors, 0);
  const series = recentImports.map((r) => r.imported).reverse();

  const tiles = [
    { label: "Import Batches", value: String(recentImports.length), note: "files processed",
      icon: Upload, accent: "var(--neon-cyan)", series },
    { label: "Rows Received", value: rows.toLocaleString(), note: "across all files",
      icon: Rows3, accent: "var(--neon-violet)", series: recentImports.map((r) => r.rows).reverse() },
    { label: "Leads Imported", value: imported.toLocaleString(), note: `${rows ? Math.round((imported / rows) * 100) : 0}% of rows`,
      icon: CheckCheck, accent: "var(--neon-emerald)", series },
    { label: "Rows Skipped", value: errors.toLocaleString(), note: "failed validation",
      icon: AlertTriangle, accent: "var(--neon-amber)", series: recentImports.map((r) => r.errors).reverse() },
  ];

  return (
    <>
      <Topbar title="Imports" sub={`${imported.toLocaleString()} leads imported across ${recentImports.length} batches`} />
      <div className="flex-1 space-y-4 p-4 sm:p-6">
        <div className="expand-row grid grid-cols-1 gap-4 sm:grid-cols-2 xl:flex" data-from="xl">
          {tiles.map((t, i) => (
            <StatTile key={t.label} {...t} className="animate-pop-in" style={{ animationDelay: `${i * 60}ms` }} />
          ))}
        </div>

        <CsvImport projects={lookups.projects} checkProjects={checkProjects} campaigns={campaigns} />

        <Card>
          <SectionHeader label="Recent Imports" icon={Upload} />
          <FilterTable
            columns={["File", "Project", "Rows", "Imported", "Skipped", "Status", "When"]}
            filters={[
              { key: "status", label: "Status", options: IMPORT_STATUS_OPTIONS },
              { key: "project", label: "Project", kind: "select", options: projects.map((p) => ({ value: p, label: p })) },
            ]}
            placeholder="Search imports…"
            empty="No imports yet — upload a CSV above."
            query={params.q}
            selected={params.filters}
            paging={pageInfo(total, params.page, params.perPage)}
            rows={pageRows.map((r) => ({
              id: r.id,
              node: (
                <TableRow>
                  {/* Its review: what it left out and why (Sean, Dec 2026). */}
                  <TableCell className="font-medium"><Link href={`/imports/${r.id}`} className="transition-colors hover:text-primary hover:underline" data-import-review-link>{r.file}</Link></TableCell>
                  <TableCell className="text-muted-foreground">
                    {r.projectId ? <Link href={`/projects/${r.projectId}`} className="transition-colors hover:text-primary hover:underline" data-import-project>{r.project}</Link> : r.project}
                  </TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">{r.rows.toLocaleString()}</TableCell>
                  <TableCell className="font-semibold tabular-nums text-primary">{r.imported.toLocaleString()}</TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">{r.errors}</TableCell>
                  <TableCell><ToneBadge tone={statusTone[r.status] ?? "slate"}>{r.status}</ToneBadge></TableCell>
                  <TableCell className="text-muted-foreground">{r.date}</TableCell>
                </TableRow>
              ),
            }))}
          />
        </Card>
      </div>
    </>
  );
}
