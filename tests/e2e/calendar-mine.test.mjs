/**
 * An account manager's Calendar (Sean, Dec 2026: logged in as David, his calendar showed Jen's appointments on the
 * projects they share: "it should only be the appointments and reminders and stuff that apply to him"): the ones they
 * set, and any handed over to them; a project's calendar picked shows all of its, to see what else is booked. Their
 * call-back reminders on it too ("reminders would be great"). And confirming another's appointment, refused: David
 * "thought he'd get the pay for it".
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/calendar-mine.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `CMN ${Date.now()}`;
const id = (email) => Number(sql(`select id from public.users where email = ${lit(email)}`));
const [DAVID, JEN, MIKE] = [id("sean@beacon.test"), id("rachel@beacon.test"), id("mike@beacon.test")];
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const today = sql("select (now() at time zone public.business_tz())::date");
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Elliott`)}) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${P}, ${DAVID}), (${P}, ${JEN})`);
const appt = (name, setter, followUp = null) => {
  const lead = Number(sql(`insert into public.leads (company_name, project_id, stage) values (${lit(`${TAG} ${name}`)}, ${P}, 'appt') returning id`));
  sql(`insert into public.appointments (lead_id, user_id, follow_up_user_id, project_id, set_project_id, appt_date, appt_time) values (${lead}, ${setter}, ${followUp ?? "null"}, ${P}, ${P}, ${lit(today)}, '10:00 AM')`);
};
appt("Shawnee Power", DAVID);
appt("Ace Electric", JEN);
appt("Handed Over", MIKE, DAVID);
const CALLBACK = Number(sql(`insert into public.leads (company_name, project_id, stage) values (${lit(`${TAG} Call Me Back`)}, ${P}, 'appt') returning id`));
sql(`insert into public.reminders (user_id, lead_id, remind_at, note) values (${DAVID}, ${CALLBACK}, ((${lit(today)}::date + time '14:00') at time zone public.business_tz()), 'owner back at 2')`);
const asDavid = (q) => sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from public.users where email = 'sean@beacon.test'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated; ${q}; rollback;`);

const browser = await launchBrowser();
try {
  const david = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1500, height: 1100 });
  const ours = () => david.ev(`[...document.querySelectorAll('[data-month-list] [data-list-row]')].map((r) => r.innerText).filter((t) => t.includes(${JSON.stringify(TAG)})).map((t) => t.match(/(Shawnee Power|Ace Electric|Handed Over)/)?.[1]).sort().join()`);

  section("His Calendar: his own");
  await david.go(`/calendar?view=month&d=${today}`, 6000);
  check("the one he set and the one handed to him, not Jen's", (await until(async () => (await ours()) || null)) === "Handed Over,Shawnee Power", await ours());
  check("…and it says so", /The appointments you set, and any handed to you/.test(await david.ev(`document.querySelector('[data-calendar-mine]')?.innerText ?? ''`)));

  section("His call-back reminders");
  await david.click(`[data-day-reminded]`);
  const row = await until(() => david.ev(`document.querySelector('[data-reminder-row]')?.innerText.replace(/\\s+/g, ' ') ?? null`));
  check("today has his reminder, its time and the lead to call", /2:00 PM · Call back: .*Call Me Back/.test(row ?? "") && /owner back at 2/.test(row ?? ""), row);
  check("…a link to the lead", (await david.ev(`document.querySelector('[data-reminder-row]')?.getAttribute('href')`)) === `/leads/${CALLBACK}`);
  await david.go(`/calendar?view=day&d=${today}`, 6000);
  check("…and at 2 PM on the day", /Call Me Back/.test((await until(() => david.ev(`document.querySelector('[data-calendar-reminder]')?.title ?? null`))) ?? ""));

  section("Another's appointment: not his to confirm");
  const jens = Number(sql(`select id from public.leads where company_name = ${lit(`${TAG} Ace Electric`)}`));
  const confirm = sql("select id from public.call_results where project_type = 'APPT' and effect = 'confirm' order by sort_order limit 1");
  let refused = "";
  try { asDavid(`select public.record_call_result(p_lead_id => ${jens}, p_result_id => ${confirm})`); } catch (e) { refused = String(e.stderr ?? e.message); }
  check("Jen's: refused, no pay", /Only the manager who set this appointment/.test(refused) && sql(`select count(*) from public.pay_events where lead_id = ${jens}`) === "0", refused.slice(0, 160));
  const handed = Number(sql(`select id from public.leads where company_name = ${lit(`${TAG} Handed Over`)}`));
  check("…the one handed to him: his to confirm", /Appointment-Confirmed/.test(asDavid(`select public.record_call_result(p_lead_id => ${handed}, p_result_id => ${confirm})`)));

  section("The project's calendar picked: all of it");
  await david.go(`/calendar?project=${P}&view=month&d=${today}`, 6000);
  check("Jen's too, to see what else is booked", (await until(async () => ((await ours()).split(",").length === 3 ? await ours() : null))) === "Ace Electric,Handed Over,Shawnee Power", await ours());

  section("An administrator: every one, as before");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 1100 });
  await admin.go(`/calendar?rep=all&view=month&d=${today}`, 6000);
  const all = await until(async () => { const t = await admin.ev(`[...document.querySelectorAll('[data-month-list] [data-list-row]')].filter((r) => r.innerText.includes(${JSON.stringify(TAG)})).length`); return t === 3 ? t : null; });
  check("all three", all === 3, String(all));
} finally {
  browser.close();
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.reminders where lead_id = ${CALLBACK}`);
  sql(`delete from public.appointments where project_id = ${P}`);
  sql(`delete from public.leads where project_id = ${P}`);
  sql(`delete from public.project_assignments where project_id = ${P}`);
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("calendar mine");
