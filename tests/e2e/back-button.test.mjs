/**
 * Back, on every page (Sean, Dec 2026: "go back to the previous section of where I was at"), and a project's whole
 * calendar on its page. Back and forward by the mouse, in place of the Back button (Dec 2026): the right button held
 * and drawn to the left goes back, to the right forward again, a hint saying which as it is drawn. From a project to the
 * Calendar page, through some months, back is the project again, not a month; and the Projects list comes back with
 * its search, its filters and where it was scrolled, forward the project again. Nothing before: nothing happens. A
 * drawn right click opens no menu; a plain one still does. A page's back link (Sean, Dec 2026: "one back button to the
 * section I was in"): a project opened from its client says Back to the client, and goes there; opened afresh, Back
 * to projects.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/back-button.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { clientSlug } from "../../src/lib/format.js";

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
  // The right button held and the mouse drawn `dx` across the page; what the hint said half way.
  const draw = async (dx) => {
    const m = (type, x, extra = {}) => a.send("Input.dispatchMouseEvent", { type, x, y: 520, ...extra });
    await m("mouseMoved", 720);
    await m("mousePressed", 720, { button: "right", buttons: 2, clickCount: 1 });
    let said = null;
    for (let i = 1; i <= 6; i++) {
      await m("mouseMoved", 720 + (dx * i) / 6, { button: "right", buttons: 2 });
      if (i === 5) said = await a.ev("document.querySelector('[data-gesture-hint]')?.dataset.gestureHint ?? null");
    }
    await m("mouseReleased", 720 + dx, { button: "right", buttons: 0, clickCount: 1 });
    return said;
  };
  const go = async (dx, to) => { await draw(dx); return until(async () => (await a.ev("location.pathname")) === to || null, { timeout: 15000 }); };
  const back = (to) => go(-260, to);

  section("A project's calendar on its page");
  await a.go(`/projects/${P}`, 6000);
  check("no Back button", !(await a.ev("!!document.querySelector('[data-back]')")));
  check("nowhere before: drawn left, no hint, and it stays", (await draw(-260)) === null && (await a.ev("location.pathname")) === `/projects/${P}`);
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
  const opened = await a.ev(`(() => { const x = [...document.querySelectorAll('[data-table-scroll] a')].find((x) => /\\/projects\\/\\d+$/.test(x.getAttribute('href'))); x.click(); return x.getAttribute('href'); })()`);
  await until(() => a.ev("!!document.querySelector('[data-project-calendar]')"), { timeout: 20000 });
  await a.ev(`window.__menus = []; window.addEventListener('contextmenu', (e) => setTimeout(() => window.__menus.push(e.defaultPrevented)), { once: false })`);
  check("drawn left: the hint says Back", (await draw(-260)) === "back");
  check("…back on the list", Boolean(await until(async () => (await a.ev("location.pathname")) === "/projects" || null, { timeout: 15000 })));
  // Where the browser opens its menu as the button comes up (Windows): none after a drawn click.
  await a.ev(`window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))`);
  check("…its search and its type", Boolean(await until(async () => ((await rows()) === 25 && (await a.ev(`document.querySelector('input[placeholder^="Search projects"]')?.value`)) === TAG) || null, { timeout: 15000 })), `${await rows()}`);
  check("…scrolled where it was, the page and the list", Boolean(await until(async () => (await spot()) === was || null, { timeout: 8000 })), `${await spot()} vs ${was}`);
  await sleep(100);
  check("…and no menu after it", (await a.ev("window.__menus.at(-1)")) === true, JSON.stringify(await a.ev("window.__menus")));

  section("Forward again, and back");
  check("drawn right: the hint says Forward, and the project it was opened from comes again",
    (await draw(260)) === "forward" && Boolean(await until(async () => (await a.ev("location.pathname")) === opened || null, { timeout: 15000 })), `${await a.ev("location.pathname")} vs ${opened}`);
  check("nothing further forward: no hint", (await draw(260)) === null);
  check("back again: the list, still as it was left", Boolean(await back("/projects"))
    && Boolean(await until(async () => ((await rows()) === 25 && (await a.ev(`document.querySelector('input[placeholder^="Search projects"]')?.value`)) === TAG) || null, { timeout: 15000 })));
  check("one more: the project it was opened from", Boolean(await back(`/projects/${P}`)));
  await a.ev(`window.__menus = []`);
  await a.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 720, y: 520, button: "right", buttons: 2, clickCount: 1 });
  await a.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 720, y: 520, button: "right", buttons: 0, clickCount: 1 });
  await a.ev(`window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))`);
  await sleep(100);
  check("a plain right click still opens the menu", (await a.ev("window.__menus.at(-1)")) === false, JSON.stringify(await a.ev("window.__menus")));
  await a.go("/projects", 5000);
  check("opened afresh, the list is as it always starts", (await a.ev(`document.querySelector('input[placeholder^="Search projects"]')?.value`)) === "");

  section("A page's back link: to the screen before it, by name");
  await a.go(`/clients/${clientSlug(`${TAG} Elliott`)}`, 5000);
  const link = () => a.ev("(() => { const l = document.querySelector('[data-back-link]'); return l ? l.textContent.trim() + ' | ' + l.getAttribute('href') : null; })()");
  await a.click(`a[href="/projects/${P}"]`);
  await until(async () => (await a.ev("location.pathname")) === `/projects/${P}` || null, { timeout: 15000 });
  const said = await until(async () => { const t = await link(); return t?.toUpperCase().includes(`BACK TO ${TAG} ELLIOTT`) ? t : null; }, { timeout: 10000 });
  check("a project opened from its client: Back to the client", Boolean(said), await link());
  await a.click("[data-back-link]");
  check("…and it goes there", Boolean(await until(async () => (await a.ev("location.pathname")) === `/clients/${clientSlug(`${TAG} Elliott`)}` || null, { timeout: 15000 })), await a.ev("location.pathname"));
  const fresh = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1200, height: 900 });
  await fresh.go(`/projects/${P}`, 5000);
  check("opened afresh: Back to projects", /Back to projects \| \/projects$/i.test(await fresh.ev("(() => { const l = document.querySelector('[data-back-link]'); return l ? l.textContent.trim() + ' | ' + l.getAttribute('href') : ''; })()")));
} finally {
  browser.close();
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.appointments where project_id = ${P}`);
  sql(`delete from public.leads where id = ${LEAD}`);
  sql(`delete from public.projects where company_id = ${company}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("back button");
