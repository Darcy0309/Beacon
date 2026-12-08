"use server";

/** Projects. */

import { revalidatePath } from "next/cache";
import { delivers } from "@/lib/delivers";
import { check, deleteRow, fail, idFrom, logActivity, n, ok, onlySubmitted, s, timedOut } from "@/lib/server/action-helpers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { carryInfoOnTie } from "@/features/project-info/server";
import { cross, formValues, schemas } from "@/lib/validate";
import { fundingSchedule, readFunding } from "@/lib/funding";

export async function saveProject(prevState, formData) {
  const { failed } = check(formData, schemas.project, cross.project);
  if (failed) return failed;

  const supabase = await createClient();
  const id = idFrom(formData);
  const payload = {
    name: s(formData, "name"),
    company_id: n(formData, "company_id"),
    project_type_id: n(formData, "project_type_id"),
    status_id: n(formData, "status_id"),
    // Which appointment project a DBDev project's leads are promoted to.
    appt_project_id: n(formData, "appt_project_id"),
    description: s(formData, "description"),
    client_name: s(formData, "client_name"),
    start_date: s(formData, "start_date"),
    end_date: s(formData, "end_date"),
    // Its goals for those dates (the old project questionnaire's lead and appointment goals).
    lead_goal: n(formData, "lead_goal"),
    appt_goal: n(formData, "appt_goal"),
    lead_goal_month: n(formData, "lead_goal_month"),
    appt_goal_month: n(formData, "appt_goal_month"),
    projected_conversion: n(formData, "projected_conversion"),
    bill_lead_rate: n(formData, "bill_lead_rate"),
    bill_appointment_rate: n(formData, "bill_appointment_rate"),
    amount_paid: n(formData, "amount_paid"),
    email: s(formData, "email"),
    // A checkbox sends nothing when unticked; the hidden "off" before it always does.
    delivery_link_only: formData.getAll("delivery_link_only").includes("on"),
    // Leads and appointments, or only one of them (Sean, Dec 2026).
    delivers: delivers(s(formData, "delivers")),
    appt_texts: formData.getAll("appt_texts").includes("on"),
    // Its office: the agent (producer), phone, address and time zone.
    contact_name: s(formData, "contact_name"),
    contact_title: s(formData, "contact_title"),
    phone: s(formData, "phone"),
    address: s(formData, "address"),
    city: s(formData, "city"),
    state: s(formData, "state")?.toUpperCase() ?? null,
    zip: s(formData, "zip"),
    timezone_id: n(formData, "timezone_id"),
  };
  const { data: saved, error } = id
    ? await supabase.from("projects").update(onlySubmitted(formData, payload)).eq("id", id).select("id").maybeSingle()
    : await supabase.from("projects").insert(payload).select("id").maybeSingle();
  if (error) return fail(error, null, formValues(formData, Object.keys(schemas.project)));
  // Row Level Security answers an update it refuses with no row, not an error (Oct 2026: said, not "Project updated").
  if (id && !saved) return fail("Nothing was saved: that project may have been deleted, or isn't yours to change.", null, formValues(formData, Object.keys(schemas.project)));
  // Tied to an appointment project, whichever was made first: Project Info filled in here goes to the shared sheet
  // when that one has none yet (Sean, Oct 2026).
  const admin = payload.appt_project_id && saved?.id ? createAdminClient() : null;
  if (admin) await carryInfoOnTie(admin, saved.id, payload.appt_project_id);

  // Program Funding (client, Nov 2026), on an administrator's form: the plan, and its installments worked out here.
  if (formData.has("funding_plan") && saved?.id) {
    const funding = await saveFunding(supabase, saved.id, formData);
    if (funding) return fail(`The project was saved, but not its Program Funding: ${funding}`, null, formValues(formData, Object.keys(schemas.project)));
  }

  await logActivity(supabase, id ? "project.update" : "project.create", { entity: "project", entityId: id ?? null });
  // A project's office shows on its page, its call lists and its lead sheets.
  revalidatePath("/projects", "layout");
  revalidatePath("/work", "layout");
  return ok();
}

export async function deleteProject(formData) {
  // Its leads and their appointments go with it, and come back with it.
  const result = await deleteRow("projects", formData, ["/projects", "/clients", "/leads", "/appointments", "/calendar"], { action: "project.delete", entity: "project", name: "name" });
  if (!result.ok) return result;
  // Asked to (Sean, Nov 2026): the names it sent on to its appointment project go with it too, and come back with it.
  if (formData.get("with_sent") === "1") {
    const supabase = await createClient();
    const { data: removed, error } = await supabase.rpc("remove_sent_names", { p_project: result.data.id });
    if (timedOut(error)) return fail("The project is deleted, but taking off the names it sent on took too long. Restore it under Settings → Deleted, then delete it again with that box ticked.");
    if (error) return fail(`The project is deleted, but the names it sent on couldn't be taken off: ${error.message}`);
    await logActivity(supabase, "project.delete_sent", { entity: "project", entityId: result.data.id, detail: `${removed} name${removed === 1 ? "" : "s"} it sent on, taken off with it` });
    result.data.sent = removed;
  }
  revalidatePath("/work", "layout");
  return result;
}

/**
 * Clearing a lead project's list, the project kept (Sean, Dec 2026: "delete/extract a list from a current project…
 * all of the original project info/goals/pay structure, etc would be in place and just need to import the new list").
 * What it would take: { stillToCall, closedOut }. Administrators.
 */
export async function clearListCounts(projectId) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_list_counts", { p_project_id: Number(projectId) });
  if (error) return fail(error);
  const r = data?.[0] ?? {};
  return ok({ stillToCall: Number(r.still_to_call ?? 0), closedOut: Number(r.closed_out ?? 0) });
}

/** Clear it: the names still to call, and with `with_closed` those closed out too. Its leads and appointments stay. */
export async function clearProjectList(formData) {
  const id = idFrom(formData, "project_id");
  if (!id) return fail("Missing project.");
  const withClosed = formData.get("with_closed") === "1";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_project_list", { p_project_id: id, p_with_closed: withClosed });
  if (timedOut(error)) return fail("Clearing the list took too long, so nothing was cleared. Try again in a minute.");
  if (error) return fail(error);
  const names = Number(data?.names ?? 0);
  if (names) await logActivity(supabase, "project.clear_list", { entity: "project", entityId: id, detail: `${names} name${names === 1 ? "" : "s"} cleared${withClosed ? ", closed out too" : ""}` });
  revalidatePath(`/projects/${id}`);
  revalidatePath("/projects");
  revalidatePath("/work", "layout");
  return ok({ names });
}

/**
 * Clearing an appointment project's list (Sean, Dec 2026: "with warning that it will remove all leads from all tied
 * projects"): what it would take, { projects: [{ id, name, names }], names, appointments }. Administrators.
 */
export async function clearApptListCounts(projectId) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_appt_list_counts", { p_project_id: Number(projectId) });
  if (error) return fail(error);
  return ok({
    projects: (data?.projects ?? []).map((p) => ({ id: Number(p.id), name: p.name, names: Number(p.names ?? 0) })),
    names: Number(data?.names ?? 0),
    appointments: Number(data?.appointments ?? 0),
  });
}

/** Clear it: every name and appointment on it and on the DB dev projects tied to it. */
export async function clearApptList(formData) {
  const id = idFrom(formData, "project_id");
  if (!id) return fail("Missing project.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_appt_list", { p_project_id: id });
  if (timedOut(error)) return fail("Clearing the list took too long, so nothing was cleared. Try again in a minute.");
  if (error) return fail(error);
  const names = Number(data?.names ?? 0);
  const appointments = Number(data?.appointments ?? 0);
  if (names || appointments) {
    await logActivity(supabase, "project.clear_list", { entity: "project", entityId: id,
      detail: `${names} name${names === 1 ? "" : "s"} and ${appointments} appointment${appointments === 1 ? "" : "s"} cleared, with the projects tied to it` });
  }
  revalidatePath("/projects", "layout");
  revalidatePath("/work", "layout");
  return ok({ names, appointments });
}

/** "12 names moved" — what a re-share did, for the toast. */
/**
 * A database error said plainly. Sharing out a big project's names can run past the database's time limit (Sean,
 * Nov 2026: 9,540 names, "canceling statement due to statement timeout"); said so, rather than in its own words.
 */
function shareError(error) {
  if (error?.code === "57014" || /statement timeout/i.test(String(error?.message ?? ""))) {
    return "Sharing out this project's names took too long. Nothing was changed: try again in a minute.";
  }
  return error;
}

function sharedOut(result) {
  if (!result?.reps) return "Nobody is on this project now, so its names wait unassigned.";
  // Names handed out from those nobody held count too (Nov 2026: 9,540 shared between two said "Already even"):
  // what each rep gained, from the holdings before and after, or the names taken back, whichever is more.
  const before = result.before ?? {};
  const given = Object.entries(result.after ?? {}).reduce((n, [uid, held]) => n + Math.max(0, Number(held) - Number(before[uid] ?? 0)), 0);
  const moved = Math.max(Number(result.moved ?? 0), given);
  const each = Math.floor(Number(result.names ?? 0) / result.reps);
  return `${moved ? `${moved.toLocaleString("en-US")} name${moved === 1 ? "" : "s"} moved` : "Already even"} · about ${each.toLocaleString("en-US")} each across ${result.reps} rep${result.reps === 1 ? "" : "s"}`;
}

/**
 * Put a rep on a project (on=1) or take them off (on=0). The project's names
 * still to call are then shared out evenly again, in the same transaction.
 */
export async function setProjectRep(formData) {
  const projectId = idFrom(formData, "project_id");
  const userId = idFrom(formData, "user_id");
  const on = formData.get("on") === "1";
  if (!projectId || !userId) return fail("Choose who to add");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_project_rep", { p_project_id: projectId, p_user_id: userId, p_on: on });
  if (error) return fail(shareError(error));

  await logActivity(supabase, on ? "project.rep_add" : "project.rep_remove", {
    entity: "project", entityId: projectId, detail: `user ${userId} · ${data?.moved ?? 0} names moved`,
  });
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  return ok({ message: sharedOut(data) });
}

/**
 * Several reps on and off a project at once (Sean, Nov 2026: "pick multiple people and just do it one time versus one
 * by one"): `add` and `remove`, each a user id (repeated). The names still to call are shared out once
 * (set_project_reps()). A database without that function yet (its migration, 20270310, not run): one at a time.
 */
export async function setProjectReps(formData) {
  const projectId = idFrom(formData, "project_id");
  const ids = (key) => [...new Set(formData.getAll(key).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const add = ids("add");
  const remove = ids("remove").filter((id) => !add.includes(id));
  if (!projectId) return fail("That project no longer exists");
  if (!add.length && !remove.length) return fail("Nobody to add or take off");

  const supabase = await createClient();
  let { data, error } = await supabase.rpc("set_project_reps", { p_project_id: projectId, p_add: add, p_remove: remove });
  if (error && /set_project_reps|schema cache|PGRST202/i.test(`${error.code} ${error.message}`)) {
    for (const [list, on] of [[add, true], [remove, false]]) {
      for (const userId of list) {
        ({ data, error } = await supabase.rpc("set_project_rep", { p_project_id: projectId, p_user_id: userId, p_on: on }));
        if (error) break;
      }
      if (error) break;
    }
  }
  if (error) return fail(shareError(error));

  await logActivity(supabase, "project.reps", {
    entity: "project", entityId: projectId,
    detail: `${add.length ? `added users ${add.join(", ")}` : ""}${add.length && remove.length ? "; " : ""}${remove.length ? `took off users ${remove.join(", ")}` : ""} · ${data?.moved ?? 0} names moved`,
  });
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  return ok({ message: sharedOut(data) });
}

/** Share a project's names still to call evenly across its reps again. */
export async function redistributeProject(formData) {
  const projectId = idFrom(formData, "project_id");
  if (!projectId) return fail("That project no longer exists");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("distribute_project_names", { p_project_id: projectId });
  if (error) return fail(shareError(error));

  await logActivity(supabase, "project.redistribute", { entity: "project", entityId: projectId, detail: `${data?.moved ?? 0} names moved` });
  revalidatePath(`/projects/${projectId}`);
  return ok({ message: sharedOut(data) });
}

/**
 * An administrator sets one project's pay rates (USD per lead, appointment,
 * confirmation) and, on a DB dev or appointment project, its Special Pay: the leads (or appointments) a
 * rep makes there in a pay period to earn it, and how much more each.
 */
export async function saveProjectRates(prevState, formData) {
  const { failed } = check(formData, schemas.projectRates, cross.projectRates);
  if (failed) return failed;
  const projectId = idFrom(formData, "project_id");
  if (!projectId) return fail("That project no longer exists");

  const supabase = await createClient();
  // "$12.50" and "1,000" are fine; a blank rate is $0.
  const rate = (key) => Number(String(formData.get(key) ?? "").replace(/[$,\s]/g, "")) || 0;
  const values = () => formValues(formData, Object.keys(schemas.projectRates));
  const { data, error } = await supabase.rpc("set_project_rates", {
    p_project_id: projectId,
    p_lead: rate("lead_rate"),
    p_appointment: rate("appointment_rate"),
    p_confirmation: rate("confirmation_rate"),
  });
  if (error) {
    // A rate outside its range in Settings: say so beside that rate.
    const field = [[/^Lead pay/, "lead_rate"], [/^Appointment pay/, "appointment_rate"], [/^(Confirmation|Special) pay/, "confirmation_rate"]]
      .find(([re]) => re.test(error.message))?.[1];
    // With what was chosen, so the form resets to it rather than to the old rates.
    return fail(error, field ? { [field]: error.message } : null, values());
  }
  // Special Pay: only a DB dev or an appointment project's form has it.
  let special = null;
  if (formData.has("special_goal")) {
    const goal = Number(String(formData.get("special_goal") ?? "").trim()) || null;
    const res = await supabase.rpc("set_project_special_pay", { p_project_id: projectId, p_goal: goal, p_rate: goal ? rate("special_rate") : 0 });
    if (res.error) {
      const field = /goal/i.test(res.error.message) ? "special_goal" : "special_rate";
      return fail(res.error, { [field]: res.error.message }, values());
    }
    special = res.data;
  }

  await logActivity(supabase, "project.rates", {
    entity: "project", entityId: projectId,
    detail: [`lead ${data.lead_rate} · appointment ${data.appointment_rate} · confirmation ${data.confirmation_rate}`,
      special ? (special.special_goal ? `Special Pay ${special.special_rate} each at ${special.special_goal} a pay period` : "no Special Pay") : null].filter(Boolean).join(" · "),
  });
  revalidatePath("/reports/production");
  revalidatePath(`/projects/${projectId}`);
  return ok({ ...data, ...(special ?? {}) });
}

/** A project's Program Funding from its form; an error's text, or null when saved. */
async function saveFunding(supabase, projectId, formData) {
  const get = (k) => formData.get(`funding_${k}`) ?? "";
  const f = readFunding({
    plan: get("plan"), leads: get("leads"), appts: get("appts"), apptsIncluded: formData.getAll("funding_appts_included").includes("on"),
    setupFee: get("setup_fee"), listFee: get("list_fee"), selectFee: get("select_fee"), split: get("split"), payments: get("payments"), firstLeads: get("first_leads"),
    firstDue: get("first_due"), dueDay: get("due_day"), billing: get("billing"),
  });
  const { data: rates } = await supabase.from("projects").select("bill_lead_rate, bill_appointment_rate").eq("id", projectId).maybeSingle();
  const schedule = fundingSchedule(f, { lead: rates?.bill_lead_rate, appt: rates?.bill_appointment_rate });
  const { error } = await supabase.rpc("save_project_funding", {
    p_project: projectId,
    p_funding: {
      plan: f.plan, leads: f.leads, appts: f.appts, appts_included: f.apptsIncluded, setup_fee: f.setupFee, list_fee: f.listFee,
      select_fee: f.selectFee, split: f.split,
      payments: f.payments, first_leads: f.firstLeads, first_due: f.firstDue, due_day: get("due_day") ? f.dueDay : null,
      billing: f.billing,
    },
    p_payments: schedule.payments,
  });
  return error ? error.message : null;
}

/**
 * "Use a project's details" on the project form (Sean, Nov 2026: a lead project's details are most often
 * its appointment project's, typed twice): what another project's form would hold, for this one to
 * start from. Everything but its name and type; its Program Funding too, for whoever may see it. As the
 * signed-in person reads it (Row Level Security decides whose).
 */
export async function projectTemplate(formData) {
  const id = idFrom(formData, "project_id");
  if (!id) return fail("Choose a project.");
  const supabase = await createClient();
  const { data: p, error } = await supabase.from("projects")
    .select(`id, name, company_id, status_id, amount_paid, start_date, end_date, lead_goal, appt_goal, lead_goal_month, appt_goal_month,
      projected_conversion, bill_lead_rate, bill_appointment_rate, description, email, delivery_link_only, delivers, appt_texts,
      contact_name, contact_title, phone, address, city, state, zip, timezone_id, type:project_types(code)`)
    .eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) return fail(error);
  if (!p) return fail("That project isn't there any more.");
  const { data: sees } = await supabase.rpc("sees_project_funding", { p_project: id });
  const { data: plan } = sees === true ? await supabase.from("project_funding").select("*").eq("project_id", id).maybeSingle() : { data: null };
  const { type, ...fields } = p;
  return ok({ ...fields, type: (Array.isArray(type) ? type[0] : type)?.code ?? null, funding: plan ?? null });
}
