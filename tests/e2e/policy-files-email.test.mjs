/**
 * Policy files added on our side, sent to the client (Sean, Dec 2026: "when a policy file is attached to a record on
 * our end, it sends a new appt email to the agent without waiting for QA with (POLICY FILES) in the subject line").
 * A file added on the Policy Files tab of a lead with an appointment (still in QA) emails the sheet to the project's
 * delivery address as "Appointment - <company> (POLICY FILES)", the new file marked at the bottom; the client's people
 * are told in Lighthouse; a lead the client hasn't had yet sends nothing.
 *
 * Needs the app started with SMTP_HOST=127.0.0.1 SMTP_PORT=2525 (any SMTP_USER and SMTP_PASSWORD).
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { startMailCatcher } from "../support/smtp.mjs";
import { adminClient } from "../support/auth.mjs";

const RUN = Date.now();
const TAG = `PF-TEST ${RUN}`;
const SEAN = Number(sql("select id from public.users where email='sean@beacon.test'"));
const CLIENT = Number(sql("select id from public.users where email='client@beacon.test'"));
const CLIENT_CO = sql(`select company_id from public.users where id = ${CLIENT}`);
const TO = `appts.${RUN}@capital.test`;
const typeId = (code) => sql(`select id from public.project_types where code=${lit(code)}`);
const mailSetting = sql("select value::text from public.app_settings where key = 'mail'");
sql(`update public.app_settings set value = value || '{"from": "alerts@signaturemktg.net"}'::jsonb where key = 'mail'`);

const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, email) values (${lit(`${TAG} Appts`)}, ${CLIENT_CO}, ${typeId("APPT")}, 1, ${lit(TO)}) returning id`));
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${APPT}, ${SEAN})`);
const newLead = (name) => Number(sql(`insert into public.leads (company_name, contact_name, phone, city, state, project_id, assigned_user_id)
  values (${lit(`${TAG} ${name}`)}, 'Dana', '480-555-0100', 'Mesa', 'AZ', ${APPT}, ${SEAN}) returning id`));
const withAppt = newLead("Turf Co");
const tomorrow = sql("select ((now() at time zone public.business_tz())::date + 1)::text");
sql(`insert into public.appointments (lead_id, project_id, user_id, appt_date, appt_time, qa_status) values (${withAppt}, ${APPT}, ${SEAN}, ${lit(tomorrow)}, '10:00 AM', 'pending')`);
const notYet = newLead("Not Sent Co");

const dir = mkdtempSync(path.join(tmpdir(), "policy-files-"));
const pdf = path.join(dir, "dec-page.pdf");
writeFileSync(pdf, "%PDF-1.4\n% a dec page\n");

const mail = await startMailCatcher(2525);
const browser = await launchBrowser();
const sent = () => mail.messages.filter((m) => m.to.includes(TO));
const plain = (m) => m.raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

try {
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage();
  const addFile = async (leadId) => {
    await sean.go(`/leads/${leadId}?tab=files`, 4000);
    await sean.click('[role=tab][data-tab="files"]').catch(() => {});
    await until(() => sean.ev(`!!document.querySelector('[data-file-input]')`));
    const { root } = await sean.send("DOM.getDocument");
    const { nodeId } = await sean.send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-file-input]" });
    await sean.send("DOM.setFileInputFiles", { nodeId, files: [pdf] });
    return Number(await until(() => sql(`select id from public.documents where lead_id = ${leadId} and name = 'dec-page.pdf'`) || null, { timeout: 15000 }));
  };

  section("A file added to an appointment still in QA");
  const fileId = await addFile(withAppt);
  check("the file is kept with the lead", fileId > 0);
  check("the sheet is emailed to the project's delivery address", Boolean(await until(() => sent().length === 1 || null, { timeout: 15000 })), JSON.stringify(mail.messages.map((m) => m.to)));
  const msg = sent()[0];
  check("…as “Appointment - <company> (POLICY FILES)”", msg?.headers.subject === `Appointment - ${TAG} Turf Co (POLICY FILES)`, msg?.headers.subject);
  const body = msg ? plain(msg) : "";
  check("…saying so across the top", /NEW POLICY FILES/.test(body));
  check("…the new file at the bottom, marked and linked", /NEW \S{1,2} PDF/.test(body) && new RegExp(`/sheet/[^"\\s]+/files/${fileId}`).test(body));
  check("…kept in the lead's sends as POLICY FILES", sql(`select result from public.lead_deliveries where lead_id = ${withAppt} order by id desc limit 1`).endsWith("(POLICY FILES)"));
  check("the toast says it went to the client", Boolean(await until(() => sean.ev(`/emailed to the client \\(POLICY FILES\\)/.test(document.body.innerText)`) || null, { timeout: 8000 })));
  check("the client's people are told in Lighthouse",
    Number(sql(`select count(*) from public.notifications where user_id = ${CLIENT} and title = ${lit(`Policy file added: ${TAG} Turf Co`)}`)) === 1);

  section("A lead the client hasn't had");
  const before = mail.messages.length;
  await addFile(notYet);
  await sleep(2500);
  check("nothing is emailed", mail.messages.length === before && !mail.messages.some((m) => (m.headers.subject ?? "").includes("Not Sent Co")));
} finally {
  sql(`update public.app_settings set value = ${lit(mailSetting)}::jsonb where key = 'mail'`);
  sql(`delete from public.notifications where title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.lead_deliveries where lead_id in (${withAppt}, ${notYet})`);
  const stored = sql(`select coalesce(string_agg(storage_path, ','), '') from public.documents where lead_id in (${withAppt}, ${notYet})`);
  if (stored) await adminClient().storage.from("lead-files").remove(stored.split(","));
  sql(`delete from public.documents where lead_id in (${withAppt}, ${notYet})`);
  sql(`delete from public.appointments where lead_id in (${withAppt}, ${notYet})`);
  sql(`delete from public.leads where id in (${withAppt}, ${notYet})`);
  sql(`delete from public.project_assignments where project_id = ${APPT}`);
  sql(`delete from public.projects where id = ${APPT}`);
  await browser.close();
  await mail.close();
}
finish("policy files email");
