/**
 * Leads loaded onto a DB dev project before it is linked to an appointment project go there once it is (Sean, Dec
 * 2026: an old list imported onto a client's 2022-2026 DB dev project, "It's saying that there's 1,173 hot leads…
 * But they're not coming up on a pipeline anywhere… the appointment project… shows there's 0 leads").
 *
 * A DB dev project with no appointment project; on it, as an import leaves them: two leads (one Lead-Hot Lead, the
 * old system's appointment column saying Lead-No Contact), an appointment (with its appointment), and a name still to
 * call. Linked to the client's appointment project: the leads and the appointment move there, the name stays.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/promote-on-link.test.mjs
 */
import { check, finish, section } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";

const TAG = `POL ${Date.now()}`;
const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const typeId = (c) => sql(`select id from public.project_types where code=${lit(c)}`);
const result = (type, name) => Number(sql(`select id from public.call_results where project_type = ${lit(type)} and name = ${lit(name)}`));
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Underwriters`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
const DBDV = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} 2022-2026 DBDev`)}, ${company}, ${typeId("DBDV")}, 1) returning id`));
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${APPT}, ${SEAN})`);
const name = (label, res, appt = null) => Number(sql(`insert into public.leads (company_name, project_id, result_id, call_result_dbdv, call_result_appt, lead_date)
  values (${lit(`${TAG} ${label}`)}, ${DBDV}, ${res}, (select name from public.call_results where id = ${res}), ${appt ? lit(appt) : "null"}, '2023-04-12 15:00+00') returning id`));
const HOT = name("Hot", result("DBDV", "Lead-Hot Lead"), "Lead-No Contact");
const LEAD = name("Plain", result("DBDV", "Lead"));
const SET = name("Set", result("DBDV", "Appointment"), "Appointment");
const VIABLE = name("Still To Call", Number(sql("select id from public.call_results where project_type = 'DBDV' and viable and callable order by id limit 1")));
const APPT_ROW = Number(sql(`insert into public.appointments (lead_id, project_id, appt_date, appt_time) values (${SET}, ${DBDV}, '2024-02-01', '10:00 AM') returning id`));
const where = (id) => sql(`select l.stage || '|' || l.project_id || '|' || coalesce(r.name, '') || '|' || coalesce(l.source_project_id::text, '') || '|' || (l.resolved_at is null)
  from public.leads l left join public.call_results r on r.id = l.result_id where l.id = ${id}`);

try {
  section("Before the link: on the DB dev project");
  check("the leads wait there, as the import left them", where(HOT).startsWith(`dbdev|${DBDV}|Lead-Hot Lead`) && where(LEAD).startsWith(`dbdev|${DBDV}|Lead`), where(HOT));

  section("Linked to the appointment project");
  sql(`update public.projects set appt_project_id = ${APPT} where id = ${DBDV}`);
  check("a hot lead: on the appointment project, Lead-No Contact, still to work, from the DB dev project", where(HOT) === `appt|${APPT}|Lead-No Contact|${DBDV}|true`, where(HOT));
  check("a lead: the same", where(LEAD) === `appt|${APPT}|Lead-No Contact|${DBDV}|true`, where(LEAD));
  check("an appointment: there as one", where(SET).startsWith(`appt|${APPT}|Appointment|${DBDV}`), where(SET));
  check("…its appointment with it", Number(sql(`select project_id from public.appointments where id = ${APPT_ROW}`)) === APPT);
  check("developed when the old system had it", sql(`select (promoted_at at time zone 'UTC')::date from public.leads where id = ${HOT}`) === "2023-04-12");
  check("shared out to the appointment project's manager", Number(sql(`select assigned_user_id from public.leads where id = ${HOT}`)) === SEAN);
  check("a name still to call stays on the DB dev project", where(VIABLE).startsWith(`dbdev|${DBDV}|`), where(VIABLE));
  check("the appointment project's pipeline counts them", Number(sql(`select count(*) from public.leads where project_id = ${APPT} and deleted_at is null`)) === 3);
} finally {
  sql(`delete from public.appointments where id = ${APPT_ROW}`);
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)} or title like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`delete from public.project_assignments where project_id in (${APPT}, ${DBDV})`);
  sql(`update public.projects set appt_project_id = null where id = ${DBDV}`);
  sql(`delete from public.projects where id in (${DBDV}, ${APPT})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("promote on link");
