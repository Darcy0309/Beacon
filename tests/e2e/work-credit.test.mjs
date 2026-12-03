/**
 * Credit stays with whoever did the work (Sean, Dec 2026: an appointment David set, confirmed; an administrator then
 * added its policy files and changed its notes, and the lead sheet emailed named the administrator as its account
 * manager, the lead's Appt mgr was blank, and the $10 Dec Sheet Pay went to the administrator). The sheet names the
 * manager who set the appointment; the lead's Appt mgr is them; an administrator marking the dec sheet pays it to them.
 *
 * Needs the app started with SMTP_HOST=127.0.0.1 SMTP_PORT=2525 (any SMTP_USER and SMTP_PASSWORD).
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/work-credit.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { startMailCatcher } from "../support/smtp.mjs";

const TAG = `WC ${Date.now()}`;
const SHEET_TO = `sheets-${Date.now()}@client.test`;
const id = (email) => Number(sql(`select id from public.users where email=${lit(email)}`));
const SEAN = id("sean@beacon.test");
const ADMIN = id("admin@beacon.test");
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const confirmed = sql("select id from public.call_results where project_type = 'APPT' and effect = 'confirm' order by sort_order limit 1");
const today = sql("select (now() at time zone public.business_tz())::date");
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Elliott Insurance`)}) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, email, dec_sheet_rate)
  values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1, ${lit(SHEET_TO)}, 10) returning id`));
// Loaded from the old system: nobody holds it on the project; Sean set its appointment.
const LEAD = Number(sql(`insert into public.leads (company_name, project_id, stage) values (${lit(`${TAG} Shawnee Power Systems`)}, ${P}, 'appt') returning id`));
sql(`insert into public.appointments (lead_id, user_id, project_id, set_project_id, appt_date, appt_time, appt_create_date)
  values (${LEAD}, ${SEAN}, ${P}, ${P}, ${lit(today)}::date + 1, '10:00 AM', now() - interval '3 days')`);
// Then the administrator saved a result that sends the sheet (to change its notes).
sql(`insert into public.call_records (lead_id, project_id, user_id, call_date, result_id, call_result, stage)
  values (${LEAD}, ${P}, ${ADMIN}, now() - interval '1 hour', ${confirmed}, 'Appointment-Confirmed', 'appt')`);
sql(`insert into public.documents (name, file_type, storage_path, lead_id, uploaded_by) values ('dec page.pdf', 'application/pdf', ${lit(`test/${TAG}/dec.pdf`)}, ${LEAD}, ${ADMIN})`);

const mail = await startMailCatcher(2525);
const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 1100 });
  const plain = (m) => m.raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

  section("The lead: its Appt mgr is who set the appointment");
  await admin.go(`/leads/${LEAD}`, 6000);
  const facts = await until(() => admin.ev(`document.body.innerText.match(/Appt mgr\\s*\\n?\\s*([^\\n]+)/)?.[1] ?? null`));
  check("Sean, not blank", /Sean Fitzgerald/.test(facts ?? ""), facts);

  section("The sheet sent again names them, not the administrator");
  await admin.click('[role=tab][data-tab="deliveries"]');
  await until(() => admin.ev(`!!document.querySelector('[data-resend-delivery]')`));
  await admin.click("[data-resend-delivery]");
  const sheet = await until(() => mail.messages.find((m) => m.to.includes(SHEET_TO)) ?? null, { timeout: 15000 });
  const body = sheet ? plain(sheet) : "";
  check("emailed", Boolean(sheet), JSON.stringify(mail.messages.map((m) => m.to)));
  check("…Account manager: Sean Fitzgerald", /Account manager[\s\S]{0,200}Sean Fitzgerald/.test(body) && !/Account manager[\s\S]{0,200}Darcy/.test(body),
    (body.match(/Account manager[\s\S]{0,200}/)?.[0] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));

  section("Its setter not known (an old list's name not matched): the manager who worked it, not the administrator");
  const MIKE = id("mike@beacon.test");
  sql(`update public.appointments set user_id = null where lead_id = ${LEAD}`);
  // Mike confirmed it; the administrator's save (above) came after.
  sql(`insert into public.call_records (lead_id, project_id, user_id, call_date, result_id, call_result, stage)
    values (${LEAD}, ${P}, ${MIKE}, now() - interval '5 hours', ${confirmed}, 'Appointment-Confirmed', 'appt')`);
  // The first send done with: its button takes another click.
  await until(() => admin.ev(`document.querySelector('[data-resend-delivery]')?.disabled === false`), { timeout: 15000 });
  const sentBefore = mail.messages.length;
  await admin.click("[data-resend-delivery]");
  const again = await until(() => mail.messages[sentBefore] ?? null, { timeout: 15000 });
  const line = (again ? plain(again) : "").match(/Account manager[\s\S]{0,200}/)?.[0].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") ?? "";
  check("…Account manager: Mike Preston", /Account manager:? ?Mike Preston/.test(line), line);
  sql(`update public.appointments set user_id = ${SEAN} where lead_id = ${LEAD}`);

  section("The dec sheet, marked by the administrator, pays the manager");
  await admin.go(`/leads/${LEAD}?tab=files`, 6000);
  await until(() => admin.ev(`!!document.querySelector('[data-dec-sheet-box]')`));
  await admin.ev(`document.querySelector('[data-dec-sheet-box]').click()`);
  const paid = await until(() => sql(`select coalesce(string_agg(user_id::text || ':' || amount::int, ','), '') from public.pay_events where lead_id = ${LEAD} and kind = 'dec_sheet'`) || null, { timeout: 10000 });
  check("$10 to Sean, not the administrator", paid === `${SEAN}:10`, paid);
  check("…and it says so", /\$10 added to Sean Fitzgerald's pay/.test((await admin.waitToast(/Dec sheet received/)) ?? ""), await admin.toasts());

  // Whoever it is assigned to when it is marked, whoever marks it (Sean, Dec 2026).
  section("Dec Sheet Pay, by who the appointment or lead is assigned to");
  const RACHEL = id("rachel@beacon.test");
  const marks = async (what, setup, want, who = "admin@beacon.test") => {
    sql(`delete from public.pay_events where lead_id = ${LEAD}`);
    sql(`update public.leads set dec_sheet_at = null, dec_sheet_by = null, dec_sheet_document_id = null, assigned_user_id = null, dbdv_user_id = null where id = ${LEAD}`);
    sql(`update public.appointments set user_id = null, follow_up_user_id = null where lead_id = ${LEAD}`);
    setup();
    const got = sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from public.users where email = ${lit(who)}), 'role', 'authenticated', 'aal', 'aal2')::text, true);
      set local role authenticated; select public.set_dec_sheet(${LEAD}, true); reset role; commit;
      select coalesce((select string_agg(user_id || ':' || amount::int, ',') from public.pay_events where lead_id = ${LEAD} and kind = 'dec_sheet'), 'nobody')`).split("\n").at(-1);
    check(what, got === want, `${got}, not ${want}`);
  };
  const appt = (set) => sql(`update public.appointments set ${set} where lead_id = ${LEAD}`);
  const lead = (set) => sql(`update public.leads set ${set} where id = ${LEAD}`);
  await marks("the appointment handed over: whoever follows it up now", () => { appt(`user_id = ${SEAN}, follow_up_user_id = ${RACHEL}`); lead(`assigned_user_id = ${MIKE}`); }, `${RACHEL}:10`);
  await marks("marked by another manager: still the appointment's", () => appt(`user_id = ${SEAN}`), `${SEAN}:10`, "mike@beacon.test");
  await marks("nobody on the appointment: who the lead is assigned to", () => lead(`assigned_user_id = ${RACHEL}, dbdv_user_id = ${SEAN}`), `${RACHEL}:10`);
  await marks("nor the lead: who developed it", () => lead(`dbdv_user_id = ${SEAN}`), `${SEAN}:10`);
  await marks("none of them: the last manager who worked it", () => {}, `${MIKE}:10`);
  sql(`delete from public.call_records where lead_id = ${LEAD}`);
  await marks("nobody at all: an administrator isn't paid for marking it", () => {}, "nobody");
  await marks("…a manager marking it is", () => {}, `${SEAN}:10`, "sean@beacon.test");
} finally {
  browser.close();
  await mail.close?.();
  sql(`delete from public.pay_events where lead_id = ${LEAD}`);
  sql(`delete from public.lead_deliveries where lead_id = ${LEAD}`);
  sql(`delete from public.documents where lead_id = ${LEAD}`);
  sql(`delete from public.call_records where lead_id = ${LEAD}`);
  sql(`delete from public.appointments where lead_id = ${LEAD}`);
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.leads where id = ${LEAD}`);
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("work credit");
