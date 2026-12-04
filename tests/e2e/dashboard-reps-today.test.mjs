/**
 * The administrator's Appointments by Rep, today's (Sean, Dec 2026: "it's counting all of the old appts loaded up and
 * the tile can't be filtered to know the time period… change this tile to only show appts set 'Today'"): each manager's
 * appointments set today, as Daily Production counts them; an old one loaded from the old system not among them.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/dashboard-reps-today.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `ART ${Date.now()}`;
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
const result = Number(sql("select id from public.call_results where project_type = 'APPT' and name = 'Appointment'"));
const lead = (name) => Number(sql(`insert into public.leads (company_name, project_id, assigned_user_id, stage) values (${lit(`${TAG} ${name}`)}, ${APPT}, ${SEAN}, 'appt') returning id`));

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 1100 });
  const card = () => admin.ev(`(() => { const c = document.querySelector('[data-reps-card]'); if (!c) return null;
    const rows = [...c.querySelectorAll('[data-list-row]')].map((r) => [r.querySelector('span')?.textContent.trim(), r.querySelector('.tabular-nums')?.textContent.trim()]);
    return { kind: c.dataset.repsCard, title: c.querySelector('.eyebrow')?.textContent ?? '', rows }; })()`);
  const seanSet = async () => {
    const c = await card();
    return Number(c?.rows.find(([name]) => name === "Sean Fitzgerald")?.[1] ?? 0);
  };
  const open = async () => { await admin.go("/", 5000); await until(() => card(), { timeout: 15000 }); await sleep(1500); };

  section("Today's, by rep");
  await open();
  const c = await card();
  check("named for today", c?.kind === "today" && /Today/i.test(c.title), JSON.stringify(c));
  const before = await seanSet();

  // An appointment loaded from the old system, set long ago.
  const old = lead("Old Loaded");
  sql(`insert into public.appointments (lead_id, user_id, project_id, appt_date, appt_time, appt_create_date) values (${old}, ${SEAN}, ${APPT}, '2025-03-10', '10:00 AM', '2025-03-01')`);
  // One set today, as a call makes it.
  const now = lead("Set Today");
  const call = Number(sql(`insert into public.call_records (lead_id, project_id, user_id, call_date, result_id, call_result, stage) values (${now}, ${APPT}, ${SEAN}, now(), ${result}, 'Appointment', 'appt') returning id`));
  const appt = Number(sql(`insert into public.appointments (lead_id, user_id, project_id, appt_date, appt_time, qa_status, call_record_id)
    values (${now}, ${SEAN}, ${APPT}, (now() at time zone public.business_tz())::date + 2, '1:00 PM', 'pending', ${call}) returning id`));
  sql(`update public.call_records set appointment_id = ${appt} where id = ${call}`);
  // Its pay, as the call records it: what Daily Production counts an appointment set by.
  sql(`insert into public.pay_events (user_id, project_id, lead_id, appointment_id, call_record_id, kind, amount) values (${SEAN}, ${APPT}, ${now}, ${appt}, ${call}, 'appointment', 40)`);

  await open();
  const after = await seanSet();
  check("one set today: one more for its rep", after === before + 1, `${before} -> ${after}`);
  check("…the old one loaded not counted", after - before === 1);
} finally {
  browser.close();
  const like = lit(`${TAG}%`);
  sql(`delete from public.pay_events where lead_id in (select id from public.leads where company_name like ${like})`);
  sql(`update public.call_records set appointment_id = null where lead_id in (select id from public.leads where company_name like ${like})`);
  sql(`delete from public.appointments where lead_id in (select id from public.leads where company_name like ${like})`);
  sql(`delete from public.call_records where lead_id in (select id from public.leads where company_name like ${like})`);
  sql(`delete from public.leads where company_name like ${like}`);
  sql(`delete from public.projects where id = ${APPT}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("dashboard appointments by rep today");
