/**
 * A lead's Conversation (Nov 2026): the calls made to and taken from its numbers on the phone's Twilio
 * line (with their recordings), and the texts sent and received, oldest first.
 */

import "server-only";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/server/session";
import { twilioConfig } from "@/lib/server/twilio";
import { fullName } from "@/lib/format";
import { leadTextNumbers } from "@/lib/texts";
import { catchUpCallTranscripts } from "@/lib/server/call-transcripts";
import { summarizeCall, summariesReady } from "@/lib/server/call-summaries";

const NUMBERS = "id, phone, contact_name, contact_phone, contact_mobile, decision_maker, dm_phone, dm_mobile, contact2_name, contact2_phone, contact2_mobile";

/**
 * { items, numbers, ourNumber } for a lead its viewer can see, or null (not staff, or not theirs to see). A client's
 * people too, on a lead with an appointment of theirs (Sean, Dec 2026: "all same info available like managers, but
 * without the recordings or transcript"): its calls, and its texts, to read; of a call, whichever of its AI summary,
 * transcript and recording their client has (Sean, Dec 2026: clientCallFeatures).
 * items: { key, kind: "call" | "text", dir: "out" | "in", at, ... }:
 *   a call: { seconds, answered, userId, by, them, from, to, recording: { sid, seconds, canPlay, transcript } | null }
 *     transcript (only for whoever may play it): { status: none|transcribing|done|failed, lines, error, summary } | null (Nov 2026)
 *   a text: { body, media, status, error, by, from, to }
 */
export async function getLeadConversation(leadId) {
  const me = await getCurrentUser();
  const client = me?.role === "client";
  if (!["admin", "manager", "agent"].includes(me?.role) && !client) return null;
  const supabase = await createClient();
  const { data: lead } = await supabase.from("leads").select(NUMBERS).eq("id", leadId).maybeSingle();
  if (!lead) return null;
  // A client's: only an appointment's lead, one they're given (the database shows them only those).
  if (client && !(await clientSeesAppointment(supabase, lead.id))) return null;
  const admin = createAdminClient();
  const numbers = leadTextNumbers(lead);
  const ourNumber = twilioConfig()?.callerId ?? null;
  if (!admin) return { items: [], numbers, ourNumber };
  // What a client's people see of its calls (Sean, Dec 2026): what their client has.
  const sees = client ? await clientCallFeatures(admin, me.company_id) : null;

  const LEG = "call_sid, parent_sid, user_id, direction, number, started_at, answered_at, ended_at, talk_seconds";
  const [{ data: texts }, { data: own }] = await Promise.all([
    admin.from("lead_texts").select("id, user_id, direction, from_number, to_number, body, media, status, error, created_at").eq("lead_id", lead.id).order("created_at").limit(500),
    // Its calls: only the ones made from it, and calls in on them (Sean, Nov 2026: a recording on the lead
    // and project it was called for, never on another lead with the same number). A call with no lead (its
    // lead deleted, or from before calls kept their lead) is on no lead's Conversation: guessing it by number
    // put a deleted lead's calls on a new lead with the same number. The Call Log still has every call.
    admin.from("phone_calls").select(LEG).eq("lead_id", lead.id).order("started_at").limit(500),
  ]);
  const legs = [...(own ?? [])].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));

  // The calls: one out per leg dialed; one in per call (its legs, one for each browser it rang, under it).
  const calls = [];
  for (const c of legs) {
    if (c.direction === "out" && c.user_id) {
      calls.push({ key: `c${c.call_sid}`, dir: "out", at: c.started_at, number: c.number, answered: Boolean(c.answered_at), ended: Boolean(c.ended_at), seconds: c.talk_seconds, userId: c.user_id, recordedOn: c.parent_sid });
    } else if (c.direction === "in" && !c.user_id && c.call_sid === c.parent_sid) {
      const taken = legs.find((l) => l.parent_sid === c.call_sid && l.user_id && l.answered_at);
      calls.push({ key: `c${c.call_sid}`, dir: "in", at: c.started_at, number: c.number, answered: Boolean(taken), ended: Boolean(c.ended_at), seconds: taken?.talk_seconds ?? 0, userId: taken?.user_id ?? null, recordedOn: taken?.call_sid ?? null });
    }
  }
  const recordedOn = calls.map((c) => c.recordedOn).filter(Boolean);
  const REC_COLS = "recording_sid, call_sid, user_id, seconds, created_at, transcript_status, transcript_error, transcript_updated_at, transcript_sid, transcript";
  const readRecordings = (cols) => admin.from("phone_recordings").select(cols).in("call_sid", recordedOn).order("created_at");
  let recordings = [];
  if (recordedOn.length) {
    // With its AI summary (Nov 2026); before that column's migration has run, without it.
    const withSummary = await readRecordings(`${REC_COLS}, summary`);
    recordings = withSummary.error ? (await readRecordings(REC_COLS)).data : withSummary.data;
  }

  // Transcripts left waiting: looked at again once this is answered.
  const waiting = (recordings ?? []).filter((r) => r.transcript_status === "transcribing");
  if (waiting.length) after(() => catchUpCallTranscripts(admin, waiting).catch((err) => console.error("[conversation] catch-up", err?.message ?? err)));
  // A client's people with AI summaries: one not written yet is written now, for next time.
  const unsummed = client && sees.summaries && summariesReady() ? (recordings ?? []).filter((r) => r.transcript_status === "done" && r.transcript?.length && !r.summary).slice(0, 3) : [];

  const people = [...new Set([...calls.map((c) => c.userId), ...(texts ?? []).map((t) => t.user_id)].filter(Boolean))];
  const { data: users } = people.length ? await admin.from("users").select("id, first_name, last_name").in("id", people) : { data: [] };
  const nameOf = (id) => fullName(users?.find((u) => u.id === id)) || null;

  const items = [
    ...calls.map((c) => {
      const rec = (recordings ?? []).find((r) => r.call_sid === c.recordedOn);
      const canPlay = Boolean(rec) && (me.role === "admin" || rec.user_id === me.id);
      // A client's: what their client has of it (Sean, Dec 2026): its AI summary, its transcript to read, its recording
      // to play; each one on or off for the client.
      const recording = !rec ? null : client
        ? {
          seconds: rec.seconds, clientView: true,
          canPlay: sees.recordings, sid: sees.recordings ? rec.recording_sid : null,
          summary: sees.summaries ? rec.summary ?? null : null, summaryComing: unsummed.includes(rec),
          lines: sees.transcripts && rec.transcript_status === "done" ? rec.transcript ?? [] : [],
        }
        : {
          sid: rec.recording_sid, seconds: rec.seconds, canPlay,
          // Every one that can be played has its transcript, or a way to ask for it ("none": never sent).
          transcript: canPlay ? { status: rec.transcript_status ?? "none", lines: rec.transcript ?? [], error: rec.transcript_error, summary: rec.summary ?? null } : null,
        };
      return {
        key: c.key, kind: "call", dir: c.dir, at: c.at, seconds: c.seconds, answered: c.answered, ended: c.ended,
        userId: c.userId,
        by: c.userId ? nameOf(c.userId) : null,
        them: lead.contact_name || null,
        from: c.dir === "out" ? ourNumber : c.number,
        to: c.dir === "out" ? c.number : ourNumber,
        recording,
      };
    }),
    ...(texts ?? []).map((t) => ({
      key: `t${t.id}`, kind: "text", dir: t.direction, at: t.created_at, body: t.body, media: t.media, status: t.status, error: t.error,
      by: t.user_id ? nameOf(t.user_id) : null, from: t.from_number, to: t.to_number,
    })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));

  if (unsummed.length) {
    after(async () => {
      for (const rec of unsummed) {
        const call = calls.find((c) => c.recordedOn === rec.call_sid);
        const { summary, model, error } = await summarizeCall(rec.transcript, { ours: call?.userId ? nameOf(call.userId) : null, theirs: lead.contact_name || null });
        if (error) { console.error("[conversation] summary", error); continue; }
        await admin.from("phone_recordings").update({ summary, summary_at: new Date().toISOString(), summary_model: model }).eq("recording_sid", rec.recording_sid).is("summary", null);
      }
    });
  }

  return { items, numbers, ourNumber };
}

/** Each of a call's parts a client's people are shown, by default before the columns' migration has run (the summary only). */
const CLIENT_SEES_BEFORE = { summaries: true, transcripts: false, recordings: false };

/**
 * What a client's people see of the calls on its leads (Sean, Dec 2026: each one on or off for the client, as part of
 * what they pay for): { summaries, transcripts, recordings }.
 */
export async function clientCallFeatures(admin, companyId) {
  if (!companyId) return { summaries: false, transcripts: false, recordings: false };
  const { data, error } = await admin.from("companies").select("call_summaries, call_transcripts, call_recordings").eq("id", companyId).maybeSingle();
  if (error) return CLIENT_SEES_BEFORE;
  return { summaries: Boolean(data?.call_summaries), transcripts: Boolean(data?.call_transcripts), recordings: Boolean(data?.call_recordings) };
}

/**
 * Whether a client's person may see a lead's history: it has an appointment they're shown (one through QA and not
 * invalid, on a project of theirs: the database decides).
 */
export async function clientSeesAppointment(supabase, leadId) {
  const { data } = await supabase.from("appointments").select("id").eq("lead_id", leadId).limit(1);
  return Boolean(data?.length);
}

