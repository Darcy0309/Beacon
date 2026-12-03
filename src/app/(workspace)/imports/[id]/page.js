import { notFound } from "next/navigation";
import { ArrowLeft, Building2, ClipboardList, UserX, ListX, CalendarX, AlertTriangle } from "lucide-react";
import Topbar from "@/components/layout/topbar";
import Link from "@/components/shared/intent-link";
import SectionHeader from "@/components/shared/section-header";
import ToneBadge from "@/components/shared/tone-badge";
import CsvButton from "@/components/shared/csv-button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getImportReview } from "@/features/imports/queries";
import { getCurrentUser } from "@/lib/server/session";
import { carriersCsv, countedCsv, leftOffCsv, leftOffReasons, noDateCsv, readReport } from "@/lib/import-review";

export const dynamic = "force-dynamic";

// Rows shown on the page in each list; the export has them all.
const SHOWN = 300;

const fileStem = (name) => String(name ?? "import").replace(/\.csv$/i, "").replace(/[^\w.-]+/g, "_").slice(0, 60) || "import";

/** A list of counted texts (carriers, results, managers): the text and how many rows had it. */
function Counted({ heading, rows }) {
  return (
    <div style={{ "--table-max": "24rem" }}><Table>
      <TableHeader><TableRow><TableHead>{heading}</TableHead><TableHead className="text-right">Rows</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.slice(0, SHOWN).map((r) => (
          <TableRow key={r.text}><TableCell>{r.text}</TableCell><TableCell className="text-right tabular-nums">{Number(r.n).toLocaleString()}</TableCell></TableRow>
        ))}
      </TableBody>
    </Table></div>
  );
}

const More = ({ total }) => (total > SHOWN ? <p className="px-5 py-3 text-xs text-muted-foreground">The first {SHOWN.toLocaleString()} of {total.toLocaleString()}: Export CSV has them all.</p> : null);

/**
 * An import's review (Sean, Dec 2026: "an import review/report that might help during this migration period… the #
 * of carriers that weren't recognized… if it could kick it out as an export, I could just load it into the insurance
 * carrier section. Same with the names left off, missed, etc… kind of a quick import audit"): what the import said as
 * it finished, kept to come back to, each list exported. Administrators only.
 */
export default async function ImportReviewPage({ params, searchParams }) {
  const me = await getCurrentUser();
  if (me?.role !== "admin") notFound();
  const { id } = await params;
  if (!/^[1-9]\d{0,17}$/.test(id)) notFound();
  const review = await getImportReview(id);
  if (!review) notFound();
  const sp = await searchParams;

  const report = readReport(review.report);
  const stem = fileStem(review.file);
  const reasons = report ? leftOffReasons(report.leftOff) : [];
  const why = reasons.some((r) => r.why === sp?.why) ? sp.why : null;
  const names = report ? (why ? report.leftOff.filter((r) => r.why === why) : report.leftOff) : [];
  const { counts } = review;
  const carrierUses = report ? report.carriers.reduce((s, c) => s + Number(c.n || 0), 0) : 0;

  const summary = [
    ["Rows in the file", counts.rows],
    ["Imported", counts.imported],
    ["Duplicates left off", counts.duplicates],
    ["Already on the project", counts.existing],
    ["Taken off before", counts.removed],
    ["On other clients' lists", counts.others],
    ["Skipped", counts.skipped],
  ];

  return (
    <>
      <Topbar title="Import Review" sub={`${review.file} · ${review.project}`} />
      <div className="flex-1 space-y-4 p-4 sm:p-6" data-import-review>
        <Link href="/imports" className="back-link inline-flex items-center gap-1.5 text-[0.66rem] font-bold uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-primary">
          <ArrowLeft className="size-3.5" /> Imports
        </Link>

        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{review.file}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {review.projectId ? <Link href={`/projects/${review.projectId}`} className="hover:text-primary hover:underline">{review.project}</Link> : review.project}
                {` · ${review.when}`}{review.by ? ` · by ${review.by}` : ""}
              </p>
            </div>
            <ToneBadge tone={review.status === "Complete" ? "emerald" : review.status === "Failed" ? "rose" : "slate"}>{review.status}</ToneBadge>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7" data-review-counts>
            {summary.map(([label, n]) => (
              <div key={label} className="rounded-lg border border-[var(--panel-border)] px-3 py-2">
                <dt className="eyebrow">{label}</dt>
                <dd className="text-xl font-bold tabular-nums">{Number(n).toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </Card>

        {!report ? (
          <Card className="p-5 text-sm text-muted-foreground" data-review-none>
            No review was kept for this import: it was made before imports kept one. Imports from now on keep theirs here.
          </Card>
        ) : (
          <>
            {report.notSaved.length ? (
              <Card data-review-not-saved>
                <SectionHeader label="Rows not saved" icon={AlertTriangle}
                  action={<CsvButton csv={countedCsv("Why not saved", report.notSaved)} fileName={`${stem}_not-saved.csv`} />} />
                <p className="px-5 pb-2 text-sm text-muted-foreground">Import the same file again to bring these in: the names already in are left off.</p>
                <Counted heading="Why not saved" rows={report.notSaved} />
              </Card>
            ) : null}

            <Card data-review-carriers>
              <SectionHeader label="Carriers Not Recognized" icon={Building2}
                action={<CsvButton csv={carriersCsv(report.carriers)} fileName={`${stem}_carriers.csv`} label="Export carriers" disabled={!report.carriers.length} data-export-carriers />} />
              {report.carriers.length ? (
                <>
                  <p className="px-5 pb-2 text-sm text-muted-foreground">
                    {report.carriers.length.toLocaleString()} names, {carrierUses.toLocaleString()} entries left blank. Not on the{" "}
                    <Link href="/insurance-companies" className="text-primary hover:underline">Insurance Companies</Link> list: the export loads straight into its
                    Import carriers (CSV), after you take out what isn&apos;t a carrier. Lists imported after that match them.
                  </p>
                  <Counted heading="Carrier as written" rows={report.carriers} />
                  <More total={report.carriers.length} />
                </>
              ) : <p className="px-5 pb-5 text-sm text-muted-foreground">Every carrier on the list was recognized.</p>}
            </Card>

            <Card data-review-left-off>
              <SectionHeader label="Names Left Off" icon={ListX}
                action={<CsvButton csv={leftOffCsv(names)} fileName={`${stem}_left-off${why ? `_${why.replace(/\W+/g, "-").toLowerCase()}` : ""}.csv`} disabled={!names.length} data-export-left-off />} />
              {report.leftOff.length ? (
                <>
                  <nav aria-label="Why left off" className="flex flex-wrap gap-1.5 px-5 pb-3">
                    {[{ why: null, n: report.leftOff.length }, ...reasons].map((r) => (
                      <Link key={r.why ?? "all"} href={r.why ? `/imports/${review.id}?why=${encodeURIComponent(r.why)}` : `/imports/${review.id}`} data-left-off-reason={r.why ?? "all"}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${r.why === why ? "border-primary bg-primary/10 text-primary" : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"}`}>
                        {r.why ?? "All"} · {r.n.toLocaleString()}
                      </Link>
                    ))}
                  </nav>
                  <div style={{ "--table-max": "32rem" }}><Table>
                    <TableHeader><TableRow>{["Company", "Phone", "Place", "Why", "Where / detail"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>
                      {names.slice(0, SHOWN).map((r, i) => (
                        <TableRow key={i} data-left-off-row>
                          <TableCell className="font-medium">{r.company ?? "—"}</TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{r.phone ?? "—"}</TableCell>
                          <TableCell className="text-muted-foreground">{[r.city, r.state].filter(Boolean).join(", ") || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">{r.why}</TableCell>
                          <TableCell className="text-muted-foreground">{r.where ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table></div>
                  <More total={names.length} />
                </>
              ) : <p className="px-5 pb-5 text-sm text-muted-foreground">Nothing was left off.</p>}
              {report.blank ? <p className="px-5 pb-4 text-xs text-muted-foreground" data-review-blank>{report.blank.toLocaleString()} row{report.blank === 1 ? "" : "s"} with no company name skipped.</p> : null}
            </Card>

            {report.results.length ? (
              <Card data-review-results>
                <SectionHeader label="Call Results Not Recognized" icon={ClipboardList}
                  action={<CsvButton csv={countedCsv("Call result", report.results)} fileName={`${stem}_results.csv`} />} />
                <p className="px-5 pb-2 text-sm text-muted-foreground">These names came in on the project&apos;s first result.</p>
                <Counted heading="Call result as written" rows={report.results} />
              </Card>
            ) : null}

            {report.people.length ? (
              <Card data-review-people>
                <SectionHeader label="Managers Not Found" icon={UserX}
                  action={<CsvButton csv={countedCsv("Manager", report.people)} fileName={`${stem}_managers.csv`} />} />
                <p className="px-5 pb-2 text-sm text-muted-foreground">Their leads and appointments aren&apos;t counted to anyone in the reports.</p>
                <Counted heading="Manager as written" rows={report.people} />
              </Card>
            ) : null}

            {report.noDate.length ? (
              <Card data-review-no-date>
                <SectionHeader label="Appointments With No Date" icon={CalendarX}
                  action={<CsvButton csv={noDateCsv(report.noDate)} fileName={`${stem}_no-appt-date.csv`} />} />
                <p className="px-5 pb-2 text-sm text-muted-foreground">An appointment result with no appointment date: these came in as Lead-No Contact.</p>
                <div style={{ "--table-max": "24rem" }}><Table>
                  <TableHeader><TableRow>{["Company", "Phone", "Result in the file"].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                  <TableBody>
                    {report.noDate.slice(0, SHOWN).map((r, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{r.company ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{r.phone ?? "—"}</TableCell>
                        <TableCell>{r.said ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table></div>
                <More total={report.noDate.length} />
              </Card>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
