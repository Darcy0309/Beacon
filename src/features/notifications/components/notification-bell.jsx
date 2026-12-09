"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useNavigationRouter } from "@/components/layout/navigation-progress";
import Link from "@/components/shared/intent-link";
import { toast } from "sonner";
import { Bell, BellOff, CheckCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/components/layout/role-provider";
import { markNotificationRead, markAllNotificationsRead } from "@/features/notifications/actions";
import { KIND_ICONS } from "@/features/notifications/kinds";
import { isActiveChat, NOTIFICATIONS_CHANGED } from "@/features/notifications/active-chat";
import { useLive } from "@/features/notifications/live";
import { closePushed, offerDesktopOnce, onDesktop, pushSupported, showDesktop, syncPush, tabInFront, trackFrontTab } from "@/features/notifications/desktop";
import { chimeOnce, primeChime } from "@/features/notifications/sound";
import { POPUP_MS, popupsStay, syncPopupsStay } from "@/features/notifications/popups";
import { reach } from "@/lib/reach";
import { cn } from "@/lib/utils";
import { notificationText } from "@/features/notifications/voicemail";
import { flashTab, setTabCount } from "@/features/notifications/tab-title";

const SHOWN = 8;
// Told, not asked (Dec 2026): the live feed's events (live.js, Realtime Broadcast), not a query every few seconds.
const COLUMNS = "id, kind, sender_id, sender_name, title, body, link, read_at, created_at";
// Hover intent: a pointer passing over the bell does not open it, and the
// panel stays while the pointer crosses from the bell into it.
const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 300;

// Every page draws its own top bar, so the bell mounts afresh on each
// navigation. The count it last showed lives here, outside the component,
// so the badge shakes when the count goes up, not on every page change.
let lastCount = 0;
// The desktop pop-ups still up, by notification id: kept across pages too,
// so reading one after a page change still takes its pop-up down.
const desktop = { current: new Map() };
// The newest notification seen (read or not), and whose: those after it are new. Kept here too, so a page change or the
// effect starting again doesn't skip what came in meanwhile.
const seen = { me: null, id: null };
// The list and count as last shown, kept across page changes too: a new page starts with them and only asks what's
// newer (one small query), reading the whole list again only when the last full read is over a minute old. The live
// feed tells of anything new or read meanwhile (roadmap step 5, Dec 2026: three queries on every page change before).
const kept = { me: null, items: [], unread: 0, at: 0 };
const KEPT_MS = 60_000;

/** The offer to turn desktop notifications on (desktop.js offerDesktopOnce): up until answered or closed. */
const offerDesktop = (turnOn) =>
  toast("Get notifications on your desktop?", {
    id: "offer-desktop",
    description: "New notifications and call-back reminders pop up on your desktop, even when you're in another tab or window.",
    action: { label: "Turn on", onClick: () => turnOn() },
    duration: Infinity,
    closeButton: true,
  });

function ago(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d}d ago`;
}

/** One pop-up per notification, so reading it anywhere can take its pop-up away. */
const toastId = (id) => `notification-${id}`;

const formOf = (id) => {
  const f = new FormData();
  f.set("id", String(id));
  return f;
};

/**
 * The bell in the top bar. Loads the unread notifications straight from
 * Supabase (Row Level Security keeps it to the user's own inbox), asks every
 * few seconds for any newer than the last it saw, so new ones arrive — and
 * pop up — without a page load; the list and count again every 20 seconds and
 * on focus. (Realtime's change feed did this until Dec 2026: on the live
 * database it was the heaviest load there was, worst while lists were imported.)
 *
 * Reading a notification anywhere — here, the inbox, its own page, another
 * tab — takes it off the bell's list and count and takes down its pop-up:
 * same-tab readers announce it, and the next load finds it read. The inbox
 * (/notifications) keeps the read ones.
 *
 * The panel opens on click, or when a mouse rests on the bell; one opened
 * by hovering closes when the pointer leaves, one opened by click stays
 * until clicked again, Escape, a click elsewhere, or a page change.
 */
export default function NotificationBell() {
  const router = useNavigationRouter();
  const pathname = usePathname();
  const { user } = useRole();
  const me = user?.id ?? null;
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState(() => (kept.me === me ? kept.items : []));
  const [unread, setUnread] = useState(() => (kept.me === me ? kept.unread : 0));
  // null when shut; "hover" or "click" for how it was opened.
  const [openedBy, setOpenedBy] = useState(null);
  const open = openedBy !== null;
  const [shake, setShake] = useState(0);
  const popups = useRef(new Map()); // notification id -> when its pop-up went up
  const known = useRef(new Set()); // ids already counted, so a late live event is not counted twice
  const announced = useRef(new Set()); // ids that have had their pop-up
  const reloadTimer = useRef(null);
  const liveRef = useRef(null); // { fresh, onFocus } while the bell's effect runs

  // A notification for them: read what's new (and pop it up). One read or cleared elsewhere: everything afresh.
  useLive(["notification", "read", "reconnected"], (event) => {
    if (event === "notification") liveRef.current?.fresh();
    else liveRef.current?.onFocus();
  });
  const loaded = useRef(kept.me === me && kept.at > 0);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const hoverTimer = useRef(null);
  const panelId = useId();

  const setOpen = useCallback((value) => setOpenedBy(value ? "click" : null), []);

  const dismissPopup = useCallback((id) => {
    toast.dismiss(toastId(id));
    popups.current.delete(id);
    desktop.current.get(id)?.close();
    desktop.current.delete(id);
    closePushed(id);
  }, []);

  // Which Lighthouse tab is in front, so only nobody-looking shows a desktop pop-up.
  useEffect(() => trackFrontTab(), []);

  // The chime readied by the first click on the page, so it can play from a tab in the background;
  // and the push worker told whether pop-ups stay up (popups.js).
  useEffect(() => primeChime(), []);
  useEffect(() => {
    syncPopupsStay();
  }, []);

  // Once a session, offer desktop pop-ups to someone who has not been asked:
  // a reminder in the corner of the screen is easy to miss.
  useEffect(() => {
    if (!me) return;
    const t = setTimeout(() => offerDesktopOnce(offerDesktop), 2500);
    return () => clearTimeout(t);
  }, [me]);

  // Push: keep this browser subscribed for whoever is signed in, and open the
  // notification its desktop pop-up was clicked for (public/sw.js asks).
  useEffect(() => {
    if (!me || !pushSupported()) return;
    syncPush();
    const onMessage = (e) => {
      if (e.data?.type !== "lighthouse:open") return;
      const url = new URL(String(e.data.url), window.location.origin);
      if (url.origin === window.location.origin) router.push(url.pathname + url.search);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [me, router]);

  // The bell lists unread notifications only: once read, one leaves the list
  // (the inbox keeps them all).
  const load = useCallback(async () => {
    if (!me) return;
    const started = Date.now();
    const [list, count] = await Promise.all([
      supabase.from("notifications").select(COLUMNS).eq("user_id", me).is("read_at", null)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(SHOWN),
      supabase.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", me).is("read_at", null),
    ]);
    // A pop-up whose notification is no longer unread was read somewhere else.
    // Only pop-ups older than this load: a newer one may simply not be in it yet.
    const stale = (keep) => {
      for (const [id, at] of popups.current) if (at < started && !keep.has(id)) dismissPopup(id);
    };
    if (!list.error) {
      setItems(list.data ?? []);
      for (const x of list.data ?? []) known.current.add(x.id);
      stale(new Set((list.data ?? []).map((x) => x.id)));
    }
    if (!count.error) {
      loaded.current = true;
      if (!list.error) Object.assign(kept, { me, at: Date.now() });
      setUnread(count.count ?? 0);
      if (!count.count) stale(new Set());
    }
  }, [me, supabase, dismissPopup]);

  // Shake the badge when the count goes up: when it first appears, and for
  // each new arrival. Not before the first load, whose 0 is only a placeholder.
  useEffect(() => {
    if (!loaded.current) return;
    if (unread > lastCount) setShake((n) => n + 1);
    lastCount = unread;
    setTabCount(unread);
  }, [unread]);
  useEffect(() => {
    if (!me) setTabCount(0);
  }, [me]);
  useEffect(() => {
    if (me && kept.me === me) Object.assign(kept, { items, unread });
  }, [me, items, unread]);

  // "Mark all read" changes many rows at once; count again once they settle.
  const reloadSoon = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(load, 300);
  }, [load]);

  // Every notification opens on its own page: the full text, who sent it,
  // where it points, and the conversation with the sender.
  const openItem = useCallback(
    async (n) => {
      setOpen(false);
      dismissPopup(n.id);
      if (!n.read_at) {
        setItems((xs) => xs.filter((x) => x.id !== n.id));
        setUnread((u) => Math.max(0, u - 1));
        // Its own page reads it too, so a failure here needs no notice.
        markNotificationRead(formOf(n.id)).catch(() => {});
      }
      router.push(`/notifications/${n.id}`);
    },
    [router, dismissPopup, setOpen]
  );

  // First load, then asking for anything new, and the fallbacks.
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    if (seen.me !== me) Object.assign(seen, { me, id: null });

    // A new one: on the list and counted, its pop-up, chime and desktop pop-up.
    const arrived = (n) => {
      // Already reading the conversation it belongs to: the conversation marks
      // it read and tells the bell, so it is never listed, popped up or counted.
      if (n.kind === "message" && isActiveChat(n.sender_id)) return;
      setItems((xs) => [n, ...xs.filter((x) => x.id !== n.id)].slice(0, SHOWN));
      // The database has the true count; the live event only makes it show sooner.
      reloadSoon();
      // Count it, unless a load that ran moments before this event already did.
      if (!known.current.has(n.id)) {
        known.current.add(n.id);
        setUnread((u) => u + 1);
      }
      // One pop-up per notification, however many times its event arrives.
      if (announced.current.has(n.id)) return;
      announced.current.add(n.id);
      popups.current.set(n.id, Date.now());
      // Heard, not only seen: one tab chimes (sound.js).
      chimeOnce(n.id, n.kind, tabInFront());
      // Seen from another tab too: its title flashes until they look (tab-title.js).
      flashTab(notificationText(n).title);
      // On the desktop, the system's own pop-up (desktop.js), in place of the in-app one (Dec 2026).
      const shown = showDesktop(n, () => openItem(n));
      if (shown) {
        desktop.current.set(n.id, shown);
        shown.onclose = () => desktop.current.delete(n.id);
      }
      if (onDesktop(shown)) {
        popups.current.delete(n.id);
        return;
      }
      // In Lighthouse only: offer the desktop ones again, at most every half hour, so the next isn't missed elsewhere.
      offerDesktopOnce(offerDesktop, { again: 30 * 60_000 });
      // As it reads (a voicemail as the call missed: voicemail.js).
      const text = notificationText(n);
      toast(text.title, {
        id: toastId(n.id),
        description:
          n.sender_name || text.body ? (
            <>
              {n.sender_name ? <span className="block font-medium">From {n.sender_name}</span> : null}
              {text.body ? <span className="line-clamp-3">{text.body}</span> : null}
            </>
          ) : undefined,
        icon: (() => {
          const Icon = KIND_ICONS[n.kind] ?? Bell;
          return <Icon className="size-4 text-primary" />;
        })(),
        action: { label: n.kind === "message" ? "Reply" : n.kind === "reminder" ? "Open lead" : "View", onClick: () => openItem(n) },
        // A call-back reminder stays until it is dealt with, and every one does for someone who
        // asked for that (Sean, Nov 2026); the rest fade after long enough to read them.
        duration: n.kind === "reminder" || popupsStay() ? Infinity : POPUP_MS,
        closeButton: true,
        onDismiss: () => popups.current.delete(n.id),
        onAutoClose: () => popups.current.delete(n.id),
      });
    };

    const fresh = async () => {
      if (cancelled) return;
      if (seen.id === null) {
        const { data, error } = await supabase.from("notifications").select("id").eq("user_id", me)
          .order("id", { ascending: false }).limit(1);
        if (!error && seen.id === null) seen.id = data?.[0]?.id ?? 0;
        return;
      }
      // Pop-ups up for ones since read somewhere else (another tab, another device): taken down.
      const up = [...new Set([...popups.current.keys(), ...desktop.current.keys()])];
      const [{ data, error }, read] = await Promise.all([
        supabase.from("notifications").select(COLUMNS).eq("user_id", me).gt("id", seen.id).order("id", { ascending: true }).limit(20),
        up.length ? supabase.from("notifications").select("id").in("id", up).not("read_at", "is", null) : { data: [] },
      ]);
      if (cancelled) return;
      if (read.data?.length) {
        for (const { id } of read.data) dismissPopup(id);
        setItems((xs) => xs.filter((x) => !read.data.some((r) => r.id === x.id)));
        reloadSoon();
      }
      if (error || !data?.length) return;
      if (data.at(-1).id <= seen.id) return; // another run of this got them first
      seen.id = data.at(-1).id;
      for (const n of data) if (!n.read_at) arrived(n);
      // The database has the true count; the new ones only make it show sooner.
      reloadSoon();
    };

    (async () => {
      await fresh();
      if (kept.me !== me || Date.now() - kept.at > KEPT_MS) await load();
    })();

    // No asking every few seconds (Dec 2026): the live feed (live.js) says when one comes or one is read; and it all
    // reads afresh on coming back to the page, when something is read here, and after the feed reconnects.
    const onFocus = () => { fresh(); load(); };
    const timerRef = reloadTimer;
    liveRef.current = { fresh, onFocus };
    window.addEventListener("focus", onFocus);
    window.addEventListener(NOTIFICATIONS_CHANGED, onFocus);
    return () => {
      cancelled = true;
      liveRef.current = null;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(NOTIFICATIONS_CHANGED, onFocus);
      clearTimeout(timerRef.current);
    };
  }, [me, supabase, load, reloadSoon, openItem, dismissPopup]);

  const markAll = async () => {
    setItems([]);
    setUnread(0);
    [...popups.current.keys()].forEach(dismissPopup);
    const r = await reach(() => markAllNotificationsRead());
    if (!r.ok) {
      // Still unread: bring them back, and say so.
      toast.error(r.error);
      load();
      return;
    }
    router.refresh(); // the inbox page, if it is open, shows them read too
  };

  // Fresh items every time the panel opens.
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  // A new page closes it.
  useEffect(() => {
    setOpenedBy(null);
  }, [pathname]);

  // Escape, or a press anywhere outside the bell and its panel, closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpenedBy(null);
      if (rootRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
    };
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpenedBy(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  // Hover only for a mouse: on touch the first tap is the click.
  const onPointerEnter = (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer.current);
    if (!open) hoverTimer.current = setTimeout(() => setOpenedBy((o) => o ?? "hover"), HOVER_OPEN_MS);
  };
  const onPointerLeave = (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer.current);
    if (openedBy === "hover") {
      hoverTimer.current = setTimeout(() => setOpenedBy((o) => (o === "hover" ? null : o)), HOVER_CLOSE_MS);
    }
  };
  // A click on a panel that hovering opened keeps it open; otherwise it toggles.
  const onButtonClick = () => {
    clearTimeout(hoverTimer.current);
    setOpenedBy((o) => (o === "hover" ? "click" : o ? null : "click"));
  };

  return (
    <div ref={rootRef} className="relative" onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      <button
        ref={buttonRef}
        type="button"
        onClick={onButtonClick}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={cn(
          "relative flex size-9 cursor-pointer items-center justify-center rounded-md border border-[var(--panel-border)] bg-card/80 text-muted-foreground transition-all duration-150 hover:border-primary/40 hover:text-primary active:scale-95",
          open && "border-primary/40 text-primary"
        )}
      >
        <Bell key={`bell-${shake}`} className={cn("size-4", shake > 0 && "animate-bell-ring")} />
        {unread > 0 ? (
          <span
            key={`badge-${shake}`}
            className={cn(
              // White on a strong red, ringed off the button: readable at a glance in either theme.
              "absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[0.7rem] font-bold leading-none tabular-nums text-white shadow ring-2 ring-background",
              shake > 0 && "animate-badge-shake"
            )}
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        // The top padding bridges the gap to the bell, so the pointer never leaves.
        <div className="absolute right-0 top-full z-50 pt-1.5">
          <div
            id={panelId}
            role="dialog"
            aria-label="Notifications"
            data-notification-panel=""
            className="animate-popover-in w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-[var(--panel-border)] px-4 py-2.5">
              <span className="eyebrow">Notifications{unread ? ` · ${unread} new` : ""}</span>
              {unread > 0 ? (
                <button
                  type="button"
                  onClick={markAll}
                  className="flex cursor-pointer items-center gap-1 text-[0.66rem] font-bold uppercase tracking-[0.1em] text-primary transition-opacity hover:opacity-75"
                >
                  <CheckCheck className="size-3.5" /> Mark all read
                </button>
              ) : null}
            </div>

            <div className="max-h-[26rem] overflow-y-auto p-1.5">
              {items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                  <BellOff className="size-5" />
                  You&apos;re all caught up.
                </div>
              ) : (
                items.map((n) => {
                  const Icon = KIND_ICONS[n.kind] ?? Bell;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => openItem(n)}
                      className="flex w-full cursor-pointer items-start gap-3 rounded-lg bg-primary/5 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
                    >
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-primary/40 text-primary">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{notificationText(n).title}</span>
                        {notificationText(n).body ? <span className="line-clamp-2 text-xs text-muted-foreground">{notificationText(n).body}</span> : null}
                        <span className="mt-0.5 block truncate text-[0.66rem] text-muted-foreground">
                          {n.sender_name ? `From ${n.sender_name} · ` : ""}
                          {ago(n.created_at)}
                        </span>
                      </span>
                      <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
                    </button>
                  );
                })
              )}
            </div>

            {/* The desktop and sound settings live on the Notifications page, not in this list (Nov 2026). */}
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="block border-t border-[var(--panel-border)] px-4 py-2.5 text-center text-[0.66rem] font-bold uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:text-primary"
            >
              {unread > items.length ? `View all · ${unread - items.length} more unread` : "View all notifications"}
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
