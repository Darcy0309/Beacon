"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MessageSquare, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePhone } from "@/features/phone/phone";
import { createClient } from "@/lib/supabase/client";
import ChatWindow from "@/features/notifications/components/chat-window";
import { NOTIFICATIONS_CHANGED } from "@/features/notifications/active-chat";
import { useLive } from "@/features/notifications/live";

/**
 * The phone and the chat in the top bar, one small button each (Sean, Dec 2026: the button at the bottom right that
 * opened into both on hover took too many steps; the top bar is on every page, with search and notifications). The
 * phone opens the phone pad (staff, who have the phone); the chat opens the chat window over the page.
 *
 * On the right of the bar; on a phone, whose bar has no room there (search, theme and notifications fill it), on the
 * left by the menu. The top bar puts one of each `place`; only the one for the screen's width shows (and asks).
 */
const WIDE = "(min-width: 640px)";
const subscribe = (fn) => {
  const q = window.matchMedia(WIDE);
  q.addEventListener("change", fn);
  return () => q.removeEventListener("change", fn);
};

export default function TopbarChat({ place = "right" }) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => true);
  return (place === "right") === wide ? <Buttons /> : null;
}

function Buttons() {
  const phone = usePhone();
  const [open, setOpen] = useState(false);

  // Messages not read yet, direct and in groups: a count on the chat button of its own (Sean, Dec 2026), as the bell
  // has. Read when the live feed says a message came (direct or in a group) or something was read (live.js; no asking
  // every few seconds), on coming back to the page, when something is read here, and on closing the chat window.
  const [unread, setUnread] = useState(0);
  const askRef = useRef(null);
  useEffect(() => {
    if (open) return undefined;
    const supabase = createClient();
    let cancelled = false;
    const ask = async () => {
      const { data, error } = await supabase.rpc("chat_unread");
      if (!cancelled && !error && data) setUnread((Number(data.direct) || 0) + (Number(data.groups) || 0));
    };
    askRef.current = ask;
    ask();
    const events = [NOTIFICATIONS_CHANGED, "focus"];
    events.forEach((e) => window.addEventListener(e, ask));
    return () => {
      cancelled = true;
      askRef.current = null;
      events.forEach((e) => window.removeEventListener(e, ask));
    };
  }, [open]);
  useLive(["notification", "group", "read", "reconnected"], (event, p) => {
    if (event === "notification" && p.kind !== "message") return;
    askRef.current?.();
  });

  return (
    <>
      {phone ? (
        <Button variant="outline" size="icon" className="size-8 sm:size-9" aria-label="Open the phone" title="Phone" data-phone-button
          onClick={() => phone.openPhone({})}>
          <Phone className="size-4" />
        </Button>
      ) : null}
      <Button variant="outline" size="icon" className="relative size-8 sm:size-9" aria-label={unread ? `Chat, ${unread} unread` : "Chat"}
        title="Chat" data-chat-button onClick={() => setOpen(true)}>
        <MessageSquare className="size-4" />
        {unread > 0 ? (
          // As the bell's: white on a strong red, ringed off the button.
          <span data-chat-button-unread
            className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[0.7rem] font-bold leading-none tabular-nums text-white shadow ring-2 ring-background">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>
      <ChatWindow open={open} onOpenChange={setOpen} />
    </>
  );
}
