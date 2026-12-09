/** Ending a sign-in-as: from the banner (backToMyAccount) and from Sign out (app/auth/sign-out). */

import "server-only";
import { cookies } from "next/headers";
import { logActivity } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";
import { IDLE_COOKIE } from "@/lib/idle";
import { VIEW_AS_COOKIE, clearViewAs, readViewAsValue } from "@/lib/server/view-as";

/**
 * End this browser's session of the other person's (theirs elsewhere go on), and take the administrator's up again.
 * Returns where to go: their Users page, or the sign-in page when their own session couldn't be taken up (signed out
 * elsewhere meanwhile, or over).
 */
export async function endViewAs() {
  const jar = await cookies();
  const v = readViewAsValue(jar.get(VIEW_AS_COOKIE)?.value);
  const supabase = await createClient();
  // Only this browser's: never the other person's sessions anywhere else.
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  jar.delete(IDLE_COOKIE);
  await clearViewAs();
  if (!v) return "/login";
  const { data, error } = await supabase.auth.refreshSession({ refresh_token: v.back });
  if (error || !data?.session) return "/login?next=/users";
  await logActivity(supabase, "user.sign_in_as_end", { entity: "user", entityId: v.as.id, detail: v.as.name }).catch(() => {});
  return "/users";
}
