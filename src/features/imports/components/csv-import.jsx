"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Copy, Download, Layers, Loader2, UploadCloud, Users, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/field";
import ToneBadge from "@/components/shared/tone-badge";
import { importChecks, importLeadsCsv } from "@/features/imports/actions";
import { cn } from "@/lib/utils";
import { reach } from "@/lib/reach";
import { MAX_IMPORT_MB, MAX_SOURCE_MB, TEMPLATE_HEADERS, csvText, keepColumns, parseCsv, rowsToImport } from "@/lib/csv";
import { findDuplicates, othersLoad, removalMatcher, reasonLabel, stageOf } from "@/lib/dedupe";
import { campaignCsv, campaignHeadings } from "@/lib/campaign-csv";

// The template: every column the import reads, as a CSV of headings only; a campaign type's, laid out as it is (Nov 2026).
const templateHref = (headings) => `data:text/csv;charset=utf-8,${encodeURIComponent(`${headings.map((h) => (/[",]/.test(h) ? `"${h.replace(/"/g, '""')}"` : h)).join(",")}\r\n`)}`;
const TEMPLATE_HREF = templateHref(TEMPLATE_HEADERS);

const EMPTY = { ok: false, data: null, error: null, fieldErrors: null, values: null };
const MAX_BYTES = MAX_SOURCE_MB * 1024 * 1024;
const MAX_UPLOAD = MAX_IMPORT_MB * 1024 * 1024;
const WHY = { ein: "same FEIN", phone: "same phone", name: "same name", contact: "same contact" };

/**
 * The import, made to always answer. An upload the server never returns a
 * result for (refused by the host, or cut off by a timeout on a long list)
 * throws instead, and a throw goes to the error screen, which reloads the
 * page: the form empties and nothing is said, as happened with the
 * Capital-Maricopa list.
 */
async function runImport(prevState, formData) {
  try {
    return await importLeadsCsv(prevState, formData);
  } catch (e) {
    console.error("[import]", e);
    return {
      ...EMPTY,
      error: "The import did not finish: the server stopped answering. Some names may already be on the project, so check its leads before importing this file again.",
      values: { project_id: formData.get("project_id"), list_source: formData.get("list_source") },
    };
  }
}

/**
 * A chosen file checked against itself and the project's client (Oct 2026):
 * its rows, the groups of records of one business (the one to keep marked),
 * and the names the client has taken off before.
 */
async function checkFile(file, projectId, checkIds = [], aliases = {}) {
  const csvRows = parseCsv(await file.text());
  const { rows } = rowsToImport(csvRows, aliases);
  const checks = projectId ? await reach(() => importChecks(projectId, checkIds)) : { ok: true, data: { removals: [], existing: [], others: [] } };
  if (!checks.ok) throw new Error(checks.error);
  const removed = removalMatcher(checks.data.removals);
  // Already on the project, its appointment project or their other lead projects: the record there is kept.
  const there = removalMatcher(checks.data.existing);
  // On the other clients' projects chosen (an Agency Group's, in a territory).
  const elsewhere = removalMatcher(checks.data.others);
  const removedRows = [];
  const existingRows = [];
  const otherRows = [];
  const open = [];
  rows.forEach((r, i) => {
    const entry = removed(r.lead);
    const have = entry ? null : there(r.lead);
    const other = entry || have ? null : elsewhere(r.lead);
    if (entry) removedRows.push({ i, entry });
    else if (have) existingRows.push({ i, entry: have });
    else if (other) otherRows.push({ i, entry: other });
    else open.push(i);
  });
  // Duplicates among the rest: a name left out above is not the one a group keeps.
  const groups = findDuplicates(open.map((i) => rows[i])).map((g) => ({
    rows: g.rows.map((k) => open[k]),
    keep: open[g.keep],
    kept: g.kept.map((k) => open[k]),
    why: g.why,
  }));
  return { csvRows, rows, groups, removedRows, existingRows, otherRows, client: checks.data.client ?? null };
}

/** The rows of a group not kept: left off the list. */
const droppedOf = (plan, keep) => plan.groups.flatMap((g) => g.rows.filter((i) => !keep.has(i)));

/**
 * Import a lead list into a project. The names land on that project's call
 * lists, shared evenly across its account managers; each row's call-result
 * columns (old or new names) decide where in the lifecycle it starts.
 *
 * Before it goes (Oct 2026): records of one business are found and one kept
 * (the FEIN, the most contacts, the most filled in), the rest left off and
 * remembered as Deletions for the client; names the client took off before
 * are left out. Import goes ahead on that, or Review duplicates shows each
 * group to choose what to keep.
 */
export default function CsvImport({ projects = [], checkProjects = [], campaigns = {} }) {
  const [state, formAction, pending] = useActionState(runImport, EMPTY);
  const [fileName, setFileName] = useState("");
  const [projectId, setProjectId] = useState(state?.values?.project_id ?? "");
  const [dragging, setDragging] = useState(false);
  const [plan, setPlan] = useState(null);
  const [checkError, setCheckError] = useState(null);
  const [keep, setKeep] = useState(() => new Set());
  const [reviewing, setReviewing] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [showExisting, setShowExisting] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  // The duplicates left off saved as Deletions for the client, only when asked (Sean, Nov 2026: not on its own).
  const [saveDeletions, setSaveDeletions] = useState(false);
  // Names found on the other projects checked: left out, or (Sean, Dec 2026) their appointments, or leads too, or
  // every one, go in anyway; those left out saved as Deletions for this client when asked.
  const [othersMode, setOthersMode] = useState("none");
  const [saveOtherDeletions, setSaveOtherDeletions] = useState(false);
  const othersIn = othersMode === "all";
  // Other clients' projects to check the list against (Oct 2026): chosen by Agency Group and territory, then ticked.
  const [checkIds, setCheckIds] = useState(() => new Set());
  const checking = useRef(null);
  const inputRef = useRef(null);
  const formRef = useRef(null);
  const router = useRouter();

  // The file checked again whenever it or the project changes; a submit waits for it.
  const recheck = (file, project, ids = checkIds) => {
    setPlan(null);
    setCheckError(null);
    setReviewing(false);
    if (!file) {
      checking.current = null;
      return;
    }
    const run = checkFile(file, project, [...ids], campaignCsv(campaigns[project] ?? null).aliases).then(
      (p) => {
        if (checking.current !== run) return null;
        setPlan(p);
        setKeep(new Set(p.rows.map((_, i) => i).filter((i) => !p.groups.some((g) => g.rows.includes(i) && !g.kept.includes(i)))));
        return p;
      },
      (e) => {
        if (checking.current === run) setCheckError(e.message || "The file couldn't be checked.");
        return null;
      },
    );
    checking.current = run;
  };

  useEffect(() => {
    if (state?.ok) {
      const { imported, errors, total, assigned, toDbDev = 0, dbDevProject = null, unknown = [], people = [], carriers = [], carriersBlank = 0, noDateAppts = 0, duplicates = 0, removed = 0, existing = 0, others = 0, places = {}, notSaved = [], batchId = null, reviewed = false } = state.data ?? {};
      const left = [duplicates ? `${duplicates} duplicate${duplicates === 1 ? "" : "s"} left off` : "", removed ? `${removed} taken off before` : "",
        existing ? `${existing} already on the project` : "", others ? `${others} on other clients' lists` : ""].filter(Boolean).join(" · ");
      // What the list left out of a place and the rest said for certain (a ZIP's county, a city's ZIP…; Oct 2026).
      const filled = [["county", "county", "counties"], ["city", "city", "cities"], ["zip", "ZIP code", "ZIP codes"], ["state", "state", "states"]]
        .filter(([k]) => places[k] > 0).map(([k, one, many]) => `${places[k].toLocaleString()} ${places[k] === 1 ? one : many}`);
      // Its review kept (Sean, Dec 2026: "a quick import audit"): everything below, to open and export later.
      const review = reviewed && batchId ? { action: { label: "Open the review", onClick: () => router.push(`/imports/${batchId}`) }, duration: 20000 } : {};
      toast.success(`Imported ${imported} of ${total} rows${errors ? ` · ${errors} skipped` : ""}${left ? ` · ${left}` : ""}${assigned ? ` · shared across ${assigned} account managers` : ""}`,
        { ...(filled.length ? { description: `Filled in from the ZIP or city given: ${filled.join(", ")}`, duration: 12000 } : {}), ...review });
      // Rows the database would not take (Sean, Dec 2026: "said it skipped 500 records"), and why: the same file
      // imported again brings them in, the names already in left off as already on the project.
      if (notSaved.length) {
        const n = notSaved.reduce((sum, u) => sum + u.n, 0);
        toast.error(`${n.toLocaleString()} row${n === 1 ? "" : "s"} couldn't be saved. Import the same file again to bring ${n === 1 ? "it" : "them"} in: the names already in are left off.`, {
          description: notSaved.map((u) => `${u.text} (${u.n})`).join(" · "),
          duration: Infinity,
        });
      }
      // Old call results not recognised: those names start at the project's first result.
      if (unknown.length) {
        const n = unknown.reduce((sum, u) => sum + u.n, 0);
        toast.warning(`${n} row${n === 1 ? "" : "s"} had a call result the system doesn't recognise, so ${n === 1 ? "it starts as a new name" : "they start as new names"}`, {
          description: unknown.slice(0, 6).map((u) => `“${u.text}” (${u.n})`).join(", ") + (unknown.length > 6 ? ", …" : ""),
          duration: 20000,
        });
      }
      // Names the old system had only on DB Dev, loaded with an appointment list (Nov 2026): on its DB Dev project.
      if (toDbDev) {
        toast.info(`${toDbDev.toLocaleString()} row${toDbDev === 1 ? " was a DB Dev name" : "s were DB Dev names"} (a DB Dev result, not a lead), so ${toDbDev === 1 ? "it went" : "they went"} on ${dbDevProject ?? "the DB Dev project"}`, { duration: 15000 });
      }
      // Appointment results with no appointment date (Sean, Nov 2026): brought in as Lead-No Contact.
      if (noDateAppts) {
        toast.info(`${noDateAppts} row${noDateAppts === 1 ? "" : "s"} had an appointment call result but no appointment date, so ${noDateAppts === 1 ? "it comes" : "they come"} in as Lead-No Contact`, { duration: 15000 });
      }
      // Managers the old system names who aren't ours (Sean, Nov 2026): their leads and appointments count to no one.
      if (people.length) {
        const n = people.reduce((sum, u) => sum + u.n, 0);
        toast.warning(`${n} row${n === 1 ? "" : "s"} named a manager the system doesn't have, so the reports don't count ${n === 1 ? "it" : "them"} to anyone`, {
          description: people.slice(0, 6).map((u) => `“${u.text}” (${u.n})`).join(", ") + (people.length > 6 ? ", …" : ""),
          duration: 20000,
        });
      }
      // Carriers not on the Insurance Companies list (Sean, Nov 2026): left blank.
      if (carriersBlank) {
        toast.warning(`${carriersBlank} carrier entr${carriersBlank === 1 ? "y wasn't a match" : "ies weren't a match"} for a carrier on the Insurance Companies list, so ${carriersBlank === 1 ? "it was" : "they were"} left blank`, {
          description: carriers.slice(0, 8).map((u) => `“${u.text}” (${u.n})`).join(", ") + (carriers.length > 8 ? ", …" : ""),
          duration: 20000,
        });
      }
      formRef.current?.reset();
      setFileName("");
      setProjectId(formRef.current?.elements?.project_id?.value ?? "");
      recheck(null);
      router.refresh();
    } else if (state?.error && !state?.fieldErrors?.project_id) {
      // Import failures are about the file as a whole, so a toast is the right place.
      toast.error(state.error);
    }
  }, [state, router]);

  function accept(file) {
    if (!file) return false;
    if (!/\.csv$/i.test(file.name)) {
      toast.error("Only .csv files can be imported.");
      return false;
    }
    if (file.size > MAX_BYTES) {
      toast.error(`That file is larger than ${MAX_SOURCE_MB} MB.`);
      return false;
    }
    return true;
  }

  function choose(file) {
    setFileName(file?.name ?? "");
    recheck(file ?? null, projectId);
  }

  // Submitted by hand rather than through action={…}: React empties a form
  // after its action, which on a failed import dropped the chosen file while
  // the box still named it. A successful import resets the form above.
  // What goes is the file as checked: the rows kept and the columns read.
  async function onSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (!form.get("project_id")) {
      toast.error("Choose the project these names go into.");
      return;
    }
    if (!file || typeof file === "string" || !file.size) {
      toast.error("Choose a CSV file to import.");
      return;
    }
    const p = plan ?? (await checking.current);
    if (!p) {
      toast.error(checkError ?? "The file couldn't be checked. Choose it again.");
      return;
    }
    const dropped = droppedOf(p, keep);
    const text = csvText(keepColumns(p.csvRows, new Set(dropped.map((i) => p.rows[i].row)), campaignCsv(campaigns[projectId] ?? null).aliases));
    const upload = new File([text], file.name, { type: "text/csv" });
    if (upload.size > MAX_UPLOAD) {
      toast.error(`The columns this list imports come to more than ${MAX_IMPORT_MB} MB: split it into smaller lists.`);
      return;
    }
    form.set("file", upload);
    form.set("duplicates", String(dropped.length));
    // In anyway: the server need not look for them on the other projects again.
    form.set("check_projects", othersIn ? "" : [...checkIds].join(","));
    form.set("save_deletions", saveDeletions ? "1" : "");
    form.set("others_keep", othersMode);
    form.set("save_other_deletions", saveOtherDeletions && othersMode !== "all" ? "1" : "");
    form.set("dropped", JSON.stringify(dropped.map((i) => {
      const l = p.rows[i].lead;
      return { company_name: l.company_name, contact_name: l.contact_name, phone: l.phone, ein: l.ein, address: l.address, city: l.city, state: l.state, zip: l.zip };
    })));
    startTransition(() => formAction(form));
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!accept(file)) return;
    // Hand the dropped file to the real input so it submits with the form.
    const dt = new DataTransfer();
    dt.items.add(file);
    if (inputRef.current) {
      inputRef.current.files = dt.files;
      choose(file);
    }
  }

  const toggle = (group, i) => setKeep((s) => {
    const n = new Set(s);
    if (n.has(i)) {
      // A group keeps at least one: leaving them all off is never what is meant.
      if (group.rows.filter((k) => n.has(k)).length > 1) n.delete(i);
    } else n.add(i);
    return n;
  });
  // Every duplicate kept, or one of each group again (Sean, Nov 2026: not 71 groups one by one).
  const keepEvery = (on) => setKeep(() => new Set(plan.rows.map((_, i) => i).filter((i) => on || !plan.groups.some((g) => g.rows.includes(i) && !g.kept.includes(i)))));
  const keepAll = (group, on) => setKeep((s) => {
    const n = new Set(s);
    for (const i of group.rows) {
      if (on || group.kept.includes(i)) n.add(i);
      else n.delete(i);
    }
    return n;
  });

  const dropped = plan ? droppedOf(plan, keep) : [];
  // Of the names on the other projects, those going in anyway.
  const othersLoaded = plan ? plan.otherRows.filter(({ i }) => othersLoad(plan.rows[i], othersMode)).length : 0;
  const othersCount = (mode) => (plan ? plan.otherRows.filter(({ i }) => othersLoad(plan.rows[i], mode)).length : 0);
  const toImport = plan ? plan.rows.length - dropped.length - plan.removedRows.length - plan.existingRows.length - (plan.otherRows.length - othersLoaded) : 0;
  const changeChecks = (ids) => {
    setCheckIds(ids);
    recheck(inputRef.current?.files?.[0] ?? null, projectId, ids);
  };
  // The project's own family (itself, its appointment project, the DB Dev projects feeding it) is checked already.
  const chosen = checkProjects.find((p) => String(p.id) === String(projectId));
  const family = new Set(chosen ? [chosen.id, chosen.apptProjectId, ...checkProjects.filter((p) => p.apptProjectId === chosen.id).map((p) => p.id)].filter(Boolean) : []);

  return (
    <Card>
      <CardContent className="p-5">
        {/* How a file is read: by its headings, in any order and in common spellings; the template has them all. */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--panel-border)] bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-import-help>
          <span>
            Columns are read by their headings, in any order (“Company”, “Company Name” and “COMPANY” all work), and a SalesGenie export as it comes.
            Only Company is required; columns not used are left blank.
          </span>
          {/* The chosen project's client's campaign type (Nov 2026): its template, laid out as its lead sheet is. */}
          {campaigns[projectId] ? (
            <a href={templateHref(campaignHeadings(campaigns[projectId]))} download={`lighthouse-import-template-${campaigns[projectId].name.replace(/[^\w-]+/g, "-")}.csv`}
              data-import-template={campaigns[projectId].name} className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline">
              <Download className="size-3.5" /> Download {campaigns[projectId].name} template
            </a>
          ) : (
            <a href={TEMPLATE_HREF} download="lighthouse-import-template.csv" data-import-template
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline">
              <Download className="size-3.5" /> Download template
            </a>
          )}
        </div>
        <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Project" required error={state?.fieldErrors?.project_id}>
              <Select name="project_id" required defaultValue={state?.values?.project_id ?? ""} aria-invalid={state?.fieldErrors?.project_id ? true : undefined}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  recheck(inputRef.current?.files?.[0] ?? null, e.target.value);
                }}>
                <option value="" disabled>Choose the project these names go into…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.type ? ` (${p.type === "DBDV" ? "DBDev" : "Appt"})` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="List source" hint="Where the list came from, e.g. SalesGenie Oct">
              <Input name="list_source" maxLength={80} defaultValue={state?.values?.list_source ?? ""} />
            </Field>
          </div>
          <OtherClients projects={checkProjects} family={family} picked={checkIds} onChange={changeChecks} />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed py-10 text-center transition-colors",
              dragging ? "border-primary bg-primary/5" : "border-border"
            )}
          >
            <UploadCloud className="size-8 text-muted-foreground" />
            <div>
              <div className="font-medium">
                {fileName || "Drag & drop a CSV file"}
              </div>
              <div className="text-sm text-muted-foreground">
                {state?.fieldErrors?.file
                  ? <span className="text-destructive">{state.fieldErrors.file}</span>
                  : fileName
                    ? "Ready to import · columns like Company, Contact, Phone, City, State"
                    : `or browse to upload · .csv up to ${MAX_SOURCE_MB} MB`}
              </div>
            </div>
            <input
              ref={inputRef}
              type="file"
              name="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && !accept(f)) { e.target.value = ""; choose(null); return; }
                choose(f ?? null);
              }}
            />
            {fileName ? (
              <Button size="sm" type="submit" disabled={pending}>
                {pending ? "Importing…" : "Import leads"}
              </Button>
            ) : (
              <Button size="sm" variant="outline" type="button" onClick={() => inputRef.current?.click()}>
                Browse files
              </Button>
            )}
          </div>
          {/* GeoNames' ZIP data is CC BY 4.0: credited where it is used. */}
          <p className="text-xs text-muted-foreground" data-import-places>
            A missing city, state, county or ZIP code is filled in from the ZIP or city the row does give, where that is certain
            (ZIP data from <a href="https://www.geonames.org" target="_blank" rel="noreferrer" className="underline hover:text-primary">GeoNames</a>, CC BY 4.0).
          </p>

          {fileName ? (
            <div className="space-y-2 text-sm" data-import-check>
              {checkError ? <p className="text-destructive">{checkError}</p> : null}
              {!plan && !checkError ? (
                <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking the list for duplicates…</p>
              ) : null}
              {plan ? (
                <>
                  <p data-import-summary>
                    <span className="font-semibold tabular-nums">{toImport.toLocaleString()}</span> of {plan.rows.length.toLocaleString()} rows will be imported
                    {projectId ? null : <span className="text-muted-foreground"> · choose the project to check against the client&apos;s removed names</span>}
                  </p>
                  {plan.groups.length ? (
                    <div className="rounded-lg border border-[var(--panel-border)]">
                      <button type="button" onClick={() => setReviewing((v) => !v)} data-review-duplicates
                        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/40">
                        {reviewing ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        <Copy className="size-4 text-amber-500" />
                        <span>
                          <span className="font-semibold tabular-nums" data-duplicate-count>{dropped.length.toLocaleString()}</span> duplicate{dropped.length === 1 ? "" : "s"} in {plan.groups.length.toLocaleString()} group{plan.groups.length === 1 ? "" : "s"} left off
                          <span className="text-muted-foreground"> · kept: an appointment (every one), else a lead, then the record with the FEIN, the most contacts, the most filled in.</span>
                        </span>
                        <span className="ml-auto shrink-0 font-semibold text-primary">{reviewing ? "Hide" : "Review duplicates"}</span>
                      </button>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--panel-border)] px-3 py-2 text-xs">
                        <button type="button" onClick={() => keepEvery(true)} disabled={!dropped.length} className="font-semibold text-primary hover:underline disabled:opacity-40" data-keep-every>
                          Keep every one
                        </button>
                        <button type="button" onClick={() => keepEvery(false)} className="font-semibold text-primary hover:underline" data-keep-one-each>
                          Keep one of each
                        </button>
                        <label className="ml-auto flex cursor-pointer items-center gap-2">
                          <input type="checkbox" checked={saveDeletions} onChange={(e) => setSaveDeletions(e.target.checked)} className="size-4 accent-[var(--primary)]" data-save-deletions />
                          Save the ones left off as Deletions for this client
                        </label>
                      </div>
                      {reviewing ? (
                        <div className="max-h-[32rem] space-y-3 overflow-y-auto border-t border-[var(--panel-border)] p-3">
                          {plan.groups.map((g, gi) => {
                            const all = g.rows.every((i) => keep.has(i));
                            return (
                              <div key={gi} className="rounded-md border border-[var(--panel-border)]" data-duplicate-group>
                                <div className="flex items-center gap-2 border-b border-[var(--panel-border)] bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
                                  <span>{g.why.map((w) => WHY[w]).join(" · ")}</span>
                                  <button type="button" onClick={() => keepAll(g, !all)} className="ml-auto font-semibold text-primary hover:underline" data-keep-all>
                                    {all ? "Keep just one" : "Keep all (separate locations)"}
                                  </button>
                                </div>
                                {g.rows.map((i) => {
                                  const { lead, contacts } = plan.rows[i];
                                  const kept = keep.has(i);
                                  // Which is already a lead or an appointment (Sean, Nov 2026), and its call result.
                                  const stage = stageOf(plan.rows[i]);
                                  return (
                                    <label key={i} className={cn("flex cursor-pointer items-start gap-3 px-3 py-2 text-xs", kept ? "" : "opacity-60")}>
                                      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={kept} onChange={() => toggle(g, i)} data-keep-row={i} />
                                      <span className="min-w-0 flex-1">
                                        <span className="font-medium text-foreground">{lead.company_name}</span>
                                        {lead.contact_name ? <span className="text-muted-foreground"> · {[lead.contact_name, lead.contact2_name].filter(Boolean).join(", ")}</span> : null}
                                        <span className="block text-muted-foreground">
                                          {[lead.address, lead.city, lead.state, lead.zip].filter(Boolean).join(", ") || "No address"}{lead.phone ? ` · ${lead.phone}` : ""}
                                        </span>
                                      </span>
                                      <span className="flex shrink-0 flex-wrap justify-end gap-1">
                                        <span title={stage.result || undefined} data-stage={stage.label}>
                                          <ToneBadge tone={stage.rank === 2 ? "violet" : stage.rank === 1 ? "amber" : "slate"}>
                                            {stage.label}{stage.result ? `: ${stage.result}` : ""}
                                          </ToneBadge>
                                        </span>
                                        {lead.ein ? <ToneBadge tone="emerald">FEIN</ToneBadge> : null}
                                        <ToneBadge tone="slate">{contacts} contact{contacts === 1 ? "" : "s"}</ToneBadge>
                                        <ToneBadge tone={kept ? "cyan" : "rose"}>{kept ? "Keep" : "Deletion"}</ToneBadge>
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-muted-foreground" data-no-duplicates>No duplicates found.</p>
                  )}
                  {plan.removedRows.length ? (
                    <div className="rounded-lg border border-[var(--panel-border)]">
                      <button type="button" onClick={() => setShowRemoved((v) => !v)} data-show-removed
                        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/40">
                        {showRemoved ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        <UserX className="size-4 text-rose-500" />
                        <span>
                          <span className="font-semibold tabular-nums" data-removed-count>{plan.removedRows.length.toLocaleString()}</span> name{plan.removedRows.length === 1 ? "" : "s"} {plan.client ?? "the client"} took off before, left out
                        </span>
                        <span className="ml-auto shrink-0 font-semibold text-primary">{showRemoved ? "Hide" : "Show"}</span>
                      </button>
                      {showRemoved ? (
                        <ul className="max-h-72 divide-y divide-[var(--panel-border)] overflow-y-auto border-t border-[var(--panel-border)] text-xs">
                          {plan.removedRows.map(({ i, entry }) => (
                            <li key={i} className="flex items-center gap-3 px-3 py-1.5">
                              <span className="min-w-0 flex-1 truncate">
                                <span className="font-medium">{plan.rows[i].lead.company_name}</span>
                                <span className="text-muted-foreground"> · {[plan.rows[i].lead.city, plan.rows[i].lead.phone].filter(Boolean).join(" · ")}</span>
                              </span>
                              <ToneBadge tone="rose">{reasonLabel(entry.reason)}</ToneBadge>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                  {plan.existingRows.length ? (
                    <div className="rounded-lg border border-[var(--panel-border)]">
                      <button type="button" onClick={() => setShowExisting((v) => !v)} data-show-existing
                        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/40">
                        {showExisting ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        <Layers className="size-4 text-sky-500" />
                        <span>
                          <span className="font-semibold tabular-nums" data-existing-count>{plan.existingRows.length.toLocaleString()}</span> already on this project or its appointment project, left out
                          <span className="text-muted-foreground"> · the record there, with its call history, is kept</span>
                        </span>
                        <span className="ml-auto shrink-0 font-semibold text-primary">{showExisting ? "Hide" : "Show"}</span>
                      </button>
                      {showExisting ? (
                        <ul className="max-h-72 divide-y divide-[var(--panel-border)] overflow-y-auto border-t border-[var(--panel-border)] text-xs">
                          {plan.existingRows.map(({ i, entry }) => (
                            <li key={i} className="flex items-center gap-3 px-3 py-1.5">
                              <span className="min-w-0 flex-1 truncate">
                                <span className="font-medium">{plan.rows[i].lead.company_name}</span>
                                <span className="text-muted-foreground"> · {[plan.rows[i].lead.city, plan.rows[i].lead.phone].filter(Boolean).join(" · ")}</span>
                              </span>
                              <span className="shrink-0 text-muted-foreground">{entry.project}</span>
                              {entry.result ? <ToneBadge tone="sky">{entry.result}</ToneBadge> : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                  {plan.otherRows.length ? (
                    <div className="rounded-lg border border-[var(--panel-border)]">
                      <button type="button" onClick={() => setShowOthers((v) => !v)} data-show-others
                        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/40">
                        {showOthers ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        <Users className="size-4 text-violet-500" />
                        <span>
                          <span className="font-semibold tabular-nums" data-others-count>{plan.otherRows.length.toLocaleString()}</span> on the other projects checked, {othersIn ? "imported anyway" : othersLoaded ? `${othersLoaded.toLocaleString()} imported anyway, the rest left out` : "left out"}
                        </span>
                        <span className="ml-auto shrink-0 font-semibold text-primary">{showOthers ? "Hide" : "Show"}</span>
                      </button>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--panel-border)] px-3 py-2 text-xs">
                        <label className="flex items-center gap-2">
                          Import
                          <Select value={othersMode} onChange={(e) => setOthersMode(e.target.value)} className="h-8 w-auto text-xs" aria-label="Which of these to import" data-others-mode>
                            <option value="none">none of them</option>
                            <option value="appts">only the appointments ({othersCount("appts").toLocaleString()})</option>
                            <option value="leads">the appointments and leads ({othersCount("leads").toLocaleString()})</option>
                            <option value="all">all of them ({plan.otherRows.length.toLocaleString()})</option>
                          </Select>
                        </label>
                        {othersIn ? null : (
                          <label className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" checked={saveOtherDeletions} onChange={(e) => setSaveOtherDeletions(e.target.checked)} className="size-4 accent-[var(--primary)]" data-save-other-deletions />
                            Save the {(plan.otherRows.length - othersLoaded).toLocaleString()} left out as Deletions for this client
                          </label>
                        )}
                      </div>
                      {showOthers ? (
                        <ul className="max-h-72 divide-y divide-[var(--panel-border)] overflow-y-auto border-t border-[var(--panel-border)] text-xs">
                          {plan.otherRows.map(({ i, entry }) => (
                            <li key={i} className="flex items-center gap-3 px-3 py-1.5">
                              <span className="min-w-0 flex-1 truncate">
                                <span className="font-medium">{plan.rows[i].lead.company_name}</span>
                                <span className="text-muted-foreground"> · {[plan.rows[i].lead.city, plan.rows[i].lead.phone].filter(Boolean).join(" · ")}</span>
                              </span>
                              <span className="shrink-0 truncate text-muted-foreground">{entry.project}</span>
                              {entry.result ? <ToneBadge tone="violet">{entry.result}</ToneBadge> : null}
                              {/* In this list: an appointment or a lead goes in when chosen above (Sean, Dec 2026). */}
                              {stageOf(plan.rows[i]).rank ? <span data-other-stage={stageOf(plan.rows[i]).label}><ToneBadge tone={othersLoad(plan.rows[i], othersMode) ? "cyan" : "amber"}>{stageOf(plan.rows[i]).label}</ToneBadge></span> : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * The other clients' projects to check a list against (Oct 2026): the
 * Agency Group (Rural Insurance, Erie…) and territory narrow the projects
 * shown; those ticked are the ones checked. The client's own other projects
 * are there too (Nov 2026); the project's family is checked already.
 */
function OtherClients({ projects, family, picked, onChange }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState("");
  const [state, setState] = useState("");
  const [activeOnly, setActiveOnly] = useState(true);
  // The client's own other projects too (Sean, Nov 2026: Capital-Maricopa from Capital-Nebraska), not this project's family.
  const others = projects.filter((p) => !family.has(p.id));
  const groups = [...new Map(others.filter((p) => p.groupId).map((p) => [p.groupId, p.group])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const states = [...new Set(others.map((p) => p.state).filter(Boolean))].sort();
  const shown = others.filter((p) => (!group || String(p.groupId) === group) && (!state || p.state === state) && (!activeOnly || p.status === "Active"));
  const allShown = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const set = (ids, on) => {
    const n = new Set(picked);
    for (const id of ids) {
      if (on) n.add(id);
      else n.delete(id);
    }
    onChange(n);
  };

  return (
    <div className="rounded-lg border border-[var(--panel-border)]" data-other-clients>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/40" data-other-clients-open>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <Users className="size-4 text-violet-500" />
        <span>Check other projects for duplicates (this client&apos;s and other clients&apos;)</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground" data-other-picked>
          {picked.size ? `${picked.size.toLocaleString()} project${picked.size === 1 ? "" : "s"} checked` : "None checked"}
        </span>
      </button>
      {open ? (
        <div className="space-y-3 border-t border-[var(--panel-border)] p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Agency Group">
              <Select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Agency Group" data-other-group>
                <option value="">Any group</option>
                {groups.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </Select>
            </Field>
            <Field label="Territory">
              <Select value={state} onChange={(e) => setState(e.target.value)} aria-label="Territory" data-other-state>
                <option value="">Any state</option>
                {states.map((st) => <option key={st} value={st}>{st}</option>)}
              </Select>
            </Field>
            <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              Active projects only
            </label>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="text-muted-foreground">{shown.length.toLocaleString()} project{shown.length === 1 ? "" : "s"} shown</span>
            {shown.length ? (
              <button type="button" onClick={() => set(shown.map((p) => p.id), !allShown)} className="font-semibold text-primary hover:underline" data-other-all>
                {allShown ? "Untick all shown" : "Tick all shown"}
              </button>
            ) : null}
            {picked.size ? <button type="button" onClick={() => onChange(new Set())} className="text-muted-foreground hover:text-foreground">Clear</button> : null}
          </div>
          <ul className="max-h-56 divide-y divide-[var(--panel-border)] overflow-y-auto rounded-md border border-[var(--panel-border)] text-sm">
            {shown.length === 0 ? <li className="px-3 py-2 text-muted-foreground">No other clients&apos; projects match.</li> : null}
            {shown.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5">
                  <input type="checkbox" checked={picked.has(p.id)} onChange={() => set([p.id], !picked.has(p.id))} className="size-4 accent-[var(--primary)]" data-other-project={p.id} />
                  <span className="min-w-0 flex-1 truncate"><span className="font-medium">{p.client}</span> · {p.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{[p.group, p.state, p.type === "APPT" ? "Appt" : p.type === "DBDV" ? "DBDev" : null].filter(Boolean).join(" · ")}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
