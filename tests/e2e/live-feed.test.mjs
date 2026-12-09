/**
 * The live feed (Dec 2026, migration 20270416, live.js): notifications told the moment they come, over Realtime's
 * websocket, in place of the bell asking every few seconds; a page left alone asks nothing; and a tab out of sight
 * still hears them (without Web Push to show them), with its title flashing and counting them.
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

  section("A page change");
  // Roadmap step 5 (Dec 2026): the bell mounts afresh on each page, and read its list and count again each time.
  const notifReads = () => admin.ev(`performance.getEntriesByType('resource').filter((e) => /\\/rest\\/v1\\/notifications/.test(e.name)).length`);
  const counted0 = await bellLabel();
  const reads0 = await notifReads();
  await admin.ev(`document.querySelector('a[href="/leads"]')?.click()`);
  await until(async () => (await admin.path()) === "/leads", { timeout: 8000 });
  await sleep(2500);
  const reads1 = await notifReads();
  check("asks for notifications once at most (only what's newer)", reads1 - reads0 <= 1, `${reads1 - reads0} reads`);
  check("…and the bell keeps its count", (await bellLabel()) === counted0, `${counted0} -> ${await bellLabel()}`);
  notify(`${TAG} after the page change`);
  check("…and still hears a new one at once", Boolean(await until(async () => (await bellLabel()) !== counted0, { timeout: 4000 })), await bellLabel());

  section("A tab out of sight, in a browser without Web Push, keeps listening");
  // Sean, Dec 2026: "make sure I see notifications when I'm not in this tab". Letting the websocket go is only for a
  // browser whose push worker shows what comes meanwhile (desktop.js pushCovers()); this one has none.
  // Made to look hidden for longer than live.js waits, by its own clock: the timer pushed through.
  await admin.ev(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    Document.prototype.hasFocus = () => false;
    const real = window.setTimeout; window.setTimeout = (fn, ms, ...a) => real(fn, ms >= 60000 ? 50 : ms, ...a); document.dispatchEvent(new Event('visibilitychange')); window.setTimeout = real; })()`);
  await sleep(1500);
  const hid = await bellLabel();
  notify(`${TAG} while away`);
  const heard = await until(async () => (await bellLabel()) !== hid, { timeout: 4000 });
  check("away: the bell still counts it at once", Boolean(heard), `${hid} -> ${await bellLabel()}`);
  const title = () => admin.ev("document.title");
  check("…the tab's title flashes it", Boolean(await until(async () => (await title()).includes(`${TAG} while away`), { timeout: 4000 })), await title());
  const counted = await until(async () => /^\(\d+\+?\) /.test(await title()), { timeout: 4000 });
  check("…and carries the unread count in between", Boolean(counted), await title());
  await admin.ev(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    Document.prototype.hasFocus = () => true; window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); })()`);
  await sleep(1500);
  const after2 = [await title(), await title()];
  await sleep(1300);
  after2.push(await title());
  check("back in the tab: the flashing stops, the count stays", after2.every((t) => /^\(\d+\+?\) /.test(t) && !t.startsWith("🔔")), after2.join(" / "));
} finally {
  clear();
  browser.close();
}

finish("live feed");
