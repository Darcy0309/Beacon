/**
 * A program over a lead and an appointment project, its money in two halves (Sean, Dec 2026: the same $3,219 on both
 * of Dark Insurance's projects: "do I need to only put in lead stuff… on the database development project and then the
 * appointments… separately… so there's no duplication"): each form says its half; an appointment project saved with no
 * leads bought opens so again, not refilled from the goal its lead projects give it; "Use a project's details" brings
 * the plan over without the other half, the fees or the contract value.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/funding-halves.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `FH ${Date.now()}`;
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Dark Insurance`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, amount_paid, bill_lead_rate, bill_appointment_rate)
  values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1, 3219, 14, 70) returning id`));
const LEADS = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id, lead_goal, appt_goal, bill_lead_rate, bill_appointment_rate)
  values (${lit(`${TAG} DBDev`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}, 75, 26, 14, 70) returning id`));
sql(`insert into public.project_funding (project_id, plan, leads, appts, appts_included, setup_fee) values (${APPT}, 'advance', 0, 26, true, 349)`);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 1000 });
  const value = (a) => admin.ev(`document.querySelector('[${a}]')?.value ?? null`);
  const open = async (id) => {
    await admin.go(`/projects/${id}`, 6000);
    await admin.click("[data-edit-project]");
    await until(() => admin.ev(`!!document.querySelector('[data-funding-form]')`));
  };

  section("The appointment project: the appointments alone");
  await open(APPT);
  check("saved with no leads bought, it opens with none (its goal is 75)", (await value("data-funding-leads")) === "" && (await value("data-lead-goal")) === "75", `${await value("data-funding-leads")} / ${await value("data-lead-goal")}`);
  check("…its 26 appointments kept", (await value("data-funding-appts")) === "26");
  check("…and it says which half goes here", /only the appointments the client bought/.test(await admin.ev(`document.querySelector('[data-funding-halves]')?.innerText ?? ''`)));
  check("$2,169: 26 at $70 and the $349 fee", /Total \$2,169\.00/.test(await admin.ev(`document.querySelector('[data-funding-preview]')?.innerText ?? ''`)), await admin.ev(`document.querySelector('[data-funding-preview]')?.innerText`));

  section("The lead project: the leads alone");
  await open(LEADS);
  await admin.fill("[data-funding-plan]", "advance");
  await until(() => admin.ev(`!!document.querySelector('[data-funding-leads]')`));
  check("starts from its 75 leads, no appointments", (await value("data-funding-leads")) === "75" && (await value("data-funding-appts")) === "", `${await value("data-funding-leads")} / ${await value("data-funding-appts")}`);
  check("$1,050, so the two come to $3,219", /Total \$1,050\.00/.test(await admin.ev(`document.querySelector('[data-funding-preview]')?.innerText ?? ''`)));
} finally {
  browser.close();
  sql(`delete from public.project_payments where project_id in (${APPT}, ${LEADS})`);
  sql(`delete from public.project_funding where project_id in (${APPT}, ${LEADS})`);
  sql(`delete from public.projects where id = ${LEADS}`);
  sql(`delete from public.projects where id = ${APPT}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("funding halves");
