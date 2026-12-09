"use server";

/**
 * Who an appointment is with, set by the client (Sean, Dec 2026: "the client can add the name of the producer in
 * their lighthouse and it will populate that field on our end… that way the appt manager would be able to see it when
 * they confirm the appt"). Until they do, it is the project's contact (the agent set up as the client). Managers no
 * longer type it. For the client's people and administrators; the database shows a client only their own
 * appointments, and the change is written past its staff-only rule once that has said so.
 */

import { revalidatePath } from "next/cache";
import { currentAppUser, fail, idFrom, logActivity, ok, s } from "@/lib/server/action-helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { cleanProducers, producerName } from "@/lib/project-info";

const one = (v) => (Array.isArray(v) ? v[0] : v) ?? null;

/** The appointment, if this person may say who it's with: { supabase, me, appt } or { error }. */
async function theirs(id) {
  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (!me || !["client", "admin"].includes(me.role)) return { error: "Only the client or an administrator sets who an appointment is with." };
  const { data: appt } = await supabase.from("appointments")
    .select("id, lead_id, rep_name, project_id, project:projects!appointments_project_id_fkey(contact_name)").eq("id", id).maybeSingle();
  if (!appt) return { error: "That appointment isn't one of yours." };
  return { supabase, me, appt };
}

/**
 * The names to choose from: the project's contact (who it's with until changed) and the producers in its Project
 * Info, each once. { current, contact, names }.
 */
export async function producerChoices(appointmentId) {
  const id = Number(appointmentId);
  if (!Number.isInteger(id) || id < 1) return fail("Missing appointment.");
  const { appt, error } = await theirs(id);
  if (error) return fail(error);
  const admin = createAdminClient();
  const { data: profile } = admin && appt.project_id
    ? await admin.from("project_profiles").select("producers").eq("project_id", appt.project_id).maybeSingle()
    : { data: null };
  const contact = one(appt.project)?.contact_name?.trim() || null;
  const names = [...new Set([contact, ...cleanProducers(profile?.producers).map(producerName)].filter(Boolean))];
  return ok({ current: appt.rep_name?.trim() || null, contact, names });
}

/** Who it's with: a name, or blank for the project's contact. */
export async function setAppointmentProducer(prevState, formData) {
  const id = idFrom(formData, "appointment_id");
  if (!id) return fail("Missing appointment.");
  const name = (s(formData, "rep_name") ?? "").replace(/\s+/g, " ").slice(0, 80) || null;
  const { supabase, me, appt, error } = await theirs(id);
  if (error) return fail(error);
  const admin = createAdminClient();
  if (!admin) return fail("The server's key is not set.");
  // The project's contact is who it's with anyway: kept blank, so it follows them if the contact changes.
  const contact = one(appt.project)?.contact_name?.trim() || null;
  const saved = name && name !== contact ? name : null;
  const { error: saveErr } = await admin.from("appointments").update({ rep_name: saved }).eq("id", id);
  if (saveErr) return fail(saveErr);
  await logActivity(supabase, "appointment.producer", { entity: "appointment", entityId: id, detail: saved ?? contact ?? "the project's contact", userId: me.id });
  revalidatePath("/appointments");
  revalidatePath("/");
  if (appt.lead_id) revalidatePath(`/leads/${appt.lead_id}`);
  return ok({ id, name: saved ?? contact });
}
