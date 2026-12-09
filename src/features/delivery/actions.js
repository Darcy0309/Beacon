"use server";

/** Sending a lead's sheet to its client again ("reprocess", as the old system called it). */

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { currentAppUser, fail, idFrom, logActivity, ok, requestOrigin } from "@/lib/server/action-helpers";
import { deliverLead } from "@/features/delivery/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Email a lead's sheet to its project's delivery addresses again, for its
 * latest call that made it a lead or an appointment: when the first send
 * failed, or the client asks for it again. For whoever may work the name.
 */
export async function resendDelivery(formData) {
  const leadId = idFrom(formData, "lead_id");
  if (!leadId) return fail("Missing lead.");
  const supabase = await createClient();
  const [{ data: allowed, error }, me] = await Promise.all([
    supabase.rpc("can_work_lead", { p_lead_id: leadId }),
    currentAppUser(supabase),
  ]);
  if (error) return fail(error);
  if (!allowed) return fail("This name is not on your call list, so you can't send it.");

  const result = await deliverLead({ leadId, sentBy: me?.id ?? null, resent: true, origin: await requestOrigin() });
  if (result.error) return fail(result.error);
  if (!result.addresses) return fail("Its project has no delivery email. Add one on the project, or tick a producer for leads in its Project Info.");
  await logActivity(supabase, "lead.deliver", { entity: "lead", entityId: leadId, detail: `${result.sent} sent, ${result.failed} not` });
  revalidatePath(`/leads/${leadId}`);
  return ok(result);
}

/**
 * Policy files our side has just added to a lead (Sean, Dec 2026: "when a policy file is attached to a record on our
 * end, it sends a new appt email to the agent without waiting for QA with (POLICY FILES) in the subject line"): the
 * sheet goes to its project's delivery addresses again, "(POLICY FILES)" in the subject and the new ones marked at the
 * bottom. Only for a lead the client already has (an appointment standing, or a lead sheet sent them); never held in
 * QA, and no texts to producers. The client's people hear of it in Lighthouse too (tg_documents_notify). Once for
 * all the files of one upload: `fileIds`, as recordLeadFile() gave them.
 */
export async function announceLeadFiles({ leadId, fileIds }) {
  const id = Number(leadId);
  const ids = [...new Set((Array.isArray(fileIds) ? fileIds : []).map(Number).filter((v) => Number.isInteger(v) && v > 0))].slice(0, 50);
  if (!Number.isInteger(id) || id < 1 || !ids.length) return fail("Missing lead.");
  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  // A client's own people adding files are not sent their own files back.
  if (!me || me.role === "client") return ok({ sent: false });
  // As whoever asks: the lead must be one they can see.
  const { data: lead } = await supabase.from("leads").select("id").eq("id", id).maybeSingle();
  if (!lead) return fail("That lead no longer exists.");
  const admin = createAdminClient();
  if (!admin) return fail("The server's SUPABASE_SERVICE_ROLE_KEY is not set.");
  const [{ data: files }, { data: appt }, { data: delivered }] = await Promise.all([
    admin.from("documents").select("id").eq("lead_id", id).in("id", ids).is("deleted_at", null),
    admin.from("appointments").select("id").eq("lead_id", id).is("invalid_at", null).is("deleted_at", null).limit(1).maybeSingle(),
    admin.from("lead_deliveries").select("id").eq("lead_id", id).eq("status", "sent").limit(1).maybeSingle(),
  ]);
  if (!files?.length) return fail("Those files are not with this lead.");
  // Not the client's yet: it goes with its files when it does.
  if (!appt && !delivered) return ok({ sent: false });
  const origin = await requestOrigin();
  after(async () => {
    const result = await deliverLead({ leadId: id, sentBy: me.id, origin, policyFiles: files.map((f) => Number(f.id)) });
    if (result.error) console.error("[policy files] lead", id, result.error);
  });
  await logActivity(supabase, "lead.policy_files", { entity: "lead", entityId: id, detail: `${files.length} file${files.length === 1 ? "" : "s"} sent to the client` });
  return ok({ sent: true });
}
