/**
 * Workspace › Add a Referral (Sean, Dec 2026: "make this available to Admins too and make it accessible from outside
 * of being in an actual project… a button under WorkSpace below Calendar for Admins & Managers… a search or drop-down
 * list for the project"): the project picked first, any project (a manager's own or not), then the referral, on the
 * adder's list there, with the call list's rules. And Leads › New lead asks for the project first.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/referral-anywhere.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `RFA ${Date.now()}`;
const stamp = String(Date.now()).slice(-4);
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const ADMIN = Number(sql("select id from public.users where email = 'admin@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Grange`)}) returning id`));
// Nobody works it: not Sean's.
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} DB Dev`)}, ${company}, ${typeId("DBDV")}, 1) returning id`));
sql(`insert into public.client_removals (company_id, company_name, phone, reason, source) values (${company}, ${lit(`${TAG} Hollow Pines`)}, '623-555-${stamp}', 'dont_call', 'lead')`);

const browser = await launchBrowser();
try {
  const page = async (as) => (await browser.newContext({ as })).newPage({ width: 1440, height: 1000 });
  const sean = await page("sean@beacon.test");
  const add = async (who, name, phone) => {
    await who.go(`/add-referral?project=${P}`, 6000);
    await until(() => who.ev(`!!document.querySelector('[data-referral-form] [name=company_name]')`));
    await who.fill("[data-referral-form] [name=company_name]", name);
    await who.fill("[data-referral-form] [name=phone]", phone);
    await who.fill("[data-referral-form] [name=internal_notes]", "Referred by a customer");
    await who.click('[data-referral-form] button[type=submit]');
  };

  section("Under Workspace, below Calendar, for managers and administrators");
  await sean.go("/", 6000);
  const menu = await until(() => sean.ev(`(() => { const hrefs = [...document.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
    const i = hrefs.indexOf('/calendar'); return i >= 0 && hrefs.includes('/add-referral') ? hrefs.slice(i, i + 2).join(' ') : null; })()`), { timeout: 10000 });
  check("a manager has it, right after Calendar", menu === "/calendar /add-referral", menu);
  const agent = await page("agent@beacon.test");
  await agent.go("/", 6000);
  await until(() => agent.ev(`!!document.querySelector('nav a[href="/calendar"]')`));
  check("…an agent doesn't", !(await agent.ev(`!!document.querySelector('nav a[href="/add-referral"]')`)));

  section("The project first");
  await sean.go("/add-referral", 6000);
  check("asked for the project before anything else", Boolean(await until(() => sean.ev(`!!document.querySelector('[data-param=project]') && !!document.querySelector('[data-referral-pick]') && !document.querySelector('[data-referral-form]')`))));
  await sean.pointer("[data-param=project]");
  // A long list: found by typing.
  await until(() => sean.ev(`!!document.querySelector('[data-param-find=project] input')`));
  await sean.fill("[data-param-find=project] input", `${TAG} DB`);
  const listed = await until(() => sean.ev(`[...document.querySelectorAll('[role=menuitemradio]')].some((o) => o.innerText.trim() === ${JSON.stringify(`${TAG} DB Dev`)}) || null`));
  check("…any project, one the manager doesn't work too", Boolean(listed));
  await sean.ev(`[...document.querySelectorAll('[role=menuitemradio]')].find((o) => o.innerText.trim() === ${JSON.stringify(`${TAG} DB Dev`)}).click()`);
  check("picked: the referral's form, for it", Boolean(await until(() => sean.ev(`location.search === '?project=${P}' && !!document.querySelector('[data-referral-form]') || null`), { timeout: 10000 })));

  section("A manager, on a project not theirs");
  await add(sean, `${TAG} Sunrise Plumbing`, `602-555-${stamp}`);
  await until(() => sean.ev(`/\\/leads\\/\\d+/.test(location.pathname)`), { timeout: 15000 });
  const row = (n) => sql(`select project_id || '|' || assigned_user_id || '|' || list_source from public.leads where company_name = ${lit(`${TAG} ${n}`)}`);
  check("added, theirs, a Referral; its lead sheet opens", row("Sunrise Plumbing") === `${P}|${SEAN}|Referral`, row("Sunrise Plumbing"));

  section("An administrator");
  const admin = await page("admin@beacon.test");
  await add(admin, `${TAG} Canyon Roofing`, `480-555-${stamp}`);
  await until(() => admin.ev(`/\\/leads\\/\\d+/.test(location.pathname)`), { timeout: 15000 });
  check("added, on the administrator's list", row("Canyon Roofing") === `${P}|${ADMIN}|Referral`, row("Canyon Roofing"));

  section("The same rules");
  await add(sean, `${TAG} Sunrise Plumbing Inc`, `(602) 555-${stamp}`);
  const there = await until(() => sean.ev(`document.querySelector('[data-referral-error]')?.innerText ?? null`));
  check("already on the client's list: said so", /is already on/.test(there ?? ""), there);
  await add(sean, `${TAG} Hollow Pines`, `623-555-${stamp}`);
  const off = await until(() => sean.ev(`(() => { const t = document.querySelector('[data-referral-error]')?.innerText ?? ''; return /took/.test(t) ? t : null; })()`));
  check("taken off the client's list: refused", /Hollow Pines off their list/.test(off ?? ""), off);
  check("…neither added", sql(`select count(*) from public.leads where project_id = ${P}`) === "2");

  section("Leads › New lead: the project first");
  await admin.go("/leads", 6000);
  await until(() => admin.ev(`[...document.querySelectorAll('button')].some((b) => /new lead/i.test(b.innerText))`));
  await admin.ev(`[...document.querySelectorAll('button')].find((b) => /new lead/i.test(b.innerText)).click()`);
  const first = await until(() => admin.ev(`document.querySelector('[role=dialog] form [name]:not([type=hidden])')?.getAttribute('name') ?? null`));
  check("its first field is Project", first === "project_id", first);
} finally {
  browser.close();
  const leads = `select id from public.leads where project_id = ${P}`;
  sql(`delete from public.lead_notes where lead_id in (${leads})`);
  sql(`delete from public.activity_log where action = 'lead.referral' and detail like ${lit(`${TAG}%`)}`);
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.leads where project_id = ${P}`);
  sql(`delete from public.client_removals where company_id = ${company}`);
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("referral from Workspace");
