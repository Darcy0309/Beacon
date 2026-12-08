/**
 * X-Dates by Month (Sean, Dec 2026, a video of the admin side):
 *   - "I need this to default to sales rep instead of all. So Mike and I will start off… only seeing… the accounts that
 *     we have": the signed-in Sales Rep's clients to begin with, "All" a choice
 *   - "So this section would have the months laid out this way with the information below it": the renewals table with
 *     the months across, as the Pipeline by Month
 *   - "every header row on a report is locked for scrolling": the Pipeline Report's too
 *   - "add another filter for status, whether it's active, paused, closed, and the default would be active"
 *
 * Puts back what it changed; removes what it made.
 *
 *   node tests/run.mjs tests/e2e/xdates-defaults.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `XDD ${Date.now()}`;
const ADMIN = Number(sql("select id from public.users where email='admin@beacon.test'"));
const SEAN = Number(sql("select id from public.users where email='sean@beacon.test'"));
const typeId = sql("select id from public.project_types where code='APPT'");
const status = (n) => Number(sql(`select id from public.project_statuses where name = ${lit(n)}`));
const today = sql("select (now() at time zone public.business_tz())::date");
const nextMonth = Number(sql(`select extract(month from ('${today}'::date + interval '1 month'))::int`));
const mineCo = Number(sql(`insert into public.companies (name, sales_rep_id) values (${lit(`${TAG} Mine`)}, ${ADMIN}) returning id`));
const otherCo = Number(sql(`insert into public.companies (name, sales_rep_id) values (${lit(`${TAG} Theirs`)}, ${SEAN}) returning id`));
const project = (name, co, st) => Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} ${name}`)}, ${co}, ${typeId}, ${st}) returning id`));
const MINE = project("Mine Active", mineCo, status("Active"));
const PAUSED = project("Mine Paused", mineCo, status("Paused"));
const THEIRS = project("Theirs Active", otherCo, status("Active"));
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${MINE}, ${SEAN}), (${PAUSED}, ${SEAN}), (${THEIRS}, ${SEAN})`);
const viable = sql("select id from public.call_results where project_type = 'APPT' and viable and callable and coalesce(effect, '') not in ('appointment', 'confirm') order by id limit 1");
for (const p of [MINE, PAUSED, THEIRS]) {
  const id = Number(sql(`insert into public.leads (company_name, project_id, assigned_user_id, result_id, stage) values (${lit(`${TAG} Name ${p}`)}, ${p}, ${SEAN}, ${viable}, 'appt') returning id`));
  sql(`insert into public.insurance_details (lead_id, ultimate_xdate) values (${id}, make_date(extract(year from '${today}'::date)::int + 1, ${nextMonth}, 12))`);
}

const browser = await launchBrowser();
const when = (page, expr, timeout = 25000) => until(() => page.ev(expr), { timeout });
const rows = (page) => page.ev(`[...document.querySelectorAll('[data-pipeline-project]')].map((a) => a.textContent.trim()).filter((t) => t.startsWith(${JSON.stringify(TAG)})).sort().join(' | ')`);
// The filter bar's text, a label then its choice a line ("SALES REP\nDarcy (me)").
const pick = async (page, name) => {
  const lines = String(await page.ev("document.querySelector('[data-xdate-filters]')?.innerText ?? ''")).split("\n").map((t) => t.trim());
  const at = lines.findIndex((t) => t.toLowerCase() === name.toLowerCase());
  return at < 0 ? null : lines[at + 1] ?? null;
};

try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 900 });

  section("A Sales Rep's own clients, active projects, to begin with");
  await admin.go("/reports/x-dates", 6000);
  await when(admin, "!!document.querySelector('[data-pipeline-report]')");
  check("the Sales Rep: the one signed in", /\(me\)/.test((await pick(admin, "Sales Rep")) ?? ""), await pick(admin, "Sales Rep"));
  check("the Status: Active", (await pick(admin, "Status")) === "Active", await pick(admin, "Status"));
  check("the Pipeline Report: their client's active project alone", (await rows(admin)) === `${TAG} Mine Active`, await rows(admin));

  await admin.go("/reports/x-dates?rep=all&status=all", 6000);
  await when(admin, "!!document.querySelector('[data-pipeline-report]')");
  check("All and All: every client's, paused ones too", (await rows(admin)) === [`${TAG} Mine Active`, `${TAG} Mine Paused`, `${TAG} Theirs Active`].sort().join(" | "), await rows(admin));
  check("…kept in the months' links", (await admin.ev(`[...document.querySelectorAll('a[href*="/reports/x-dates?"]')].some((a) => /rep=all/.test(a.href) && /status=all/.test(a.href))`)) === true);
  await admin.go(`/reports/x-dates?status=${status("Paused")}&rep=all`, 6000);
  await when(admin, "!!document.querySelector('[data-pipeline-report]')");
  check("Paused: the paused one alone", (await rows(admin)) === `${TAG} Mine Paused`, await rows(admin));

  section("The renewals with the months across");
  await admin.go("/reports/x-dates?months=all&rep=all", 6000);
  await when(admin, "!!document.querySelector('[data-xdate-table]')");
  const head = await admin.ev("[...document.querySelectorAll('[data-xdate-table] thead th')].map((t) => t.textContent.trim()).filter(Boolean).slice(0, 4).join(',')");
  check("months as columns, the total first", head === "Total,Jan,Feb,Mar", head);
  const rowsDown = await admin.ev("[...document.querySelectorAll('[data-xdate-table] [data-xdate-row]')].map((r) => r.dataset.xdateRow).join(',')");
  check("…the figures down: total, off the list, appointments, viable left", rowsDown === "total,resolved,appointment,viable", rowsDown);
  check("…each number still opens its names", (await admin.ev(`!!document.querySelector('[data-xdate-table] a[aria-label^="${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][nextMonth - 1]}:"]')`)) === true);

  section("The Pipeline Report's header row locked");
  check("its header row sticks to the top of its box", (await admin.ev("getComputedStyle(document.querySelector('[data-pipeline-head]')).position")) === "sticky");
  check("…the box scrolls on its own, as the other tables", (await admin.ev("!!document.querySelector('[data-pipeline-report] [data-table-scroll] [data-table-head-follow]')")) === true);
} finally {
  browser.close();
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`delete from public.project_assignments where project_id in (${MINE}, ${PAUSED}, ${THEIRS})`);
  sql(`delete from public.projects where id in (${MINE}, ${PAUSED}, ${THEIRS})`);
  sql(`delete from public.companies where id in (${mineCo}, ${otherCo})`);
}

finish("x-dates defaults");
