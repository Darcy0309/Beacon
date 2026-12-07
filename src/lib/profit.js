/**
 * Contracts & Profit (Sean, Dec 2026): what each project is worth, what came in, what is still owed, what was delivered
 * and at what value, what delivering it cost in pay, and the profit, over a range of days. Pure: the page gives it
 * what it read.
 *
 *   contract    a paid-in-advance or installment plan's whole program (Program Funding): its leads, its appointments
 *               (where the plan takes them), its fees. A monthly plan has none fixed: it is billed for what we produce.
 *   received    payments marked paid in the range, less the Signature Select they collected (counted as the subscription,
 *               from its charges, not twice)
 *   owed        as of the range's last day: what was billed by then and is not paid, and a fixed plan's payments still
 *               to come; a payment removed (a stopped program) is owed by nobody, as the project's page has it
 *   delivered   the leads and appointments delivered in the range (not invalid), at the project's billing rates
 *   fees        setup and list fees, counted when the payment carrying them falls due (else the project's start), in
 *               the range, and unless old work is asked for not those due over a month before the project was put in
 *               Lighthouse (`loaded`): the old system's; the client's Signature Select subscription charged in the range, on the client
 *   pay         production (pay earned on the project) and hourly & bonus (the rest of a manager's pay, shared by the
 *               calls they made on each project: profit_pay())
 *   profit      on delivered: delivered + fees + subscription - pay; on received: received + subscription - pay
 */

import { fundingSchedule, readFunding } from "./funding.js";

const cents = (n) => Math.round((Number(n) || 0) * 100);
const dollars = (c) => Math.round(c) / 100;
const inRange = (day, from, to) => Boolean(day) && day >= from && day <= to;

/** A project's plan, as fundingSchedule() reads it, from its project_funding row. */
export function planOf(f) {
  if (!f) return null;
  return readFunding({
    plan: f.plan, leads: f.leads, appts: f.appts, apptsIncluded: f.appts_included, setupFee: f.setup_fee, listFee: f.list_fee,
    selectFee: f.select_fee, split: f.split, payments: f.payments, firstLeads: f.first_leads,
  });
}

/**
 * One project's figures.
 *   project    { id, name, start, loaded (the day it was put in), leadRate, apptRate, funding (project_funding row or
 *              null), hidden (its funding is another Sales Rep's to see: no money in, and so no profit, is given) }
 *   payments   its project_payments: { kind, amount, fees, select, due, paidDay (the business day it was marked paid), removed }
 *   old        the old system's work and fees counted too
 *   delivered  { leads, appts } in the range
 *   pay        { production, other, minutes, calls } in the range
 */
export function projectProfit({ project, payments = [], delivered = { leads: 0, appts: 0 }, pay = {}, from, to, old = false }) {
  const plan = planOf(project.funding);
  const fixed = plan && plan.plan !== "monthly";
  const schedule = plan ? fundingSchedule(plan, { lead: project.leadRate, appt: project.apptRate }) : null;
  const live = payments.filter((p) => !p.removed);

  const contract = fixed ? { leads: schedule.leadAmount, appts: schedule.apptAmount, fees: schedule.fees, total: schedule.total } : null;
  const received = dollars(live.filter((p) => inRange(p.paidDay, from, to)).reduce((n, p) => n + cents(p.amount) - cents(p.select), 0));
  const billedBy = live.filter((p) => p.kind === "installment" || (p.due && p.due <= to)).reduce((n, p) => n + cents(p.amount), 0);
  const paidBy = live.filter((p) => p.paidDay && p.paidDay <= to).reduce((n, p) => n + cents(p.amount), 0);
  const owed = dollars(Math.max(0, billedBy - paidBy));

  // The fees: on the payment that carries them, when it falls due; without one, on the project's start.
  const feeDay = live.filter((p) => cents(p.fees) > 0).map((p) => p.due).filter(Boolean).sort()[0] ?? project.start ?? null;
  const monthBefore = project.loaded ? new Date(Date.parse(`${project.loaded}T00:00:00Z`) - 31 * 86400000).toISOString().slice(0, 10) : null;
  const feesIn = plan && inRange(feeDay, from, to) && (old || !monthBefore || feeDay >= monthBefore);
  const setup = feesIn ? plan.setupFee : 0;
  const list = feesIn ? plan.listFee : 0;

  const leads = Number(delivered.leads) || 0;
  const appts = Number(delivered.appts) || 0;
  const deliveredValue = dollars(leads * cents(project.leadRate) + appts * cents(project.apptRate));
  const production = dollars(cents(pay.production));
  const other = dollars(cents(pay.other));
  const payTotal = dollars(cents(production) + cents(other));
  const earned = dollars(cents(deliveredValue) + cents(setup) + cents(list));
  return {
    id: project.id, name: project.name, start: project.start ?? null, plan: plan?.plan ?? null, hidden: Boolean(project.hidden),
    contract, received, owed, leads, appts, deliveredValue, setup, list,
    production, other, pay: payTotal, minutes: Number(pay.minutes) || 0, calls: Number(pay.calls) || 0,
    profitDelivered: project.hidden ? null : dollars(cents(earned) - cents(payTotal)),
    profitReceived: project.hidden ? null : dollars(cents(received) - cents(payTotal)),
    margin: !project.hidden && earned > 0 ? Math.round(((earned - payTotal) / earned) * 1000) / 10 : null,
  };
}

/**
 * Figures added up (a client's projects, or all): money in cents, so they add to the cent. Those whose funding is hidden are left out
 * whole, pay and work too: half of their figures would make the profit wrong.
 */
export function addUp(all, extra = {}) {
  const rows = all.filter((r) => !r.hidden);
  const sum = (k) => dollars(rows.reduce((n, r) => n + cents(r[k]), 0));
  const subscription = dollars(cents(extra.subscription));
  const unassigned = dollars(cents(extra.unassigned));
  const pay = dollars(cents(sum("pay")) + cents(unassigned));
  const earned = dollars(cents(sum("deliveredValue")) + cents(sum("setup")) + cents(sum("list")) + cents(subscription));
  const received = sum("received");
  return {
    contract: dollars(rows.reduce((n, r) => n + cents(r.contract?.total), 0)),
    received, owed: sum("owed"), deliveredValue: sum("deliveredValue"), setup: sum("setup"), list: sum("list"), subscription,
    leads: rows.reduce((n, r) => n + r.leads, 0), appts: rows.reduce((n, r) => n + r.appts, 0),
    production: sum("production"), other: dollars(cents(sum("other")) + cents(unassigned)), unassigned, pay,
    earned,
    profitDelivered: dollars(cents(earned) - cents(pay)),
    profitReceived: dollars(cents(received) + cents(subscription) - cents(pay)),
    margin: earned > 0 ? Math.round(((earned - pay) / earned) * 1000) / 10 : null,
  };
}
