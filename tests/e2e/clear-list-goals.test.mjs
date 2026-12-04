/**
 * Two things Sean asked for (Dec 2026).
 *
 * Clear list: "the option to delete/extract a list from a current project… all of the original project
 * info/goals/pay structure, etc would be in place and just need to import the new list". The names still to call
 * go; those closed out only when ticked; the names it sent on to its appointment project stay; restored as one under
 * Settings › Deleted records.
 *
 * An appointment project's goals, the total of its lead projects' ("Can you setup the system to where an appt
 * project's lead and appt goals update automatically based on the goals of the lead projects that are promoting to
 * it?"): added up as lead projects are added and changed; the appointment project's form says so and won't take them.
 * Only the kinds its lead projects set (Dec 2026: "it won't let me change these… need to be able to change the
 * appointment goals"): a lead project with a lead goal alone leaves the appointment goals the appointment project's own.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/clear-list-goals.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `CLG ${Date.now()}`;
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const closedResult = sql("select id from public.call_results where project_type = 'DBDV' and not viable and effect = 'none' order by sort_order limit 1");
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Direct Insurance`)}) returning id`));
const project = (name, type, extra = "") => Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id${extra ? `, ${extra.split("=")[0]}` : ""})
  values (${lit(`${TAG} ${name}`)}, ${company}, ${typeId(type)}, 1${extra ? `, ${extra.split("=")[1]}` : ""}) returning id`));
const APPT = project("Appts", "APPT");
const L1 = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id, lead_goal, appt_goal)
  values (${lit(`${TAG} Lead 1`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}, 100, 10) returning id`));
const name = (who, extra = {}) => Number(sql(`insert into public.leads (company_name, project_id${extra.source ? ", source_project_id" : ""}${extra.result ? ", result_id" : ""})
  values (${lit(`${TAG} ${who}`)}, ${extra.project ?? L1}${extra.source ? `, ${extra.source}` : ""}${extra.result ? `, ${extra.result}` : ""}) returning id`));
const STILL = [name("Still A"), name("Still B"), name("Still C")];
const CLOSED = name("Closed D", { result: closedResult });
const SENT = name("Sent E", { project: APPT, source: L1 });
const goals = () => sql(`select lead_goal || '/' || appt_goal from public.projects where id = ${APPT}`);
const gone = () => sql(`select count(*) from public.leads where project_id = ${L1} and deleted_at is not null`);
let L2 = null;
// An appointment project whose lead project has a lead goal and no appointment goal.
const APPT2 = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_goal) values (${lit(`${TAG} Appts Two`)}, ${company}, ${typeId("APPT")}, 1, 100) returning id`));
const L3 = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id, lead_goal)
  values (${lit(`${TAG} Lead 3`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT2}, 200) returning id`));

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 1100 });

  section("An appointment project's goals: its lead projects' added up");
  check("one lead project: its goals", goals() === "100/10", goals());
  L2 = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id, lead_goal, appt_goal)
    values (${lit(`${TAG} Lead 2`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}, 50, 5) returning id`));
  check("another added: both", goals() === "150/15", goals());
  sql(`update public.projects set lead_goal = 80 where id = ${L2}`);
  check("one's goal changed: the total follows", goals() === "180/15", goals());
  sql(`update public.projects set lead_goal = 1, appt_goal = 1 where id = ${APPT}`);
  check("the appointment project's own put back to the total", goals() === "180/15", goals());

  await admin.go(`/projects/${APPT}`, 6000);
  await admin.click("[data-edit-project]");
  const form = await until(() => admin.ev(`(() => { const i = document.querySelector('[data-lead-goal]'); return i ? { value: i.value, readOnly: i.readOnly, hint: i.closest('[data-field], div')?.parentElement?.innerText ?? '' } : null; })()`), { timeout: 8000 });
  check("its form: the totals, not to be typed over", form?.value === "180" && form?.readOnly === true, JSON.stringify(form));
  const said = await admin.ev(`document.querySelector('[role=dialog] form')?.innerText.replace(/\\s+/g, ' ') ?? ''`);
  check("…and says where they come from", said.includes("Added up from its lead projects") && said.includes(`${TAG} Lead 1`) && said.includes(`${TAG} Lead 2`), said.slice(0, 300));
  await admin.key("Escape");

  section("Only the kinds its lead projects set");
  await admin.go(`/projects/${APPT2}`, 6000);
  await admin.click("[data-edit-project]");
  const field = (sel) => admin.ev(`(() => { const i = document.querySelector('${sel}'); return i ? { value: i.value, readOnly: i.readOnly } : null; })()`);
  const lead = await until(() => field("[data-lead-goal]"), { timeout: 8000 });
  check("the lead goal: its lead project's, not to be typed over", lead?.value === "200" && lead.readOnly === true, JSON.stringify(lead));
  const appt = await field("[data-appt-goal]");
  check("the appointment goal: its own, to change", appt?.value === "100" && appt.readOnly === false && (await field("[data-appt-goal-month]"))?.readOnly === false, JSON.stringify(appt));
  await admin.fill("[data-appt-goal]", "150");
  await admin.click('[role=dialog] button[type=submit]');
  check("…changed and saved", Boolean(await until(() => sql(`select appt_goal from public.projects where id = ${APPT2}`) === "150" || null, { timeout: 10000 })),
    sql(`select appt_goal from public.projects where id = ${APPT2}`));
  check("…the lead goal still its lead project's", sql(`select lead_goal from public.projects where id = ${APPT2}`) === "200");

  section("Clear list: the project kept, ready for a new list");
  await admin.go(`/projects/${L1}`, 6000);
  await admin.click("[data-clear-list-open]");
  const asked = await until(() => admin.ev(`(() => { const d = document.querySelector('[data-clear-list]'); return d && d.querySelector('[data-clear-still]') ? d.innerText.replace(/\\s+/g, ' ') : null; })()`), { timeout: 10000 });
  check("counts what goes: the names still to call", /\b3 names still to call/.test(asked ?? ""), asked);
  check("…those closed out only if ticked", /Also the 1 name already called and closed out/.test(asked ?? "") && /Clear 3 names/i.test(asked ?? ""), asked);
  check("…and says what stays", /Leads developed and appointments stay/.test(asked ?? ""), asked);
  await admin.click("[data-clear-go]");
  check("cleared: the three still to call", Boolean(await until(() => gone() === "3" || null, { timeout: 10000 })), gone());
  check("…the closed-out one kept, unticked", sql(`select deleted_at is null from public.leads where id = ${CLOSED}`) === "t");
  check("…the name it sent on kept, on the appointment project", sql(`select deleted_at is null from public.leads where id = ${SENT}`) === "t");
  check("…the project itself as it was", sql(`select deleted_at is null and lead_goal = 100 from public.projects where id = ${L1}`) === "t");
  check("…in the activity log", sql(`select count(*) from public.activity_log where action = 'project.clear_list' and entity_id = ${L1}`) === "1");

  await admin.click("[data-clear-list-open]");
  await until(() => admin.ev(`!!document.querySelector('[data-clear-list] [data-clear-closed]')`), { timeout: 10000 });
  await admin.click("[data-clear-list] [data-clear-closed]");
  check("ticked: the closed-out ones too", /Clear 1 name\b/i.test(await admin.ev(`document.querySelector('[data-clear-go]')?.innerText ?? ''`)));
  await admin.click("[data-clear-go]");
  check("…cleared", Boolean(await until(() => gone() === "4" || null, { timeout: 10000 })), gone());

  section("Restored as one, under Settings › Deleted records");
  const clears = sql(`select string_agg(id::text, ',' order by id) from public.list_clears where project_id = ${L1}`).split(",");
  await admin.go("/settings/trash", 6000);
  const row = await until(() => admin.ev(`document.querySelector('[data-deleted="list_clears:${clears[0]}"]')?.innerText.replace(/\\s+/g, ' ') ?? null`));
  check("each clear listed once, its names counted with it", /List cleared/.test(row ?? "") && /3 records went with it/.test(row ?? "") && /Cleared list/.test(row ?? ""), row);
  await admin.click(`[data-deleted="list_clears:${clears[0]}"] [data-restore]`);
  await until(() => admin.ev(`!!document.querySelector('[data-confirm-dialog]')`));
  await admin.click("[data-confirm-dialog] [data-confirm]");
  check("restored: the three back", Boolean(await until(() => gone() === "1" || null, { timeout: 10000 })), gone());
  check("…and off the deleted list", Boolean(await until(() => admin.ev(`!document.querySelector('[data-deleted="list_clears:${clears[0]}"]')`))));
} finally {
  browser.close();
  const projects = [APPT, L1, L2, APPT2, L3].filter(Boolean).join(",");
  sql(`delete from public.list_clears where project_id in (${projects})`);
  sql(`delete from public.activity_log where entity = 'project' and entity_id in (${projects})`);
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`update public.projects set appt_project_id = null where id in (${projects})`);
  sql(`delete from public.projects where id in (${projects})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("clear list and appointment goals");
