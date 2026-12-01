/**
 * What a project pays, on the call list's banner (Sean, Dec 2026: "add the following text to this top banner when
 * managers open up a project to work (so it shows like it does for Admins)… what that project pays out and what bonus
 * opportunities are"). A project paying nothing says nothing.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/work-rates.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `WR ${Date.now()}`;
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Farm Bureau`)}) returning id`));
const project = (name, code, rates) => {
  const id = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id${rates ? ", lead_rate, appointment_rate, confirmation_rate, special_goal, special_rate" : ""})
    values (${lit(`${TAG} ${name}`)}, ${company}, ${typeId(code)}, 1${rates ? `, ${rates.join(", ")}` : ""}) returning id`));
  sql(`insert into public.project_assignments (project_id, ae_user_id) values (${id}, ${SEAN})`);
  sql(`insert into public.leads (company_name, project_id, assigned_user_id) values (${lit(`${TAG} ${name} Business`)}, ${id}, ${SEAN})`);
  return id;
};
const PAID = project("Appts", "APPT", [8, 30, 5, 3, 5]);
const UNPAID = project("Unpaid", "APPT", null);

const browser = await launchBrowser();
try {
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1440, height: 900 });
  const line = () => sean.ev(`document.querySelector('[data-work-rates]')?.innerText.replace(/\\s+/g, ' ') ?? null`);

  section("A manager's call list says what the project pays");
  await sean.go(`/work/${PAID}`, 6000);
  const said = await until(() => line());
  check("its rates and its Special Pay", /PAYS \$8\.00 A LEAD · \$30\.00 AN APPOINTMENT · \$5\.00 CONFIRMATION PAY · SPECIAL PAY \$5\.00 AN APPOINTMENT AT 3 APPOINTMENTS A PAY PERIOD/i.test(said ?? ""), said);

  section("One paying nothing says nothing");
  await sean.go(`/work/${UNPAID}`, 6000);
  await until(() => sean.ev(`/names left/i.test(document.body.innerText)`));
  check("no pay line", (await line()) === null, await line());
} finally {
  browser.close();
  for (const id of [PAID, UNPAID]) {
    sql(`delete from public.leads where project_id = ${id}`);
    sql(`delete from public.project_assignments where project_id = ${id}`);
    sql(`delete from public.projects where id = ${id}`);
  }
  sql(`delete from public.companies where id = ${company}`);
}

finish("work rates");
