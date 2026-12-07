/**
 * Lead Explorer by date (Sean, Dec 2026: a client of years renewing for a new project; "a report at the project level
 * that we can run by date range to show us how many leads or appts were developed during that time and be able to
 * export it… similar to the Lead Explorer section, but have a date range and allow to pull db dev or appt projects").
 *
 * One client: a DB dev project promoting to its appointment project; a lead developed on it last year, one this
 * November (its appointment set the next day), and one imported from the old system, developed in 2019.
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/explore-dates.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `EXD ${Date.now()}`;
const typeId = (c) => sql(`select id from public.project_types where code=${lit(c)}`);
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const APPT = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id) values (${lit(`${TAG} Appts`)}, ${company}, ${typeId("APPT")}, 1) returning id`));
const DBDV = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, appt_project_id) values (${lit(`${TAG} DBDev`)}, ${company}, ${typeId("DBDV")}, 1, ${APPT}) returning id`));
const lead = (name, cols) => Number(sql(`insert into public.leads (company_name, project_id, stage, ${Object.keys(cols).join(", ")})
  values (${lit(`${TAG} ${name}`)}, ${APPT}, 'appt', ${Object.values(cols).join(", ")}) returning id`));
lead("Last Year", { source_project_id: DBDV, promoted_at: "'2025-03-10 15:00+00'" });
const NOV = lead("November", { source_project_id: DBDV, promoted_at: "'2026-11-05 15:00+00'" });
lead("Old System", { lead_date: "'2019-06-01 15:00+00'" });
sql(`insert into public.appointments (lead_id, project_id, appt_date, appt_time, appt_create_date) values (${NOV}, ${APPT}, '2026-11-12', '10:00 AM', '2026-11-06 15:00+00')`);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 1000 });
  const names = async (qs) => {
    await admin.go(`/explore?${qs}`, 6000);
    await until(() => admin.ev(`!!document.querySelector('[data-explore-dates]')`), { timeout: 15000 });
    await sleep(800);
    return (await admin.ev(`[...document.querySelectorAll('tbody tr a[href^="/leads/"]')].map((e) => e.textContent.trim()).filter((n) => n.startsWith(${JSON.stringify(TAG)}))`))
      .map((n) => n.replace(`${TAG} `, "")).sort().join(", ");
  };

  section("A DB dev project: the leads it developed");
  check("all of them, promoted to the appointment project", await names(`projects=${DBDV}`) === "Last Year, November");
  check("…in November", await names(`projects=${DBDV}&from=2026-11-01&to=2026-11-30`) === "November");
  const auth = sql("select auth_id from public.users where email = 'admin@beacon.test'");
  const offered = sql(`set role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: auth, role: "authenticated", aal: "aal2" }))}, false);
    select count(*) from jsonb_array_elements(public.lead_explore_options()->'projects') o where (o->>'value')::bigint = ${DBDV} and (o->>'count')::int = 2`).split("\n").pop();
  check("…offered under Project, with its 2", offered === "1", offered);

  section("The appointment project, by the days");
  check("up to the end of last year: last year's and the old system's (its lead date)",
    await names(`projects=${APPT}&from=2018-01-01&to=2025-12-31`) === "Last Year, Old System");
  check("an appointment set in November", await names(`projects=${APPT}&from=2026-11-01&to=2026-11-30&when=set`) === "November");
  check("…none set in October", await names(`projects=${APPT}&from=2026-10-01&to=2026-10-31&when=set`) === "");
  check("said at the top", /developed 1\/1\/2018 – 12\/31\/2025/.test(await names(`projects=${APPT}&from=2018-01-01&to=2025-12-31`).then(() => admin.ev(`document.body.innerText`))));

  section("Appt set, from the panel");
  await names(`projects=${APPT}&from=2026-11-01&to=2026-11-30`);
  await admin.click('[data-dates-when="set"]');
  const url = await until(() => admin.ev(`location.search.includes('when=set') ? location.search : null`), { timeout: 10000 });
  check("Appt set chosen: the days kept, appointments set in them", /from=2026-11-01/.test(url ?? "") && /to=2026-11-30/.test(url ?? ""), url);

  section("Exported as asked");
  const csv = await admin.ev(`fetch('/api/explore/export?projects=${DBDV}&from=2026-11-01&to=2026-11-30').then((r) => r.text())`);
  check("the November lead, not last year's", csv.includes(`${TAG} November`) && !csv.includes(`${TAG} Last Year`), csv.slice(0, 200));
} finally {
  browser.close();
  sql(`delete from public.appointments where lead_id in (select id from public.leads where company_name like ${lit(`${TAG}%`)})`);
  sql(`delete from public.leads where company_name like ${lit(`${TAG}%`)}`);
  sql(`delete from public.projects where id in (${DBDV}, ${APPT})`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("explore dates");
