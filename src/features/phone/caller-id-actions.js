"use server";

/**
 * The number the phone's next call goes out from, as the voice webhook will pick it (callerIdFor): shown under
 * "Call from" so a manager can see it before they dial (Sean, Dec 2026: a Nebraska lead on an Arizona project, and
 * a Wisconsin lead that went out from the company number because no 262 line was listed).
 */

import { currentAppUser } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canCall, twilioConfig } from "@/lib/server/twilio";
import { callerIdFor } from "@/lib/server/phone-lines";

/** → { number, how: "chosen" | "project" | "default", areaCode } or null (no Twilio, or not one who calls). */
export async function previewCallerId({ leadId = null, requested = null } = {}) {
  const config = twilioConfig();
  if (!config) return null;
  const me = await currentAppUser(await createClient());
  if (!canCall(me)) return null;
  const lead = Number.isInteger(Number(leadId)) && Number(leadId) > 0 ? Number(leadId) : null;
  const { number, how, areaCode } = await callerIdFor(createAdminClient(), { requested: requested || null, leadId: lead, fallback: config.callerId });
  return { number, how, areaCode };
}
