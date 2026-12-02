import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getBusinessTimeZone } from "@/lib/server/business-day";
import { one, readAll } from "@/lib/server/query-helpers";

/**
 * Everything Contracts & Profit reads (Sean, Dec 2026), for `from`–`to`: the projects with their Program Funding and
 * billing rates, their payments, what was delivered and what it cost in pay (profit_figures(); `old`: the work brought
 * in from the old system too), the clients' Signature Select charges, and the staff's names. Administrators only: the
 * database refuses anyone else the pay and the funding. Every client's funding, whoever its Sales Rep (profit_money();
 * Sean, Dec 2026), here alone: elsewhere a Sales Rep sees their own clients' (Nov 2026). `hidden` marks the projects
 * whose funding can't be read, before the database has it (migration 20270320).
 */
export async function getProfitData({ from, to, old = false, me }) {
  const supabase = await createClient();
  const [projects, money, figures, charges, users, tz] = await Promise.all([
    readAll((a, b) => supabase.from("projects")
      .select("id, name, start_date, created_at, bill_lead_rate, bill_appointment_rate, status:project_statuses(name), type:project_types(code), company:companies!inner(id, name, sales_rep_id)")
      .order("name").order("id").range(a, b)),
    supabase.rpc("profit_money"),
    supabase.rpc("profit_figures", { p_from: from, p_to: to, p_old: old }),
    readAll((a, b) => supabase.rpc("select_charges", { p_from: from, p_to: to, p_company: null }).order("charged_on").order("term_id").range(a, b)),
    readAll((a, b) => supabase.from("users").select("id, first_name, last_name, role").order("id").range(a, b)),
    getBusinessTimeZone(),
  ]);
  // Before the database has profit_figures() (migration 20270318): as it was, the old system's work in it.
  if (figures.error?.code === "PGRST202") {
    const [pay, delivered] = await Promise.all([
      supabase.rpc("profit_pay", { p_from: from, p_to: to }), supabase.rpc("profit_delivered", { p_from: from, p_to: to }),
    ]);
    figures.data = { pay: pay.data ?? [], delivered: delivered.data ?? [] };
    figures.error = pay.error ?? delivered.error;
  }
  if (figures.error) throw figures.error;
  if (money.error && money.error.code !== "PGRST202") throw money.error;
  const { funding, payments } = money.data ?? await ownMoney(supabase);
  // The business's day of a moment.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayOf = (at) => (at ? day.format(new Date(at)) : null);
  const fundingOf = new Map(funding.map((f) => [f.project_id, f]));
  // Without profit_money(), sees_project_funding()'s rule: a Sales Rep (anyone with clients) sees their own clients'; an administrator who is
  // none, everyone's; a client without a Sales Rep, every administrator.
  const hidden = (rep) => !money.data && Boolean(rep) && rep !== me.id && Boolean(me.salesRep);
  return {
    projects: projects.map((x) => {
      const company = one(x.company);
      return {
        id: x.id, name: x.name, start: x.start_date, loaded: dayOf(x.created_at), status: one(x.status)?.name ?? null, type: one(x.type)?.code ?? null,
        clientId: company?.id ?? null, client: company?.name ?? "—", repId: company?.sales_rep_id ?? null, hidden: hidden(company?.sales_rep_id),
        leadRate: Number(x.bill_lead_rate ?? 0), apptRate: Number(x.bill_appointment_rate ?? 0), funding: fundingOf.get(x.id) ?? null,
      };
    }),
    payments: payments.map((x) => ({
      projectId: x.project_id, kind: x.kind, amount: Number(x.amount), fees: Number(x.fees ?? 0), due: x.due_date, paidDay: dayOf(x.paid_at), removed: Boolean(x.removed_at),
    })),
    pay: (figures.data?.pay ?? []).map((x) => ({
      projectId: x.project_id, userId: x.user_id, production: Number(x.production), other: Number(x.other), minutes: Number(x.minutes), calls: Number(x.calls),
    })),
    delivered: (figures.data?.delivered ?? []).map((x) => ({ projectId: x.project_id, userId: x.user_id, leads: Number(x.leads), appts: Number(x.appts) })),
    charges: charges.map((c) => ({ clientId: c.company_id, amount: Number(c.amount) })),
    users: Object.fromEntries(users.map((u) => [u.id, { name: [u.first_name, u.last_name].filter(Boolean).join(" ") || "—", role: u.role }])),
  };
}

/** The funding and payments the signed-in administrator sees as themselves: a Sales Rep's, their own clients'. */
async function ownMoney(supabase) {
  const [funding, payments] = await Promise.all([
    readAll((a, b) => supabase.from("project_funding").select("project_id, plan, leads, appts, appts_included, setup_fee, list_fee, payments, first_leads").order("project_id").range(a, b)),
    readAll((a, b) => supabase.from("project_payments").select("id, project_id, kind, amount, fees, due_date, paid_at, removed_at").order("id").range(a, b)),
  ]);
  return { funding, payments };
}
