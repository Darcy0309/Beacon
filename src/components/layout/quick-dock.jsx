"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { MessageSquare, Phone, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { usePhone } from "@/features/phone/phone";
import ChatWindow from "@/features/notifications/components/chat-window";
import { cn } from "@/lib/utils";

// Where each one comes to rest around the button, as an angle (0 = right, 90 = down, 180 = left, 270 = up), and how far.
const RADIUS = 64;
const FROM = 45; // both start tucked down and to the right, behind the button
const BOTH = { phone: 180, chat: 270 };
const ALONE = { chat: 225 }; // no phone (clients): the chat halfway round

/**
 * The phone and the chat from any page (Dec 2026, in place of the top bar's phone button): a small button at the
 * bottom right. Pointing at it (or pressing it, or tabbing to it) puts it away, and the phone and chat icons come out
 * from behind it along a circle round it; leaving puts them back. The phone opens the phone pad (staff); the chat opens
 * the chat window over the page.
 */
export default function QuickDock() {
  const phone = usePhone();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false); // its icons out
  const [chatOpen, setChatOpen] = useState(false);
  const leaving = useRef(null);
  const root = useRef(null);

  // Group chats with messages not read yet: a dot on the button (direct messages have the bell). Asked
  // every minute while the page is in view, and on closing the chat window.
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (chatOpen) return undefined;
    const supabase = createClient();
    let cancelled = false;
    const ask = async () => {
      if (document.hidden) return;
      const { data, error } = await supabase.rpc("chat_unread_groups");
      if (!cancelled && !error) setUnread(Number(data) || 0);
    };
    ask();
    const timer = setInterval(ask, 60000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [chatOpen]);

  const away = useCallback(() => setOpen(false), []);
  const show = useCallback(() => {
    clearTimeout(leaving.current);
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    clearTimeout(leaving.current);
    leaving.current = setTimeout(away, 260);
  }, [away]);
  useEffect(() => () => clearTimeout(leaving.current), []);

  // Escape, or a tap anywhere else (touch screens have no pointing away), puts them back.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") away(); };
    const onDown = (e) => { if (!root.current?.contains(e.target)) away(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, away]);

  const spots = phone ? BOTH : ALONE;
  const items = [
    phone ? { key: "phone", label: "Phone", Icon: Phone, run: () => phone.openPhone({}) } : null,
    { key: "chat", label: "Chat", Icon: MessageSquare, run: () => setChatOpen(true) },
  ].filter(Boolean);

  const go = (run) => {
    away();
    run();
  };

  return (
    <>
      <div ref={root} data-quick-dock data-open={open ? "" : undefined}
        className="fixed bottom-5 right-5 z-40 size-12 print:hidden"
        onMouseEnter={show} onMouseLeave={hide}
        onFocus={show}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) hide(); }}>
        {/* While open, the quarter circle round the button keeps the pointer "on it" between the icons. */}
        {open ? (
          <span aria-hidden className="absolute bottom-1/2 right-1/2 rounded-tl-full"
            style={{ width: RADIUS + 36, height: RADIUS + 36 }} />
        ) : null}

        {items.map(({ key, label, Icon, run }, i) => {
          const to = spots[key];
          return (
            // The arm turns about the button's centre, so the icon at its end follows the circle; the icon turns the
            // other way as it goes, so it stays upright.
            <motion.div key={key} aria-hidden={!open}
              className="pointer-events-none absolute left-1/2 top-1/2 size-0"
              initial={false}
              animate={{ rotate: open ? to : FROM }}
              transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 22, delay: open ? i * 0.06 : 0 }}>
              <motion.button type="button" data-quick={key} aria-label={label} title={label} tabIndex={open ? 0 : -1}
                onClick={() => go(run)}
                className={cn("absolute flex size-11 cursor-pointer items-center justify-center rounded-full border border-primary/40 bg-card text-primary shadow-[0_10px_30px_-10px_rgb(0_0_0/0.6)] outline-none transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
                  open ? "pointer-events-auto" : "pointer-events-none")}
                style={{ left: RADIUS - 22, top: -22 }}
                initial={false}
                animate={{ rotate: open ? -to : -FROM, opacity: open ? 1 : 0, scale: open ? 1 : 0.4 }}
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 22, delay: open ? i * 0.06 : 0 }}>
                <Icon className="size-[1.1rem]" />
              </motion.button>
            </motion.div>
          );
        })}

        {/* The button: goes as the icons come. */}
        <motion.button type="button" data-quick-button aria-label="Phone and chat" aria-expanded={open}
          onClick={show}
          className={cn("absolute inset-0 flex cursor-pointer items-center justify-center rounded-full border border-primary/50 bg-primary text-primary-foreground shadow-[0_12px_32px_-10px_color-mix(in_srgb,var(--primary)_70%,transparent)] outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            open && "pointer-events-none")}
          initial={false}
          animate={{ scale: open ? 0 : 1, opacity: open ? 0 : 1, rotate: open ? -90 : 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.2 }}>
          <Sparkles className="size-5" />
          {unread ? <span data-quick-unread className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-background bg-rose-500" /> : null}
        </motion.button>
      </div>
      <ChatWindow open={chatOpen} onOpenChange={setChatOpen} />
    </>
  );
}
