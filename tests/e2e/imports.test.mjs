/**
 * Importing a list from the old system (Sean, Oct 2026): its old call
 * results become the new ones without editing the file; one the system does
 * not know is said so, and that name starts as a new one; "n/a", "no site"
 * and the like in a field are left blank, and only real web and email
 * addresses are kept.
 *
 * A whole book of business is megabytes, not kilobytes (Capital-Maricopa,
 * Oct 2026: 2.6 MB, refused by the 1 MB action limit), and an upload the
 * server never answers is said, not lost to the error screen.
 *
 * Removes everything it made.
 *
 *   node tests/e2e/imports.test.mjs
 */
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { todayIn, upcomingXdate } from "../../src/lib/dates.js";

const TAG = `IMP-E2E ${Date.now()}`;
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Co`)}) returning id`));
const project = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} DBDev`)}, ${company},
  (select id from public.project_types where code = 'DBDV'), 1) returning id`));
const file = path.join(mkdtempSync(path.join(tmpdir(), "import-")), "list.csv");
const NEW_SIC = `9${String(Date.now()).slice(-3)}-77`;
// Kept without its dash (Oct 2026: 9xxx-77 and 9xxx77 are one code).
const NEW_SIC_KEPT = NEW_SIC.replace("-", "");
writeFileSync(file, [
  "Company,Phone,Website,Email,Call Result DBDV,SICCode,SICDesc",
  `"${TAG} Alpha",602-555-0101,n/a,no email,Left Message,1711,`,
  `"${TAG} Beta",602-555-0102,www.betaplumbing.com,bob@beta.com,DNC,,"Plumbing, Heating & Air-Conditioning"`,
  `"${TAG} Gamma",602-555-0103,No Site,N/A,Callback,${NEW_SIC},${TAG} widgets`,
  `"${TAG} Delta",602-555-0104,see notes,dave at delta,Old Weird Result,,Nothing like any SIC`,
].join("\n"));
const sic = (name) => sql(`select coalesce(sic_code, '') || '|' || coalesce(description, '') from public.leads where company_name = ${lit(`${TAG} ${name}`)}`);
const row = (name) => sql(`select coalesce(l.website, '') || '|' || coalesce(l.email, '') || '|' || r.name from public.leads l join public.call_results r on r.id = l.result_id
  where l.company_name = ${lit(`${TAG} ${name}`)}`);
const leadCount = () => Number(sql(`select count(*) from public.leads where project_id = ${project}`));

// Over the 1 MB a server action takes by default: long notes, as an old book has.
const BIG_ROWS = 600;
const bigFile = path.join(path.dirname(file), "book.csv");
const note = "Spoke with the owner, call back after the renewal; wants a quote on the package. ".repeat(30);
writeFileSync(bigFile, ["Company,Phone,Call Result DBDV,Internal Notes",
  // Another area code from the small list's: its DNC name (602-555-0102) is on the client's removal list, and would take one off.
  ...Array.from({ length: BIG_ROWS }, (_, i) => `"${TAG} Book ${i}",603-555-${String(i).padStart(4, "0")},Viable-No Contact,"${note}"`)].join("\n"));

// A SalesGenie export as it comes (Oct 2026): one business twice at the same phone, one with two offices, one the
// client said not to call before, and one left off an earlier list as a duplicate.
const sgFile = path.join(path.dirname(file), "salesgenie.csv");
const SG_HEAD = "Date List Produced,Company Name,Phone Number Combined,Executive First Name,Executive Last Name,Executive Title,Mailing Address,Mailing City,Location Address,Location City,Location State,Location ZIP Code,Fax Number Combined,County Description,Company Website,Location Employee Size Actual,Location Sales Volume Actual,Location Sales Volume Range,Primary SIC Code,Primary SIC Code Description,EIN 1,First Name 1,Last Name 1,Executive Title 1,Executive Gender 1,First Name 2,Last Name 2,Executive Title 2,Latitude";
writeFileSync(sgFile, [SG_HEAD,
  `10/28/2026,${TAG} Dix Concrete Inc,(920) 766-4344,Allan,Dix,Owner,PO Box 1,Kaukauna,401 Gertrude St,Kaukauna,WI,54130,(920) 766-4866,Outagamie,http://Aldixconcrete.Com,13,"$464,000 ","Less Than $500,000",1771-05,Concrete Contractors,,Dylan,Marx,Manager,Male,Travis,Haen,Other,44.28`,
  `10/28/2026,${TAG} Dix Concrete Inc,(920) 766-4344,Michael,Dix,Manager,,,W4437 Schmidt Rd,Kaukauna,WI,54130,Not Available,Calumet,http://Aldixconcrete.Com,6,"$673,000 ","$500,000-1 Million",1771-05,Concrete Contractors,,,,,,,,,44.22`,
  `10/28/2026,${TAG} Acculevel,(920) 710-6078,,,,,,444 Reid St # 301,De Pere,WI,54115,Not Available,Brown,http://Acculevel.Com,7,"$931,000 ","$500,000-1 Million",1741-01,Masonry Contractors,,,,,,,,,44.44`,
  `10/28/2026,${TAG} Acculevel,(920) 310-3150,,,,,,2149 Velp Ave # 102,Green Bay,WI,54303,Not Available,Brown,http://Acculevel.Com,7,"$931,000 ","$500,000-1 Million",1741-01,Masonry Contractors,,,,,,,,,44.55`,
  `10/28/2026,${TAG} Called Before Co,(920) 555-7777,Pat,Lee,Owner,,,1 Elm St,Appleton,WI,54911,Not Available,Outagamie,,5,,,7538-01,Automobile Repairing & Service,,,,,,,,,44.26`,
  `10/28/2026,${TAG} Old Branch,(920) 555-8888,,,,,,9 Oak St,Neenah,WI,54956,Not Available,Winnebago,,5,,,7538-01,Automobile Repairing & Service,,,,,,,,,44.18`,
  `10/28/2026,${TAG} Accurate Svc,(920) 731-5442,Mark,Broehm,Owner,,,3020 W Franklin St,Appleton,WI,54914,Not Available,Outagamie,,38,,$5-10 Million,5013-14,Automobile Repair/Svc-Equip/Supl (Whls),391178301,Dennis,Broehm,Manager,Male,,,,44.26`,
].join("\n"));
sql(`insert into public.client_removals (company_id, reason, source, company_name, phone) values (${company}, 'dont_call', 'lead', 'Someone', '920.555.7777')`);
sql(`insert into public.client_removals (company_id, reason, source, company_name, address, zip) values (${company}, 'deletion', 'import', ${lit(`${TAG} Old Branch`)}, '9 Oak St', '54956')`);
const sg = (name) => sql(`select coalesce(contact_name, '') || '|' || coalesce(contact2_name, '') || '|' || coalesce(address, '') || '|' || coalesce(city, '') || '|' || coalesce(phone, '')
  || '|' || coalesce(fax, '') || '|' || coalesce(sales_volume, '') || '|' || coalesce(ein, '') from public.leads where company_name = ${lit(`${TAG} ${name}`)} order by id`);

// The old system's history (Sean, Nov 2026): when each lead was developed and its appointment set, and by whom: its
// Appt_Rep has the team before the name ("Appts-David Bishop", Dec 2026), with whatever dash the file came out with.
const apptProject = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company},
  (select id from public.project_types where code = 'APPT'), 1) returning id`));
const historyFile = path.join(path.dirname(file), "history.csv");
// The old system's notes (Sean, Dec 2026: they came in the wrong way round): NotesClient the client's, years of them; NotesDMC ours.
const LONG_NOTE = "spoke with Laurel renews in March ".repeat(90).trim();
writeFileSync(historyFile, ["Company,Phone,Call Result Appt,Date Developed,Developed By,Appt Create Date,Appt_Rep,Appointment Date,Appointment Time,NotesDMC,NotesClient",
  `"${TAG} Hist A",602-555-0201,Appointment,3/14/2025,Sean Fitzgerald,04/02/2025,Appts-Rachel Colestock,4/20/2025,,ask for the owner,${LONG_NOTE}`,
  `"${TAG} Hist B",602-555-0202,Lead-No Contact,5/1/2025,Nobody Known,,,`,
  // Marked invalid in the old system, which clears its set date: dated by its appointment's.
  `"${TAG} Hist C",602-555-0203,Appointment-Invalid,5/2/2025,Sean Fitzgerald,,Appts–Rachel Colestock,6/10/2025`,
  // The old system's appointment results (Sean, Nov 2026): one with no appointment date is no appointment;
  // "-$Appointment" and "-$Survey Appointment" were its invalid ones.
  `"${TAG} Hist D",801-255-5439,Appt From X-Date,5/3/2025,Sean Fitzgerald,,,`,
  `"${TAG} Hist E",435-867-4773,-$Appointment,5/4/2025,Sean Fitzgerald,,,`,
  `"${TAG} Hist F",801-265-8089,-$Survey Appointment,5/5/2025,Sean Fitzgerald,,Rachel Colestock,6/12/2025`,
  // An invalid one with its appointment's time: found invalid then (the old system doesn't keep when).
  `"${TAG} Hist G",801-265-8090,-$Appointment,5/6/2025,Sean Fitzgerald,,Rachel Colestock,6/13/2025,2:30 PM`,
  // A valid one with no set date (Sean, Dec 2026): set the day the lead was developed, not the day it was imported.
  `"${TAG} Hist H",801-265-8091,Appointment,5/7/2025,Sean Fitzgerald,,Rachel Colestock,6/20/2025`].join("\n"));
const developed = (name) => sql(`select coalesce((promoted_at at time zone public.business_tz())::date::text, '') || '|' || coalesce(dbdv_user_id::text, '')
  from public.leads where company_name = ${lit(`${TAG} ${name}`)}`);

/** Open the import form on the test project (or `into`) with `csv` chosen. */
async function chooseFile(page, csv, into = project) {
  await page.go("/imports", 4000);
  await page.fill('select[name="project_id"]', String(into));
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[name="file"]' });
  await page.send("DOM.setFileInputFiles", { nodeId, files: [csv] });
}

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1280, height: 900 });
  await chooseFile(admin, file);
  await admin.click("button[type=submit]", "Import leads");
  const said = await admin.waitToast(/Imported 4 of 4/, 15000);

  section("Old call results");
  check("the list imports", /Imported 4 of 4/.test(said ?? ""), said);
  check("old results read as the new ones, without editing the file",
    row("Alpha").endsWith("|Viable-Left Message") && row("Beta").endsWith("|DoNotCall") && row("Gamma").endsWith("|Viable-CallBack"),
    [row("Alpha"), row("Beta"), row("Gamma")].join(" / "));
  check("one the system does not know: the name starts as a new one", row("Delta").endsWith("|Viable-CallBack"), row("Delta"));
  check("…and the import says which", Boolean(await until(async () => /doesn't recognise[\s\S]*Old Weird Result/i.test((await admin.toasts()) ?? ""), { timeout: 8000 })), await admin.toasts());

  section("Empty-looking fields");
  check("“n/a”, “no site”, “no email” are left blank", row("Alpha").startsWith("||") && row("Gamma").startsWith("||"), `${row("Alpha")} / ${row("Gamma")}`);
  check("real web and email addresses are kept", row("Beta").startsWith("www.betaplumbing.com|bob@beta.com|"), row("Beta"));
  check("…and what is not one is not", row("Delta").startsWith("||"), row("Delta"));

  section("SIC code and description");
  check("a code alone is kept", sic("Alpha") === "1711|", sic("Alpha"));
  check("a description alone finds its code in the SIC list", sic("Beta") === "1711|", sic("Beta"));
  check("a code and description the list does not have are added to it",
    sic("Gamma").startsWith(`${NEW_SIC_KEPT}|`) && sql(`select description from public.sic_codes where code = ${lit(NEW_SIC_KEPT)}`) === `${TAG} widgets`, sic("Gamma"));
  check("a description with no code to match is kept on the lead", sic("Delta") === "|Nothing like any SIC", sic("Delta"));

  section("A list over 1 MB");
  const size = statSync(bigFile).size;
  check("the test file is over 1 MB", size > 1024 * 1024, `${size} bytes`);
  await chooseFile(admin, bigFile);
  await admin.click("button[type=submit]", "Import leads");
  const bigSaid = await admin.waitToast(new RegExp(`Imported ${BIG_ROWS} of ${BIG_ROWS}`), 90000);
  check("it imports", new RegExp(`Imported ${BIG_ROWS} of ${BIG_ROWS}`).test(bigSaid ?? ""), bigSaid);
  check("…every row of it", leadCount() === 4 + BIG_ROWS, leadCount());
  // New names are called in id order: the file's order has to survive the chunks.
  const order = sql(`select string_agg(split_part(company_name, ' Book ', 2), ',' order by id) from public.leads
    where project_id = ${project} and company_name like ${lit(`${TAG} Book %`)}`);
  check("…in the file's order, across chunks", order === Array.from({ length: BIG_ROWS }, (_, i) => i).join(","), order.slice(0, 80));
  const bookNotes = Number(sql(`select count(*) from public.lead_notes n join public.leads l on l.id = n.lead_id
    where l.project_id = ${project} and l.company_name like ${lit(`${TAG} Book %`)}`));
  check("…with every row's notes, all in before the import says it is done", bookNotes === BIG_ROWS, bookNotes);

  section("An upload the server never answers");
  const leadsBefore = leadCount();
  await chooseFile(admin, file);
  // A gateway timeout or a host's size refusal: not a result, an HTML error page.
  await admin.ev(`(() => { const real = window.fetch;
    window.fetch = (input, init) => init?.method === 'POST' && new Headers(init.headers).has('next-action')
      ? Promise.resolve(new Response('<html>Gateway Timeout</html>', { status: 504, headers: { 'content-type': 'text/html' } }))
      : real(input, init); return true; })()`);
  await admin.click("button[type=submit]", "Import leads");
  const failed = await admin.waitToast(/did not finish/i, 10000);
  check("the import says it did not finish", /did not finish/i.test(failed ?? ""), failed);
  // The error screen reloads the page by itself, and React empties a form
  // after its action: either way the chosen file would be gone.
  const form = await admin.ev(`(() => { const f = document.querySelector('input[name="file"]')?.closest('form');
    return { button: [...(f?.querySelectorAll('button') ?? [])].some((b) => b.textContent.trim() === 'Import leads'),
      files: f?.querySelector('input[name="file"]').files.length ?? 0, project: f?.querySelector('select[name="project_id"]').value }; })()`);
  check("…and the form stays, with the file and project still chosen to try again",
    form.button && form.files === 1 && form.project === String(project), JSON.stringify(form));
  check("nothing was added", leadCount() === leadsBefore, leadCount());

  section("A SalesGenie export, with duplicates and names taken off before");
  await chooseFile(admin, sgFile);
  const summary = await until(async () => admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`), { timeout: 15000 });
  check("the list is checked before it goes", /3 of 7 rows will be imported/.test(summary ?? ""), summary);
  const counts = await admin.ev(`({ dup: document.querySelector('[data-duplicate-count]')?.textContent, removed: document.querySelector('[data-removed-count]')?.textContent })`);
  check("…two duplicates found (one business at one phone; one with two offices)", counts.dup === "2", JSON.stringify(counts));
  check("…and the name the client said not to call, and the branch left off before, left out", counts.removed === "2", JSON.stringify(counts));
  await admin.click("[data-review-duplicates]");
  const groups = await until(async () => Number(await admin.ev(`document.querySelectorAll('[data-duplicate-group]').length`)) || 0);
  check("Review duplicates shows each group", groups === 2, groups);
  // Every duplicate kept at once, and back to one of each (Sean, Nov 2026: not group by group).
  await admin.click("[data-keep-every]");
  check("“Keep every one” keeps every duplicate", Boolean(await until(async () => (await admin.ev(`document.querySelector('[data-import-summary]').textContent`)).includes("5 of 7"))));
  await admin.click("[data-keep-one-each]");
  check("…“Keep one of each” leaves them off again", Boolean(await until(async () => (await admin.ev(`document.querySelector('[data-import-summary]').textContent`)).includes("3 of 7"))));
  // The two offices are two places the client wants called: both kept.
  await admin.ev(`[...document.querySelectorAll('[data-duplicate-group]')].find((g) => g.textContent.includes('Acculevel')).querySelector('[data-keep-all]').click()`);
  const after = await until(async () => (await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)).includes("4 of 7") && admin.ev(`document.querySelector('[data-import-summary]').textContent`));
  check("…and keeping both offices puts one back", /4 of 7/.test(after || ""), after);
  // Saved as Deletions only when asked (Sean, Nov 2026).
  check("the ones left off are not saved as Deletions unless ticked", (await admin.ev(`document.querySelector('[data-save-deletions]')?.checked`)) === false);
  await admin.ev(`document.querySelector('[data-save-deletions]').click()`);
  await admin.click("button[type=submit]", "Import leads");
  const sgSaid = await admin.waitToast(/Imported 4 of 7/, 20000);
  check("it imports, saying what it left off", /Imported 4 of 7.*1 duplicate left off.*2 taken off before/.test(sgSaid ?? ""), sgSaid);
  check("one business at one phone: the record naming more people is kept, its columns read",
    sg("Dix Concrete Inc") === "Allan Dix|Dylan Marx|401 Gertrude St|Kaukauna|(920) 766-4344|(920) 766-4866|Less Than $500,000|", sg("Dix Concrete Inc"));
  check("…its third person in the internal notes", sql(`select n.notes from public.lead_notes n join public.leads l on l.id = n.lead_id where l.company_name = ${lit(`${TAG} Dix Concrete Inc`)}`) === "Other contact: Travis Haen, Other");
  check("both offices kept", sg("Acculevel").split("\n").length === 2, sg("Acculevel"));
  check("the FEIN kept", sg("Accurate Svc").endsWith("|39-1178301"), sg("Accurate Svc"));
  check("SalesGenie's 6-digit SIC (1771-05) kept as the SIC sheets write it", sql(`select sic_code from public.leads where company_name = ${lit(`${TAG} Dix Concrete Inc`)}`) === "177105");
  check("names taken off before are not imported", sg("Called Before Co") === "" && sg("Old Branch") === "", `${sg("Called Before Co")} / ${sg("Old Branch")}`);
  check("…ticked: the duplicate left off is a Deletion on the client's list, for later lists",
    sql(`select reason || '|' || source || '|' || address from public.client_removals where company_id = ${company} and company_name = ${lit(`${TAG} Dix Concrete Inc`)}`) === "deletion|import|W4437 Schmidt Rd");
  check("the import's history says so", sql(`select row_count || '|' || imported_count || '|' || duplicate_count || '|' || removed_count from public.import_batches
    where project_id = ${project} and file_name = 'salesgenie.csv'`) === "7|4|1|2");

  section("Checked against other clients' lists");
  // Sean's client (Oct 2026): a new list for a Wisconsin client checked against the other Rural Insurance clients there.
  const group = Number(sql(`insert into public.agencies (name) values (${lit(`${TAG} Rural`)}) returning id`));
  const rural = Number(sql(`insert into public.companies (name, agency_group_id, state) values (${lit(`${TAG} Rural Agency`)}, ${group}, 'WI') returning id`));
  const ruralProject = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Rural DBDev`)}, ${rural},
    (select id from public.project_types where code = 'DBDV'), 1) returning id`));
  sql(`insert into public.leads (project_id, company_name, phone, zip, result_id) values (${ruralProject}, ${lit(`${TAG} Theirs Already`)}, '715-555-3001', '54481',
    public.call_result_from_text('DBDV', 'Viable-Left Message'))`);
  const otherFile = path.join(path.dirname(file), "other-clients.csv");
  writeFileSync(otherFile, ["Company,Phone,ZIP", `"${TAG} Theirs Already Inc",(715) 555-3001,54481`, `"${TAG} Nobody's Yet",715-555-3002,54481`].join("\n"));
  try {
    await chooseFile(admin, otherFile);
    check("with nothing checked, both would come in", Boolean(await until(async () => /2 of 2 rows/.test(await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)), { timeout: 15000 })));
    await admin.click("[data-other-clients-open]");
    await admin.fill("[data-other-group]", String(group));
    await admin.fill("[data-other-state]", "WI");
    const shown = await until(() => admin.ev(`[...document.querySelectorAll('[data-other-project]')].map((b) => b.dataset.otherProject).join(',')`));
    check("the Agency Group and territory narrow the projects to theirs", shown === String(ruralProject), shown);
    await admin.click("[data-other-all]");
    const after = await until(async () => { const t = await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`); return /1 of 2 rows/.test(t) && t; }, { timeout: 15000 });
    check("…and ticked, the business on their list is left out", Boolean(after) && (await admin.ev(`document.querySelector('[data-others-count]')?.textContent`)) === "1", after);
    await admin.click("button[type=submit]", "Import leads");
    const said = await admin.waitToast(/Imported 1 of 2/, 20000);
    check("it imports the rest, saying so", /1 on other clients' lists/.test(said ?? ""), said);
    check("…and the import's history counts it", sql(`select other_count from public.import_batches where project_id = ${project} and file_name = 'other-clients.csv'`) === "1");
    check("the one on their list is not loaded here", sql(`select count(*) from public.leads where project_id = ${project} and company_name like ${lit(`${TAG} Theirs%`)}`) === "0");

    // Sean (Dec 2026): a list all on other clients' lists, but some of it appointments and leads for this client: those
    // go in, so the work done is still reported, and the rest are left off as Deletions.
    for (const [name, phone] of [["Their Appt", "715-555-3011"], ["Their Lead", "715-555-3012"], ["Their Name", "715-555-3013"]]) {
      sql(`insert into public.leads (project_id, company_name, phone, zip) values (${ruralProject}, ${lit(`${TAG} ${name}`)}, '${phone}', '54481')`);
    }
    const stagesFile = path.join(path.dirname(file), "stages.csv");
    writeFileSync(stagesFile, ["Company,Phone,ZIP,Call Result DBDV",
      `"${TAG} Their Appt",715-555-3011,54481,Appointment`, `"${TAG} Their Lead",715-555-3012,54481,Lead`, `"${TAG} Their Name",715-555-3013,54481,Viable-Left Message`].join("\n"));
    await chooseFile(admin, stagesFile);
    const summary = () => admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`);
    await until(async () => /3 of 3 rows/.test(await summary()), { timeout: 15000 });
    await admin.click("[data-other-clients-open]");
    await admin.fill("[data-other-group]", String(group));
    await admin.fill("[data-other-state]", "WI");
    await until(() => admin.ev(`!!document.querySelector('[data-other-project="${ruralProject}"]')`));
    await admin.click("[data-other-all]");
    check("all three on their list: none would come in", Boolean(await until(async () => /0 of 3 rows/.test(await summary()), { timeout: 15000 })), await summary());
    await admin.fill("[data-others-mode]", "leads");
    check("the appointments and leads: two", Boolean(await until(async () => /2 of 3 rows/.test(await summary()))), await summary());
    await admin.fill("[data-others-mode]", "appts");
    check("only the appointments: one", Boolean(await until(async () => /1 of 3 rows/.test(await summary()))), await summary());
    await admin.click("[data-show-others]");
    await until(() => admin.ev(`!!document.querySelector('[data-other-stage]')`));
    check("…each marked what it is", (await admin.ev(`[...document.querySelectorAll('[data-other-stage]')].map((e) => e.dataset.otherStage).sort().join(',')`)) === "Appointment,Lead");
    await admin.ev(`document.querySelector('[data-save-other-deletions]').click()`);
    await admin.click("button[type=submit]", "Import leads");
    const stages = await admin.waitToast(/Imported 1 of 3/, 20000);
    check("it imports the appointment", /Imported 1 of 3/.test(stages ?? "") && sql(`select count(*) from public.leads where project_id = ${project} and company_name = ${lit(`${TAG} Their Appt`)}`) === "1", stages);
    check("…and the other two are Deletions for this client", sql(`select string_agg(company_name, ',' order by company_name) from public.client_removals where company_id = ${company} and reason = 'deletion' and note like 'On another client''s list%'`) === `${TAG} Their Lead,${TAG} Their Name`);
  } finally {
    sql(`delete from public.leads where project_id = ${ruralProject}`);
    sql(`delete from public.projects where id = ${ruralProject}`);
    sql(`delete from public.companies where id = ${rural}`);
    sql(`delete from public.agencies where id = ${group}`);
  }

  section("The client's own other projects, and names imported anyway (Nov 2026)");
  // Capital-Nebraska's list checked against Capital-Maricopa: the same client's other project.
  const sibling = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Sibling`)}, ${company},
    (select id from public.project_types where code = 'DBDV'), 1) returning id`));
  sql(`insert into public.leads (project_id, company_name, phone) values (${sibling}, ${lit(`${TAG} Ours Already`)}, '715-555-3101')`);
  const ownFile = path.join(path.dirname(file), "own-client.csv");
  writeFileSync(ownFile, ["Company,Phone", `"${TAG} Ours Already",715-555-3101`, `"${TAG} Brand New",715-555-3102`].join("\n"));
  try {
    await chooseFile(admin, ownFile);
    await until(async () => /2 of 2 rows/.test(await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)), { timeout: 15000 });
    await admin.click("[data-other-clients-open]");
    check("the client's own other project can be checked", Boolean(await until(() => admin.ev(`!!document.querySelector('[data-other-project="${sibling}"]')`))));
    check("…not the project itself", !(await admin.ev(`!!document.querySelector('[data-other-project="${project}"]')`)));
    await admin.ev(`document.querySelector('[data-other-project="${sibling}"]').click()`);
    check("…ticked, the name on it is found", Boolean(await until(async () => /1 of 2 rows/.test(await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)), { timeout: 15000 })));
    await admin.fill("[data-others-mode]", "all");
    check("“Import all of them” puts it back", Boolean(await until(async () => /2 of 2 rows/.test(await admin.ev(`document.querySelector('[data-import-summary]')?.textContent ?? ''`)))));
    await admin.click("button[type=submit]", "Import leads");
    const said = await admin.waitToast(/Imported 2 of 2/, 20000);
    check("…and both are imported", /Imported 2 of 2/.test(said ?? "") && sql(`select count(*) from public.leads where project_id = ${project} and company_name in (${lit(`${TAG} Ours Already`)}, ${lit(`${TAG} Brand New`)})`) === "2", said);
  } finally {
    sql(`delete from public.leads where project_id = ${sibling}`);
    sql(`delete from public.projects where id = ${sibling}`);
  }

  section("A place half given, filled in (Oct 2026)");
  const placesFile = path.join(path.dirname(file), "places.csv");
  writeFileSync(placesFile, ["Company,Phone,City,State,ZIP,County",
    `"${TAG} Zip Only",920-555-4101,,,54911,`,
    `"${TAG} Zip County",651-555-4102,,,55101,Ramsey`,
    `"${TAG} City State",920-555-4103,Ft. Atkinson,WI,,`,
    `"${TAG} Wrong State",480-555-4104,,WI,85201,`,
    `"${TAG} County Only",602-555-4105,,AZ,,Maricopa`,
    `"${TAG} Lost Zero",617-555-4106,,,2108,`,
  ].join("\n"));
  await chooseFile(admin, placesFile);
  await until(() => admin.ev("!!document.querySelector('[data-import-places]')"));
  check("the form says it fills a place in, crediting where the ZIP data is from", /filled in from the ZIP or city[\s\S]*GeoNames/.test(await admin.ev("document.querySelector('[data-import-places]').innerText")));
  await admin.click("button[type=submit]", "Import leads");
  const placed = await admin.waitToast(/Imported 6 of 6/, 20000);
  check("imported, saying what was filled in", /Filled in from the ZIP or city given: 3 counties, 3 cities, 2 ZIP codes, 3 states/.test(placed ?? ""), placed);
  const place = (name) => sql(`select concat_ws('|', city, state, zip, county) from public.leads where project_id = ${project} and company_name = ${lit(`${TAG} ${name}`)}`);
  check("a ZIP alone: its city, state and county", place("Zip Only") === "Appleton|WI|54911|Outagamie", place("Zip Only"));
  check("a ZIP with its county: the city and state", place("Zip County") === "Saint Paul|MN|55101|Ramsey", place("Zip County"));
  check("a city and state: its one ZIP and county", place("City State") === "Ft. Atkinson|WI|53538|Jefferson", place("City State"));
  check("a ZIP of another state than the one given: left as given", place("Wrong State") === "WI|85201", place("Wrong State"));
  check("a county alone: nothing more", place("County Only") === "AZ|Maricopa", place("County Only"));
  check("a ZIP that lost its leading zero: put right, and filled in", place("Lost Zero") === "Boston|MA|02108|Suffolk", place("Lost Zero"));

  section("The old system's dates and managers");
  await chooseFile(admin, historyFile, apptProject);
  await admin.click("button[type=submit]", "Import leads");
  check("an old list imports", /Imported 8 of 8/.test((await admin.waitToast(/Imported 8 of 8/, 15000)) ?? ""));
  const notes = sql(`select l.client_note || '|' || coalesce(n.notes, '') from public.leads l left join public.lead_notes n on n.lead_id = l.id where l.company_name = ${lit(`${TAG} Hist A`)}`);
  check("NotesClient is its client notes, NotesDMC its internal ones", notes === `${LONG_NOTE}|ask for the owner`, notes.slice(0, 80));
  const histA = Number(sql(`select id from public.leads where company_name = ${lit(`${TAG} Hist A`)}`));
  const saved = sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from public.users where email = 'admin@beacon.test'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    set local role authenticated; select public.record_call_result(p_lead_id => ${histA}, p_result_id => (select id from public.call_results where project_type = 'APPT' and name = 'Lead-No Contact'), p_client_note => ${lit(LONG_NOTE)}) is not null; rollback;`).split("\n").at(-1);
  check("…over the old 2,000 characters, and a result still saves with them", LONG_NOTE.length > 2000 && saved === "t", `${LONG_NOTE.length} ${saved}`);
  check("a lead developed when the old system says, by the manager it names", developed("Hist A") === "2025-03-14|2", developed("Hist A"));
  const set = sql(`select (a.appt_create_date at time zone public.business_tz())::date || '|' || coalesce(a.user_id::text, '') from public.appointments a
    join public.leads l on l.id = a.lead_id where l.company_name = ${lit(`${TAG} Hist A`)}`);
  check("…its appointment set when it was, by whom", set === "2025-04-02|4", set);
  const invalid = sql(`select (a.appt_create_date at time zone public.business_tz())::date || '|' || (a.invalid_at is not null) || '|' || s.name || '|' || coalesce(a.user_id::text, '')
    from public.appointments a join public.appointment_statuses s on s.id = a.status_id join public.leads l on l.id = a.lead_id where l.company_name = ${lit(`${TAG} Hist C`)}`);
  check("an invalid appointment comes in invalid, its blank set date its appointment's, to whoever set it", invalid === "2025-06-10|true|Invalid|4", invalid);
  const noSetDay = sql(`select (a.appt_create_date at time zone public.business_tz())::date || '|' || (a.invalid_at is not null)
    from public.appointments a join public.leads l on l.id = a.lead_id where l.company_name = ${lit(`${TAG} Hist H`)}`);
  check("a valid appointment with no set date: set the day the lead was developed, not the import's", noSetDay === "2025-05-07|false", noSetDay);
  check("a manager who isn't ours: the date kept, no one named", developed("Hist B") === "2025-05-01|", developed("Hist B"));
  check("…and the import says who", Boolean(await until(async () => /manager the system doesn't have[\s\S]*Nobody Known/i.test((await admin.toasts()) ?? ""), { timeout: 8000 })), await admin.toasts());
  const resultOf = (name) => sql(`select coalesce(r.name, '') || '|' || (select count(*) from public.appointments a where a.lead_id = l.id)
    || '|' || coalesce((select string_agg(s.name || ':' || (a.invalid_at is not null), ',') from public.appointments a join public.appointment_statuses s on s.id = a.status_id where a.lead_id = l.id), '')
    from public.leads l left join public.call_results r on r.id = l.result_id where l.company_name = ${lit(`${TAG} ${name}`)}`);
  check("an old appointment result with no appointment date: Lead-No Contact, no appointment", resultOf("Hist D") === "Lead-No Contact|0|", resultOf("Hist D"));
  check("…and the import says so", Boolean(await until(async () => /1 row had an appointment call result but no appointment date/i.test((await admin.toasts()) ?? ""), { timeout: 8000 })), await admin.toasts());
  check("“-$Appointment” (no date): Appointment-Invalid, an invalid appointment", resultOf("Hist E") === "Appointment-Invalid|1|Invalid:true", resultOf("Hist E"));
  check("“-$Survey Appointment”: Appointment-Invalid too", resultOf("Hist F") === "Appointment-Invalid|1|Invalid:true", resultOf("Hist F"));
  const invalidAt = (name) => sql(`select to_char(a.invalid_at at time zone public.business_tz(), 'YYYY-MM-DD HH24:MI') from public.appointments a
    join public.leads l on l.id = a.lead_id where l.company_name = ${lit(`${TAG} ${name}`)}`);
  check("found invalid on its appointment's date and time (the old system doesn't keep when)", invalidAt("Hist G") === "2025-06-13 14:30", invalidAt("Hist G"));
  check("…its date alone, without a time", (invalidAt("Hist F") ?? "").startsWith("2025-06-12"), invalidAt("Hist F"));

  section("Appointments imported before, dated the import's day (Dec 2026)");
  {
    // As an import made them: the appointment's set date the lead's import date, to the instant.
    const at = "2026-11-20 15:04:05.123+00";
    const lead = (name, qa) => Number(sql(`insert into public.leads (company_name, project_id, stage, import_date, qa_date_appt, qa_date_dbdv)
      values (${lit(`${TAG} ${name}`)}, ${apptProject}, 'appt', '${at}', ${qa ? `'${qa}'` : "null"}, '2025-01-10') returning id`));
    const [old, devOnly, later] = [lead("Repair Old", "2025-02-03"), lead("Repair Dev", null), lead("Repair Later", "2025-02-03")];
    sql(`insert into public.appointments (lead_id, project_id, set_project_id, appt_date, appt_create_date) values
      (${old}, ${apptProject}, ${apptProject}, '2025-02-20', '${at}'), (${devOnly}, ${apptProject}, ${apptProject}, '2025-02-21', '${at}'),
      (${later}, ${apptProject}, ${apptProject}, '2026-12-01', '2026-11-28 18:00+00')`);
    const repair = readFileSync(new URL("../../supabase/migrations/20270507100000_imported_appts_set_date.sql", import.meta.url), "utf8");
    sql(repair);
    sql(repair);
    const setOn = (id) => sql(`select (appt_create_date at time zone public.business_tz())::date from public.appointments where lead_id = ${id}`);
    check("put right: the old system's appointment set date", setOn(old) === "2025-02-03", setOn(old));
    check("…else the day the lead was developed", setOn(devOnly) === "2025-01-10", setOn(devOnly));
    check("one set after the import is left as it was", setOn(later) === "2026-11-28", setOn(later));
  }

  section("Carriers against the Insurance Companies list (Nov 2026)");
  // Sean: "if whatever is in the old system's carrier fields isn't a similar match to the master list, it just imports blank".
  sql(`insert into public.agencies (name) values ('Quillfeather Casualty')`);
  // Renewal dates with their years: an X-date in this month, from an old year (the 10th, every month has one).
  const TODAY = todayIn(sql("select public.business_tz()"));
  const OLD_XDATE = `${TODAY.slice(5, 7)}/10/2018`;
  const carrierFile = path.join(path.dirname(file), "carriers.csv");
  writeFileSync(carrierFile, ["Company,Phone,PKG Carrier,WC Carrier,WC XDate,Auto XDate",
    `"${TAG} Carrier A",602-555-0301,Quilfeather Casualty Ins Co,unsure,7/1/2019,${OLD_XDATE}`,
    `"${TAG} Carrier B",602-555-0302,QUILLFEATHER CASUALTY,will provide,,`].join("\n"));
  await chooseFile(admin, carrierFile);
  await admin.click("button[type=submit]", "Import leads");
  await admin.waitToast(/Imported 2 of 2/, 15000);
  const carriersOf = (name) => sql(`select coalesce(i.pkg_carrier, '') || '|' || coalesce(i.wc_carrier, '') || '|' || coalesce(i.wc_xdate::text, '')
    from public.insurance_details i join public.leads l on l.id = i.lead_id where l.company_name = ${lit(`${TAG} ${name}`)}`);
  check("a similar match comes in as the list spells it; the rest blank (the X-date kept)",
    carriersOf("Carrier A") === `Quillfeather Casualty||${upcomingXdate("2019-07-01", TODAY)}` && carriersOf("Carrier B") === "Quillfeather Casualty||", `${carriersOf("Carrier A")} / ${carriersOf("Carrier B")}`);
  // Sean, Dec 2026: "If I was to load an old list today, it would make all renewal years 2027… If i loaded a list in March
  // 2027, all months after the month I loaded would stay 2027 and Jan, Feb, Mar would change to 2028."
  const autoOf = sql(`select i.auto_xdate::text from public.insurance_details i join public.leads l on l.id = i.lead_id where l.company_name = ${lit(`${TAG} Carrier A`)}`);
  const wantAuto = `${Number(TODAY.slice(0, 4)) + 1}${TODAY.slice(4, 7)}-${OLD_XDATE.slice(3, 5)}`;
  check("an old list's renewal years moved on: this month's goes to next year, a later month's to this", autoOf === wantAuto
    && carriersOf("Carrier A").endsWith(Number("07") > Number(TODAY.slice(5, 7)) ? `${TODAY.slice(0, 4)}-07-01` : `${Number(TODAY.slice(0, 4)) + 1}-07-01`), `${autoOf} / ${carriersOf("Carrier A")}`);
  check("…and the import says which were left blank",
    Boolean(await until(async () => /2 carrier entries weren't a match[\s\S]*unsure[\s\S]*will provide|2 carrier entries weren't a match[\s\S]*will provide[\s\S]*unsure/i.test((await admin.toasts()) ?? ""), { timeout: 8000 })), await admin.toasts());

  section("The SIC list in Settings");
  await admin.go("/settings/leads", 4000);
  const before = Number((await admin.ev(`document.querySelector('[data-sic-count]')?.textContent ?? '0'`)).replace(/\D/g, ""));
  const listFile = path.join(path.dirname(file), "sic.csv");
  writeFileSync(listFile, ["SICCode,SICDesc", `${NEW_SIC},${TAG} widgets and gadgets`, `8${String(Date.now()).slice(-3)}-11,${TAG} new trade`].join("\n"));
  const doc = await admin.send("DOM.getDocument");
  const input = await admin.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "input[data-sic-import]" });
  await admin.send("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [listFile] });
  const loaded = await admin.waitToast(/SIC code/, 10000);
  check("loading a list adds new codes and updates descriptions", /1 SIC code added, 1 descriptions? updated/.test(loaded ?? ""), loaded);
  check("…the count follows", Boolean(await until(async () => Number((await admin.ev(`document.querySelector('[data-sic-count]')?.textContent ?? '0'`)).replace(/\D/g, "")) === before + 1)));
  check("…and the list can be downloaded", (await admin.ev(`fetch('/api/sic-codes').then((r) => r.text())`)).startsWith("SIC Code,SIC Description"));
} finally {
  sql(`delete from public.sic_codes where description like ${lit(`${TAG}%`)}`);
  sql(`delete from public.agencies where name = 'Quillfeather Casualty'`);
  browser.close();
  sql(`delete from public.lead_notes where lead_id in (select id from public.leads where project_id = ${project})`);
  sql(`delete from public.insurance_details where lead_id in (select id from public.leads where project_id = ${project})`);
  sql(`delete from public.leads where project_id = ${project}`);
  sql(`delete from public.appointments where lead_id in (select id from public.leads where project_id = ${apptProject})`);
  sql(`delete from public.leads where project_id = ${apptProject}`);
  sql(`delete from public.import_batches where project_id = ${apptProject}`);
  sql(`delete from public.projects where id = ${apptProject}`);
  sql(`delete from public.import_batches where project_id = ${project}`);
  sql(`delete from public.activity_log where created_at > now() - interval '10 minutes' and action like 'import%'`);
  sql(`delete from public.projects where id = ${project}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("imports");
