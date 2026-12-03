/**
 * An import whose inserts the database turns away (Sean, Dec 2026: a list of 3,633 came in as its first 1,000 rows,
 * and another "skipped 500 records"; on the full database an insert of 500 can run past its time limit, and the
 * whole chunk was lost). A chunk turned away is put in again in smaller pieces, in the file's order, so only a row
 * that can't go in at all is left out, and the import says why. The same file imported again brings it in, the
 * rest left off as already on the project.
 *
 * A trigger stands in for the time limit: it turns away an insert of more than 100 of the test's names at once,
 * and one name always. Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/import-chunks.test.mjs
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `ICH ${Date.now()}`;
const ROWS = 300;
const BAD = 150;
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Co`)}) returning id`));
const project = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} DBDev`)}, ${company},
  (select id from public.project_types where code = 'DBDV'), 1) returning id`));
const name = (i) => (i === BAD ? `${TAG} Chunk Bad` : `${TAG} Chunk ${i}`);
const file = path.join(mkdtempSync(path.join(tmpdir(), "import-chunks-")), "list.csv");
writeFileSync(file, ["Company,Phone,Call Result DBDV,Internal Notes",
  ...Array.from({ length: ROWS + 1 }, (_, i) => `"${name(i)}",604-555-${String(i).padStart(4, "0")},Viable-No Contact,"note ${i}"`)].join("\n"));

const guard = (refuseBad) => sql(`create or replace function public.test_import_chunk_guard() returns trigger language plpgsql as $$
  begin
    if (select count(*) from new_rows where company_name like ${lit(`${TAG} Chunk%`)}) > 100 then
      raise exception 'canceling statement due to statement timeout';
    end if;
    ${refuseBad ? `if exists (select 1 from new_rows where company_name = ${lit(`${TAG} Chunk Bad`)}) then raise exception 'test: this row is refused'; end if;` : ""}
    return null;
  end $$`);
guard(true);
sql(`create trigger test_import_chunk_guard after insert on public.leads referencing new table as new_rows for each statement execute function public.test_import_chunk_guard()`);

async function importFile(page) {
  await page.go("/imports", 4000);
  await page.fill('select[name="project_id"]', String(project));
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[name="file"]' });
  await page.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  await until(async () => /of 301 rows/.test(await page.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)), { timeout: 15000 });
  await page.click("button[type=submit]", "Import leads");
}

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1280, height: 900 });

  section("Inserts turned away: put in again in smaller pieces");
  await importFile(admin);
  const said = await admin.waitToast(/Imported \d+ of 301/, 90000);
  check("every row but the one refused", /Imported 300 of 301 rows · 1 skipped/.test(said ?? ""), said);
  const order = sql(`select string_agg(split_part(company_name, ' Chunk ', 2), ',' order by id) from public.leads where project_id = ${project}`);
  check("…in the file's order", order === Array.from({ length: ROWS + 1 }, (_, i) => i).filter((i) => i !== BAD).join(","), order.slice(0, 120));
  const mismatched = sql(`select count(*) from public.leads l join public.lead_notes n on n.lead_id = l.id
    where l.project_id = ${project} and n.notes <> 'note ' || split_part(l.company_name, ' Chunk ', 2)`);
  check("…each with its own notes", mismatched === "0" && sql(`select count(*) from public.lead_notes n join public.leads l on l.id = n.lead_id where l.project_id = ${project}`) === String(ROWS), mismatched);
  const notSaved = await until(async () => { const t = await admin.toasts(); return /couldn't be saved/.test(t ?? "") && t; }, { timeout: 8000 });
  check("the import says which couldn't be saved, and why", /1 row couldn't be saved\. Import the same file again[\s\S]*test: this row is refused \(1\)/.test(notSaved || ""), notSaved);

  section("The same file again: the one left out comes in, the rest left off");
  guard(false);
  await importFile(admin);
  const again = await admin.waitToast(/Imported \d+ of 301/, 90000);
  check("one imported, 300 already on the project", /Imported 1 of 301 rows · 300 already on the project/.test(again ?? ""), again);
  check("…every name once", sql(`select count(*) || '|' || count(distinct company_name) from public.leads where project_id = ${project}`) === `${ROWS + 1}|${ROWS + 1}`);
} finally {
  browser.close();
  sql("drop trigger if exists test_import_chunk_guard on public.leads");
  sql("drop function if exists public.test_import_chunk_guard()");
  sql(`delete from public.lead_notes where lead_id in (select id from public.leads where project_id = ${project})`);
  sql(`delete from public.leads where project_id = ${project}`);
  sql(`delete from public.import_batches where project_id = ${project}`);
  sql(`delete from public.projects where id = ${project}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("import chunks");
