/**
 * A referral (Sean, Dec 2026: "there's times when a prospect will give them a referral for another business and they
 * can add the record, they get paid for the new lead, and we bill the client for it"): a manager adds one business to
 * the project they are calling. It goes on their own list there, its lead sheet opens, and saving Lead on it pays
 * them as any name does. Not when the client already has it, or took it off their list.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/referral.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `RF ${Date.now()}`;
const stamp = String(Date.now()).slice(-4);
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Farm Bureau`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id, lead_rate)
  values (${lit(`${TAG} DB Dev`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}, 8) returning id`));
for (const id of [P, APPT]) sql(`insert into public.project_assignments (project_id, ae_user_id) values (${id}, ${SEAN})`);
// Already the client's: a lead on its appointment project, and a business it said not to call.
sql(`insert into public.leads (company_name, phone, city, project_id) values (${lit(`${TAG} Quarry Rock`)}, '480-555-${stamp}', 'Mesa', ${APPT})`);
sql(`insert into public.client_removals (company_id, company_name, phone, reason, source) values (${company}, ${lit(`${TAG} Hollow Pines`)}, '623-555-${stamp}', 'dont_call', 'lead')`);
const leadResult = sql("select id from public.call_results where project_type = 'DBDV' and name = 'Lead'");

const browser = await launchBrowser();
try {
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1440, height: 1000 });
  const error = () => sean.ev(`document.querySelector('[data-referral-error]')?.innerText ?? null`);
  const add = async (name, phone) => {
    await sean.go(`/work/${P}`, 6000);
    await until(() => sean.ev(`!!document.querySelector('[data-add-referral]')`));
    await sean.click("[data-add-referral]");
    await until(() => sean.ev(`!!document.querySelector('[data-referral-form] [name=company_name]')`));
    await sean.fill("[data-referral-form] [name=company_name]", name);
    await sean.fill("[data-referral-form] [name=phone]", phone);
    await sean.fill("[data-referral-form] [name=internal_notes]", "Referred by the owner of Quarry Rock");
    await sean.click('[data-referral-form] button[type=submit]');
  };

  section("A referral, from the manager's call list");
  await add(`${TAG} Sunrise Plumbing`, `602-555-${stamp}`);
  await until(() => sean.ev(`/\\/leads\\/\\d+/.test(location.pathname)`), { timeout: 15000 });
  const LEAD = Number(sql(`select id from public.leads where company_name = ${lit(`${TAG} Sunrise Plumbing`)}`));
  check("its lead sheet opens, to work it", (await sean.ev("location.pathname + location.search")) === `/leads/${LEAD}?project=${P}`, await sean.ev("location.href"));
  const row = sql(`select l.project_id || '|' || l.assigned_user_id || '|' || coalesce(l.list_source, '') || '|' || r.name || '|' || coalesce(n.notes, '')
    from public.leads l join public.call_results r on r.id = l.result_id left join public.lead_notes n on n.lead_id = l.id where l.id = ${LEAD}`);
  check("on this project, theirs, a Referral, on the first result as a list's names are, with the note", row === `${P}|${SEAN}|Referral|Viable-CallBack|Referred by the owner of Quarry Rock`, row);
  await sean.go(`/work/${P}`, 6000);
  check("…on their call list", Boolean(await until(() => sean.ev(`[...document.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/leads/${LEAD}?project=${P}')`))));

  section("Saving Lead on it pays them, as any name");
  sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from public.users where id = ${SEAN}), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    set local role authenticated; select public.record_call_result(p_lead_id => ${LEAD}, p_result_id => ${leadResult}, p_ultimate_xdate => current_date + 90); commit;`);
  const paid = sql(`select coalesce(string_agg(user_id || ':' || kind || ':' || amount::int, ','), '') from public.pay_events where lead_id = ${LEAD}`);
  check("$8 lead pay to them", paid === `${SEAN}:lead:8`, paid);
  check("…and it went on to the appointment project", sql(`select project_id from public.leads where id = ${LEAD}`) === String(APPT));

  section("Not one the client already has");
  await add(`${TAG} Quarry Rock LLC`, `(480) 555-${stamp}`);
  const there = await until(() => error());
  check("said where it is", /Quarry Rock is already on .*Appts/.test(there ?? ""), there);
  check("…with a link to it", Boolean(await sean.ev(`!!document.querySelector('[data-referral-error] a[href^="/leads/"]')`)));
  check("…nothing added", sql(`select count(*) from public.leads where company_name like ${lit(`${TAG} Quarry Rock%`)}`) === "1");

  section("Nor one it took off its list");
  await add(`${TAG} Hollow Pines`, `623-555-${stamp}`);
  const off = await until(() => error());
  check("refused, saying why", /took .*Hollow Pines off their list \(Don't call\)/.test(off ?? ""), off);
  check("…nothing added", sql(`select count(*) from public.leads where company_name = ${lit(`${TAG} Hollow Pines`)}`) === "0");

  section("Looking at another manager's list: no button");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 900 });
  await admin.go(`/work/${P}?rep=${SEAN}`, 6000);
  await until(() => admin.ev(`/names left/i.test(document.body.innerText)`));
  check("no button on Sean's list", !(await admin.ev(`!!document.querySelector('[data-add-referral]')`)));
} finally {
  browser.close();
  const leads = `select id from public.leads where company_name like ${lit(`${TAG}%`)}`;
  sql(`delete from public.pay_events where lead_id in (${leads})`);
  sql(`delete from public.call_records where lead_id in (${leads})`);
  sql(`delete from public.lead_notes where lead_id in (${leads})`);
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.activity_log where detail like ${lit(`${TAG}%`)}`);
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`delete from public.client_removals where company_id = ${company}`);
  sql(`delete from public.project_assignments where project_id in (${P}, ${APPT})`);
  sql(`delete from public.projects where id in (${P}, ${APPT})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("referral");
