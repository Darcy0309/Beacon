/**
 * An account manager's Calendar (Sean, Dec 2026: logged in as David, his calendar showed Jen's appointments on the
 * projects they share: "it should only be the appointments and reminders and stuff that apply to him"): the ones they
 * set, and any handed over to them; a project's calendar picked shows all of its, to see what else is booked.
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

const browser = await launchBrowser();
try {
  const david = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1500, height: 1100 });
  const ours = () => david.ev(`[...document.querySelectorAll('[data-month-list] [data-list-row]')].map((r) => r.innerText).filter((t) => t.includes(${JSON.stringify(TAG)})).map((t) => t.match(/(Shawnee Power|Ace Electric|Handed Over)/)?.[1]).sort().join()`);

  section("His Calendar: his own");
  await david.go(`/calendar?view=month&d=${today}`, 6000);
  check("the one he set and the one handed to him, not Jen's", (await until(async () => (await ours()) || null)) === "Handed Over,Shawnee Power", await ours());
  check("…and it says so", /The appointments you set, and any handed to you/.test(await david.ev(`document.querySelector('[data-calendar-mine]')?.innerText ?? ''`)));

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
  sql(`delete from public.appointments where project_id = ${P}`);
  sql(`delete from public.leads where project_id = ${P}`);
  sql(`delete from public.project_assignments where project_id = ${P}`);
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("calendar mine");
