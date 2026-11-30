import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/session";
import { canCall, twilioConfig } from "@/lib/server/twilio";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseRange } from "@/lib/http-range";

export const dynamic = "force-dynamic";

/**
 * A recording kept in the Twilio account (a voicemail or a recorded call,
 * linked from its notification), played here for an administrator, or for the
 * person who recorded the call (phone_recordings): Twilio asks for the
 * account's own login to fetch one, which never leaves the server. A voicemail plays for the people of the
 * box it was left in (phone_voicemail_access).
 */
export async function GET(request, { params }) {
  const me = await getCurrentUser();
  if (!canCall(me)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const { sid } = await params;
  if (!/^RE[0-9a-f]{32}$/i.test(sid)) return NextResponse.json({ error: "No such recording" }, { status: 404 });
  if (me.role !== "admin") {
    const admin = createAdminClient();
    const [{ data }, { data: left }] = admin
      ? await Promise.all([
        admin.from("phone_recordings").select("user_id").eq("recording_sid", sid).maybeSingle(),
        // A voicemail left in their box (Nov 2026): theirs to play.
        admin.from("phone_voicemail_access").select("user_id").eq("recording_sid", sid).eq("user_id", me.id).maybeSingle(),
      ])
      : [{ data: null }, { data: null }];
    if (data?.user_id !== me.id && !left) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  const config = twilioConfig();
  if (!config) return NextResponse.json({ error: "Twilio is not set up on the server" }, { status: 503 });

  // Jumping to a point in it (Sean, Nov 2026: pressed further along, it went back to the start): a player asks for
  // the part from there on (a Range request), and gets just that (206), with the whole length and Accept-Ranges, so
  // it can go anywhere. Asked of Twilio as it is; if Twilio sends the whole file instead, the part is cut from it here.
  const range = request.headers.get("range");
  // TWILIO_API_URL only for the tests' stand-in, as twilioApi().
  const api = (process.env.TWILIO_API_URL?.trim() || "https://api.twilio.com").replace(/\/+$/, "");
  const res = await fetch(`${api}/2010-04-01/Accounts/${config.accountSid}/Recordings/${sid}.mp3`, {
    headers: { authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64")}`, ...(range ? { range } : {}) },
    cache: "no-store",
  });
  if (!res.ok) return NextResponse.json({ error: res.status === 404 ? "No such recording" : "Twilio could not send it" }, { status: res.status === 404 ? 404 : 502 });
  const base = {
    "content-type": "audio/mpeg",
    "content-disposition": `inline; filename="${sid}.mp3"`,
    "cache-control": "private, no-store",
    "accept-ranges": "bytes",
  };
  // Twilio sent the part asked for: passed on as it is.
  if (res.status === 206) {
    const headers = { ...base };
    for (const h of ["content-range", "content-length"]) if (res.headers.get(h)) headers[h] = res.headers.get(h);
    return new NextResponse(res.body, { status: 206, headers });
  }
  // The whole file: its length said, and the part asked for cut from it.
  const whole = Buffer.from(await res.arrayBuffer());
  const part = parseRange(range, whole.length);
  if (part === "unsatisfiable") {
    return new NextResponse(null, { status: 416, headers: { ...base, "content-range": `bytes */${whole.length}` } });
  }
  if (part) {
    const [start, end] = part;
    return new NextResponse(whole.subarray(start, end + 1), {
      status: 206,
      headers: { ...base, "content-range": `bytes ${start}-${end}/${whole.length}`, "content-length": String(end - start + 1) },
    });
  }
  return new NextResponse(whole, { headers: { ...base, "content-length": String(whole.length) } });
}
