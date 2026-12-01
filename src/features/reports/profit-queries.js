import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getBusinessTimeZone } from "@/lib/server/business-day";
import { one } from "@/lib/server/query-helpers";

/**
 * Everything Contracts & Profit reads (Sean, Dec 2026), for `from`–`to`, one client's or all: the projects with their
 * Program Funding and billing rates, their payments, what was delivered and what it cost in pay (profit_pay(),
 * profit_delivered()), the clients' Signature Select charges, and the staff's names. Administrators only: the
 * database refuses anyone else the pay and the funding.
 */
export async function getProfitData({ from, to, companyId = null }) {
  const supabase = await createClient();
  let projects = supabase.from("projects")
    .select("id, name, start_date, bill_lead_rate, bill_appointment_rate, status:project_statuses(name), type:project_types(code), company:companies!inner(id, name)")
    .order("name");
  if (companyId) projects = projects.eq("company_id", companyId);
  const [p, funding, payments, pay, delivered, charges, users, tz] = await Promise.all([
    projects,
    supabase.from("project_funding").select("project_id, plan, leads, appts, appts_included, setup_fee, list_fee, payments, first_leads"),
    supabase.from("project_payments").select("project_id, amount, fees, due_date, paid_at, removed_at"),
    supabase.rpc("profit_pay", { p_from: from, p_to: to }),
    supabase.rpc("profit_delivered", { p_from: from, p_to: to }),
    supabase.rpc("select_charges", { p_from: from, p_to: to, p_company: companyId }),
    supabase.from("users").select("id, first_name, last_name, role"),
    getBusinessTimeZone(),
  ]);
  for (const r of [p, funding, payments, pay, delivered, charges, users]) if (r.error) throw r.error;
  // The business's day a payment was marked paid on.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const paidDay = (at) => (at ? day.format(new Date(at)) : null);
  const fundingOf = new Map((funding.data ?? []).map((f) => [f.project_id, f]));
  return {
    projects: (p.data ?? []).map((x) => ({
      id: x.id, name: x.name, start: x.start_date, status: one(x.status)?.name ?? null, type: one(x.type)?.code ?? null,
      clientId: one(x.company)?.id ?? null, client: one(x.company)?.name ?? "—",
      leadRate: Number(x.bill_lead_rate ?? 0), apptRate: Number(x.bill_appointment_rate ?? 0), funding: fundingOf.get(x.id) ?? null,
    })),
    payments: (payments.data ?? []).map((x) => ({
      projectId: x.project_id, amount: Number(x.amount), fees: Number(x.fees ?? 0), due: x.due_date, paidDay: paidDay(x.paid_at), removed: Boolean(x.removed_at),
    })),
    pay: (pay.data ?? []).map((x) => ({
      projectId: x.project_id, userId: x.user_id, production: Number(x.production), other: Number(x.other), minutes: Number(x.minutes), calls: Number(x.calls),
    })),
    delivered: (delivered.data ?? []).map((x) => ({ projectId: x.project_id, userId: x.user_id, leads: Number(x.leads), appts: Number(x.appts) })),
    charges: (charges.data ?? []).map((c) => ({ clientId: c.company_id, amount: Number(c.amount) })),
    users: Object.fromEntries((users.data ?? []).map((u) => [u.id, { name: [u.first_name, u.last_name].filter(Boolean).join(" ") || "—", role: u.role }])),
  };
}
