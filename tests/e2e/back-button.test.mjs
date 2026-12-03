/**
 * Back, on every page (Sean, Dec 2026: "go back to the previous section of where I was at"), and a project's whole
 * calendar on its page. From a project to the Calendar page, through some months, Back is the project again, not a
 * month; and the Projects list comes back with its search, its filters and where it was scrolled. None before: no Back.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/back-button.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `BB ${Date.now()}`;
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const today = sql("select (now() at time zone public.business_tz())::date");
const next = sql(`select (date_trunc('month', ${lit(today)}::date) + interval '1 month' + interval '9 days')::date`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Elliott`)}) returning id`));
const project = (name, code = "APPT") => Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} ${name}`)}, ${company}, ${typeId(code)}, 1) returning id`));
const P = project("Elliott Appts");
for (let i = 0; i < 24; i++) project(`Filler ${String(i).padStart(2, "0")}`);
const LEAD = Number(sql(`insert into public.leads (company_name, project_id, stage) values (${lit(`${TAG} Fence Repair`)}, ${P}, 'appt') returning id`));
for (const d of [today, next]) sql(`insert into public.appointments (lead_id, user_id, project_id, appt_date, appt_time) values (${LEAD}, ${SEAN}, ${P}, ${lit(d)}, '10:00 AM')`);

const browser = await launchBrowser();
try {
  const a = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 900 });
  const at = () => a.ev("location.pathname + location.search");
  const named = () => a.ev(`[...document.querySelectorAll('[data-project-calendar] [data-day-name]')].filter((e) => e.textContent.includes(${JSON.stringify(TAG)})).length`);
  const back = async (to) => { await a.click("[data-back]"); return until(async () => (await a.ev("location.pathname")) === to || null, { timeout: 15000 }); };

  section("A project's calendar on its page");
  await a.go(`/projects/${P}`, 6000);
  check("nowhere before: no Back", !(await a.ev("!!document.querySelector('[data-back]')")));
  check("today's business by name, the small calendar gone", Boolean(await until(async () => (await named()) === 1 || null)) && !(await a.ev("!!document.querySelector('[data-calendar-tile]')")));
  check("…the day's appointment beside it", (await a.ev("document.querySelector('[data-project-calendar]').innerText")).includes("Awaiting confirmation"));
  if (process.env.SHOT) { await a.ev("document.querySelector('[data-project-calendar]').scrollIntoView()"); await a.screenshot(process.env.SHOT); }
  await a.click('[data-project-calendar] a[aria-label="Next month"]');
  check("next month, still on the project", Boolean(await until(async () => (/cd=/.test(await at()) && (await at()).startsWith(`/projects/${P}`) && (await named()) === 1) || null, { timeout: 15000 })), await at());

  section("To the Calendar page, through its months, and Back to the project");
  const left = await at();
  await a.click("[data-project-calendar] [data-open-calendar]");
  await until(async () => (await at()).startsWith("/calendar") || null, { timeout: 15000 });
  for (let i = 0; i < 2; i++) {
    const was = await at();
    await until(() => a.ev(`!!document.querySelector('a[aria-label="Next month"]')`));
    await a.click('a[aria-label="Next month"]');
    await until(async () => (await at()) !== was || null, { timeout: 15000 });
  }
  check("one Back: the project, on the month it was left at", Boolean(await back(`/projects/${P}`)) && (await at()) === left, `${await at()} vs ${left}`);

  section("The Projects list, as it was left");
  await a.ev(`document.querySelector('a[href="/projects"]').click()`);
  await until(() => a.ev(`!!document.querySelector('input[placeholder^="Search projects"]')`), { timeout: 15000 });
  await sleep(1200);
  await a.fill('input[placeholder^="Search projects"]', TAG);
  await a.click("button", "APPT");
  const rows = () => a.ev("document.querySelectorAll('[data-table-scroll] tbody tr').length");
  await until(async () => (await rows()) === 25 || null);
  await a.ev("window.scrollTo(0, 260)");
  await sleep(200);
  await a.ev("document.querySelector('[data-table-scroll]').scrollTop = 420");
  await sleep(500);
  const spot = () => a.ev("JSON.stringify([Math.round(scrollY), Math.round(document.querySelector('[data-table-scroll]')?.scrollTop ?? -1)])");
  const was = await spot();
  await a.ev(`[...document.querySelectorAll('[data-table-scroll] a')].find((x) => /\\/projects\\/\\d+$/.test(x.getAttribute('href'))).click()`);
  await until(() => a.ev("!!document.querySelector('[data-project-calendar]')"), { timeout: 20000 });
  check("back on the list", Boolean(await back("/projects")));
  check("…its search and its type", Boolean(await until(async () => ((await rows()) === 25 && (await a.ev(`document.querySelector('input[placeholder^="Search projects"]')?.value`)) === TAG) || null, { timeout: 15000 })), `${await rows()}`);
  check("…scrolled where it was, the page and the list", Boolean(await until(async () => (await spot()) === was || null, { timeout: 8000 })), `${await spot()} vs ${was}`);
  check("one more: the project it was opened from", Boolean(await back(`/projects/${P}`)));
  await a.go("/projects", 5000);
  check("opened afresh, the list is as it always starts", (await a.ev(`document.querySelector('input[placeholder^="Search projects"]')?.value`)) === "");
} finally {
  browser.close();
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.appointments where project_id = ${P}`);
  sql(`delete from public.leads where id = ${LEAD}`);
  sql(`delete from public.projects where company_id = ${company}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("back button");
