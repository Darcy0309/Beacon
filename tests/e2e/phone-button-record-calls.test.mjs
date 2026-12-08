/**
 * Sean, Dec 2026:
 *   - "What do we use to open the phone pad if we need to make a call outside of a lead record. Can there be a phone
 *     pad icon on the dashboard that opens it?": a phone in the top bar, for those who have the phone (Dec 2026: back
 *     there, by the chat button, after a while at the bottom right; topbar-chat.test.mjs)
 *   - "How can we turn recordings & transcripts on/off for users? Default should be always on, but Mike and I need the
 *     ability to turn admin users on/off": on the user's Edit, on to begin with; only an administrator changes it
 *
 * Puts back what it changed.
 *
 *   node tests/run.mjs tests/e2e/phone-button-record-calls.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const SEAN = Number(sql("select id from public.users where email = 'sean@beacon.test'"));
const NAME = sql(`select first_name || ' ' || last_name from public.users where id = ${SEAN}`);
const was = sql(`select record_calls from public.users where id = ${SEAN}`);
const as = (email, query) => sql(`set role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: sql(`select auth_id from public.users where email = ${lit(email)}`), role: "authenticated", aal: "aal2" }))}, false); ${query}`).split("\n").pop();

const browser = await launchBrowser();
try {
  section("The phone pad from any page");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 900 });
  await admin.go("/", 5000);
  check("a phone in the top bar", Boolean(await until(() => admin.ev(`(() => { const b = document.querySelector('[data-phone-button]'); return b && b.getBoundingClientRect().top < 80; })()`), { timeout: 10000 })));
  await admin.click("[data-phone-button]");
  check("…opening the phone on its keypad, no number in it", Boolean(await until(() => admin.ev(`(() => { const w = document.querySelector('[data-phone-window]'); const n = document.querySelector('[data-phone-number]');
    return w && w.getBoundingClientRect().width > 0 && (!n || !(n.value ?? n.textContent ?? '').trim()); })()`), { timeout: 8000 })));
  const client = await (await browser.newContext({ as: "client@beacon.test" })).newPage({ width: 1440, height: 900 });
  await client.go("/", 5000);
  await until(() => client.ev(`!!document.querySelector('[data-topbar-title]')`));
  check("…not for a client, who has no phone", Boolean(await until(() => client.ev(`!!document.querySelector('[data-chat-button]')`)))
    && !(await client.ev(`!!document.querySelector('[data-phone-button]')`)));

  section("Recording and transcripts, person by person");
  check("on to begin with", was === "t");
  const edit = async () => {
    await admin.go(`/users?q=${encodeURIComponent("sean@beacon.test")}`, 5000);
    await until(() => admin.ev(`!!document.querySelector('button[aria-label="Actions for ${NAME}"]')`));
    await admin.pointer(`button[aria-label="Actions for ${NAME}"]`);
    await sleep(300);
    await admin.menuItem("Edit");
    await until(() => admin.ev(`!!document.querySelector('[data-record-calls]')`));
  };
  await edit();
  check("on the user's Edit, ticked", await admin.ev(`document.querySelector('[data-record-calls]').checked === true`));
  await admin.click("[data-record-calls]");
  await admin.click("[role=dialog] button[type=submit]");
  check("unticked and saved: off", Boolean(await until(() => sql(`select record_calls from public.users where id = ${SEAN}`) === "f" || null, { timeout: 10000 })), await admin.toasts());
  await edit();
  check("…kept unticked on Edit", await admin.ev(`document.querySelector('[data-record-calls]').checked === false`));
  await admin.click("[data-record-calls]");
  await admin.click("[role=dialog] button[type=submit]");
  check("ticked again: on", Boolean(await until(() => sql(`select record_calls from public.users where id = ${SEAN}`) === "t" || null, { timeout: 10000 })));

  section("Only an administrator");
  let refused = "";
  try { as("sean@beacon.test", `update public.users set record_calls = false where id = ${SEAN}`); } catch (err) { refused = String(err.message ?? err); }
  check("a manager can't turn their own off", /administrator/i.test(refused) && sql(`select record_calls from public.users where id = ${SEAN}`) === "t", refused.slice(0, 160));
} finally {
  browser.close();
  sql(`update public.users set record_calls = ${was === "f" ? "false" : "true"} where id = ${SEAN}`);
}

finish("phone button and record calls");
