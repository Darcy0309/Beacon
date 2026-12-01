/**
 * The Calendar by Sales Rep (Sean, Nov 2026: "add a sales rep filter to the Admin-Calendar page and default it to the
 * admin/sales rep that is signed in… days that could have 20+ appts from all clients"): an administrator with clients
 * of their own starts on theirs; All Sales Reps shows everyone's, kept in the address as the month changes; another
 * rep picked shows that rep's; the project calendars offered are the rep's.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/calendar-rep.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `CRP ${Date.now()}`;
const userId = (email) => Number(sql(`select id from public.users where email=${lit(email)}`));
const [ADMIN, MIKE, SEAN] = [userId("admin@beacon.test"), userId("mike@beacon.test"), userId("sean@beacon.test")];
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const today = sql("select (now() at time zone public.business_tz())::date");
const made = [];
const client = (who, rep) => {
  const co = Number(sql(`insert into public.companies (name, sales_rep_id) values (${lit(`${TAG} ${who} Agency`)}, ${rep}) returning id`));
  const pr = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} ${who} Appts`)}, ${co}, ${typeId("APPT")}, 1) returning id`));
  const lead = Number(sql(`insert into public.leads (company_name, project_id, assigned_user_id, stage) values (${lit(`${TAG} ${who} Business`)}, ${pr}, ${SEAN}, 'appt') returning id`));
  sql(`insert into public.appointments (lead_id, user_id, project_id, appt_date, appt_time) values (${lead}, ${SEAN}, ${pr}, ${lit(today)}, '10:00 AM')`);
  made.push({ co, pr, lead });
  return pr;
};
const MINE = client("Mine", ADMIN);
const THEIRS = client("Mikes", MIKE);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 1200 });
  const ours = () => admin.ev(`[...document.querySelectorAll('[data-month-list] [data-list-row]')].map((r) => r.innerText).filter((t) => t.includes(${JSON.stringify(TAG)})).map((t) => t.includes('Mine') ? 'mine' : 'mikes').sort()`);

  section("Starts on the signed-in administrator's own clients");
  await admin.go(`/calendar?view=month&d=${today}`, 6000);
  check("only their client's appointment", JSON.stringify(await until(async () => { const o = await ours(); return o.length ? o : null; })) === JSON.stringify(["mine"]), JSON.stringify(await ours()));
  const adminName = sql(`select first_name from public.users where id = ${ADMIN}`);
  const repShown = await admin.ev(`document.querySelector('[data-calendar-picker] [data-param="rep"]')?.innerText ?? ''`);
  check("…the Sales Rep filter says whose: theirs", repShown.includes(adminName), repShown);
  const projectOptions = async () => {
    await admin.pointer('[data-calendar-picker] [data-param="project"]');
    return until(() => admin.ev(`(() => { const o = [...document.querySelectorAll('[role="menuitem"], [role="option"], [role="menuitemradio"]')].map((x) => x.textContent.trim()); return o.length ? o : null; })()`));
  };

  section("All Sales Reps: everyone's, kept as the month changes");
  await admin.go(`/calendar?rep=all&view=month&d=${today}`, 6000);
  check("both clients' appointments", JSON.stringify(await until(async () => { const o = await ours(); return o.length === 2 ? o : null; })) === JSON.stringify(["mikes", "mine"]), JSON.stringify(await ours()));
  check("…next month's link keeps All", /rep=all/.test((await admin.ev(`document.querySelector('a[aria-label="Next month"]')?.getAttribute('href')`)) ?? ""));

  section("Another rep picked");
  await admin.go(`/calendar?rep=${MIKE}&view=month&d=${today}`, 6000);
  check("only that rep's client", JSON.stringify(await until(async () => { const o = await ours(); return o.length ? o : null; })) === JSON.stringify(["mikes"]), JSON.stringify(await ours()));
  const opts = await projectOptions().catch(() => null);
  check("…the project calendars offered are theirs", Boolean(opts?.length) && opts.some((o) => o.includes(`${TAG} Mikes`)) && !opts.some((o) => o.includes(`${TAG} Mine`)), JSON.stringify((opts ?? []).filter((o) => o.includes(TAG))));
} finally {
  browser.close();
  for (const m of made) {
    sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
    sql(`delete from public.appointments where project_id = ${m.pr}`);
    sql(`delete from public.leads where id = ${m.lead}`);
    sql(`delete from public.projects where id = ${m.pr}`);
    sql(`delete from public.companies where id = ${m.co}`);
  }
}

finish("calendar by sales rep");
