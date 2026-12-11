/**
 * Client Feedback (Sean, Dec 2026: "I don't see anything that is interactive to use"): a client rates us, picks a
 * topic, comments and says whether it may be shared; it is theirs (their account, their company, Open), they see it
 * under Your Feedback, and administrators are told. An administrator marks it resolved and picks it for the website;
 * one the client didn't allow to be shared can't be picked.
 *
 *   npm run test:e2e
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `FEEDBACK-TEST ${Date.now()}`;
const CLIENT = sql("select id from public.users where email = 'client@beacon.test'");
const COMPANY = sql(`select company_id from public.users where id = ${CLIENT}`);
const COMPANY_NAME = sql(`select name from public.companies where id = ${COMPANY}`);
const ADMIN = sql("select id from public.users where email = 'admin@beacon.test'");
// Administrators are told when the "New client feedback" alert is on (Alerts); on for the test, as it was after.
const ALERT_WAS = sql("select enabled from public.alert_rules where trigger = 'feedback_new' order by id limit 1");
sql("update public.alert_rules set enabled = true where trigger = 'feedback_new'");
const row = (cols) => sql(`select ${cols} from public.feedback where content like ${lit(`${TAG}%`)} order by id limit 1`);

const browser = await launchBrowser();
try {
  section("A client leaves feedback");
  const client = await (await browser.newContext({ as: "client@beacon.test" })).newPage();
  await client.go("/feedback", 3000);
  check("the page has a form to leave feedback", Boolean(await until(() => client.ev("Boolean(document.querySelector('[data-feedback-form]'))"), { timeout: 25000 })));
  check("…and no admin tiles", !/average rating/i.test(await client.text()));
  await client.fill("[data-feedback-comment]", `${TAG} Great appointments`);
  await client.click("[data-feedback-form] button[type=submit]");
  check("without a rating or topic it isn't sent, and says why",
    Boolean(await until(() => client.ev("/Choose 1 to 5 stars/.test(document.body.innerText) && /Choose what it's about/.test(document.body.innerText)"), { timeout: 10000 }))
    && sql(`select count(*) from public.feedback where content like ${lit(`${TAG}%`)}`) === "0");
  await client.ev("document.querySelector('[data-feedback-star=\"4\"]').click()");
  await client.fill("[data-feedback-topic]", sql("select id from public.nature_of_enquiry where name = 'Appointment quality'"));
  await client.fill("[data-feedback-comment]", `${TAG} Great appointments`);
  await client.ev("document.querySelector('[data-feedback-share]').click()");
  await client.click("[data-feedback-form] button[type=submit]");
  check("sent, with thanks", /Thanks/.test(await client.waitToast(/Thanks/, 10000)));
  const saved = row("rating || '|' || user_id || '|' || company_id || '|' || share_ok || '|' || featured || '|' || (select name from public.fb_statuses where id = fb_status_id) || '|' || coalesce(submitted_by, '')");
  check("saved as theirs: 4 stars, their account and company, OK to share, Open, their name", new RegExp(`^4\\|${CLIENT}\\|${COMPANY}\\|true\\|false\\|Open\\|.+`).test(saved), saved);
  await client.go("/feedback", 3000);
  check("…and listed under Your Feedback", (await client.text()).includes(`${TAG} Great appointments`));
  check("administrators are told who it's from",
    sql(`select count(*) from public.notifications where user_id = ${ADMIN} and title = ${lit(`New client feedback from ${COMPANY_NAME}`)} and body like ${lit(`%${TAG}%`)}`) === "1");

  section("An administrator works through it");
  const ID = row("id");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage();
  await admin.go("/feedback", 3000);
  await until(() => admin.ev(`Boolean(document.querySelector('[data-feedback-row="${ID}"]'))`), { timeout: 25000 });
  const shown = await admin.ev(`document.querySelector('[data-feedback-row="${ID}"]').innerText`);
  check("the client's name on it", shown.includes(COMPANY_NAME), shown);
  await admin.fill(`[data-feedback-status="${ID}"]`, sql("select id from public.fb_statuses where name = 'Resolved'"));
  check("marked Resolved", Boolean(await until(() => row("(select name from public.fb_statuses where id = fb_status_id)") === "Resolved" || null, { timeout: 10000 })));
  await admin.ev(`document.querySelector('[data-feedback-featured="${ID}"] [role=switch]').click()`);
  check("picked for the website", Boolean(await until(() => row("featured") === "t" || null, { timeout: 10000 })));

  section("Feedback not OK to share");
  sql(`insert into public.feedback (company_id, rating, content, share_ok) values (${COMPANY}, 5, ${lit(`${TAG} private`)}, false)`);
  const PRIVATE = sql(`select id from public.feedback where content = ${lit(`${TAG} private`)}`);
  await admin.go("/feedback", 3000);
  await until(() => admin.ev(`Boolean(document.querySelector('[data-feedback-row="${PRIVATE}"]'))`), { timeout: 25000 });
  check("has no website switch", await admin.ev(`!document.querySelector('[data-feedback-row="${PRIVATE}"] [role=switch]')
    && /Not OK to share/.test(document.querySelector('[data-feedback-row="${PRIVATE}"]').innerText)`));
  let refused = false;
  try { sql(`update public.feedback set featured = true where id = ${PRIVATE}`); } catch { refused = true; }
  check("…and the database won't put it on the website either", refused);
} finally {
  browser.close();
  sql(`delete from public.notifications where body like ${lit(`%${TAG}%`)}`);
  sql(`delete from public.feedback where content like ${lit(`${TAG}%`)}`);
  if (ALERT_WAS) sql(`update public.alert_rules set enabled = ${ALERT_WAS === "t"} where trigger = 'feedback_new'`);
}

finish("client-feedback");
