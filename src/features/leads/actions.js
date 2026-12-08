"use server";

/** Creating, editing and working leads. */

import { customFromForm } from "@/lib/campaign-types";
import { revalidatePath } from "next/cache";
import { check, currentAppUser, fail, idFrom, logActivity, n, ok, onlySubmitted, removeRecord, s } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";
import { getLead } from "@/features/leads/queries";
import { normalizeEin, normalizeState } from "@/lib/csv";
import { CLIENT_NOTE_MAX, schemas } from "@/lib/validate";
import { POLICY_LINES } from "@/lib/coverage";
import { AUTO_TYPES } from "@/lib/business";
import { sicCode } from "@/lib/sic";
import { formatPhone } from "@/lib/format";
import { nameKey, phoneKey, reasonLabel, referralWord, removalMatcher } from "@/lib/dedupe";

const AUTO_TYPE_KEYS = new Set(AUTO_TYPES.map(([k]) => k));

// The vehicle kinds ticked: the form sends an empty auto_types alongside, so none ticked clears them.
const autoTypes = (formData) => {
  const picked = formData.getAll("auto_types").map(String).filter((v) => AUTO_TYPE_KEYS.has(v));
  return picked.length ? [...new Set(picked)] : null;
};

// A phone number kept one way, 602-555-0100 (x203), however it was typed (Sean, Oct 2026); validation has turned away what is not one.
const phoneOf = (formData, key) => { const v = s(formData, key); return v ? formatPhone(v) ?? v : v; };

function leadPayload(formData) {
  return {
    company_name: s(formData, "company_name"),
    contact_name: s(formData, "contact_name"),
    contact_title: s(formData, "contact_title"),
    phone: phoneOf(formData, "phone"),
    // On Prospect Info since Oct 2026, but never saved until now.
    fax: phoneOf(formData, "fax"),
    contact_mobile: phoneOf(formData, "contact_mobile"),
    // The contact's own line (Oct 2026); the business's number is `phone`.
    contact_phone: phoneOf(formData, "contact_phone"),
    email: s(formData, "email"),
    decision_maker: s(formData, "decision_maker"),
    dm_title: s(formData, "dm_title"),
    dm_phone: phoneOf(formData, "dm_phone"),
    dm_mobile: phoneOf(formData, "dm_mobile"),
    dm_email: s(formData, "dm_email"),
    contact2_name: s(formData, "contact2_name"),
    contact2_title: s(formData, "contact2_title"),
    contact2_phone: phoneOf(formData, "contact2_phone"),
    contact2_mobile: phoneOf(formData, "contact2_mobile"),
    contact2_email: s(formData, "contact2_email"),
    producer_name: s(formData, "producer_name"),
    website: s(formData, "website"),
    address: s(formData, "address"),
    city: s(formData, "city"),
    // "az" or "Arizona" is stored as "AZ", as the importer stores it, so one state is one value.
    state: normalizeState(s(formData, "state")) ?? s(formData, "state"),
    zip: s(formData, "zip"),
    county: s(formData, "county"),
    // Its leading zero back: "111" is 0111 (Sean, Oct 2026).
    sic_code: sicCode(s(formData, "sic_code")),
    description: s(formData, "description"),
    list_source: s(formData, "list_source"),
    location: s(formData, "location"),
    employees: s(formData, "employees"),
    covered_employees: s(formData, "covered_employees"),
    autos: s(formData, "autos"),
    sales_volume: s(formData, "sales_volume"),
    // Written one way, "12-3456789", however it was typed.
    ein: normalizeEin(s(formData, "ein")),
    years_in_business: s(formData, "years_in_business"),
    estimated_annual_premium: s(formData, "estimated_annual_premium"),
    // The Business tab's details.
    professionals: s(formData, "professionals"),
    location_ownership: s(formData, "location_ownership"),
    building_age: n(formData, "building_age"),
    building_stories: n(formData, "building_stories"),
    building_acres: n(formData, "building_acres"),
    employees_full_time: n(formData, "employees_full_time"),
    employees_part_time: n(formData, "employees_part_time"),
    subcontractors_pct: n(formData, "subcontractors_pct"),
    auto_types: autoTypes(formData),
    drivers: n(formData, "drivers"),
    travel_radius: s(formData, "travel_radius"),
    // ".85" or "1.50": kept as a number, shown to two places.
    xmod: n(formData, "xmod"),
    annual_payroll: s(formData, "annual_payroll"),
    // "DOT# 1234567" or "1,234,567": the digits.
    dot_number: s(formData, "dot_number")?.replace(/\D/g, "") || null,
    cargo: s(formData, "cargo"),
    // Yes or no; blank for not known.
    claims_3yrs: { yes: true, no: false }[s(formData, "claims_3yrs")] ?? null,
    client_note: s(formData, "client_note"),
    status_id: n(formData, "status_id"),
    project_id: n(formData, "project_id"),
    agency_id: n(formData, "agency_id"),
    assigned_user_id: n(formData, "assigned_user_id"),
  };
}

/**
 * The lead's internal notes, kept apart from it (lead_notes, which only
 * staff may read): saved when the form sent them.
 */
async function saveInternalNotes(supabase, leadId, formData) {
  if (!formData.has("internal_notes")) return null;
  const { error } = await supabase.from("lead_notes").upsert({ lead_id: leadId, notes: s(formData, "internal_notes") }, { onConflict: "lead_id" });
  return error;
}

/**
 * A lead's whole record, for the edit form opened from a row of a list (the list itself
 * carries only what it shows). Read as the person asking: Row Level Security decides.
 * With its internal notes, so saving the form keeps them.
 */
export async function loadLeadForEdit(formData) {
  const id = idFrom(formData);
  if (!id) return fail("Missing lead id.");
  const lead = await getLead(id);
  return lead ? ok(lead.raw) : fail("That lead no longer exists.");
}

export async function createLead(prevState, formData) {
  const { failed } = check(formData, schemas.lead);
  if (failed) return failed;

  const supabase = await createClient();
  const payload = leadPayload(formData);
  // A lead saved without a status is New, so it is counted and filtered as New too.
  if (!payload.status_id) {
    const { data: fresh } = await supabase.from("lead_statuses").select("id").eq("code", "new").maybeSingle();
    payload.status_id = fresh?.id ?? null;
  }

  const { data, error } = await supabase
    .from("leads")
    .insert({ ...payload, lead_date: new Date().toISOString() })
    .select("id")
    .single();
  if (error) return fail(error);
  const notesError = await saveInternalNotes(supabase, data.id, formData);
  if (notesError) return fail(notesError);

  await logActivity(supabase, "lead.create", { entity: "lead", entityId: data?.id, detail: payload.company_name });
  revalidatePath("/leads");
  revalidatePath("/");
  return ok(data);
}

/**
 * A referral (Sean, Dec 2026: "a prospect will give them a referral for another business and they can add the
 * record, they get paid for the new lead, and we bill the client for it"): a manager or administrator adds one name
 * to a project, from its call list or from Workspace › Add a Referral (any project). It goes on their own list
 * there, as an imported name would, and is paid and
 * billed as any other when they save Lead (or an Appointment) on it. Not when it is already on the client's
 * lists (the project, its appointment project and that one's other lead projects), nor on its removal list.
 */
export async function addReferral(prevState, formData) {
  const projectId = idFrom(formData, "project_id");
  if (!projectId) return fail("Missing project.");
  const { failed } = check(formData, schemas.lead);
  if (failed) return failed;

  const supabase = await createClient();
  const me = await currentAppUser(supabase);
  if (!me || !["admin", "manager"].includes(me.role)) return fail("Only administrators and managers can add a referral.");
  // Any project, not only one they work (Sean, Dec 2026: "as an Admin, I wouldn't have a project to be in… what if a
  // manager has a referral to add, but they aren't assigned to that project"): Workspace › Add a Referral.
  const { data: project } = await supabase.from("projects")
    .select("id, name, company_id, appt_project_id, company:companies(name), type:project_types(code)").eq("id", projectId).is("deleted_at", null).maybeSingle();
  if (!project) return fail("That project no longer exists.");
  const one = (v) => (Array.isArray(v) ? v[0] : v);
  const lead = leadPayload(formData);
  const values = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string"));

  // Already there? Only the names like it are read: its phone's digits, or its name's most telling word.
  const digits = phoneKey(lead.phone);
  const word = referralWord(lead.company_name);
  const likeAny = (cols) => cols.filter(([, v]) => v).map(([c, v]) => `${c}.like.*${v}*`).join(",");
  if (nameKey(lead.company_name) && (digits || word)) {
    const parent = one(project.type)?.code === "APPT" ? project.id : project.appt_project_id;
    const { data: family } = parent
      ? await supabase.from("projects").select("id, name").or(`id.eq.${parent},appt_project_id.eq.${parent}`).is("deleted_at", null)
      : { data: [] };
    const names = new Map([[project.id, project.name], ...(family ?? []).map((p) => [p.id, p.name])]);
    const [{ data: leads, error: e1 }, { data: removals, error: e2 }, { data: results }] = await Promise.all([
      supabase.from("leads").select("id, company_name, phone, ein, address, city, zip, project_id, result_id")
        .in("project_id", [...names.keys()]).or(likeAny([["search_text", digits], ["search_text", word]])).limit(1000),
      project.company_id
        ? supabase.from("client_removals").select("source, reason, company_name, phone, ein, address, city, zip")
          .eq("company_id", project.company_id).or(likeAny([["phone", digits?.slice(-4)], ["company_name", word]])).limit(1000)
        : { data: [] },
      supabase.from("call_results").select("id, name"),
    ]);
    if (e1 || e2) return fail(e1 ?? e2);
    const resultName = new Map((results ?? []).map((r) => [r.id, r.name]));
    const removed = removalMatcher(removals)(lead);
    if (removed) {
      return fail(`${one(project.company)?.name ?? "The client"} took ${removed.company_name ?? "this business"} off their list (${reasonLabel(removed.reason)}), so it can't be added.`, null, values);
    }
    const there = removalMatcher((leads ?? [])
      .filter((r) => !/^(Lead-)?Moved$/.test(resultName.get(r.result_id) ?? ""))
      .map((r) => ({ ...r, source: "lead" })))(lead);
    if (there) {
      const result = resultName.get(there.result_id);
      return {
        ...fail(`${there.company_name ?? "It"} is already on ${names.get(there.project_id) ?? "the client's list"}${result ? ` (${result})` : ""}.`, null, values),
        data: { leadId: there.id },
      };
    }
  }

  const { data: fresh } = await supabase.from("lead_statuses").select("id").eq("code", "new").maybeSingle();
  const { data, error } = await supabase.from("leads").insert({
    ...lead,
    project_id: projectId,
    assigned_user_id: me.id,
    status_id: fresh?.id ?? null,
    list_source: lead.list_source ?? "Referral",
    lead_date: new Date().toISOString(),
  }).select("id").single();
  if (error) return fail(error, null, values);
  const notesError = await saveInternalNotes(supabase, data.id, formData);
  if (notesError) return fail(notesError);

  await logActivity(supabase, "lead.referral", { entity: "lead", entityId: data.id, detail: lead.company_name, userId: me.id });
  revalidatePath(`/work/${projectId}`);
  return ok({ id: data.id, projectId });
}

export async function updateLead(prevState, formData) {
  const id = idFrom(formData);
  if (!id) return fail("Missing lead id.");
  const supabase = await createClient();
  // What an import (or the old system) left on the record isn't checked again unless it's changed (Sean, Dec 2026:
  // an 8-digit SIC code stopped a manager saving an appointment): only what's typed now is held to the rules, and
  // what's left as it was stays as it was.
  const { data: stored } = await supabase.from("leads").select("*").eq("id", id).maybeSingle();
  const kept = new Set(Object.keys(schemas.lead).filter((k) => stored && k in stored && formData.has(k) && formData.getAll(k).length === 1
    && String(formData.get(k) ?? "").trim() === String(stored[k] ?? "").trim()));
  const { failed } = check(formData, Object.fromEntries(Object.entries(schemas.lead).filter(([k]) => !kept.has(k))));
  if (failed) return failed;

  // The answers to its campaign type's own fields (Nov 2026), checked before anything is saved.
  let customValues = null;
  if ([...formData.keys()].some((k) => k.startsWith("custom."))) {
    const { data: row } = await supabase.from("leads")
      .select("custom, project:projects!leads_project_id_fkey(company:companies(campaign_type:campaign_types(fields)))").eq("id", id).maybeSingle();
    const one = (v) => (Array.isArray(v) ? v[0] : v) ?? null;
    const fields = one(one(one(row?.project)?.company)?.campaign_type)?.fields?.custom ?? [];
    const read = customFromForm(fields, formData);
    if (read.error) return fail(read.error, { [read.field]: read.error }, Object.fromEntries([...formData.entries()].filter(([k]) => k.startsWith("custom."))));
    customValues = Object.fromEntries(Object.entries({ ...(row?.custom ?? {}), ...read.values }).filter(([, v]) => v !== null));
  }
  const { error } = await supabase
    .from("leads")
    // Editing the record is not working the name: only a call (record_call_result) sets date_last_worked.
    .update({ ...Object.fromEntries(Object.entries(onlySubmitted(formData, leadPayload(formData))).filter(([k]) => !kept.has(k))), ...(customValues ? { custom: customValues } : {}) })
    .eq("id", id);
  if (error) return fail(error);
  const notesError = await saveInternalNotes(supabase, id, formData);
  if (notesError) return fail(notesError);

  await logActivity(supabase, "lead.update", { entity: "lead", entityId: id });
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  return ok({ id });
}

export async function deleteLead(formData) {
  const id = idFrom(formData);
  if (!id) return fail("Missing lead id.");
  const supabase = await createClient();
  const { data: before } = await supabase.from("leads").select("company_name").eq("id", id).maybeSingle();
  // The lead stays in the database, flagged; its appointments go with it (removeRecord).
  const problem = await removeRecord(supabase, "leads", id);
  if (problem) return fail(problem);
  await logActivity(supabase, "lead.delete", { entity: "lead", entityId: id, detail: before?.company_name ?? null });
  revalidatePath("/leads");
  return ok({ id });
}

/** Quick inline status change from the leads table. */
export async function setLeadStatus(formData) {
  const id = idFrom(formData);
  const statusId = idFrom(formData, "status_id");
  if (!id || !statusId) return fail("Missing lead or status.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("leads")
    .update({ status_id: statusId, date_last_worked: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error);
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  return ok({ id });
}


/**
 * Save a name's coverage from the lead sheet's Coverage tab: its Ultimate
 * X-Date, the prospect's agency, and each policy line's X-date and carrier.
 * For whoever may work the name, as recording a result is.
 */
export async function saveCoverage(prevState, formData) {
  const { values, failed } = check(formData, schemas.coverage);
  if (failed) return failed;
  const leadId = Number(values.lead_id);

  const supabase = await createClient();
  const { data: allowed, error: notAllowed } = await supabase.rpc("can_work_lead", { p_lead_id: leadId });
  if (notAllowed) return fail(notAllowed, null, values);
  if (!allowed) return fail("This name is not on your call list, so you can't change its coverage.", null, values);

  // Only what the form sent: a campaign type that turns a line off leaves what it holds as it is (Nov 2026).
  const payload = {};
  if (formData.has("ultimate_xdate")) payload.ultimate_xdate = values.ultimate_xdate || null;
  if (formData.has("agency_name")) payload.agency_name = values.agency_name || null;
  if (formData.has("agency_years")) payload.agency_years = values.agency_years === "" || values.agency_years == null ? null : Number.parseInt(values.agency_years, 10);
  for (const line of POLICY_LINES) {
    if (formData.has(line.date)) payload[line.date] = values[line.date] || null;
    if (formData.has(line.carrier)) payload[line.carrier] = values[line.carrier] || null;
  }
  const { data: rows, error } = await supabase.from("insurance_details").update(payload).eq("lead_id", leadId).select("id");
  if (error) return fail(error, null, values);
  if (!rows?.length) {
    const { error: added } = await supabase.from("insurance_details").insert({ lead_id: leadId, ...payload });
    if (added) return fail(added, null, values);
  }

  await logActivity(supabase, "lead.coverage", { entity: "lead", entityId: leadId });
  revalidatePath(`/leads/${leadId}`);
  return ok({ id: leadId });
}

/**
 * Remind me to call this name back, at a day and time on my own clock (the
 * browser's time zone, Nov 2026; the business's without one): set_reminder() checks I may work the name and that the time is
 * still ahead; at that time a notification links me to the lead.
 */
export async function setReminder(prevState, formData) {
  const { values, failed } = check(formData, schemas.reminder);
  if (failed) return failed;
  const leadId = Number(values.lead_id);
  const supabase = await createClient();
  // On the person's own clock (the browser's zone); the business's without one.
  const { data, error } = await supabase.rpc("set_reminder", {
    p_lead_id: leadId, p_date: values.remind_date, p_time: values.remind_time, p_note: values.note || null,
    p_tz: String(formData.get("tz") ?? "").slice(0, 64) || null,
  });
  if (error) {
    const field = /time|passed/i.test(error.message) ? "remind_time" : /day/i.test(error.message) ? "remind_date" : null;
    return fail(error, field ? { [field]: error.message } : null, values);
  }
  await logActivity(supabase, "lead.reminder", { entity: "lead", entityId: leadId, detail: `${values.remind_date} ${values.remind_time}` });
  revalidatePath(`/leads/${leadId}`);
  return ok(data);
}

/** Cancel one of my reminders before it goes off. */
export async function cancelReminder(formData) {
  const id = idFrom(formData);
  if (!id) return fail("Missing reminder.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_reminder", { p_id: id });
  if (error) return fail(error);
  const leadId = idFrom(formData, "lead_id");
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return ok({ id });
}

/**
 * One of a lead's two notes, edited in place on its Notes tab: the client
 * notes (on the lead, which the client sees; staff write them) or the
 * internal notes (lead_notes: administrators and managers alone). The
 * database says who may.
 */
export async function saveLeadNote(prevState, formData) {
  const { values, failed } = check(formData, schemas.leadNote);
  if (failed) return failed;
  const leadId = Number(values.lead_id);
  const text = s(formData, "text");
  if (values.kind === "client" && (text ?? "").length > CLIENT_NOTE_MAX) return fail("Keep client notes under 10,000 characters.", { text: "Keep client notes under 10,000 characters" });
  if (values.kind === "internal" && (text ?? "").length > 5000) return fail("Keep internal notes under 5,000 characters.", { text: "Keep internal notes under 5,000 characters" });
  const supabase = await createClient();
  const { data, error } = values.kind === "client"
    ? await supabase.from("leads").update({ client_note: text }).eq("id", leadId).select("id")
    : await supabase.from("lead_notes").upsert({ lead_id: leadId, notes: text }, { onConflict: "lead_id" }).select("lead_id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this lead's notes.");

  await logActivity(supabase, "lead.notes", { entity: "lead", entityId: leadId, detail: values.kind === "client" ? "Client notes" : "Internal notes" });
  revalidatePath(`/leads/${leadId}`);
  return ok({ kind: values.kind });
}

/**
 * Hand a lead to someone on the team to call (send_lead()): it becomes
 * theirs to work unless "keep" is ticked, they are told once with the note,
 * and with a day and time a call-back reminder is set for them.
 */
export async function sendLead(prevState, formData) {
  const { values, failed } = check(formData, schemas.sendLead);
  if (failed) return failed;
  if (Boolean(values.remind_date) !== Boolean(values.remind_time)) {
    const field = values.remind_date ? "remind_time" : "remind_date";
    return fail("Choose both the day and the time to call, or neither.", { [field]: "Choose both, or neither" }, values);
  }
  const leadId = Number(values.lead_id);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_lead", {
    p_lead: leadId, p_to: Number(values.to), p_note: values.note || null,
    p_date: values.remind_date || null, p_time: values.remind_time || null, p_assign: formData.get("assign") === "on",
    p_tz: String(formData.get("tz") ?? "").slice(0, 64) || null,
  });
  if (error) {
    const field = /time|passed/i.test(error.message) ? "remind_time" : /day/i.test(error.message) ? "remind_date" : /send it to|yourself/i.test(error.message) ? "to" : null;
    return fail(error, field ? { [field]: error.message } : null, values);
  }
  await logActivity(supabase, "lead.send", { entity: "lead", entityId: leadId, detail: values.note ? String(values.note).slice(0, 200) : null });
  revalidatePath(`/leads/${leadId}`);
  return ok(data);
}

/** The most one policy file may weigh: the bucket refuses more. */
const MAX_FILE_MB = 25;

/**
 * Record a policy file the browser has just put in the lead's folder
 * (lead/<lead id>/…, in the lead-files bucket): its row in documents, so it
 * shows on the lead and goes to the client with it. Whoever can see the
 * lead may (Row Level Security decides); the database fills in its project,
 * client and who added it, and tells whoever should hear.
 */
export async function recordLeadFile({ leadId, path, name, size }) {
  const id = Number(leadId);
  if (!Number.isInteger(id) || id < 1) return fail("Missing lead.");
  if (typeof path !== "string" || !path.startsWith(`lead/${id}/`) || path.includes("..") || path.length > 400) return fail("That file was not stored with this lead.");
  const label = String(name ?? "").trim().slice(0, 200) || "File";
  if (!(Number(size) > 0) || Number(size) > MAX_FILE_MB * 1024 * 1024) return fail(`Files must be ${MAX_FILE_MB} MB or smaller.`);
  const supabase = await createClient();
  const ext = /\.([a-z0-9]{1,8})$/i.exec(label)?.[1]?.toUpperCase() ?? null;
  const { data, error } = await supabase.from("documents")
    .insert({ name: label, file_type: ext, size_bytes: Math.round(Number(size)), storage_path: path, lead_id: id })
    .select("id").single();
  if (error) return fail(error);
  await logActivity(supabase, "lead.file", { entity: "lead", entityId: id, detail: label });
  revalidatePath(`/leads/${id}`);
  return ok({ id: data.id });
}

/**
 * Call an invalid appointment's name back later (Sean, Oct 2026: "no time this
 * year, call next year"): call_back_later() puts it back on its project's list
 * on that day, as Lead-Not Shopping, notes why, and reminds its account
 * manager; the appointment stays invalid, and counted so.
 */
export async function callBackLater({ leadId, on, note }) {
  const id = /^[1-9]\d{0,17}$/.test(String(leadId ?? "")) ? Number(leadId) : null;
  if (!id) return fail("That lead no longer exists.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(on ?? ""))) return fail("Choose the day to call back.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("call_back_later", { p_lead: id, p_on: on, p_note: String(note ?? "").trim() || null });
  if (error) return fail(error.message);
  await logActivity(supabase, "lead.call_back", { entity: "lead", entityId: id, detail: `on ${on}` });
  revalidatePath(`/leads/${id}`);
  return ok(data);
}
