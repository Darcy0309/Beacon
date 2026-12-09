/**
 * An administrator signed in as someone else (Sean, Dec 2026, from Mike: "is there a way for Admins to login to a
 * manager or client user account… so we can access their account if needed to check on if they're handling their
 * notifications or other tasks - without having to reset their passwords"). Their own session is put aside in a cookie
 * (its refresh token, signed so it can't be altered or made up), the other person's taken up in this browser alone;
 * Back to my account (or Sign out) ends that one session and takes the administrator's up again. The other person's
 * password and their own sessions elsewhere are never touched.
 *
 * While viewing as someone the app keeps from doing on their behalf what only their own use should: no time worked
 * counted, no sign-out for idleness, no phone (it would ring for them here), no desktop alerts sent to this browser,
 * notifications left unread.
 */

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/** httpOnly: the administrator's way back, signed. */
export const VIEW_AS_COOKIE = "lh_as";
/** Readable by the page (no secret in it): "1" while viewing as someone, for what the browser does on its own. */
export const VIEW_AS_FLAG = "lh_as_view";
/** As long as it lasts: a working day. */
export const VIEW_AS_HOURS = 12;

function key() {
  const secret = process.env.VIEW_AS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  return createHmac("sha256", "lighthouse-view-as").update(secret).digest();
}
const sign = (k, body) => createHmac("sha256", k).update(body).digest("base64url");

/**
 * The cookie's value: `back` the administrator's refresh token, `admin` { id, name }, `as` { id, authId, name }.
 * Null when the server has no secret to sign it with.
 */
export function viewAsValue({ back, admin, as }) {
  const k = key();
  if (!k) return null;
  const body = Buffer.from(JSON.stringify({ back, admin, as, until: Date.now() + VIEW_AS_HOURS * 3600_000 })).toString("base64url");
  return `${body}.${sign(k, body)}`;
}

/** What the cookie says, or null when it is missing, altered, made up or over. */
export function readViewAsValue(value) {
  const k = key();
  const [body, mac] = String(value ?? "").split(".");
  if (!k || !body || !mac) return null;
  const want = Buffer.from(sign(k, body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!v?.back || !v?.admin?.id || !v?.as?.authId || !(v.until > Date.now())) return null;
    return v;
  } catch {
    return null;
  }
}

export const cookieOptions = (maxAge = VIEW_AS_HOURS * 3600) => ({
  path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge,
});

/**
 * Viewing as someone now: the cookie's say, and only while the session is that person's (`authId`, the session's
 * own). Null otherwise, a cookie left from before included.
 */
export async function readViewAs(authId) {
  if (!authId) return null;
  const v = readViewAsValue((await cookies()).get(VIEW_AS_COOKIE)?.value);
  return v && v.as.authId === authId ? v : null;
}

/** Put the cookies away (in a Server Action or a Route Handler). */
export async function clearViewAs() {
  const jar = await cookies();
  jar.delete(VIEW_AS_COOKIE);
  jar.delete(VIEW_AS_FLAG);
}

/** Whether this request comes from an administrator viewing as someone (a valid cookie is enough: only a sign-in-as sets it). */
export async function viewingAsNow() {
  return Boolean(readViewAsValue((await cookies()).get(VIEW_AS_COOKIE)?.value));
}
