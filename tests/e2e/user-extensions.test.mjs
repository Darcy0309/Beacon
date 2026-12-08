/**
 * Users: extensions (Sean, Dec 2026: "all users outside of admins/managers to allow for extensions, even if it's
 * being used by another user"). No two administrators or managers may share one (it rings them on the managers'
 * line); a client's or an agent's may be the same as anyone's. Puts the extensions back after.
 *
 *   node tests/run.mjs tests/e2e/user-extensions.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const SEAN = 2, MIKE = 3, CLIENT = 6;
const EXT = "7341";
const before = sql(`select json_agg(json_build_object('id', id, 'ext', phone_ext, 'phone', phone)) from public.users where id in (${SEAN}, ${MIKE}, ${CLIENT})`);
const browser = await launchBrowser();
try {
  sql(`update public.users set phone_ext = null where phone_ext = '${EXT}'`);
  sql(`update public.users set phone_ext = '${EXT}' where id = ${SEAN}`);
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1400, height: 950 });

  async function setExt(email, ext) {
    await admin.go(`/users?q=${encodeURIComponent(email)}`, 5000);
    const name = sql(`select btrim(concat_ws(' ', first_name, last_name)) from public.users where email = '${email}'`);
    await until(() => admin.ev(`!!document.querySelector('button[aria-label="Actions for ${name}"]')`));
    await admin.pointer(`button[aria-label="Actions for ${name}"]`);
    await sleep(300);
    await admin.menuItem("Edit");
    await until(() => admin.ev(`!!document.querySelector('[role=dialog] input[name="phone_ext"]')`));
    await admin.fill('[role=dialog] input[name="phone_ext"]', ext);
    await admin.fill('[role=dialog] input[name="phone"]', ""); // the seed's short numbers don't pass the form's check
    await admin.ev(`document.querySelector('[role=dialog] button[type="submit"]').click()`);
  }

  section("A client given a manager's extension");
  await setExt("client@beacon.test", EXT);
  check("saves", Boolean(await until(() => sql(`select phone_ext from public.users where id = ${CLIENT}`) === EXT, { timeout: 8000 })));

  section("A manager given another manager's extension");
  await setExt("mike@beacon.test", EXT);
  check("is turned down: Already in use", Boolean(await until(() => admin.ev(`/Already in use/.test(document.querySelector('[role=dialog]')?.innerText ?? '')`), { timeout: 8000 })));
  check("…and not saved", sql(`select coalesce(phone_ext, '') from public.users where id = ${MIKE}`) !== EXT);
} finally {
  browser.close();
  for (const u of JSON.parse(before)) sql(`update public.users set phone_ext = ${u.ext == null ? "null" : lit(u.ext)}, phone = ${u.phone == null ? "null" : lit(u.phone)} where id = ${u.id}`);
}

finish("user extensions");
