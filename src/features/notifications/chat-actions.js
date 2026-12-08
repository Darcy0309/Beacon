"use server";

/**
 * The chat window (Dec 2026): the conversations from any page, through the button at the bottom right. Read with
 * chat_conversations() and chat_with(); a message sent as a reply to their latest (reply_to_notification(), its rules
 * and limits), or, to someone who hasn't written yet, as a direct message (send_notification(), who may write to whom).
 */

import { revalidatePath } from "next/cache";
import { currentAppUser, fail, ok } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";
import { getMessageRecipients } from "@/features/notifications/queries";
import { initialsOf } from "@/lib/format";

const isId = (v) => /^[1-9]\d{0,17}$/.test(String(v ?? ""));

/** The conversations, the latest first, and who a new one can be with. */
export async function chatConversations() {
  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (!me) return fail("You are signed out.");
  const [{ data, error }, recipients] = await Promise.all([
    supabase.rpc("chat_conversations", { p_limit: 100 }),
    getMessageRecipients(me).catch(() => ({ people: [] })),
  ]);
  if (error) return fail(error);
  return ok({
    conversations: (data ?? []).map((c) => ({ ...c, person: { ...c.person, initials: initialsOf(c.person.name) } })),
    people: (recipients.people ?? []).filter((p) => p.id !== me.id),
  });
}

/** One conversation: { person, messages, anchor, anchorUnread }. */
export async function chatWith(personId) {
  if (!isId(personId)) return fail("Pick someone to chat with.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chat_with", { p_person: Number(personId) });
  if (error) return fail(error);
  if (!data) return fail("That person isn't there any more.");
  return ok({
    person: { ...data.person, initials: initialsOf(data.person.name) },
    messages: data.messages ?? [],
    anchor: data.anchor ?? null,
    anchorUnread: Boolean(data.anchor_unread),
  });
}

/** Send to a person: as a reply to their latest message, or the first of a new conversation (text only). */
export async function sendChatMessage(formData) {
  const to = formData.get("to");
  if (!isId(to)) return fail("Pick someone to chat with.");
  const body = String(formData.get("body") ?? "").trim();
  let attachment = null;
  try {
    attachment = formData.get("attachment") ? JSON.parse(String(formData.get("attachment"))) : null;
  } catch {
    return fail("That can't be sent.");
  }
  const quote = isId(formData.get("quote")) ? Number(formData.get("quote")) : null;
  if (body.length > 1000) return fail("Keep a message under 1,000 characters");

  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (!me) return fail("You are signed out.");
  const { data: latest } = await supabase.from("notifications").select("id")
    .eq("user_id", me.id).eq("sender_id", Number(to)).eq("kind", "message").order("id", { ascending: false }).limit(1).maybeSingle();

  if (latest) {
    const { data, error } = await supabase.rpc("reply_to_notification", { p_id: latest.id, p_body: body, p_quote: quote, p_attachment: attachment });
    if (error) return fail(error);
    revalidatePath("/notifications");
    return ok({ message: data });
  }

  // The first message to them: a direct message, as the composer sends one (its rules: who may write to whom).
  if (attachment) return fail("Write them a message first; voice messages and GIFs can follow once they reply.");
  if (!body) return fail("Write a message first");
  const { data: sent, error } = await supabase.rpc("send_notification", {
    p_user_ids: [Number(to)], p_roles: [], p_title: body.length > 80 ? `${body.slice(0, 79)}…` : body, p_body: body, p_link: null, p_projects: [],
  });
  if (error) return fail(error);
  if (!sent?.sent) return fail("It wasn't sent: they may no longer be active.");
  const { data: row } = await supabase.from("notifications").select("id, title, body, link, reply_to, read_at, created_at, quote_id, attachment")
    .eq("sender_id", me.id).eq("user_id", Number(to)).eq("kind", "message").order("id", { ascending: false }).limit(1).maybeSingle();
  revalidatePath("/notifications");
  return ok({ message: row ? { ...row, mine: true, reactions: [] } : null });
}
