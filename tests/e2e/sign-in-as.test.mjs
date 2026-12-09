/**
 * Sign in as (Sean, Dec 2026, from Mike: "is there a way for Admins to login to a manager or client user account…
 * without having to reset their passwords"). An administrator opens a manager's account from Users, sees it as they
 * do with a banner saying so, and goes back to their own; the manager's own session elsewhere carries on, their
 * notifications stay unread, and both ends are logged by the administrator. Not for another administrator, nor for
 * someone with two-factor on; Sign out while viewing goes back too, never signing the manager out everywhere.
 *
 *   node tests/run.mjs tests/e2e/sign-in-as.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const RUN = Date.now();
const TAG = `SIA-TEST ${RUN}`;
const ADMIN = Number(sql("select id from public.users where email='admin@beacon.test'"));
const MIKE = Number(sql("select id from public.users where email='mike@beacon.test'"));
const MIKE_NAME = sql(`select trim(first_name || ' ' || coalesce(last_name, '')) from public.users where id = ${MIKE}`);
const CLIENT_AUTH = sql("select auth_id from public.users where email='client@beacon.test'");
const CLIENT_NAME = sql("select trim(first_name || ' ' || coalesce(last_name, '')) from public.users where email='client@beacon.test'");
const since = sql("select now()::text");
const note = Number(sql(`insert into public.notifications (user_id, kind, title, body) values (${MIKE}, 'system', ${lit(`${TAG} unread`)}, 'still unread') returning id`));

const browser = await launchBrowser();
const logged = (action) => sql(`select coalesce(string_agg(user_id || ':' || coalesce(entity_id::text, ''), ','), '') from public.activity_log where action = ${lit(action)} and created_at >= ${lit(since)}`);
// Found by email (the search looks in one field at a time), its menu by the name on its row.
const openMenu = async (page, email, name) => {
  await page.go(`/users?q=${encodeURIComponent(email)}`, 4000);
  await until(() => page.ev(`!!document.querySelector('[aria-label="Actions for ${name}"]')`), { timeout: 10000 });
  await page.pointer(`button[aria-label="Actions for ${name}"]`);
  await sleep(300);
};
const menuHas = (page, label) => page.ev(`[...document.querySelectorAll('[role=menuitem]')].some((m) => m.textContent.trim() === ${JSON.stringify(label)})`);
const banner = (page) => page.ev(`document.querySelector('[data-view-as-banner]')?.innerText.replace(/\\s+/g, ' ') ?? ''`);

try {
  // Mike, signed in on his own somewhere else all along.
  const mike = await (await browser.newContext({ as: "mike@beacon.test" })).newPage({ width: 1280, height: 900 });
  await mike.go("/", 4000);
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1280, height: 900 });

  section("Not for another administrator");
  await openMenu(admin, "admin@beacon.test", sql("select trim(first_name || ' ' || coalesce(last_name, '')) from public.users where email='admin@beacon.test'"));
  check("an administrator's row has no Sign in as", !(await menuHas(admin, "Sign in as")));
  await admin.ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");

  section("Not for someone with two-factor on");
  sql(`insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (gen_random_uuid(), ${lit(CLIENT_AUTH)}, ${lit(TAG)}, 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP')`);
  await openMenu(admin, "client@beacon.test", CLIENT_NAME);
  await admin.menuItem("Sign in as");
  await until(() => admin.ev("!!document.querySelector('[data-sign-in-as-go]')"));
  await admin.click("[data-sign-in-as-go]");
  check("refused, and said why", Boolean(await until(() => admin.ev(`[...document.querySelectorAll('[data-sonner-toast]')].some((t) => /uses two-factor sign-in/.test(t.innerText))`) || null, { timeout: 8000 })));
  check("…still the administrator, no banner", !(await banner(admin)));
  sql(`delete from auth.mfa_factors where friendly_name = ${lit(TAG)}`);

  section("Signing in as a manager");
  await openMenu(admin, "mike@beacon.test", MIKE_NAME);
  check("a manager's row has Sign in as", await menuHas(admin, "Sign in as"));
  await admin.menuItem("Sign in as");
  await until(() => admin.ev("!!document.querySelector('[data-sign-in-as-go]')"));
  await admin.click("[data-sign-in-as-go]");
  const shown = await until(async () => { const b = await banner(admin); return b.includes(MIKE_NAME) ? b : null; }, { timeout: 15000 });
  check("their dashboard, a banner saying whose account it is", Boolean(shown) && /Viewing as/.test(shown), shown);
  check("…and who signed in", /Admin/i.test(shown ?? ""), shown);
  check("the way back is in the page's cookies, out of its reach", (await admin.ev("document.cookie")).includes("lh_as_view=1") && !(await admin.ev("document.cookie")).includes("lh_as="));
  check("logged, by the administrator", logged("user.sign_in_as") === `${ADMIN}:${MIKE}`, logged("user.sign_in_as"));

  section("Their notifications stay unread");
  await admin.go(`/notifications/${note}`, 4000);
  await sleep(1500);
  check("opened, but not marked read", sql(`select read_at is null from public.notifications where id = ${note}`) === "t");

  section("Back to my account");
  await admin.go("/", 3000);
  await until(() => admin.ev("!!document.querySelector('[data-view-as-back]')"));
  await admin.click("[data-view-as-back]");
  await until(() => admin.ev("location.pathname === '/users'"), { timeout: 15000 });
  await sleep(800);
  check("on Users, as the administrator again, no banner", !(await banner(admin)) && (await admin.ev("!!document.querySelector('[aria-label^=\"Actions for\"]')")));
  check("…the way back put away", !(await admin.ev("document.cookie")).includes("lh_as_view=1"));
  check("logged, by the administrator", logged("user.sign_in_as_end") === `${ADMIN}:${MIKE}`, logged("user.sign_in_as_end"));
  await mike.go("/", 4000);
  check("Mike's own session carried on throughout", (await mike.ev("location.pathname")) === "/" && !(await banner(mike)));

  section("Sign out while viewing goes back, not out");
  await openMenu(admin, "mike@beacon.test", MIKE_NAME);
  await admin.menuItem("Sign in as");
  await until(() => admin.ev("!!document.querySelector('[data-sign-in-as-go]')"));
  await admin.click("[data-sign-in-as-go]");
  await until(async () => ((await banner(admin)).includes(MIKE_NAME) ? true : null), { timeout: 15000 });
  await admin.ev(`(() => { const f = document.createElement('form'); f.method = 'post'; f.action = '/auth/sign-out'; document.body.append(f); f.submit(); return true; })()`);
  await until(() => admin.ev("location.pathname === '/users'"), { timeout: 15000 });
  check("back on Users as the administrator", (await admin.ev("location.pathname")) === "/users" && !(await banner(admin)));
  await mike.go("/", 4000);
  check("…and Mike still signed in elsewhere", (await mike.ev("location.pathname")) === "/");
} finally {
  sql(`delete from auth.mfa_factors where friendly_name = ${lit(TAG)}`);
  sql(`delete from public.notifications where id = ${note}`);
  browser.close();
}
finish("sign in as");
