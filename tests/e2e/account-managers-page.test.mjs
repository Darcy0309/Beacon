/**
 * The Account Managers page over days chosen (Sean, Oct 2026): the pay
 * period to begin with, or a day, a week, a month or days of one's own;
 * each manager's leads called (at appointment setting, each once),
 * appointments set, and the appointments and leads of theirs marked invalid,
 * on their row and totalled on the tabs; the hours they worked; what they
 * hold now (leads held, projects not worked in 7 days) as it stands. One
 * figure at a time (Nov 2026): the tab picked ranks the team by it; a number
 * opens its list, a name the manager's card (figures, trend, links).
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/account-managers-page.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `AMP ${Date.now()}`;
const userId = (email) => Number(sql(`select id from public.users where email=${lit(email)}`));
const [SEAN, MIKE] = [userId("sean@beacon.test"), userId("mike@beacon.test")];
const type = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const result = (t, name) => Number(sql(`select id from public.call_results where project_type=${lit(t)} and name=${lit(name)}`));
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${type("APPT")}, 1) returning id`));
// Sean's: the appointment project (worked today) and one he has never called on (not worked in 7 days).
const STALE = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Stale`)}, ${company}, ${type("APPT")}, 1) returning id`));
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${APPT}, ${SEAN}), (${STALE}, ${SEAN})`);
const lead = (name, extra = "") => Number(sql(`insert into public.leads (company_name, project_id, assigned_user_id${extra ? ", dbdv_user_id" : ""})
  values (${lit(`${TAG} ${name}`)}, ${APPT}, ${SEAN}${extra ? `, ${extra}` : ""}) returning id`));

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 1200 });
  // A manager's figures, as their row carries them; the team's total on a tab.
  const ATTR = { called: "called", appts: "appts", "invalid-appts": "invalidAppts", "invalid-leads": "invalidLeads" };
  const figure = (user, name) => admin.ev(`Number(document.querySelector('[data-manager-row="${user}"]')?.dataset[${JSON.stringify(ATTR[name])}] ?? NaN)`);
  const card = async (user) => Object.fromEntries(await Promise.all(Object.keys(ATTR).map(async (n) => [n, await figure(user, n)])));
  const tab = (key) => admin.ev(`(() => { const t = document.querySelector('[data-metric-tab="${key}"]'); return t ? Number(t.dataset.total) : null; })()`);

  section("The pay period, to begin with");
  await admin.go("/account-managers", 5000);
  await until(() => admin.ev(`!!document.querySelector('[data-manager-row="${SEAN}"]')`));
  const switches = await admin.ev(`[...document.querySelectorAll('[data-period-switch="p"] a')].map((a) => [a.textContent.trim(), a.getAttribute('aria-current')])`);
  check("Day, Pay, Week and Month, the pay period chosen", JSON.stringify(switches) === JSON.stringify([["Day", null], ["Pay", "true"], ["Week", null], ["Month", null]]), JSON.stringify(switches));
  check("…a range of one's own beside them", await admin.ev(`!!document.querySelector('[data-manager-custom]')`));
  const tabs = await admin.ev(`[...document.querySelectorAll('[data-metric-tab]')].map((t) => t.dataset.metricTab)`);
  check("a tab for each figure: appointments, developed, called, invalid appointments and leads, hours worked, leads held, projects not worked",
    JSON.stringify(tabs) === JSON.stringify(["appts", "developed", "called", "invalidAppts", "invalidLeads", "hours", "held", "stale"]), JSON.stringify(tabs));
  check("…the team counted beside the days", /\d+ account manager/.test((await admin.ev(`document.querySelector('[data-manager-count]')?.textContent`)) ?? ""));
  const before = { sean: await card(SEAN), mike: await card(MIKE) };

  // Today: Sean calls one lead at appointment setting twice, sets an appointment that is marked invalid,
  // and marks invalid a lead Mike developed.
  const called = lead("Called Twice");
  const bad = lead("Bad Lead", MIKE);
  const call = (l, r) => Number(sql(`insert into public.call_records (lead_id, project_id, user_id, call_date, result_id, stage) values (${l}, ${APPT}, ${SEAN}, now(), ${r}, 'appt') returning id`));
  call(called, result("APPT", "Lead-Left Message"));
  const set = call(called, result("APPT", "Appointment"));
  call(bad, result("APPT", "Lead-Invalid"));
  sql(`insert into public.appointments (lead_id, user_id, project_id, appt_date, appt_time, invalid_at)
    values (${called}, ${SEAN}, ${APPT}, (now() at time zone public.business_tz())::date + 2, '10:00 AM', now())`);
  sql(`insert into public.pay_events (user_id, project_id, lead_id, call_record_id, kind, amount, created_at) values (${SEAN}, ${APPT}, ${called}, ${set}, 'appointment', 40, now())`);

  await admin.go("/account-managers", 5000);
  const after = { sean: await until(async () => { const c = await card(SEAN); return c.called === before.sean.called + 2 ? c : null; }) ?? await card(SEAN), mike: await card(MIKE) };
  check("Sean: the two leads he called, each once", after.sean.called === before.sean.called + 2, JSON.stringify({ before: before.sean, after: after.sean }));
  check("…the appointment he set", after.sean.appts === before.sean.appts + 1, JSON.stringify(after.sean));
  check("…and marked invalid, his", after.sean["invalid-appts"] === before.sean["invalid-appts"] + 1, JSON.stringify(after.sean));
  check("the invalid lead is Mike's, who developed it", after.mike["invalid-leads"] === before.mike["invalid-leads"] + 1 && after.sean["invalid-leads"] === before.sean["invalid-leads"],
    JSON.stringify({ mike: after.mike, sean: after.sean }));
  check("the tabs total them", (await tab("invalidLeads")) >= 1 && (await tab("invalidAppts")) >= 1 && (await tab("called")) >= 2,
    JSON.stringify(await Promise.all(["invalidLeads", "invalidAppts", "called"].map(tab))));

  section("One figure at a time, best first");
  const order = (key) => admin.ev(`[...document.querySelectorAll('[data-manager-row]')].map((r) => Number(r.dataset[${JSON.stringify(key)}]))`);
  const sorted = (a) => a.every((n, i) => i === 0 || a[i - 1] >= n);
  check("appointments to begin with, ranked", await admin.ev(`document.querySelector('[data-metric-shown]')?.dataset.metricShown`) === "appts" && sorted(await order("appts")));
  await admin.click('[data-metric-tab="called"]');
  check("Leads called picked: the team ranked by it", Boolean(await until(async () => (await admin.ev(`document.querySelector('[data-metric-shown]')?.dataset.metricShown`)) === "called" && sorted(await order("called")))));
  check("…the bars' numbers are theirs", JSON.stringify(await admin.ev(`[...document.querySelectorAll('[data-manager-row]')].map((r) => Number(r.querySelector('[data-manager-value]').textContent.replace(/,/g, '')))`)) === JSON.stringify(await order("called")));

  section("Projects not worked in 7 days");
  check("Sean's project he's never called on counts; the one he called on today doesn't",
    Number(await admin.ev(`document.querySelector('[data-manager-row="${SEAN}"]')?.dataset.stale`)) >= 1, await admin.ev(`document.querySelector('[data-manager-row="${SEAN}"]')?.dataset.stale`));

  section("A name opens their card");
  await admin.click('[data-metric-tab="appts"]');
  await admin.click(`[data-manager-name="${SEAN}"]`);
  await until(() => admin.ev(`!!document.querySelector('[data-manager-dialog="${SEAN}"]')`));
  const figures = await admin.ev(`[...document.querySelectorAll('[data-manager-dialog] [data-manager-figure]')].map((f) => f.dataset.managerFigure)`);
  check("…every figure on it", figures?.length === 8, JSON.stringify(figures));
  check("…their activity trend", await admin.ev(`!!document.querySelector('[data-manager-dialog] [data-manager-trend] [data-report-chart]')`));
  check("…and their dashboard a link away", await admin.ev(`document.querySelector('[data-manager-dialog] [data-manager-link]')?.getAttribute('href')`) === `/?view=${SEAN}`);
  const listOf = async () => until(() => admin.ev(`(() => { const rows = [...document.querySelectorAll('[data-manager-list] [data-manager-list-row]')]; return rows.length ? rows.map((r) => r.innerText.replace(/\\s+/g, ' ')) : null; })()`));
  await admin.click(`[data-manager-dialog] [data-manager-figure="called"]`);
  const calledRows = await listOf();
  check("a figure opens its list: the leads he called, each once", Boolean(calledRows) && calledRows.filter((r) => r.includes(TAG)).length === 2, JSON.stringify(calledRows));
  await admin.click("[data-manager-back]");
  await admin.click(`[data-manager-dialog] [data-manager-figure="stale"]`);
  const staleRows = await listOf();
  check("…the projects not worked: the one he's never called on, not the one he did", Boolean(staleRows) && staleRows.some((r) => r.includes(`${TAG} Stale`) && r.includes("Never")) && !staleRows.some((r) => r.includes(`${TAG} Appts`)), JSON.stringify(staleRows));
  await admin.key("Escape");
  await until(() => admin.ev(`!document.querySelector('[data-manager-dialog]')`));

  section("A number opens its list");
  await admin.click(`[data-manager-value="${SEAN}"]`);
  const apptRows = await listOf();
  check("Sean's appointments: the one he set, its lead", Boolean(apptRows) && apptRows.some((r) => r.includes(`${TAG} Called Twice`)), JSON.stringify(apptRows));
  check("…its lead a link to the lead", Boolean(await admin.ev(`[...document.querySelectorAll('[data-manager-list] a')].some((a) => /^[/]leads[/][0-9]+$/.test(a.getAttribute('href')))`)));
  await admin.key("Escape");

  section("A day, or days of one's own");
  await admin.click('[data-period-switch="p"] a', "Day");
  await until(async () => (await admin.url()).includes("p=day"));
  check("today alone counts them too", Boolean(await until(async () => (await figure(SEAN, "invalid-appts")) >= 1)));
  await admin.go("/account-managers?p=custom&pf=2025-01-01&pt=2025-01-31", 5000);
  const old = await until(async () => { const c = await card(SEAN); return Number.isFinite(c.called) ? c : null; });
  check("January 2025: none of it", old && old.called === 0 && old.appts === 0 && old["invalid-appts"] === 0, JSON.stringify(old));
  check("…the range said beside the picker", /Jan 1/.test((await admin.ev(`document.querySelector('[data-manager-range]')?.textContent`)) ?? ""));
} finally {
  browser.close();
  const like = lit(`${TAG}%`);
  sql(`delete from public.pay_events where project_id = ${APPT}`);
  sql(`delete from public.appointments where project_id = ${APPT}`);
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.call_records where project_id = ${APPT}`);
  sql(`delete from public.leads where company_name like ${like}`);
  sql(`delete from public.project_assignments where project_id in (${APPT}, ${STALE})`);
  sql(`delete from public.projects where id in (${APPT}, ${STALE})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("account managers page");
