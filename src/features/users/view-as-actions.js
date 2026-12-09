"use server";

/** Signing in as someone else, for an administrator, and back (lib/server/view-as.js). */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentAppUser, fail, logActivity } from "@/lib/server/action-helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/format";
import { IDLE_COOKIE } from "@/lib/idle";
import { VIEW_AS_COOKIE, VIEW_AS_FLAG, cookieOptions, readViewAsValue, viewAsValue } from "@/lib/server/view-as";

/**
 * An administrator takes up `userId`'s account in this browser: an account manager's, an agent's or a client's
 * (never another administrator's), active, with a sign-in. Not one with two-factor on: their code is theirs alone.
 * Logged, by the administrator, before; and again on the way back.
 */
export async function signInAs(userId) {
  const id = /^[1-9]\d{0,17}$/.test(String(userId ?? "")) ? Number(userId) : null;
  if (!id) return fail("Missing user.");
  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (me?.role !== "admin" || me.status !== "active") return fail("Only an administrator can sign in as someone else.");
  if (readViewAsValue((await cookies()).get(VIEW_AS_COOKIE)?.value)) return fail("Go back to your own account first.");

  const admin = createAdminClient();
  if (!admin) return fail("The server's SUPABASE_SERVICE_ROLE_KEY is not set.");
  const { data: who } = await admin.from("users").select("id, first_name, last_name, email, role, status, auth_id, deleted_at").eq("id", id).maybeSingle();
  if (!who || who.deleted_at) return fail("That account no longer exists.");
  if (who.role === "admin") return fail("Administrators can't sign in as another administrator.");
  if (who.status !== "active") return fail(`${fullName(who)} isn't active${who.status === "invited" ? " yet: they haven't set a password" : ""}.`);
  if (!who.auth_id || !who.email) return fail(`${fullName(who)} has no sign-in.`);
  const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: who.auth_id });
  if ((factors?.factors ?? []).some((f) => f.status === "verified")) {
    return fail(`${fullName(who)} uses two-factor sign-in, so their account can only be opened with their own code.`);
  }

  const { data: { session } } = await supabase.auth.getSession();
  const { data: { user: authMe } } = await supabase.auth.getUser();
  if (!session?.refresh_token || !authMe) return fail("Your session couldn't be read. Sign in again and try once more.");
  const back = viewAsValue({ back: session.refresh_token, admin: { id: me.id, name: fullName(me) || me.email }, as: { id: who.id, authId: who.auth_id, name: fullName(who) || who.email } });
  if (!back) return fail("The server has no secret to sign the way back with.");

  // A one-time sign-in for them, made and used here: nothing is emailed.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: who.email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) return fail(linkError ?? "Their sign-in couldn't be made.");

  await logActivity(supabase, "user.sign_in_as", { entity: "user", entityId: who.id, detail: fullName(who) || who.email });
  const { data: taken, error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (error || taken?.user?.id !== who.auth_id) {
    // Still the administrator's session: nothing changed.
    return fail(error ?? "Their sign-in couldn't be used.");
  }

  const jar = await cookies();
  jar.set(VIEW_AS_COOKIE, back, { ...cookieOptions(), httpOnly: true });
  jar.set(VIEW_AS_FLAG, "1", cookieOptions());
  jar.delete(IDLE_COOKIE);
  revalidatePath("/", "layout");
  redirect("/");
}
