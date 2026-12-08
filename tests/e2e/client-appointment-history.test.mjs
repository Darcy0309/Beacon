/**
 * An appointment's history for the client's people (Sean, Dec 2026: "When a client/agent pulls up an appointment
 * (not leads) … all same info available like managers, but without the recordings or transcript and no ability to
 * use the email or text feature… just view it"): on an appointment's lead, the Conversation (calls with their AI
 * summary, the results logged, the texts), Appointments, Appointment Updates, Deliveries and Emails, to read. No
 * recording, transcript, call notes or text box. On a lead with no appointment, none of it.
 *
 *   node tests/run.mjs tests/e2e/client-appointment-history.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `CAH-TEST ${Date.now()}`;
const CLIENT = Number(sql("select id from public.users where email='client@beacon.test'"));
const SEAN = Number(sql("select id from public.users where email='sean@beacon.test'"));
const clientCompany = sql(`select coalesce(company_id::text, 'null') from public.users where id=${CLIENT}`);
const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const CALL = `CA${hex()}`, REC = `RE${hex()}`;

const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const project = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, start_date)
  values (${lit(`${TAG} Churches`)}, ${company}, (select id from public.project_types where code='APPT'), 1, current_date - 30) returning id`));
sql(`update public.users set company_id = ${company} where id = ${CLIENT}`);
const lead = (name) => Number(sql(`insert into public.leads (company_name, contact_name, phone, project_id, stage, city, state)
  values (${lit(`${TAG} ${name}`)}, 'Pat Jones', '6025550188', ${project}, 'appt', 'Mesa', 'AZ') returning id`));
const L1 = lead("Fusion Air"), L2 = lead("Desert Roofing");
sql(`insert into public.appointments (lead_id, project_id, set_project_id, user_id, appt_date, appt_time, qa_status, rep_name)
  values (${L1}, ${project}, ${project}, ${SEAN}, current_date + 3, '10:00 AM', 'passed', 'Bret Godsey')`);
for (const L of [L1, L2]) {
  sql(`insert into public.call_records (lead_id, project_id, user_id, call_date, call_result, notes, stage)
    values (${L}, ${project}, ${SEAN}, now() - interval '2 days', 'Appointment', ${lit(`${TAG} INTERNAL call note`)}, 'appt')`);
  sql(`insert into public.lead_deliveries (lead_id, project_id, result, to_address, status) values (${L}, ${project}, 'Appointment', 'office-${L}@example.test', 'sent')`);
  sql(`insert into public.lead_emails (lead_id, user_id, to_address, subject, body, status) values (${L}, ${SEAN}, 'pat@example.test', ${lit(`${TAG} Confirming ${L}`)}, 'See you Thursday.', 'sent')`);
  sql(`insert into public.lead_texts (lead_id, user_id, direction, from_number, to_number, body, status) values (${L}, ${SEAN}, 'out', '+16025550100', '+16025550188', ${lit(`${TAG} text ${L}`)}, 'delivered')`);
}
sql(`insert into public.phone_calls (call_sid, parent_sid, user_id, direction, number, status, started_at, answered_at, ended_at, talk_seconds, lead_id)
  values ('${CALL}', '${CALL}', ${SEAN}, 'out', '+16025550188', 'completed', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days' + interval '90 seconds', 90, ${L1})`);
sql(`insert into public.phone_recordings (recording_sid, call_sid, user_id, seconds, lead_id, transcript_status, transcript, summary)
  values ('${REC}', '${CALL}', ${SEAN}, 90, ${L1}, 'done', ${lit(JSON.stringify([{ who: "ours", text: `${TAG} TRANSCRIPT line` }]))}::jsonb,
    ${lit(JSON.stringify({ overview: `${TAG} overview of the call`, points: ["Wants a quote on the building"], next_step: "Meet Thursday" }))}::jsonb)`);

const browser = await launchBrowser();
try {
  const client = await (await browser.newContext({ as: "client@beacon.test" })).newPage({ width: 1440, height: 950 });
  const tabs = () => client.ev(`[...document.querySelectorAll('[role=tab][data-tab]')].map((t) => t.dataset.tab)`);
  const panel = (id) => client.ev(`document.querySelector('[data-tab-panel="${id}"]')?.textContent ?? ''`);

  section("An appointment's lead");
  await client.go(`/leads/${L1}`, 5000);
  await until(() => client.ev(`!!document.querySelector('[data-tab-panel="conversation"]')`));
  const t1 = await tabs();
  check("Conversation, Appointments, Appointment Updates, Deliveries and Emails", ["conversation", "appointments", "updates", "deliveries", "emails"].every((t) => t1.includes(t)), JSON.stringify(t1));
  const conv = await panel("conversation");
  check("the call, with its AI summary", conv.includes(`${TAG} overview of the call`) && conv.includes("Meet Thursday") && conv.includes("Outgoing call"));
  check("…the result logged on it, not the call notes", conv.includes("Appointment") && !conv.includes("INTERNAL call note"));
  check("…the texts", conv.includes(`${TAG} text ${L1}`));
  check("no recording or transcript", !conv.includes("TRANSCRIPT line") && !(await client.ev(`!!document.querySelector('[data-tab-panel="conversation"] audio, [data-conversation-recording]')`)));
  check("no text box", !(await client.ev(`!!document.querySelector('[data-conversation-reply], [data-conversation-body]')`)));
  check("Deliveries: to whom it went", (await panel("deliveries")).includes(`office-${L1}@example.test`));
  check("…without Send again", !(await client.ev(`!!document.querySelector('[data-tab-panel="deliveries"] button')`)));
  check("Emails: what was sent", (await panel("emails")).includes(`${TAG} Confirming ${L1}`));
  const api = await client.ev(`fetch('/api/leads/${L1}/conversation').then((r) => r.json())`);
  check("the conversation as the page asks for it: no recording's id", Array.isArray(api?.items) && !JSON.stringify(api).includes(REC) && !JSON.stringify(api).includes("TRANSCRIPT"), JSON.stringify(api).slice(0, 200));
  check("the recording can't be played", (await client.ev(`fetch('/api/phone/recordings/${REC}').then((r) => r.status)`)) === 403);

  section("A lead with no appointment");
  await client.go(`/leads/${L2}`, 5000);
  const t2 = await tabs();
  check("no Deliveries or Emails", !t2.includes("deliveries") && !t2.includes("emails"), JSON.stringify(t2));
  check("…nor its texts", !(await panel("conversation")).includes(`${TAG} text ${L2}`));
  check("…nor its conversation asked for", (await client.ev(`fetch('/api/leads/${L2}/conversation').then((r) => r.status)`)) === 403);
} finally {
  browser.close();
  sql(`update public.users set company_id = ${clientCompany} where id = ${CLIENT}`);
  sql(`delete from public.phone_recordings where recording_sid = '${REC}'`);
  sql(`delete from public.phone_calls where call_sid = '${CALL}'`);
  for (const t of ["lead_texts", "lead_emails", "lead_deliveries", "call_records", "appointments"]) sql(`delete from public.${t} where lead_id in (${L1}, ${L2})`);
  sql(`delete from public.leads where id in (${L1}, ${L2})`);
  sql(`delete from public.projects where id = ${project}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("client appointment history");
