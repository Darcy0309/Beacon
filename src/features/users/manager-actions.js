"use server";

/**
 * The Account Managers page's lists (Sean, Nov 2026: "can a list open up for that data by clicking on the #s?"):
 * what one manager's figure counts over the days shown, a row each. Administrators only, as the page is.
 */

import { getWorkDays } from "@/features/pay/queries";
import { currentAppUser, fail, ok } from "@/lib/server/action-helpers";
import { isIsoDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

const KINDS = new Set(["developed", "appts", "called", "invalidAppts", "invalidLeads", "held", "hours"]);

/**
 * `kind`: a figure of the page's (hours: the days they worked); `from`/`to`: the days shown.
 * → ok({ rows }): leads [{ leadId, company, projectId, project, day, note }], or days [{ day, minutes }].
 */
export async function managerList({ userId, kind, from, to }) {
  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (me?.role !== "admin") return fail("Only an administrator can see the team's figures.");
  const user = Number(userId);
  if (!Number.isInteger(user) || user < 1 || !KINDS.has(kind) || !isIsoDate(from) || !isIsoDate(to)) return fail("That list isn't available.");
  if (kind === "hours") {
    const days = await getWorkDays({ from, to, userId: user });
    return ok({ rows: days.filter((d) => d.worked > 0).reverse().map((d) => ({ day: d.day, minutes: d.worked })) });
  }
  const { data, error } = await supabase.rpc("manager_list", { p_user: user, p_kind: kind, p_from: from, p_to: to });
  if (error) return fail(error);
  return ok({ rows: (data ?? []).map((r) => ({ leadId: r.lead_id, company: r.company, projectId: r.project_id, project: r.project, day: r.day, note: r.note })) });
}
