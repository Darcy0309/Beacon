/**
 * Sean, Dec 2026: "lock the header row on the table so it doesn't go away scrolling down a list of the appts… Same
 * header row lock is needed on Projects"; on Appointment Updates, May 1 – Dec 15 "sorted the list by oldest 1st. Can it
 * sort by how the default is by newest 1st?"; and the Contract Value tile "only shows Strong Tower for $1,200, but why
 * does the top # only say $1k?".
 *
 *   - a table's headings follow it down the page, under the top bar, as far as its last row
 *   - updates made together (the hourly Valid-Not Updated marks an import's old appointments all at once) newest
 *     appointment first
 *   - Contract Value in whole dollars
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/table-heads-and-updates-order.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `THU ${Date.now()}`;
const typeId = (c) => sql(`select id from public.project_types where code=${lit(c)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Strong Tower`)}) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, amount_paid) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1, 1200) returning id`));
const N = 40;
// Forty old appointments, marked in one go (one statement: one instant), in no order of their dates.
sql(`insert into public.leads (company_name, project_id, stage) select ${lit(TAG)} || ' Biz ' || g, ${P}, 'appt' from generate_series(1, ${N}) g`);
sql(`insert into public.appointments (lead_id, project_id, appt_date, appt_time)
  select l.id, ${P}, date '2026-05-01' + ((l.id * 37) % 200)::int, '10:00 AM' from public.leads l where l.project_id = ${P}`);
sql(`insert into public.appointment_updates (appointment_id, lead_id, project_id, company_id, status, previous_status, note)
  select a.id, a.lead_id, ${P}, ${company}, 'valid_not_updated', 'no_status', 'Not updated by the due date'
    from public.appointments a where a.project_id = ${P} order by a.id`);
const today = sql("select (now() at time zone public.business_tz())::date");

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 800 });

  section("Updates made together: newest appointment first");
  await admin.go(`/reports/appointment-updates?from=2026-05-01&to=${today}&client=${company}`, 5000);
  await until(() => admin.ev(`document.querySelectorAll('[data-update-row]').length === ${N}`), { timeout: 15000 });
  const dates = await admin.ev(`[...document.querySelectorAll('[data-update-row]')].map((r) => Date.parse(r.children[2].innerText.split(' · ')[0] + ', 2026'))`);
  check("all of them, newest appointment first", dates.length === N && dates.every((d, i) => i === 0 || d <= dates[i - 1]), JSON.stringify(dates.slice(0, 6)));

  section("Its headings follow it down the page");
  const headTop = () => admin.ev(`Math.round(document.querySelector('[data-updates-table]').closest('[data-table-scroll]').querySelector('thead').getBoundingClientRect().top)`);
  const barBottom = () => admin.ev(`Math.round(document.querySelector('[data-topbar-frame]').getBoundingClientRect().bottom)`);
  await admin.ev("window.scrollTo(0, document.documentElement.scrollHeight)");
  await sleep(400);
  const boxTop = await admin.ev(`Math.round(document.querySelector('[data-updates-table]').closest('[data-table-scroll]').getBoundingClientRect().top)`);
  check("the page scrolled, the list's box gone up past the top bar", boxTop < (await barBottom()), `${boxTop}`);
  check("…its headings just under the top bar", Math.abs((await headTop()) - (await barBottom())) <= 1, `${await headTop()} vs ${await barBottom()}`);
  await admin.ev("window.scrollTo(0, 0)");
  await sleep(400);
  check("…and back in their place at the top", (await admin.ev(`document.querySelector('[data-updates-table]').closest('[data-table-scroll]').querySelector('thead').style.transform`)) === "");

  // Sean, Dec 2026, on the clients' list (a project's Appointment Updates, and the client's own Appointments): "lock
  // the header row so we can scroll through a full list of appts to see what the header is".
  section("The client's list on a project: its header row stays");
  await admin.go(`/projects/${P}?aa=all`, 5000);
  await until(() => admin.ev(`document.querySelectorAll('[data-client-appt]').length === ${N}`), { timeout: 15000 });
  const list = (js) => admin.ev(`(() => { const box = document.querySelector('[data-client-appointments]'); const head = box.querySelector('[data-client-appts-head]');
    const bar = document.querySelector('[data-topbar-frame]').getBoundingClientRect().bottom; ${js} })()`);
  const own = await list(`return { scrolls: box.scrollHeight > box.clientHeight + 10, tall: Math.round(box.clientHeight) };`);
  check("the list in its own scroll", own.scrolls, JSON.stringify(own));
  await list(`box.scrollTop = 600; return null;`);
  await sleep(300);
  const inner = await list(`return Math.round(head.getBoundingClientRect().top - box.getBoundingClientRect().top);`);
  check("…scrolled down it, the header row still at its top", Math.abs(inner) <= 1, `${inner}`);
  await list(`window.scrollBy(0, box.getBoundingClientRect().top - bar + 150); return null;`);
  await sleep(400);
  const paged = await list(`const b = box.getBoundingClientRect(), h = head.getBoundingClientRect(); return { up: b.top < bar, at: Math.round(h.top - bar), inBox: h.bottom <= b.bottom + 1 };`);
  check("…the page taking it up past the top bar, the header row just under the bar", paged.up ? Math.abs(paged.at) <= 1 && paged.inBox : true, JSON.stringify(paged));

  // Sean, Dec 2026, on Appointments: "lock the header row including the filter buttons so they're visible as you scroll".
  section("Appointments: the filters and column names stay in view");
  await admin.go(`/appointments?from=2026-05-01&to=${today}&client=${company}`, 5000);
  await until(() => admin.ev(`document.querySelectorAll('[data-appt-row]').length === ${N}`), { timeout: 15000 });
  const appts = () => admin.ev(`(() => { const head = document.querySelector('[data-appointments-head]'); const h = head.getBoundingClientRect();
    const bar = document.querySelector('[data-topbar-frame]').getBoundingClientRect().bottom;
    return { at: Math.round(h.top - bar), filters: !!head.querySelector('[data-appointment-filters]'), cols: /company/i.test(head.innerText), card: Math.round(head.closest('[data-card]').getBoundingClientRect().top - bar) }; })()`);
  await admin.ev("window.scrollTo(0, document.documentElement.scrollHeight / 2)");
  await sleep(400);
  const mid = await appts();
  check("scrolled down the list: the filters and column names just under the top bar", mid.card < 0 && Math.abs(mid.at) <= 1 && mid.filters && mid.cols, JSON.stringify(mid));
  check("…the filters still work from there", Boolean(await admin.ev(`(() => { const b = document.querySelector('[data-appointments-head] [data-appointment-filters] button'); const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === b; })()`)));
  await admin.ev("window.scrollTo(0, 0)");
  await sleep(400);
  check("…and back in place at the top", (await admin.ev(`document.querySelector('[data-appointments-head]').style.transform`)) === "");

  section("Projects: the same, and Contract Value in whole dollars");
  await admin.go(`/projects?client=${encodeURIComponent(`${TAG} Strong Tower`)}`, 5000);
  const tile = await until(() => admin.ev(`[...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === 'Contract Value')?.closest('[class*=card], section, div')?.parentElement?.innerText ?? null`));
  check("$1,200, not $1k", /\$1,200/.test(tile ?? "") && !/\$1k/.test(tile ?? ""), tile?.slice(0, 120));
  await admin.go("/projects", 5000);
  await admin.ev("window.scrollTo(0, document.documentElement.scrollHeight)");
  await sleep(400);
  const pt = await admin.ev(`(() => { const b = document.querySelector('[data-table-scroll]'); const bar = document.querySelector('[data-topbar-frame]').getBoundingClientRect().bottom;
    const box = b.getBoundingClientRect(); const head = b.querySelector('thead').getBoundingClientRect();
    return { up: box.top < bar, at: Math.round(head.top - bar), inBox: head.bottom <= box.bottom + 1 }; })()`);
  check("the Projects list's headings under the top bar once it has gone up, inside the list", pt.up ? Math.abs(pt.at) <= 1 && pt.inBox : true, JSON.stringify(pt));
} finally {
  browser.close();
  sql(`delete from public.appointment_updates where project_id = ${P}`);
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.appointments where project_id = ${P}`);
  sql(`delete from public.leads where project_id = ${P}`);
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("table heads and updates order");
