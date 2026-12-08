/**
 * The live feed (Dec 2026, migration 20270416, live.js): notifications told the moment they come, over Realtime's
 * websocket, in place of the bell asking every few seconds; a page left alone asks nothing; and a tab out of sight for
 * a while lets its websocket go, catching up when it's back.
 *
 * Puts back what it changed.
 *
 *   node tests/run.mjs tests/e2e/live-feed.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `LIVE${Date.now().toString(36).toUpperCase()}`;
const ADMIN = Number(sql("select id from public.users where email = 'admin@beacon.test'"));
const clear = () => sql(`delete from public.notifications where title like ${lit(`${TAG}%`)}`);
const notify = (title) => sql(`insert into public.notifications (user_id, kind, title) values (${ADMIN}, 'system', ${lit(title)})`);
clear();

// What the page has asked the server for (the database's REST, and the app's own /api), so far.
const asked = (page) => page.ev(`performance.getEntriesByType('resource').filter((e) => /\\/rest\\/v1\\/|\\/api\\//.test(e.name)).length`);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 1000 });

  section("A notification as it comes");
  await admin.go("/", 6000);
  await sleep(1500); // its channel joined
  const bellLabel = () => admin.ev(`document.querySelector('button[aria-label^="Notifications"]')?.getAttribute('aria-label') ?? ''`);
  const was = await bellLabel();
  const t0 = Date.now();
  notify(`${TAG} one`);
  const got = await until(async () => /Notifications, \d+ unread/.test(await bellLabel()) && (await bellLabel()) !== was, { timeout: 4000 });
  check("the bell counts it at once, not at its next look", Boolean(got), `${Date.now() - t0}ms; ${was} -> ${await bellLabel()}`);

  section("Told, not asking");
  await sleep(2000);
  const before = await asked(admin);
  await sleep(15000);
  const after = await asked(admin);
  check("a page left alone for 15 seconds asks the server nothing", after - before === 0, `${after - before} requests`);

  section("A tab out of sight lets the websocket go");
  // Made to look hidden for longer than live.js waits, by its own clock: the timer pushed through.
  await admin.ev(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    const real = window.setTimeout; window.setTimeout = (fn, ms, ...a) => real(fn, ms >= 60000 ? 50 : ms, ...a); document.dispatchEvent(new Event('visibilitychange')); window.setTimeout = real; })()`);
  await sleep(1500);
  const hid = await bellLabel();
  notify(`${TAG} while away`);
  await sleep(2500);
  const away = await bellLabel();
  check("away: its websocket gone, so nothing comes to it", away === hid, `${hid} -> ${away}`);
  await admin.ev(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); })()`);
  const back = await until(async () => (await bellLabel()) !== away, { timeout: 6000 });
  check("…and on coming back, joins again and catches up on what came meanwhile", Boolean(back), `${away} -> ${await bellLabel()}`);
} finally {
  clear();
  browser.close();
}

finish("live feed");
