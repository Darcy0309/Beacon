/**
 * News of an appointment, emailed to the client (Sean, Oct 2026): a manager
 * recording Appointment-Confirmed sends the lead sheet again, as
 * "Appointment - <company> (CONFIRMED)"; Appointment-Invalid sends it as
 * "(CANCELLED)", the appointment marked so and nothing to add to a calendar.
 * The Client notes written with each go with it. Sending it again by hand
 * sends the latest. Both go straight away even with appointments held for QA
 * (Sean, Nov 2026): the client hears now, not at the next clearing.
 *
 * Needs the app started with SMTP_HOST=127.0.0.1 SMTP_PORT=2525, as the
 * delivery test does. Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/appointment-notices.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { startMailCatcher } from "../support/smtp.mjs";

const RUN = Date.now();
const TAG = `AN-TEST ${RUN}`;
const TO = `appts.${RUN}@capital.test`;
const SEAN = Number(sql("select id from public.users where email='sean@beacon.test'"));
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const resultId = (name) => sql(`select id from public.call_results where project_type = 'APPT' and name = ${lit(name)}`);
const mailSetting = sql("select value::text from public.app_settings where key = 'mail'");
sql(`update public.app_settings set value = value || '{"from": "alerts@signaturemktg.net"}'::jsonb where key = 'mail'`);
// Leads and appointments held for QA, cleared every 2 hours: Confirmed and Invalid still go now.
const deliveryBefore = sql("select coalesce((select value::text from public.app_settings where key = 'delivery'), '')");
sql(`insert into public.app_settings (key, value) values ('delivery', '{"leads":"hold","appointments":"hold","every":2,"from":8,"to":18,"zone":"America/Los_Angeles"}')
  on conflict (key) do update set value = excluded.value`);
const held = () => Number(sql(`select count(*) from public.delivery_holds where lead_id = ${lead}`));
const inDays = (n) => sql(`select ((now() at time zone public.business_tz())::date + ${n})::text`);

const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Capital Insurance`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, email, confirmation_rate) values (${lit(`${TAG} Appointments`)}, ${company}, ${typeId("APPT")}, 1, ${lit(TO)}, 5) returning id`));
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${APPT}, ${SEAN})`);
const COMPANY = `${TAG} Delta Door and Components LLC`;
const lead = Number(sql(`insert into public.leads (company_name, contact_name, phone, city, state, project_id, assigned_user_id, stage, result_id)
  values (${lit(COMPANY)}, 'Dana', '602-555-0144', 'Phoenix', 'AZ', ${APPT}, ${SEAN}, 'appt', ${resultId("Appointment")}) returning id`));
sql(`insert into public.insurance_details (lead_id, ultimate_xdate) values (${lead}, '2027-02-01')`);
sql(`insert into public.appointments (lead_id, user_id, project_id, set_stage, appt_date, appt_time, duration_min, rep_name, status_id, qa_status)
  values (${lead}, ${SEAN}, ${APPT}, 'appt', ${lit(inDays(3))}, '10:00 AM', 30, 'Bret Godsey', (select id from public.appointment_statuses where name = 'Scheduled'), 'passed')`);

const mail = await startMailCatcher(2525);
const browser = await launchBrowser();
const sent = () => mail.messages.filter((m) => m.to.includes(TO));
const plain = (m) => m.raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const pick = (page, name) => page.ev(`(() => { const b = [...document.querySelectorAll('button[aria-pressed]')].find((x) => x.textContent.trim() === ${JSON.stringify(name)}); if (!b) return false; b.click(); return true; })()`);
const record = async (page, result, note) => {
  await page.go(`/leads/${lead}`, 4000);
  check(`${result} is offered`, Boolean(await until(() => pick(page, result))));
  await until(() => page.ev(`!!document.querySelector('[data-client-note]')`));
  const hint = await page.ev(`document.querySelector('[data-client-note]').closest('div').parentElement.innerText`);
  await page.fill("[data-client-note]", note);
  await page.click("button", "Save:");
  return hint;
};

try {
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1400, height: 1000 });

  // Appointment-Not Confirmed (Sean, Dec 2026): not reached, not cancelled either; the client to call to confirm.
  section("Not Confirmed");
  const confirmPay = () => sql(`select coalesce(sum(amount), 0)::text from public.pay_events where lead_id = ${lead} and kind = 'confirmation'`);
  const nhint = await record(sean, "Appointment-Not Confirmed", "Left Dana a voicemail and a text; please call her to confirm before heading out");
  check("the Client notes box is there for it, saying the client is emailed NOT CONFIRMED", /NOT CONFIRMED/.test(nhint ?? ""), nhint);
  check("the lead sheet is emailed to the client", Boolean(await until(() => sent().length === 1, { timeout: 15000 })), JSON.stringify(mail.messages.map((m) => m.to)));
  const unconfirmed = sent()[0];
  check("…as “Appointment - <company> (NOT CONFIRMED)”", unconfirmed?.headers.subject === `Appointment - ${COMPANY} (NOT CONFIRMED)`, unconfirmed?.headers.subject);
  const nbody = unconfirmed ? plain(unconfirmed) : "";
  check("…marked not confirmed, with the note", nbody.includes("APPOINTMENT NOT CONFIRMED") && nbody.includes("please call her to confirm"), nbody.slice(0, 400));
  check("…straight away: nothing waiting in QA", held() === 0, String(held()));
  check("the appointment reads Not Confirmed, not confirmed yet",
    sql(`select s.name || ' ' || (a.confirmed_at is null) from public.appointments a join public.appointment_statuses s on s.id = a.status_id where a.lead_id = ${lead}`) === "Not Confirmed true");
  check("…and Sean is paid confirmation for it", confirmPay() === "5.00", confirmPay());

  section("Confirmed");
  const hint = await record(sean, "Appointment-Confirmed", "Confirmed with Dana; bring the dec pages");
  check("the Client notes box is there for it, saying the client is emailed", /CONFIRMED/.test(hint ?? ""), hint);
  check("the lead sheet is emailed to the client again", Boolean(await until(() => sent().length === 2, { timeout: 15000 })), JSON.stringify(mail.messages.map((m) => m.to)));
  check("…confirmation not paid twice", confirmPay() === "5.00", confirmPay());
  const confirmed = sent()[1];
  check("…as “Appointment - <company> (CONFIRMED)”", confirmed?.headers.subject === `Appointment - ${COMPANY} (CONFIRMED)`, confirmed?.headers.subject);
  const body = confirmed ? plain(confirmed) : "";
  check("…marked confirmed, with the note and the appointment to add to a calendar",
    body.includes("APPOINTMENT CONFIRMED") && body.includes("Confirmed with Dana; bring the dec pages") && body.includes("10:00 AM") && /Add to calendar/.test(body), body.slice(body.indexOf("LEAD SHEET"), body.indexOf("LEAD SHEET") + 1500));
  check("…and kept on the lead", sql(`select string_agg(result || ':' || status, ',' order by id) from public.lead_deliveries where lead_id = ${lead}`) === "Appointment-Not Confirmed:sent,Appointment-Confirmed:sent");
  check("…straight away, though appointments are held for QA: nothing waiting in QA", held() === 0, String(held()));

  section("Cancelled");
  await record(sean, "Appointment-Invalid", "Cancelled: the owner is out of town until next month");
  check("the client is emailed again", Boolean(await until(() => sent().length === 3, { timeout: 15000 })));
  const cancelled = sent()[2];
  check("…as “Appointment - <company> (CANCELLED)”", cancelled?.headers.subject === `Appointment - ${COMPANY} (CANCELLED)`, cancelled?.headers.subject);
  const cbody = cancelled ? plain(cancelled) : "";
  check("…the appointment shown cancelled, with the reason, and nothing to add to a calendar",
    cbody.includes("APPOINTMENT CANCELLED") && /10:00 AM \(CANCELLED\)/.test(cbody) && cbody.includes("out of town until next month") && !/Add to calendar/.test(cbody), cbody.slice(0, 400));
  check("…straight away too: nothing waiting in QA", held() === 0, String(held()));
  check("…its confirmation pay taken back", confirmPay() === "0.00", confirmPay());

  section("Sent again by hand");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage();
  await admin.go(`/leads/${lead}`, 4000);
  await admin.click('[role=tab][data-tab="deliveries"]');
  await admin.click("[data-resend-delivery]");
  check("“Send to client again” sends the latest: cancelled", Boolean(await until(() => sent().length === 4, { timeout: 15000 })) && sent()[3]?.headers.subject === `Appointment - ${COMPANY} (CANCELLED)`, sent()[3]?.headers.subject);

  // Appointment-Rescheduled (Sean, Nov 2026): the invalid one set again on another day.
  section("Rescheduled, after it was cancelled");
  await sean.go(`/leads/${lead}`, 4000);
  check("the invalid appointment still has its follow-up, marked so", Boolean(await until(() => sean.ev(`!!document.querySelector('[data-follow-up-invalid]')`))));
  const followUps = (page) => page.ev(`[...document.querySelectorAll('[data-follow-up] button[aria-pressed]')].map((b) => b.textContent.trim())`);
  const offered = await followUps(sean);
  check("…offering only Appointment-Rescheduled", JSON.stringify(offered) === JSON.stringify(["Appointment-Rescheduled"]), JSON.stringify(offered));
  await pick(sean, "Appointment-Rescheduled");
  await until(() => sean.ev(`!!document.querySelector('[data-appt-fields="reschedule"] input[name="appt_date"]')`));
  const rhint = await sean.ev(`document.querySelector('[data-client-note]').closest('div').parentElement.innerText`);
  check("it asks for the new day and time, from where it was, the client told RESCHEDULED",
    /Was set for/.test(await sean.ev(`document.querySelector('[data-current-appt]')?.textContent ?? ''`)) && /RESCHEDULED/.test(rhint ?? ""), rhint);
  // Typed into the date box, as a person would (M/D/YY).
  const [yy, mm, dd] = inDays(9).split("-");
  await sean.fill('[data-appt-fields] input[aria-label="Appointment date"]', `${Number(mm)}/${Number(dd)}/${yy.slice(2)}`);
  await sean.ev("document.activeElement?.blur()");
  await sean.fill('[data-appt-fields] select[name="appt_time"]', "1:30 PM");
  await sean.fill("[data-client-note]", "Moved: Dana is traveling that week");
  await sean.click("button", "Save:");
  check("the client is emailed again", Boolean(await until(() => sent().length === 5, { timeout: 15000 })),
    await sean.ev(`[...document.querySelectorAll('[role=alert], [data-sonner-toast]')].map((e) => e.textContent).join(' | ')`));
  const moved = sent()[4];
  check("…as “Appointment - <company> (RESCHEDULED)”", moved?.headers.subject === `Appointment - ${COMPANY} (RESCHEDULED)`, moved?.headers.subject);
  const mbody = moved ? plain(moved) : "";
  check("…marked rescheduled, the new time to add to a calendar, and why",
    mbody.includes("APPOINTMENT RESCHEDULED") && /1:30 PM \(RESCHEDULED\)/.test(mbody) && /Add to calendar/.test(mbody) && mbody.includes("Dana is traveling that week"), mbody.slice(0, 400));
  check("…straight away: nothing waiting in QA", held() === 0, String(held()));
  check("the appointment is on its new day, an appointment again, its pay back",
    sql(`select appt_date::text || ' ' || appt_time || ' ' || (invalid_at is null) from public.appointments where lead_id = ${lead}`) === `${inDays(9)} 1:30 PM true`,
    sql(`select appt_date::text || ' ' || appt_time || ' ' || (invalid_at is null) from public.appointments where lead_id = ${lead}`));
  await sean.go(`/leads/${lead}`, 4000);
  const now = await until(async () => {
    const o = await followUps(sean);
    return o?.includes("Appointment-Confirmed") ? o : null;
  });
  check("…to be confirmed again", JSON.stringify(now) === JSON.stringify(["Appointment-Confirmed", "Appointment-Not Confirmed", "Appointment-Rescheduled", "Appointment-Invalid"]), JSON.stringify(now));

  section("Daily Production counts it against Sean");
  await admin.go("/", 8000);
  const count = await until(() => admin.ev(`document.querySelector('[data-production-row="${SEAN}"] [data-rescheduled]')?.textContent ?? null`), { timeout: 15000 });
  check("a Rescheduled column, Sean's at 1 or more", Number(count) >= 1, count);
} finally {
  browser.close();
  await mail.close();
  sql(`update public.app_settings set value = ${lit(mailSetting)}::jsonb where key = 'mail'`);
  if (deliveryBefore) sql(`update public.app_settings set value = ${lit(deliveryBefore)}::jsonb where key = 'delivery'`);
  else sql("delete from public.app_settings where key = 'delivery'");
  sql(`delete from public.delivery_holds where lead_id = ${lead}`);
  sql(`delete from public.lead_deliveries where lead_id = ${lead}`);
  sql(`delete from public.pay_events where lead_id = ${lead}`);
  sql(`delete from public.call_records where lead_id = ${lead}`);
  sql(`delete from public.appointments where lead_id = ${lead}`);
  sql(`delete from public.notifications where title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.insurance_details where lead_id = ${lead}`);
  sql(`delete from public.leads where id = ${lead}`);
  sql(`delete from public.projects where id = ${APPT}`);
  sql(`delete from public.companies where id = ${company}`);
}
finish("appointment notices");
