/**
 * An import's review (Sean, Dec 2026: "an import review/report that might help during this migration period… the #
 * of carriers that weren't recognized… if it could kick it out as an export, I could just load it into the insurance
 * carrier section. Same with the names left off, missed, etc… kind of a quick import audit"): kept with the batch,
 * opened from the import's message or its row in Recent Imports, each list exported. And the old system's
 * X-Date-Lead imports as a plain Lead ("X-Date-Lead = Lead, X-Date Hot Lead = Lead-Hot Lead").
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/import-review.test.mjs
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `IRV ${Date.now()}`;
const typeId = (c) => sql(`select id from public.project_types where code=${lit(c)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} BTC`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id) values (${lit(`${TAG} DBDev`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}) returning id`));
// Already on the project, and taken off the client's list before.
sql(`insert into public.leads (company_name, phone, project_id) values (${lit(`${TAG} Already There`)}, '602-555-1003', ${P})`);
sql(`insert into public.client_removals (company_id, company_name, phone, reason, source) values (${company}, ${lit(`${TAG} Dont Call`)}, '602-555-1004', 'dont_call', 'lead')`);
const CARRIER = `Zzq Mutual ${Date.now()}`;

const file = path.join(mkdtempSync(path.join(tmpdir(), "import-review-")), `${TAG.replace(/\W+/g, "_")}.csv`);
writeFileSync(file, ["CALLRESULT_DBDV,CALLRESULT_APPT,Lead Manager,CompanyName,Phone1,City,State,PKGCARRIER",
  `Call 0,,,"${TAG} Keeper Plumbing",602-555-1001,Phoenix,AZ,${CARRIER}`,
  `Call 0,,,"${TAG} Keeper Plumbing",602-555-1001,Phoenix,AZ,`,
  `Call 0,,,"${TAG} Already There",602-555-1003,Mesa,AZ,`,
  `Call 0,,,"${TAG} Dont Call",602-555-1004,Mesa,AZ,`,
  `Totally Odd Result,,,"${TAG} Odd Result",602-555-1005,Mesa,AZ,`,
  `X-Date-Lead,Appt From X-Date,,"${TAG} No Date",602-555-1006,Mesa,AZ,`,
  `Call 0,,,,602-555-1007,Mesa,AZ,`,
  `X-Date-Lead,XD-Call 0,Appts-Nobody Atall,"${TAG} X Lead",602-555-1008,Mesa,AZ,`,
  `X-Date Hot Lead,XD-Call 0,,"${TAG} Hot Lead",602-555-1009,Mesa,AZ,`].join("\n"));

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1400, height: 1000 });
  await admin.go("/imports", 4000);
  await admin.fill('select[name="project_id"]', String(P));
  const { root } = await admin.send("DOM.getDocument");
  const { nodeId } = await admin.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[name="file"]' });
  await admin.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  await until(async () => /rows will be imported/.test(await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)), { timeout: 15000 });
  await admin.click("button[type=submit]", "Import leads");
  const said = await admin.waitToast(/Imported \d+ of/, 60000);
  check("the list imports", /Imported 5 of/.test(said ?? ""), said);

  section("X-Date-Lead is a Lead; X-Date Hot Lead a Lead-Hot Lead");
  const dbdv = (name) => sql(`select coalesce(call_result_dbdv, '') from public.leads where company_name = ${lit(`${TAG} ${name}`)}`);
  check("X-Date-Lead: Lead", dbdv("X Lead") === "Lead", dbdv("X Lead"));
  check("X-Date Hot Lead: Lead-Hot Lead", dbdv("Hot Lead") === "Lead-Hot Lead", dbdv("Hot Lead"));

  section("Opened from the import's message");
  await admin.ev(`[...document.querySelectorAll('[data-sonner-toast] button')].find((b) => b.textContent.trim() === 'Open the review')?.click() ?? null`);
  const opened = await until(() => admin.ev(`/^\\/imports\\/\\d+$/.test(location.pathname) && !!document.querySelector('[data-import-review]')`), { timeout: 15000 });
  check("its review opens", Boolean(opened), await admin.ev("location.pathname"));
  const text = (sel) => admin.ev(`document.querySelector('${sel}')?.innerText.replace(/\\s+/g, ' ') ?? ''`);

  const carriers = await until(() => text("[data-review-carriers]"));
  check("the carrier not recognized, with how many times", new RegExp(`${CARRIER} 1`).test(carriers), carriers);
  check("…exported for Insurance Companies", Boolean(await admin.ev(`!!document.querySelector('[data-export-carriers]:not([disabled])')`)));

  const left = await text("[data-review-left-off]");
  check("names left off, each with why", /Keeper Plumbing .*Duplicate in the file/.test(left) && /Already There .*Already on the project/.test(left)
    && /Dont Call .*Taken off before: Don't call/.test(left), left);
  check("…the row with no company name counted", /1 row with no company name skipped/.test(left), left);
  check("the call result not recognized", /Totally Odd Result 1/.test(await text("[data-review-results]")), await text("[data-review-results]"));
  check("the manager not found", /Appts-Nobody Atall 1/.test(await text("[data-review-people]")), await text("[data-review-people]"));
  check("the appointment with no date", /No Date .*Appointment/.test(await text("[data-review-no-date]")), await text("[data-review-no-date]"));

  section("One reason at a time");
  await admin.click('[data-left-off-reason="Already on the project"]');
  await until(async () => /why=/.test(await admin.ev("location.search")));
  const only = await until(async () => { const n = await admin.ev(`document.querySelectorAll('[data-left-off-row]').length`); return n === 1 ? n : null; });
  check("just that reason's names", only === 1 && /Already There/.test(await text("[data-review-left-off] tbody")), await text("[data-review-left-off] tbody"));

  section("From Recent Imports, too");
  await admin.go("/imports", 4000);
  const href = await until(() => admin.ev(`[...document.querySelectorAll('[data-import-review-link]')].find((a) => a.textContent.includes(${JSON.stringify(path.basename(file))}))?.getAttribute('href') ?? null`));
  check("its file name opens its review", /^\/imports\/\d+$/.test(href ?? ""), href);

  section("Administrators only");
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1200, height: 900 });
  await sean.go(href, 4000);
  check("a manager can't open it", !(await sean.ev(`!!document.querySelector('[data-import-review]')`)));
} finally {
  browser.close();
  const leads = `select id from public.leads where project_id in (${P}, ${APPT})`;
  sql(`delete from public.insurance_details where lead_id in (${leads})`);
  sql(`delete from public.appointments where lead_id in (${leads})`);
  sql(`delete from public.lead_notes where lead_id in (${leads})`);
  sql(`delete from public.leads where project_id in (${P}, ${APPT})`);
  sql(`delete from public.client_removals where company_id = ${company}`);
  sql(`delete from public.import_batches where project_id in (${P}, ${APPT})`);
  sql(`delete from public.projects where id in (${P}, ${APPT})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("import review");
