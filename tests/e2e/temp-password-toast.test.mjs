/**
 * Users: "Set temporary password" says so once (Sean, Dec 2026: the toast kept coming back). A form opened from a
 * row's ⋯ menu got a new open/close function on every render, which re-ran its "saved" effect and its toast with
 * it. Sets one for the test client and puts their password and flags back after.
 *
 *   node tests/run.mjs tests/e2e/temp-password-toast.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const EMAIL = "client@beacon.test";
const before = JSON.parse(sql(`select json_build_object('hash', a.encrypted_password, 'must', u.must_change_password, 'status', u.status)
  from public.users u join auth.users a on a.id = u.auth_id where u.email = ${lit(EMAIL)}`));
const browser = await launchBrowser();
const toasts = (page) => page.ev(`[...document.querySelectorAll('[data-sonner-toast]')].filter((t) => /Temporary password set/.test(t.textContent)).length`);
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1400, height: 950 });
  await admin.go(`/users?q=${encodeURIComponent(EMAIL)}`, 5000);
  const name = sql(`select btrim(concat_ws(' ', first_name, last_name)) from public.users where email = ${lit(EMAIL)}`);
  await until(() => admin.ev(`!!document.querySelector('button[aria-label="Actions for ${name}"]')`));
  await admin.pointer(`button[aria-label="Actions for ${name}"]`);
  await sleep(300);
  await admin.menuItem("Set temporary password");
  await until(() => admin.ev(`!!document.querySelector('[data-temp-password-form] input[name="temp_password"]')?.value`));
  await admin.click("[data-temp-password-form] button[type=submit]", "Set password");

  section("Setting a temporary password");
  check("is said", Boolean(await until(async () => (await toasts(admin)) > 0, { timeout: 8000 })));
  // Re-render the row and its menu a few times: open and close it, and let the refresh land.
  for (let i = 0; i < 3; i++) {
    await admin.pointer(`button[aria-label="Actions for ${name}"]`);
    await sleep(300);
    await admin.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(500);
  }
  await sleep(1500);
  const shown = await toasts(admin);
  check("…once, however often the list redraws", shown === 1, `${shown} toasts`);
  check("…and the dialog closed", !(await admin.ev(`!!document.querySelector('[data-temp-password-form]')`)));
} finally {
  browser.close();
  sql(`update auth.users set encrypted_password = ${lit(before.hash)} where id = (select auth_id from public.users where email = ${lit(EMAIL)})`);
  sql(`update public.users set must_change_password = ${before.must}, status = ${lit(before.status)} where email = ${lit(EMAIL)}`);
}

finish("temporary password toast");
