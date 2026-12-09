/**
 * Call-back reminders on the lead sheet, as the client asked: set before
 * moving on, listed above the call results and in the call history, and at
 * the time a notification in the bell that opens the lead. Also, from the
 * same feedback: the decision maker's lines show even when empty (so their
 * Email button is there), and an administrator can correct someone's
 * sign-in email, which is where replies to their emails go.
 *
 * Runs on its own test client and removes everything it made.
 *
 *   npm run test:e2e      (SHOTS=<dir> to keep screenshots)
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { sessionCookies } from "../support/auth.mjs";

const RUN = Date.now();
const TAG = `RM-E2E ${RUN}`;
const SHOTS = process.env.SHOTS;
const SEAN = Number(sql("select id from public.users where email='sean@beacon.test'"));
const RACHEL = Number(sql("select id from public.users where email='rachel@beacon.test'"));
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const project = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id)
  values (${lit(`${TAG} DBDev`)}, ${company}, (select id from public.project_types where code='DBDV'), 1) returning id`));
const lead = Number(sql(`insert into public.leads (company_name, contact_name, phone, email, decision_maker, dm_title, project_id, assigned_user_id)
  values (${lit(`${TAG} Sine Wave`)}, 'Daniel Harpel', '623-695-5500', 'frenchh8er@gmail.test', 'Henry J Park', 'Principal', ${project}, ${SEAN}) returning id`));
const NEW_EMAIL = `rachel.colestock.${RUN}@signaturemktg.test`;

const browser = await launchBrowser({ mouse: true });
// Count the notes the page plays (Web Audio), so the chime can be heard by the test.
const EARS = `(() => { const Real = window.AudioContext; if (!Real) return; window.__notes = 0;
  window.AudioContext = class extends Real { createOscillator() { window.__notes += 1; return super.createOscillator(); } }; })()`;
const shot = (page, name) => (SHOTS ? page.screenshot(`${SHOTS}/${name}.png`) : null);

try {
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage();
  await sean.send("Page.addScriptToEvaluateOnNewDocument", { source: EARS });
  await sean.go(`/leads/${lead}`, 4000);
  check("someone not yet asked is offered desktop pop-ups, once", /Get notifications on your desktop/.test((await sean.waitToast(/Get notifications on your desktop/, 8000)) ?? ""));

  section("The decision maker's lines, even when empty");
  const dm = await sean.ev(`[...document.querySelectorAll('[data-person="Decision maker"] [data-contact-line]')].map((l) => ({
    kind: l.dataset.contactLine, text: l.innerText.split('\\n').pop(), call: !!l.querySelector('a[href^="tel:"]'), email: !!l.querySelector('[data-email-to]') }))`);
  check("business, mobile and email are listed, “None on file” when empty",
    JSON.stringify(dm.map((l) => [l.kind, l.text])) === JSON.stringify([["Email", "None on file"], ["Business", "None on file"], ["Mobile", "None on file"]]), JSON.stringify(dm));
  check("…with the Email button, to type the address they give", dm[0]?.email && !dm[1]?.call && !dm[2]?.call, JSON.stringify(dm));

  section("Setting a reminder");
  // In the top bar beside Transfer (David and Kristy, Dec 2026), not over the call result.
  check("the call-back reminder is in the top bar", await sean.ev(`!!document.querySelector('[data-lead-actions] [data-reminders] [data-set-reminder]') && !document.querySelector('[data-side-column] [data-reminders]')`));
  await sean.mouseClick("[data-set-reminder]");
  await until(() => sean.ev(`!!document.querySelector('[role=dialog] select[name="remind_time"]')`));
  // The time list (long, so it opens with a search box), open in the dialog: the mouse wheel must
  // scroll it, not be stopped by the dialog.
  await sean.mouseClick('[role=dialog] select[name="remind_time"] ~ button');
  await until(() => sean.ev("!!document.querySelector('[data-search-select-list] [role=listbox]')"));
  const at = await sean.ev("(() => { const r = document.querySelector('[data-search-select-list] [role=listbox]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
  await sean.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: 240 });
  await sleep(400);
  const wheel = await sean.ev("({ open: !!document.querySelector('[data-search-select-list]'), scrolled: document.querySelector('[data-search-select-list] [role=listbox]')?.scrollTop ?? 0 })");
  check("the mouse wheel scrolls the open time list", wheel.open && wheel.scrolled > 0, JSON.stringify(wheel));
  await sean.key("Escape");
  await sean.key("Escape");
  await sleep(200);
  if (!(await sean.ev(`!!document.querySelector('[role=dialog]')`))) {
    await sean.mouseClick("[data-set-reminder]");
    await until(() => sean.ev(`!!document.querySelector('[role=dialog] select[name="remind_time"]')`));
  }
  await sean.fill('[role=dialog] input[aria-label="Reminder day"]', "tomorrow");
  await sean.ev("document.activeElement.blur()");
  await sean.fill('[role=dialog] select[name="remind_time"]', "2:00 PM");
  await sean.fill('[role=dialog] textarea[name="note"]', "Ask for Henry");
  await shot(sean, "reminder-form");
  await sean.click("[role=dialog] button[type=submit]");
  check("saving says so", /Reminder set/.test((await sean.waitToast(/Reminder set/, 8000)) ?? ""));
  const id = Number(await until(() => sql(`select id from public.reminders where lead_id = ${lead}`) || null));
  // On the person's own clock, the browser's (client, Nov 2026), kept with it.
  const own = await sean.ev("Intl.DateTimeFormat().resolvedOptions().timeZone");
  const local = sql(`select to_char(remind_at at time zone ${lit(own)}, 'HH24:MI') || ' ' || ((remind_at at time zone ${lit(own)})::date - (now() at time zone ${lit(own)})::date) || ' ' || time_zone from public.reminders where id = ${id}`);
  check("…for 2:00 PM tomorrow on my own clock", local === `14:00 1 ${own}`, local);
  // Once the sheet has refreshed with it.
  const button = await until(async () => {
    const t = await sean.ev(`document.querySelector('[data-reminders-button]')?.textContent ?? null`);
    return /2:00 PM/.test(t ?? "") ? t : null;
  }, { timeout: 10000 }) ?? (await sean.ev(`document.querySelector('[data-set-reminder]')?.outerHTML ?? null`));
  check("the button says when the call-back is", /Call-back/.test(button ?? "") && /2:00 PM/.test(button ?? ""), button);
  await sean.mouseClick("[data-set-reminder]");
  const listed = await until(() => sean.ev(`document.querySelector('[role=dialog] [data-reminder="${id}"]')?.innerText ?? null`));
  check("…and opened, it is listed with its note", /2:00 PM/.test(listed ?? "") && /Ask for Henry/.test(listed ?? ""), listed);
  await sean.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(() => sean.ev(`!document.querySelector('[role=dialog]')`));
  const row = await sean.ev(`document.querySelector('[data-reminder-row]')?.innerText ?? ''`);
  check("…and in the call history", /Call-back reminder/.test(row) && /Sean Fitzgerald/.test(row) && /Ask for Henry/.test(row), row);
  await shot(sean, "reminder-set");

  section("At the time");
  sql(`update public.notifications set read_at = coalesce(read_at, now()) where user_id = ${SEAN}`);
  sql(`update public.reminders set remind_at = now() - interval '1 minute' where id = ${id}`);
  sql("select public.deliver_reminders()");
  const notesBefore = await sean.ev("window.__notes ?? 0");
  const toast = await sean.waitToast(/Call back:/, 10000);
  check("the bell pops up “Call back: …” at once", (toast ?? "").includes(`Call back: ${TAG} Sine Wave`), toast);
  check("…with its sound: the reminder's four notes", Boolean(await until(async () => (await sean.ev("window.__notes ?? 0")) - notesBefore >= 4)), String((await sean.ev("window.__notes ?? 0")) - notesBefore));
  await sleep(10000);
  check("…and the pop-up stays until it is dealt with, with Open lead", /Call back:[\s\S]*Open lead/.test((await sean.toasts()) ?? ""), await sean.toasts());
  await sean.click('button[aria-label^="Notifications"]');
  await until(() => sean.ev(`!!document.querySelector('[data-notification-panel]')`));
  await sean.click("[data-notification-panel] button", `Call back: ${TAG}`);
  const opened = await until(async () => (await sean.path()).startsWith("/notifications/") && sean.path());
  // The address changes before the page arrives.
  const shown = await until(async () => /Ask for Henry/.test(await sean.text()), { timeout: 10000 });
  check("opening it shows the reminder", Boolean(opened) && Boolean(shown), `${opened} ${(await sean.text()).slice(0, 300)}`);
  check("…with a link to the lead", Boolean(await until(() => sean.ev(`!![...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '/leads/${lead}')`))));
  await sean.go(`/leads/${lead}`, 4000);
  check("the sheet no longer lists it as to come", Boolean(await until(() => sean.ev(`!!document.querySelector('[data-set-reminder]') && !document.querySelector('[data-reminders-button]')`))));

  section("Sound on and off");
  // On the Notifications page, not the bell's list (Nov 2026).
  await sean.go("/notifications", 5000);
  await until(() => sean.ev(`!!document.querySelector('[data-sound-switch]')`));
  check("the Notifications page says a sound plays", (await sean.ev(`document.querySelector('[data-sound-switch]').dataset.soundSwitch`)) === "on");
  await sean.click("[data-sound-switch] button");
  check("…and it can be turned off", Boolean(await until(async () => (await sean.ev(`document.querySelector('[data-sound-switch]')?.dataset.soundSwitch`)) === "off")));
  const quiet = await sean.ev("window.__notes ?? 0");
  sql(`insert into public.notifications (user_id, kind, title, link) values (${SEAN}, 'system', ${lit(`${TAG} quiet`)}, '/leads/${lead}')`);
  await sean.waitToast(new RegExp(`${TAG} quiet`), 10000);
  await sleep(800);
  check("…when nothing plays", (await sean.ev("window.__notes ?? 0")) === quiet);
  await sean.click("[data-sound-switch] button");
  await sean.go(`/leads/${lead}`, 4000);

  section("Cancelling one");
  await sean.mouseClick("[data-set-reminder]");
  await until(() => sean.ev(`!!document.querySelector('[role=dialog] select[name="remind_time"]')`));
  await sean.fill('[role=dialog] input[aria-label="Reminder day"]', "tomorrow");
  await sean.ev("document.activeElement.blur()");
  await sean.fill('[role=dialog] select[name="remind_time"]', "3:00 PM");
  await sean.click("[role=dialog] button[type=submit]");
  const second = Number(await until(() => sql(`select id from public.reminders where lead_id = ${lead} and sent_at is null`) || null));
  await until(() => sean.ev(`!!document.querySelector('[data-reminders-button]') && !document.querySelector('[role=dialog]')`));
  await sean.mouseClick("[data-set-reminder]");
  await until(() => sean.ev(`!!document.querySelector('[data-reminder="${second}"] button')`));
  await sean.click(`[data-reminder="${second}"] button`);
  const asked = await until(() => sean.ev(`document.querySelector('[data-confirm-dialog]')?.innerText ?? null`));
  check("the × asks first", /Cancel this reminder\?/.test(asked ?? "") && sql(`select count(*) from public.reminders where id = ${second}`) === "1", asked);
  await sean.click("[data-confirm-dialog] [data-confirm]");
  check("…then cancels it", Boolean(await until(() => sql(`select count(*) from public.reminders where id = ${second}`) === "0")));

  section("Someone not on the name");
  const tyler = await (await browser.newContext({ as: "agent@beacon.test" })).newPage();
  await tyler.go(`/leads/${lead}`, 4000);
  check("no Remind me", await tyler.ev(`!document.querySelector('[data-reminders]')`));

  section("Correcting a sign-in email");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage();
  await admin.go(`/users?q=${encodeURIComponent("Rachel")}`, 4000);
  await admin.pointer('button[aria-label="Actions for Rachel Colestock"]');
  await sleep(300);
  check("an administrator opens Rachel's account", await admin.menuItem("Edit"));
  await until(() => admin.ev(`!!document.querySelector('[role=dialog] input[name="email"]')`));
  await admin.fill('[role=dialog] input[name="email"]', NEW_EMAIL);
  await admin.click("[role=dialog] button[type=submit]");
  check("…changes her email", Boolean(await until(() => sql(`select email from public.users where id = ${RACHEL}`) === NEW_EMAIL, { timeout: 10000 })),
    sql(`select email from public.users where id = ${RACHEL}`));
  check("…and her sign-in moves with it", sql(`select email from auth.users where id = (select auth_id from public.users where id = ${RACHEL})`) === NEW_EMAIL);
  let signsIn = false;
  try { signsIn = (await sessionCookies(NEW_EMAIL)).size > 0; } catch { signsIn = false; }
  check("she signs in with the new one", signsIn);
} finally {
  browser.close();
  // Rachel back as she was: her sign-in, then her directory row.
  sql(`update auth.users set email = 'rachel@beacon.test' where id = (select auth_id from public.users where id = ${RACHEL})`);
  sql(`update public.users set email = 'rachel@beacon.test' where id = ${RACHEL}`);
  sql(`delete from public.activity_log where (entity = 'lead' and entity_id = ${lead}) or (entity = 'user' and entity_id = ${RACHEL} and action = 'user.email')`);
  sql(`delete from public.notifications where link = '/leads/${lead}'`);
  sql(`delete from public.leads where id = ${lead}`);
  sql(`delete from public.projects where id = ${project}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("reminders");
