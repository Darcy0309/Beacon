/**
 * Contracts & Profit (Sean, Dec 2026): a paid-in-advance client's program (15 appointments at $80 and a $399 setup:
 * $1,599), what came in, what was delivered and what it cost in pay, and the profit; each manager's pay and what they
 * delivered; from the project's start. Administrators only.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/profit-report.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `PR ${Date.now()}`;
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const today = sql("select (now() at time zone public.business_tz())::date");
const start = sql(`select (${lit(today)}::date - 10)::text`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Strong Tower`)}) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, start_date, bill_appointment_rate)
  values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1, ${lit(start)}, 80) returning id`));
sql(`insert into public.project_funding (project_id, plan, appts, appts_included, setup_fee, payments, first_due) values (${P}, 'advance', 15, true, 399, 1, ${lit(start)})`);
sql(`insert into public.project_payments (project_id, kind, seq, label, due_date, amount, appts, fees, paid_at)
  values (${P}, 'installment', 1, 'Paid in advance', ${lit(start)}, 1599, 15, 399, now() - interval '2 days')`);
// One appointment set and paid for: Sean's $30.
const LEAD = Number(sql(`insert into public.leads (company_name, project_id, assigned_user_id) values (${lit(`${TAG} Business`)}, ${P}, ${SEAN}) returning id`));
const APPT = Number(sql(`insert into public.appointments (lead_id, user_id, project_id, set_project_id, appt_date, appt_time) values (${LEAD}, ${SEAN}, ${P}, ${P}, ${lit(today)}, '10:00 AM') returning id`));
sql(`insert into public.call_records (lead_id, project_id, user_id, call_date) values (${LEAD}, ${P}, ${SEAN}, now() - interval '1 day')`);
sql(`insert into public.pay_events (user_id, project_id, lead_id, appointment_id, kind, amount) values (${SEAN}, ${P}, ${LEAD}, ${APPT}, 'appointment', 30)`);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1600, height: 1100 });
  const row = (sel) => admin.ev(`document.querySelector('${sel}')?.innerText.replace(/\\s+/g, ' ') ?? null`);

  section("A paid-in-advance program, this year");
  await admin.go(`/reports/profit?client=${company}`, 8000);
  const project = await until(() => row(`[data-profit-project="${P}"]`), { timeout: 15000 });
  check("its contract: $1,599, the appointments and the fee apart", /\$1,599 \$1,200 appts · \$399 fees/.test(project ?? ""), project);
  check("…received in full, nothing owed", /\$1,599 \$0 /.test(project ?? ""), project);
  check("…one appointment delivered at $80, and the setup fee", /\$80 0 leads · 1 appts \$399 setup \$399/.test(project ?? ""), project);
  check("…$30 production pay", /\$30 \$0/.test(project ?? ""), project);
  check("…profit on delivered: $80 + $399 - $30", /\$449/.test(project ?? ""), project);
  check("…and on received: $1,599 - $30", /\$1,569/.test(project ?? ""), project);
  const person = await row(`[data-profit-person="${SEAN}"]`);
  check("the manager: their pay, their appointment, its cost", /Sean/.test(person ?? "") && /\$30/.test(person ?? ""), person);

  section("From the project's start");
  const since = await admin.ev(`document.querySelector('[data-profit-period="Since start"]')?.getAttribute('href') ?? null`);
  check("a Since start choice, from its start date", (since ?? "").includes(`from=${start}`) && (since ?? "").includes(`client=${company}`), since);

  section("Administrators only");
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1200, height: 900 });
  await sean.go("/reports/profit", 5000);
  check("a manager can't open it", !(await sean.ev(`!!document.querySelector('[data-profit-report]')`)));
} finally {
  browser.close();
  sql(`delete from public.pay_events where project_id = ${P}`);
  sql(`delete from public.call_records where project_id = ${P}`);
  sql(`delete from public.appointments where project_id = ${P}`);
  sql(`delete from public.leads where project_id = ${P}`);
  sql(`delete from public.project_payments where project_id = ${P}`);
  sql(`delete from public.project_funding where project_id = ${P}`);
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("contracts and profit");
