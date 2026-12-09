"use client";

/**
 * Desktop notifications: the operating system's own pop-up (Windows, macOS,
 * ChromeOS, Linux) for a new notification, in place of the bell's in-app
 * pop-up (Dec 2026: "change them to appear as desktop notifications
 * instead"), whether someone is looking at Lighthouse or not. The in-app
 * pop-up is for a browser that may not show them (not allowed, turned off,
 * or one that can't).
 *
 * The browser asks once whether Lighthouse may show them; the person can
 * also turn them off here without changing the browser's answer.
 *
 * With several tabs open, each one hears every new notification. The tab
 * someone is looking at shows it; when none is in front each tab's desktop
 * pop-up carries the same tag, so the system shows it once.
 *
 * With Lighthouse closed: Web Push. Turning them on also subscribes this
 * browser with its push service (save_push_subscription()), so the server
 * can push each new notification to the browser's worker (public/sw.js),
 * which shows it whether or not a tab is open. While this browser is
 * subscribed, the worker shows those that come while nobody is looking, and
 * the tab in front shows its own (the worker leaves them to it). When the
 * server has no push keys, the tabs' own pop-ups still work.
 */

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { pushPublicKey } from "@/features/notifications/push-actions";
import { notificationText } from "@/features/notifications/voicemail";
import { popupsStay } from "@/features/notifications/popups";

const OFF_KEY = "lighthouse:desktop-notifications-off";
const FRONT_KEY = "lighthouse:front-tab"; // "<tab id> <time>" while a tab is in front
const FRONT_FRESH_MS = 60_000;
const ICON = "/notification-icon.png";
const tabId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random());

const store = {
  get: (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      /* private window or storage blocked: nothing to remember */
    }
  },
};

export const desktopSupported = () => typeof window !== "undefined" && "Notification" in window && window.isSecureContext;

/** "granted", "denied", "default" (not asked yet), or "unsupported". */
export const desktopPermission = () => (desktopSupported() ? window.Notification.permission : "unsupported");

/** Whether desktop pop-ups may show: the browser allows them and the person has not turned them off in the bell. */
export const desktopAllowed = () => desktopPermission() === "granted" && store.get(OFF_KEY) !== "1";

/** Whether someone is looking at this tab right now. */
const inFront = () => document.visibilityState === "visible" && document.hasFocus();
export const tabInFront = () => typeof document !== "undefined" && inFront();

/** Whether someone is looking at any Lighthouse tab in this browser. */
function anyTabInFront() {
  if (inFront()) return true;
  const [id, at] = String(store.get(FRONT_KEY) ?? "").split(" ");
  return Boolean(id) && id !== tabId && Date.now() - Number(at) < FRONT_FRESH_MS;
}

/**
 * Keep FRONT_KEY up to date for this tab: set while it is in front (renewed,
 * so a tab that crashed does not hold it), cleared when it goes behind.
 * Returns a cleanup function.
 */
export function trackFrontTab() {
  const update = () => {
    const [id] = String(store.get(FRONT_KEY) ?? "").split(" ");
    if (inFront()) store.set(FRONT_KEY, `${tabId} ${Date.now()}`);
    else if (id === tabId) store.set(FRONT_KEY, null);
  };
  update();
  const events = ["focus", "blur", "pagehide"];
  for (const e of events) window.addEventListener(e, update);
  document.addEventListener("visibilitychange", update);
  const timer = setInterval(update, FRONT_FRESH_MS / 3);
  return () => {
    for (const e of events) window.removeEventListener(e, update);
    document.removeEventListener("visibilitychange", update);
    clearInterval(timer);
    const [id] = String(store.get(FRONT_KEY) ?? "").split(" ");
    if (id === tabId) store.set(FRONT_KEY, null);
  };
}

/**
 * Show a notification on the desktop if it may and should be from this tab:
 * permission given, not turned off, and this tab the one in front, or none
 * is and the push worker isn't showing it. `onOpen` runs when it is clicked,
 * after the window comes to the front. Returns the desktop notification, or
 * null when none was shown.
 */
export function showDesktop(n, onOpen) {
  if (desktopPermission() !== "granted" || store.get(OFF_KEY) === "1") return null;
  if (!inFront() && (push.active || anyTabInFront())) return null;
  try {
    const text = notificationText(n);
    const shown = new window.Notification(text.title, {
      body: [n.sender_name ? `From ${n.sender_name}` : null, text.body].filter(Boolean).join("\n"),
      tag: `lighthouse-notification-${n.id}`,
      icon: ICON,
      badge: ICON,
      // A call-back reminder stays on the desktop until it is clicked or closed; every one does
      // for someone who asked for that (popups.js). With the computer's notification sound.
      requireInteraction: n.kind === "reminder" || popupsStay(),
      silent: false,
    });
    shown.onclick = () => {
      window.focus();
      shown.close();
      onOpen();
    };
    return shown;
  } catch {
    // Some browsers (Android Chrome) only show them through a service worker.
    return null;
  }
}

/**
 * Whether this browser's push worker shows desktop pop-ups for tabs out of sight: subscribed, and allowed. Until it
 * does, a tab out of sight keeps its live feed (live.js), or nothing new would reach it (Sean, Dec 2026: "make sure I
 * see notifications when I'm not in this tab").
 */
export const pushCovers = () => push.active && desktopAllowed();

/**
 * Whether a new notification goes to the desktop rather than the in-app pop-up: the tab's own pop-up (`shown`), or,
 * with nobody looking, the push worker's.
 */
export const onDesktop = (shown) => Boolean(shown) || (push.active && desktopAllowed() && !inFront());

/** A sample, so someone can see them working. */
export function testDesktop() {
  if (desktopPermission() !== "granted") return false;
  try {
    const shown = new window.Notification("Desktop notifications are on", {
      body: "New notifications will show here, whether you're in Lighthouse or not.",
      tag: "lighthouse-test",
      icon: ICON,
      badge: ICON,
    });
    shown.onclick = () => {
      window.focus();
      shown.close();
    };
    return true;
  } catch {
    return false;
  }
}

const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

// ---------------------------------------------------------------------------
// Web Push
// ---------------------------------------------------------------------------

/** active: this browser is subscribed, and the worker shows the pop-ups. failed: the last try to subscribe went wrong. */
const push = { active: false, failed: false, syncing: null };

export const pushSupported = () =>
  typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window;

const toBytes = (base64url) => {
  const s = atob(base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "="));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const sameKey = (buffer, key) => {
  if (!buffer) return false;
  const a = new Uint8Array(buffer);
  const b = toBytes(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
};

let keyPromise = null;
const serverKey = () => (keyPromise ??= pushPublicKey().catch(() => null));

/**
 * Make sure this browser is subscribed and saved for whoever is signed in
 * (it may have been someone else's), when desktop notifications are on.
 * Once per page load; the bell calls it, and turnOn() after the browser
 * says yes. Resolves true when push is working.
 */
export function syncPush({ force = false } = {}) {
  if (push.syncing && !force) return push.syncing;
  push.syncing = (async () => {
    push.failed = false;
    if (!pushSupported() || desktopPermission() !== "granted" || store.get(OFF_KEY) === "1") return false;
    // An administrator signed in as someone (lib/server/view-as.js): this browser is never theirs to alert.
    if (/(?:^|;\s*)lh_as_view=1(?:;|$)/.test(document.cookie)) return false;
    const key = await serverKey();
    if (!key) return false;
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
        // The server's keys changed: this subscription is no use any more.
        await createClient().rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
      const { endpoint, keys } = sub.toJSON();
      const { error } = await createClient().rpc("save_push_subscription", {
        p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_user_agent: navigator.userAgent,
      });
      if (error) throw error;
      push.active = true;
    } catch (err) {
      console.warn("[push] not subscribed:", err?.message ?? err);
      push.active = false;
      push.failed = true;
    }
    changed();
    return push.active;
  })();
  return push.syncing;
}

/** Stop pushes to this browser (turned off, or signing out). Never throws. */
export async function forgetPush() {
  push.active = false;
  push.syncing = null;
  try {
    const reg = pushSupported() ? await navigator.serviceWorker.getRegistration("/") : null;
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await createClient().rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
  } catch (err) {
    console.warn("[push] could not forget this browser:", err?.message ?? err);
  }
  changed();
}

/** Take down the worker's pop-up for a notification read somewhere. */
export async function closePushed(id) {
  try {
    const reg = pushSupported() ? await navigator.serviceWorker.getRegistration("/") : null;
    for (const n of (await reg?.getNotifications({ tag: `lighthouse-notification-${id}` })) ?? []) n.close();
  } catch {
    /* nothing to close */
  }
}

/**
 * For a sign-out form's onSubmit: forget this browser first, so the next
 * person to use it does not get this person's notifications, then sign out.
 */
export function forgetPushThenSubmit(e) {
  const form = e.currentTarget;
  if (form.dataset.pushForgotten) return;
  e.preventDefault();
  const timeout = new Promise((resolve) => setTimeout(resolve, 2000));
  Promise.race([forgetPush(), timeout]).finally(() => {
    form.dataset.pushForgotten = "1";
    form.requestSubmit();
  });
}

/**
 * The person's choice, for the switch in the bell and the inbox:
 *   status    "on", "off", "ask" (not asked yet), "blocked" (the browser said no), "unsupported"
 *   turnOn()  asks the browser when it has not been asked, and clears "off";
 *             resolves false when this browser could not sign up for them while closed
 *   turnOff() stops them in this browser, without changing the browser's answer
 */
export function useDesktopNotifications() {
  const read = () => {
    const p = desktopPermission();
    if (p === "unsupported") return "unsupported";
    if (p === "denied") return "blocked";
    if (p === "default") return "ask";
    return store.get(OFF_KEY) === "1" ? "off" : "on";
  };
  // "unsupported" on the server and in the first render, so both agree.
  const [status, setStatus] = useState("unsupported");
  const [pushOn, setPushOn] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setStatus(read());
      setPushOn(push.active);
    };
    refresh();
    listeners.add(refresh);
    // The answer can change in the browser's own site settings, or in another tab.
    let perm;
    navigator.permissions?.query({ name: "notifications" }).then((p) => {
      perm = p;
      p.onchange = refresh;
    }).catch(() => {});
    const onStorage = (e) => e.key === OFF_KEY && refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    return () => {
      listeners.delete(refresh);
      if (perm) perm.onchange = null;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const turnOn = useCallback(async () => {
    store.set(OFF_KEY, null);
    if (desktopPermission() === "default") await window.Notification.requestPermission();
    changed();
    await syncPush({ force: true });
    return !push.failed;
  }, []);

  const turnOff = useCallback(async () => {
    store.set(OFF_KEY, "1");
    changed();
    await forgetPush();
  }, []);

  // Granted in the browser's own settings, or here: subscribe.
  useEffect(() => {
    if (status === "on") syncPush();
  }, [status]);

  return { status, pushing: status === "on" && pushOn, turnOn, turnOff };
}

const ASKED_KEY = "lighthouse:desktop-asked";

/**
 * Offer, once per browser session, to turn desktop notifications on when
 * the browser has not been asked yet: a reminder in the corner of the
 * screen is easy to miss. With `again` (ms), offered again once that long has
 * passed (each in-app pop-up asks). `offer(turnOn)` shows the offer; returns whether it did.
 */
export function offerDesktopOnce(offer, { again = Infinity } = {}) {
  if (desktopPermission() !== "default" || store.get(OFF_KEY) === "1") return false;
  try {
    const at = Number(window.sessionStorage.getItem(ASKED_KEY) ?? NaN);
    if (Number.isFinite(at) && Date.now() - at < again) return false;
    window.sessionStorage.setItem(ASKED_KEY, String(Date.now()));
  } catch {
    return false;
  }
  offer(async () => {
    store.set(OFF_KEY, null);
    await window.Notification.requestPermission();
    changed();
    await syncPush({ force: true });
  });
  return true;
}
