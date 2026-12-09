/**
 * The phone lines, as the voice webhook reads them (Sean, Nov 2026; lib/phone-lines.js has the rules): the line a
 * call came in on, the manager an extension rings, who last called a number back, a box's greeting and its people,
 * and the caller ID a call goes out with. `db`: the admin client (Twilio's requests have no one signed in).
 */

import "server-only";
import { areaCode } from "@/lib/project-info";
import { DEFAULT_ATTENDANT_GREETING, defaultPersonalGreeting, e164, extensionDigits, pickCallerId } from "@/lib/phone-lines";
import { CALLS_ROLES } from "@/lib/server/twilio";
import { resolveInfoProject } from "@/features/project-info/server";

export const GREETINGS_BUCKET = "voicemail-greetings";

/** The account's lines. */
export async function phoneLines(db) {
  if (!db) return [];
  // Every column (serves, 20270308, once it's in): a database without it yet still lists its lines.
  const { data, error } = await db.from("phone_lines").select("*").order("number");
  if (error) console.error("[phone-lines]", error.message);
  return data ?? [];
}

/** The line a call came in on (its To), or null for a number not listed. */
export async function lineOf(db, to) {
  const number = e164(to);
  if (!db || !number) return null;
  const { data } = await db.from("phone_lines").select("id, number, kind, label, ring_user_ids").eq("number", number).maybeSingle();
  return data ?? null;
}

/** The managers' line's greeting and the general voicemail's people (app_settings 'phone'). */
export async function lineSettings(db) {
  const { data } = db ? await db.from("app_settings").select("value").eq("key", "phone").maybeSingle() : { data: null };
  const v = data?.value ?? {};
  return {
    attendantGreeting: String(v.attendant_greeting ?? "").trim() || DEFAULT_ATTENDANT_GREETING,
    generalVoicemail: (Array.isArray(v.general_voicemail_users) ? v.general_voicemail_users : []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  };
}

/**
 * The staff member an extension rings (active, one who calls), or null: none has it, or two do. The administrator or
 * manager who has it first (only one may: Dec 2026, an agent's or client's extension may be the same as theirs), else
 * the one agent who has it.
 */
export async function staffByExtension(db, digits) {
  const ext = extensionDigits(digits);
  if (!db || !ext) return null;
  const { data } = await db.from("users").select("id, role").eq("phone_ext", ext).eq("status", "active").is("deleted_at", null).in("role", CALLS_ROLES).limit(20);
  const lead = (data ?? []).filter((u) => u.role === "admin" || u.role === "manager");
  const pick = lead.length ? lead : (data ?? []);
  return pick.length === 1 ? pick[0].id : null;
}

/** Who last called a number from Lighthouse (a call back to a local caller ID rings them), or null. */
export async function lastCaller(db, from) {
  const number = e164(from);
  if (!db || !number) return null;
  const { data } = await db.from("phone_calls").select("user_id").eq("direction", "out").eq("number", number)
    .not("user_id", "is", null).order("started_at", { ascending: false }).limit(1).maybeSingle();
  return data?.user_id ?? null;
}

/**
 * A box's greeting, as TwiML: a manager's own recording (played through a link good for ten minutes), else their
 * words or the usual ones in the AI voice; any other box, `fallback`.
 */
export async function greetingFor(db, box, { say, play, fallback }) {
  if (box?.kind !== "user" || !db) return say(fallback);
  const { data: u } = await db.from("users").select("first_name, voicemail_greeting, voicemail_audio_path, voicemail_use_recording").eq("id", box.id).maybeSingle();
  if (!u) return say(fallback);
  if (u.voicemail_use_recording && u.voicemail_audio_path) {
    const { data: signed } = await db.storage.from(GREETINGS_BUCKET).createSignedUrl(u.voicemail_audio_path, 600);
    if (signed?.signedUrl) return play(signed.signedUrl);
  }
  return say(String(u.voicemail_greeting ?? "").trim() || defaultPersonalGreeting(u.first_name));
}

/** The people a box's voicemail goes to: the manager; a line's ring list; the general voicemail's; none (admins). */
export async function boxPeople(db, box) {
  if (!box) return [];
  if (box.kind === "user") return [box.id];
  if (box.kind === "general") return (await lineSettings(db)).generalVoicemail;
  const { data } = db ? await db.from("phone_lines").select("ring_user_ids").eq("id", box.id).maybeSingle() : { data: null };
  return data?.ring_user_ids ?? [];
}

/**
 * The caller ID a call from the browser goes out with (pickCallerId): the one asked for, else the local line in the
 * area code of the office its lead's Project Info shows, else `fallback`. The same project Project Info reads
 * (resolveInfoProject: a DB dev project's appointment project, unless it keeps its own; Sean, Dec 2026: a WI call went
 * out from the company number while Project Info said 262, the DB dev project's own phone being another); that one's
 * phone, else the other's.
 */
export async function callerIdFor(db, { requested, leadId, fallback }) {
  const lines = await phoneLines(db);
  let code = null;
  if (db && leadId && lines.some((l) => l.kind === "local")) {
    const { data: lead } = await db.from("leads").select("project_id").eq("id", leadId).maybeSingle();
    const shown = lead?.project_id ? await resolveInfoProject(db, lead.project_id).catch(() => null) : null;
    const ids = [...new Set([shown?.id, lead?.project_id, shown?.tied?.id].filter(Boolean))];
    const { data: phones } = ids.length ? await db.from("projects").select("id, phone").in("id", ids) : { data: [] };
    const phoneOf = new Map((phones ?? []).map((p) => [p.id, p.phone]));
    code = ids.map((id) => areaCode(phoneOf.get(id))).find(Boolean) ?? null;
  }
  return { ...pickCallerId({ lines, requested, areaCode: code, fallback }), areaCode: code };
}
