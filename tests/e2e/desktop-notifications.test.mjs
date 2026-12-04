/**
 * Desktop notifications, in a real browser: the system's own pop-up for a
 * new notification, in place of the in-app one (Dec 2026: "change them to
 * appear as desktop notifications instead"), whether someone is looking at
 * Lighthouse or not; once however many Lighthouse tabs are open; clicking it
 * opens the notification; reading it anywhere takes it down; the switch in
 * the bell turns them on, off and tests them, and says so when the browser
 * blocks them. Turned off, the in-app pop-up instead.
 *
 * The page's Notification is wrapped so the test can see each one the app
 * shows (the real one is still shown too).
 *
 *   npm run test:e2e
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { signIn } from "../support/auth.mjs";
import { sql, lit } from "../support/db.mjs";
import { onSameProject } from "../support/fixtures.mjs";
import { launchBrowser } from "../support/browser.mjs";
import { APP_URL } from "../support/env.mjs";

const AGENT = Number(sql("select id from public.users where email='agent@beacon.test'"));
const TAG = `Desktop test ${Date.now()}`;
const clear = () => sql(`delete from public.notifications where title like ${lit(`${TAG}%`)}`);
// A manager messages the agents on their own projects (Oct 2026): both on one, for the test.
const restore = onSameProject(Number(sql("select id from public.users where email='sean@beacon.test'")), AGENT);
sql(`update public.notifications set read_at = coalesce(read_at, now()) where user_id=${AGENT}`);

const manager = await signIn("sean@beacon.test");
let n = 0;
async function notify() {
  n += 1;
  const title = `${TAG} #${n}`;
  const { error } = await manager.sb.rpc("send_notification", { p_user_ids: [AGENT], p_roles: [], p_title: title, p_body: "Please work the Capital list today", p_link: null });
  if (error) throw error;
  return { title, id: Number(sql(`select id from public.notifications where user_id=${AGENT} and title=${lit(title)}`)) };
}

// Every Notification the page creates, kept in window.__desktop (and still shown for real).
const SPY = `(() => { const Real = window.Notification; if (!Real) return; window.__desktop = []; window.__desktopObjs = [];
  class Spy { constructor(title, options = {}) { this.i = window.__desktop.length; window.__desktop.push({ title, body: options.body, tag: options.tag, icon: options.icon, stays: Boolean(options.requireInteraction), silent: options.silent, closed: false });
      window.__desktopObjs.push(this); try { this.real = new Real(title, options); } catch {} }
    close() { window.__desktop[this.i].closed = true; this.real?.close(); }
    static get permission() { return Real.permission; }
    static requestPermission(...a) { return Real.requestPermission(...a); } }
  window.Notification = Spy;
  // And each sound player the page makes (the chime's), to see it readied by a click.
  const RealAudio = window.AudioContext; window.__audio = [];
  if (RealAudio) window.AudioContext = class extends RealAudio { constructor(...a) { super(...a); window.__audio.push(this); } }; })()`;

const browser = await launchBrowser({ mouse: true });
const ctx = await browser.newContext({ as: "agent@beacon.test" });
const tab = async () => {
  const p = await ctx.newPage();
  await p.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  return p;
};
const permission = async (p, setting) => {
  const { targetInfo } = await p.send("Target.getTargetInfo");
  await p.send("Browser.setPermission", { permission: { name: "notifications" }, setting, origin: APP_URL, browserContextId: targetInfo.browserContextId });
};
const shown = (p) => p.ev("window.__desktop ?? []");
const front = async (p) => {
  await p.send("Page.bringToFront");
  await sleep(400);
};
const BELL = 'button[aria-label^="Notifications"]';
// The switch is on the Notifications page (Nov 2026: not in the bell's list).
const switchState = (p) => p.ev(`document.querySelector('[data-desktop-switch]')?.dataset.desktopSwitch ?? null`);
const openBell = async (p) => {
  if ((await p.path()) !== "/notifications") await p.go("/notifications", 4000);
  return until(() => switchState(p));
};
const switchButton = (p, text) => p.click("[data-desktop-switch] button", text);

try {
  const a = await tab();
  const elsewhere = await ctx.newPage(); // another tab, not Lighthouse: someone working in something else
  await elsewhere.send("Page.navigate", { url: "about:blank" });
  await front(a);
  await a.go("/leads", 4000);

  section("The switch");
  await a.click(BELL);
  await until(() => a.ev(`!!document.querySelector('[data-notification-panel]')`));
  check("not in the bell's list", !(await a.ev(`!!document.querySelector('[data-notification-panel] [data-desktop-switch], [data-notification-panel] [data-sound-switch]')`)));
  await a.key("Escape");
  check("before the browser is asked, the bell offers to turn them on", (await openBell(a)) === "ask",
    await a.ev(`document.querySelector('[data-desktop-switch]')?.innerText`));
  await permission(a, "granted"); // what clicking Allow in the browser's prompt does
  check("once the browser allows them, the switch says they are on, by itself", Boolean(await until(async () => (await switchState(a)) === "on")));
  const tests = async () => (await shown(a)).filter((x) => x.title === "Desktop notifications are on").length;
  // No Test button (Nov 2026): turning them on shows one instead.
  check("no Test button beside them", !(await a.ev(`[...document.querySelectorAll('[data-desktop-switch] button')].some((b) => b.textContent.trim() === 'Test')`)));
  await switchButton(a, "Turn off");
  check("Turn off: off", Boolean(await until(async () => (await switchState(a)) === "off")));
  await switchButton(a, "Turn on");
  check("Turn on: on, with a test pop-up to show it works", Boolean(await until(async () => (await switchState(a)) === "on" && (await tests()) === 1)));
  await a.key("Escape");
  check("the inbox page has the same switch", await (async () => {
    const inbox = await tab();
    await inbox.go("/notifications", 4000);
    const s = await inbox.ev(`document.querySelector('[data-desktop-switch]')?.dataset.desktopSwitch`);
    await inbox.send("Page.close").catch(() => {});
    inbox.close();
    return s === "on";
  })());
  await front(a);
  const before = (await shown(a)).length;

  section("While someone is looking at Lighthouse");
  let m = await notify();
  const inFront = await until(async () => (await shown(a)).find((x) => x.title === m.title), { timeout: 10000 });
  check("a desktop pop-up shows (Dec 2026: not only in the browser tab)", Boolean(inFront) && (await shown(a)).length === before + 1, JSON.stringify(await shown(a)));
  check("…tagged with the notification", inFront?.tag === `lighthouse-notification-${m.id}`, JSON.stringify(inFront));
  await sleep(1500);
  check("…in place of the in-app pop-up", !((await a.toasts()) ?? "").includes(m.title), await a.toasts());

  section("While they are in another tab or app");
  await front(elsewhere);
  m = await notify();
  const popped = await until(async () => (await shown(a)).find((x) => x.title === m.title), { timeout: 10000 });
  check("a desktop pop-up shows", Boolean(popped));
  check("…with who sent it and what it says", popped?.body === "From Sean Fitzgerald\nPlease work the Capital list today", popped?.body);
  check("…tagged with the notification, and the Lighthouse icon", popped?.tag === `lighthouse-notification-${m.id}` && popped?.icon === "/notification-icon.png", JSON.stringify(popped));
  check("…with the computer's sound, closing on its own as the computer keeps them", popped?.silent === false && popped?.stays === false, JSON.stringify(popped));
  // Clicking it brings Lighthouse back and opens the notification.
  await a.ev(`window.__desktopObjs.find((o) => window.__desktop[o.i].title === ${JSON.stringify(m.title)}).onclick()`);
  check("clicking it opens the notification", Boolean(await until(async () => (await a.path()) === `/notifications/${m.id}`, { timeout: 8000 })), await a.path());
  check("…marks it read", Boolean(await until(() => sql(`select read_at is not null from public.notifications where id=${m.id}`) === "t")));
  check("…and takes the pop-up down", (await shown(a)).find((x) => x.title === m.title)?.closed === true);

  section("Read somewhere else");
  await a.go("/leads", 4000);
  await front(elsewhere);
  m = await notify();
  await until(async () => (await shown(a)).some((x) => x.title === m.title), { timeout: 10000 });
  sql(`update public.notifications set read_at = now() where id = ${m.id}`); // read on another device
  check("its desktop pop-up comes down", Boolean(await until(async () => (await shown(a)).find((x) => x.title === m.title)?.closed, { timeout: 8000 })));

  section("Several Lighthouse tabs");
  const b = await tab();
  await b.go("/leads", 4000);
  await front(elsewhere);
  m = await notify();
  const both = await until(async () => {
    const [x, y] = [(await shown(a)).find((s) => s.title === m.title), (await shown(b)).find((s) => s.title === m.title)];
    return x && y ? [x, y] : null;
  }, { timeout: 10000 });
  check("with none in front, each tab's pop-up carries the same tag, so the desktop shows it once", Boolean(both) && both[0].tag === both[1].tag, JSON.stringify(both));
  await front(b);
  m = await notify();
  check("with one in front, it shows the desktop pop-up", Boolean(await until(async () => (await shown(b)).some((x) => x.title === m.title), { timeout: 10000 })));
  await sleep(1500);
  check("…and the tab behind it doesn't", !(await shown(a)).some((x) => x.title === m.title));
  check("…nor an in-app one", !((await b.toasts()) ?? "").includes(m.title) && !((await a.toasts()) ?? "").includes(m.title));

  section("Kept up until closed (Sean, Nov 2026)");
  await front(a);
  await openBell(a);
  const stayState = (p) => p.ev(`document.querySelector('[data-stay-switch]')?.dataset.staySwitch ?? null`);
  const workerSays = (p) => p.ev(`caches.match('/__lighthouse-prefs', { cacheName: 'lighthouse-prefs' }).then((r) => r ? r.json() : null)`);
  check("the switch says pop-ups close on their own", (await stayState(a)) === "off", await a.ev(`document.querySelector('[data-stay-switch]')?.innerText`));
  await a.click("[data-stay-switch] button", "Keep them up");
  check("Keep them up: on", Boolean(await until(async () => (await stayState(a)) === "on")));
  check("…and told to the push worker, for pop-ups with Lighthouse closed", Boolean(await until(async () => (await workerSays(a))?.stay === true)));
  check("…in the other tab too", Boolean(await until(async () => (await openBell(b)) && (await stayState(b)) === "on")));
  await front(elsewhere);
  m = await notify();
  const kept = await until(async () => (await shown(a)).find((x) => x.title === m.title) ?? (await shown(b)).find((x) => x.title === m.title), { timeout: 10000 });
  check("the desktop pop-up stays until it is closed", kept?.stays === true, JSON.stringify(kept));

  section("The sound, readied by a click");
  await front(a);
  await a.go("/leads", 4000); // a page freshly loaded: nobody has used it yet
  check("before anyone clicks the page, no sound can play yet (a browser keeps it silent)", !(await a.ev("window.__audio.some((x) => x.state === 'running')")));
  // A real click on the page's title (CDP input counts as the person's own).
  await until(async () => (await a.mouseClick("[data-topbar-title]")) && a.ev("navigator.userActivation?.hasBeenActive"), { timeout: 10000 });
  check("a click readies it, so a chime can play from the background later", Boolean(await until(() => a.ev("window.__audio.some((x) => x.state === 'running')"))),
    JSON.stringify(await a.ev("({ states: window.__audio.map((x) => x.state), clicked: navigator.userActivation?.hasBeenActive })")));

  section("Turned off");
  await front(a);
  await openBell(a);
  await switchButton(a, "Turn off");
  check("Turn off: it says they are off", Boolean(await until(async () => (await switchState(a)) === "off")));
  check("…in the other tab too", Boolean(await until(async () => (await openBell(b)) === "off")));
  await a.key("Escape");
  await b.key("Escape");
  await front(elsewhere);
  m = await notify();
  await sleep(2500);
  check("…and nothing pops up on the desktop", !(await shown(a)).some((x) => x.title === m.title) && !(await shown(b)).some((x) => x.title === m.title));

  section("Turned off: the in-app pop-up instead");
  await front(a);
  m = await notify();
  check("it shows in Lighthouse", Boolean(await a.waitToast(new RegExp(m.title), 8000)));
  check("…not on the desktop", !(await shown(a)).some((x) => x.title === m.title));
  check("…with a close button", await a.ev(`[...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(${JSON.stringify(m.title)}) && t.querySelector('[data-close-button]'))`));
  // Kept up until closed (Sean, Nov 2026), still on from above.
  await sleep(22_000);
  check("…still up past the usual twenty seconds, kept up until closed", ((await a.toasts()) ?? "").includes(m.title));
  await a.ev(`[...document.querySelectorAll('[data-sonner-toast]')].find((t) => t.innerText.includes(${JSON.stringify(m.title)}))?.querySelector('[data-close-button]')?.click()`);
  check("…until its close button takes it down", Boolean(await until(async () => !((await a.toasts()) ?? "").includes(m.title))));
  await openBell(a);
  await a.click("[data-stay-switch] button", "Let them close");
  check("Let them close: off, and the worker told", Boolean(await until(async () => (await stayState(a)) === "off" && (await workerSays(a))?.stay === false)));
  await front(a);
  await openBell(a);
  await switchButton(a, "Turn on");
  check("Turn on again: back on", Boolean(await until(async () => (await switchState(a)) === "on")));

  section("Blocked by the browser");
  await permission(a, "denied");
  await a.go("/leads", 4000);
  check("the switch says the browser is blocking them, and how to allow them", (await openBell(a)) === "blocked"
    && /blocking desktop notifications[\s\S]*Allow/.test(await a.ev(`document.querySelector('[data-desktop-switch]').innerText`)));
} finally {
  restore(TAG);
  browser.close();
  clear();
}

finish("desktop notifications");
