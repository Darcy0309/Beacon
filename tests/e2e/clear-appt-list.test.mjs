/**
 * Clear an appointment project's list (Sean, Dec 2026: "I need a way to clear lists from appt projects too (with
 * warning that it will remove all leads from all tied projects)"): every name and appointment on it and on each DB
 * dev project tied to it, the projects kept; named one by one and ticked before it goes; restored as one.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/clear-appt-list.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `CAL ${Date.now()}`;
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Mutual`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
const L1 = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id) values (${lit(`${TAG} Lead One`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}) returning id`));
const L2 = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id) values (${lit(`${TAG} Lead Two`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}) returning id`));
// Another client's project, not tied: left alone.
const OTHER = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Elsewhere`)}, ${company}, ${typeId("DBDV")}, 1) returning id`));
const name = (who, project) => Number(sql(`insert into public.leads (company_name, project_id) values (${lit(`${TAG} ${who}`)}, ${project}) returning id`));
const SET = name("Set", APPT);
name("Hot", APPT);
name("Still A", L1); name("Still B", L1); name("Still C", L2);
name("Stays", OTHER);
const APPT_ROW = Number(sql(`insert into public.appointments (lead_id, project_id, appt_date, appt_time) values (${SET}, ${APPT}, current_date + 3, '10:00 AM') returning id`));
const left = () => sql(`select string_agg(project_id::text || ':' || n, ',' order by project_id) from (select project_id, count(*) n from public.leads
  where project_id in (${APPT}, ${L1}, ${L2}, ${OTHER}) and deleted_at is null group by 1) c`);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 1100 });

  section("On an appointment project: Clear list, with its warning");
  await admin.go(`/projects/${APPT}`, 6000);
  check("the button is there", Boolean(await until(() => admin.ev(`!!document.querySelector('[data-clear-list-open]')`), { timeout: 10000 })));
  await admin.click("[data-clear-list-open]");
  const asked = await until(() => admin.ev(`(() => { const d = document.querySelector('[data-clear-appt]'); return d && d.querySelector('[data-clear-total]') ? d.innerText.replace(/\\s+/g, ' ') : null; })()`), { timeout: 10000 });
  check("warns every tied project loses its names", /every name and appointment/i.test(asked ?? "") && /2 projects tied to it/.test(asked ?? ""), asked);
  check("…names each, with its count", asked?.includes(`${TAG} Appts 2 names`) && asked?.includes(`${TAG} Lead One 2 names`) && asked?.includes(`${TAG} Lead Two 1 name`), asked);
  check("…not another project", !asked?.includes("Elsewhere"));
  check("…the total: 5 names and the appointment", /5 names and 1 appointment come off/.test(asked ?? ""), asked);
  check("can't clear until ticked", await admin.ev(`document.querySelector('[data-clear-go]').disabled === true`));
  await admin.click("[data-clear-appt] [data-clear-sure]");
  check("…ticked: it can", Boolean(await until(() => admin.ev(`document.querySelector('[data-clear-go]').disabled === false || null`))));
  await admin.click("[data-clear-go]");
  check("cleared: only the other project's name left", Boolean(await until(() => left() === `${OTHER}:1` || null, { timeout: 15000 })), left());
  check("…the appointment too", sql(`select deleted_via like 'list_clears:%' from public.appointments where id = ${APPT_ROW}`) === "t");
  check("…the projects kept", sql(`select count(*) from public.projects where id in (${APPT}, ${L1}, ${L2}) and deleted_at is null`) === "3");
  check("…in the activity log", sql(`select count(*) from public.activity_log where action = 'project.clear_list' and entity_id = ${APPT}`) === "1");

  section("Restored as one, under Settings › Deleted records");
  const clear = sql(`select id from public.list_clears where project_id = ${APPT}`);
  await admin.go("/settings/trash", 6000);
  const row = await until(() => admin.ev(`document.querySelector('[data-deleted="list_clears:${clear}"]')?.innerText.replace(/\\s+/g, ' ') ?? null`));
  check("listed, saying what it took", /List cleared/.test(row ?? "") && /Every name and appointment/.test(row ?? ""), row);
  // Opened as a CSV (Sean, Dec 2026: "the ability to open up the list in csv and/or restore").
  check("…with its list to download as a CSV", await admin.ev(`document.querySelector('[data-deleted="list_clears:${clear}"] [data-cleared-csv]')?.getAttribute('href') === '/api/list-clears/${clear}/export'`));
  const csv = await admin.ev(`fetch('/api/list-clears/${clear}/export').then(async (r) => r.status + '|' + (r.headers.get('content-disposition') ?? '') + '|' + (await r.text()))`);
  const [status, disposition, text = ""] = String(csv).split("|");
  check("…every name it took, as they were", status === "200" && ["Set", "Hot", "Still A", "Still B", "Still C"].every((w) => text.includes(`${TAG} ${w}`)) && !text.includes(`${TAG} Stays`), `${status} ${text.slice(0, 200)}`);
  check("…named for the project, as cleared", /_cleared_\d{4}-\d{2}-\d{2}\.csv/.test(disposition), disposition);
  const manager = await (await browser.newContext({ as: "sean@beacon.test" })).newPage();
  await manager.go("/", 4000);
  check("…not for a manager", (await manager.ev(`fetch('/api/list-clears/${clear}/export').then((r) => r.status)`)) === 403);
  await admin.click(`[data-deleted="list_clears:${clear}"] [data-restore]`);
  await until(() => admin.ev(`!!document.querySelector('[data-confirm-dialog]')`));
  await admin.click("[data-confirm-dialog] [data-confirm]");
  check("restored: every name back where it was", Boolean(await until(() => left() === `${APPT}:2,${L1}:2,${L2}:1,${OTHER}:1` || null, { timeout: 10000 })), left());
  check("…the appointment too", sql(`select deleted_at is null from public.appointments where id = ${APPT_ROW}`) === "t");

  section("Only an administrator");
  let refused = "";
  try {
    sql(`set role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: sql("select auth_id from public.users where email = 'sean@beacon.test'"), role: "authenticated", aal: "aal2" }))}, false);
      select public.clear_appt_list(${APPT});`);
  } catch (err) { refused = String(err.message ?? err); }
  check("a manager is refused", /administrator/i.test(refused) && left() === `${APPT}:2,${L1}:2,${L2}:1,${OTHER}:1`, refused.slice(0, 160));
} finally {
  browser.close();
  const projects = [APPT, L1, L2, OTHER].join(",");
  sql(`delete from public.appointments where id = ${APPT_ROW}`);
  sql(`delete from public.list_clears where project_id in (${projects})`);
  sql(`delete from public.activity_log where entity = 'project' and entity_id in (${projects})`);
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`update public.projects set appt_project_id = null where id in (${projects})`);
  sql(`delete from public.projects where id in (${projects})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("clear an appointment project's list");
