/**
 * X-Dates by Month's Pipeline Report (Sean, Dec 2026):
 *   - "it's showing DBDev (lead) projects - it should only be showing Appt projects"
 *   - "On the ones that are duplicating and showing 'No Manager', if you look at the far right column, they're showing
 *     managers assigned?": a name nobody holds is credited to whoever worked it on the project (who set its appointment,
 *     else who last called it, else the project's only manager); "No manager" only when none says
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/pipeline-credit.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `PCR ${Date.now()}`;
const user = (e) => Number(sql(`select id from public.users where email = ${lit(e)}`));
const [SEAN, RACHEL, MIKE] = ["sean@beacon.test", "rachel@beacon.test", "mike@beacon.test"].map(user);
const typeId = (c) => sql(`select id from public.project_types where code = ${lit(c)}`);
const today = sql("select (now() at time zone public.business_tz())::date");
const M = Number(sql(`select extract(month from ('${today}'::date + interval '1 month'))::int`));
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const project = (name, type) => Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} ${name}`)}, ${company}, ${typeId(type)}, 1) returning id`));
const TWO = project("Two Managers Appts", "APPT");
const ONE = project("One Manager Appts", "APPT");
const DB = project("Lead DBDev", "DBDV");
sql(`insert into public.project_assignments (project_id, ae_user_id) values (${TWO}, ${SEAN}), (${TWO}, ${RACHEL}), (${ONE}, ${MIKE}), (${DB}, ${SEAN})`);
const res = (type, cond) => sql(`select id from public.call_results where project_type = '${type}' and ${cond} order by id limit 1`);
const OFF = res("APPT", "not viable and coalesce(effect, 'none') not in ('appointment', 'confirm', 'appointment_invalid')");
const APPT = res("APPT", "effect = 'appointment'");
const DBV = res("DBDV", "viable and callable");
const name = (label, p, r, stage = "appt") => {
  const id = Number(sql(`insert into public.leads (company_name, project_id, result_id, stage) values (${lit(`${TAG} ${label}`)}, ${p}, ${r}, '${stage}') returning id`));
  sql(`insert into public.insurance_details (lead_id, ultimate_xdate) values (${id}, make_date(extract(year from '${today}'::date)::int + 1, ${M}, 12))`);
  return id;
};
const SET = name("Set by Rachel", TWO, APPT);
sql(`insert into public.appointments (lead_id, project_id, set_project_id, user_id, appt_date, appt_time, appt_create_date) values (${SET}, ${TWO}, ${TWO}, ${RACHEL}, '${today}'::date + 3, '10:00 AM', now())`);
const CALLED = name("Called by Sean", TWO, OFF);
sql(`insert into public.call_records (user_id, project_id, lead_id, call_date, notes) values (${SEAN}, ${TWO}, ${CALLED}, now() - interval '2 days', ${lit(TAG)})`);
name("Never called", TWO, OFF);
name("Mike's project", ONE, OFF);
name("Lead project", DB, DBV, "dbdev");

const asAdmin = (q) => sql(`set role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: sql("select auth_id from public.users where email = 'admin@beacon.test'"), role: "authenticated", aal: "aal2" }))}, false); ${q}`).split("\n").filter(Boolean).slice(1);
const report = (extra = "") => asAdmin(`select project || '|' || coalesce(manager_first, 'none') || '|' || total from public.pipeline_report(array[${M}], array[${TWO}, ${ONE}, ${DB}]::bigint[]${extra}) order by 1`);

const browser = await launchBrowser();
try {
  section("Credited to whoever worked them");
  const rows = report();
  const want = (p, who, n) => rows.includes(`${TAG} ${p}|${who}|${n}`);
  const first = (id) => sql(`select first_name from public.users where id = ${id}`);
  check("the appointment's name: the manager who set it", want("Two Managers Appts", first(RACHEL), 1), rows.join(" / "));
  check("a name called: who last called it", want("Two Managers Appts", first(SEAN), 1), rows.join(" / "));
  check("a name never called, on a project with two managers: No manager still", want("Two Managers Appts", "none", 1), rows.join(" / "));
  check("on a project with one manager: theirs", want("One Manager Appts", first(MIKE), 1) && !rows.some((r) => r.startsWith(`${TAG} One Manager Appts|none`)), rows.join(" / "));
  const rachel = report(`, null, null, null, array[${RACHEL}]::bigint[]`);
  check("the Manager filter takes them as credited", rachel.length === 1 && rachel[0] === `${TAG} Two Managers Appts|${first(RACHEL)}|1`, rachel.join(" / "));

  section("X-Dates by Month: appointment projects only");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 900 });
  await admin.go(`/reports/x-dates?client=${company}&rep=all&months=${M}`, 6000);
  await until(() => admin.ev("!!document.querySelector('[data-pipeline-report]')"), { timeout: 25000 });
  const shown = await until(async () => {
    const t = await admin.ev(`[...document.querySelectorAll('[data-pipeline-project]')].map((a) => a.textContent.trim()).filter((t) => t.startsWith(${JSON.stringify(TAG)}))`);
    return t?.length ? t : null;
  }, { timeout: 15000 });
  check("its appointment projects", (shown ?? []).some((t) => t.endsWith("Two Managers Appts")), JSON.stringify(shown));
  check("…no DB dev project", !(shown ?? []).some((t) => t.endsWith("Lead DBDev")), JSON.stringify(shown));
} finally {
  browser.close();
  sql(`delete from public.call_records where notes = ${lit(TAG)}`);
  sql(`delete from public.appointments where lead_id in (select id from public.leads where company_name like ${lit(`${TAG}%`)})`);
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`delete from public.project_assignments where project_id in (${TWO}, ${ONE}, ${DB})`);
  sql(`delete from public.projects where id in (${TWO}, ${ONE}, ${DB})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("pipeline credit");
