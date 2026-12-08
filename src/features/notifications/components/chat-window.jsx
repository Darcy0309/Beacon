"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2, MessageSquare, Plus, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import NotificationThread from "@/features/notifications/components/notification-thread";
import { chatConversations, chatWith } from "@/features/notifications/chat-actions";
import { NOTIFICATIONS_CHANGED } from "@/features/notifications/active-chat";
import { initialsOf } from "@/lib/format";
import { reach } from "@/lib/reach";
import { cn } from "@/lib/utils";

const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" });
};

function Avatar({ name, className }) {
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-[0.7rem] font-bold text-primary", className)}>
      {initialsOf(name)}
    </span>
  );
}

/**
 * The chat window (Dec 2026): every conversation, from any page, in one large window opened from the button at the
 * bottom right. Conversations on the left (the latest first, unread counts), the one picked on the right; "New chat"
 * starts one with anyone they may write to.
 */
export default function ChatWindow({ open, onOpenChange }) {
  const [list, setList] = useState(null); // { conversations, people }
  const [picked, setPicked] = useState(null); // person id
  const [chat, setChat] = useState(null); // { person, messages, anchor, anchorUnread }
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false); // the "New chat" list in place of the conversations
  const [find, setFind] = useState("");

  const load = useCallback(async () => {
    const r = await reach(() => chatConversations());
    if (r?.ok) setList(r.data);
  }, []);

  // The list on opening, and kept fresh while open (new messages, ones read here).
  useEffect(() => {
    if (!open) return undefined;
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 15000);
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => {
      clearInterval(timer);
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
    };
  }, [open, load]);

  const pick = useCallback(async (id) => {
    setPicked(id);
    setStarting(false);
    setFind("");
    setChat(null);
    setLoading(true);
    const r = await reach(() => chatWith(id));
    setLoading(false);
    if (r?.ok) setChat(r.data);
  }, []);

  // Closed: back to the list next time.
  useEffect(() => {
    if (!open) { setPicked(null); setChat(null); setStarting(false); setFind(""); }
  }, [open]);

  const conversations = list?.conversations ?? [];
  const q = find.trim().toLowerCase();
  const people = useMemo(() => {
    const talked = new Set(conversations.map((c) => c.person.id));
    return (list?.people ?? [])
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => Number(talked.has(b.id)) - Number(talked.has(a.id)) || a.name.localeCompare(b.name));
  }, [list, conversations, q]);
  const shown = q ? conversations.filter((c) => c.person.name.toLowerCase().includes(q)) : conversations;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-chat-window
        className="h-[min(88svh,52rem)] gap-0 px-0 pt-0 sm:max-w-5xl overflow-hidden">
        <DialogTitle className="sr-only">Chat</DialogTitle>
        <DialogDescription className="sr-only">Your conversations</DialogDescription>
        <div className="flex min-h-0 flex-1">
          {/* The conversations (on a phone: until one is picked). */}
          <aside className={cn("flex min-h-0 w-full flex-col border-r border-[var(--panel-border)] sm:w-80 sm:shrink-0", picked && "hidden sm:flex")}>
            <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4 pr-12 sm:pr-4">
              <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <MessageSquare className="size-4 text-primary" /> Chat
              </h2>
              <Button size="sm" variant={starting ? "secondary" : "outline"} data-chat-new
                onClick={() => { setStarting((s) => !s); setFind(""); }}>
                <Plus className="size-3.5" /> New chat
              </Button>
            </div>
            <div className="px-4 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={find} onChange={(e) => setFind(e.target.value)} className="h-8 pl-8 text-sm" data-chat-find
                  placeholder={starting ? "Find someone" : "Search conversations"} aria-label={starting ? "Find someone" : "Search conversations"} />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
              {!list ? (
                <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</p>
              ) : starting ? (
                people.length ? people.map((p) => (
                  <button key={p.id} type="button" data-chat-person={p.id} onClick={() => pick(p.id)}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted">
                    <Avatar name={p.name} className="size-8" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                    <span className="text-[0.62rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">{p.role}</span>
                  </button>
                )) : <p className="px-3 py-6 text-sm text-muted-foreground">No one by that name.</p>
              ) : shown.length ? shown.map((c) => (
                <button key={c.person.id} type="button" data-chat-conversation={c.person.id} onClick={() => pick(c.person.id)}
                  className={cn("flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted",
                    picked === c.person.id && "bg-muted")}>
                  <Avatar name={c.person.name} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.person.name}</span>
                      <span className="shrink-0 text-[0.68rem] text-muted-foreground">{when(c.last?.created_at)}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-xs", c.unread ? "text-foreground" : "text-muted-foreground")}>
                        {c.last?.mine ? "You: " : ""}{c.last?.body || "Sent an attachment"}
                      </span>
                      {c.unread ? (
                        <span data-chat-unread className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[0.6rem] font-bold text-primary-foreground">
                          {c.unread > 99 ? "99+" : c.unread}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              )) : (
                <p className="px-3 py-6 text-sm text-muted-foreground">
                  {q ? "No conversation with that name." : "No conversations yet. Press New chat to start one."}
                </p>
              )}
            </div>
          </aside>

          {/* The conversation. */}
          <section className={cn("min-h-0 min-w-0 flex-1 flex-col", picked ? "flex" : "hidden sm:flex")} data-chat-pane>
            {chat ? (
              <>
                <header className="flex items-center gap-3 border-b border-[var(--panel-border)] px-4 py-3 pr-12">
                  <Button size="icon" variant="ghost" className="sm:hidden" aria-label="Back to the conversations" onClick={() => setPicked(null)}>
                    <ArrowLeft className="size-4" />
                  </Button>
                  <Avatar name={chat.person.name} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold" data-chat-with>{chat.person.name}</span>
                    <span className="block text-[0.62rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">{chat.person.role}</span>
                  </span>
                </header>
                <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-2">
                  <NotificationThread key={chat.person.id}
                    anchorId={chat.anchor}
                    anchorUnread={chat.anchorUnread}
                    person={chat.person}
                    messages={chat.messages}
                    chatTo={chat.person.id}
                    listClassName="h-[calc(min(88svh,52rem)-12rem)] min-h-40 overflow-y-auto px-1 py-4 sm:px-3" />
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
                {loading ? <Loader2 className="size-5 animate-spin" /> : (
                  <>
                    <MessageSquare className="size-8 text-primary/50" />
                    <p>Pick a conversation, or press New chat to start one.</p>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
