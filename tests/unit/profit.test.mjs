import assert from "node:assert/strict";
import { addUp, projectProfit } from "../../src/lib/profit.js";

const from = "2026-11-01";
const to = "2026-11-30";

// Strong Tower, paid in advance (Sean, Dec 2026): 15 appointments at $80 and a $399 setup fee: $1,599.
const advance = {
  id: 1, name: "Strong Tower Appts", start: "2026-11-03", leadRate: 0, apptRate: 80,
  funding: { plan: "advance", leads: 0, appts: 15, appts_included: true, setup_fee: 399, list_fee: 0, payments: 1, first_leads: null },
};
const paid = [{ kind: "installment", amount: 1599, fees: 399, due: "2026-11-03", paidDay: "2026-11-05", removed: false }];
const a = projectProfit({ project: advance, payments: paid, delivered: { leads: 0, appts: 6 }, pay: { production: 180, other: 120, minutes: 600, calls: 300 }, from, to });
assert.deepEqual(a.contract, { leads: 0, appts: 1200, fees: 399, total: 1599 }, "the program: appointments and fees apart");
assert.equal(a.received, 1599, "paid in the range");
assert.equal(a.owed, 0, "nothing owed once paid in full");
assert.equal(a.deliveredValue, 480, "6 appointments at $80");
assert.equal(a.setup, 399, "the setup fee, due in the range");
assert.equal(a.pay, 300, "production and hourly");
assert.equal(a.profitDelivered, 480 + 399 - 300, "delivered and fees, less pay");
assert.equal(a.profitReceived, 1599 - 300, "received, less pay");
assert.equal(a.margin, 65.9, "(879 - 300) / 879");

// Not yet paid: the whole program owed; a month later, the fee not counted again.
const unpaid = projectProfit({ project: advance, payments: [{ ...paid[0], paidDay: null }], from, to });
assert.equal(unpaid.owed, 1599);
assert.equal(unpaid.received, 0);
const dec = projectProfit({ project: advance, payments: paid, from: "2026-12-01", to: "2026-12-31" });
assert.equal(dec.setup, 0, "the fee counts once, in the range it fell due");
assert.equal(dec.received, 0);

// Billed monthly: no contract; owed is what was billed and is unpaid; removed payments left out.
const monthly = {
  id: 2, name: "Direct Ins Appts", start: "2026-10-01", leadRate: 25, apptRate: 100,
  funding: { plan: "monthly", leads: 0, appts: 0, appts_included: false, setup_fee: 0, list_fee: 0, payments: 1, first_leads: null },
};
const bills = [
  { kind: "monthly", amount: 500, fees: 0, due: "2026-11-15", paidDay: "2026-11-16", removed: false },
  { kind: "monthly", amount: 700, fees: 0, due: "2026-11-30", paidDay: null, removed: false },
  { kind: "monthly", amount: 999, fees: 0, due: "2026-11-30", paidDay: null, removed: true },
  { kind: "monthly", amount: 300, fees: 0, due: "2026-12-15", paidDay: null, removed: false },
];
const m = projectProfit({ project: monthly, payments: bills, delivered: { leads: 4, appts: 3 }, pay: { production: 90, other: 0 }, from, to });
assert.equal(m.contract, null, "a monthly plan has no fixed program");
assert.equal(m.owed, 700, "billed by the 30th and unpaid; the removed one and December's left out");
assert.equal(m.deliveredValue, 4 * 25 + 3 * 100);
assert.equal(m.profitDelivered, 400 - 90);

// No funding plan at all: delivered at its rates, nothing owed or fixed.
const bare = projectProfit({ project: { id: 3, name: "Bare", leadRate: 10, apptRate: 0, funding: null }, delivered: { leads: 2, appts: 0 }, from, to });
assert.equal(bare.plan, null);
assert.equal(bare.deliveredValue, 20);
assert.equal(bare.margin, 100);

// Added up, with a client's Signature Select and hourly on no project.
const t = addUp([a, m], { subscription: 99, unassigned: 50 });
assert.equal(t.contract, 1599);
assert.equal(t.received, 1599 + 500);
assert.equal(t.subscription, 99);
assert.equal(t.pay, 300 + 90 + 50, "the hourly on no project counted in the pay");
assert.equal(t.earned, 480 + 400 + 399 + 99);
assert.equal(t.profitDelivered, t.earned - t.pay);
assert.equal(t.profitReceived, 1599 + 500 + 99 - t.pay);

// Its payment removed (the program stopped; Dark Insurance, Dec 2026): nothing owed, as the project's page has it.
const stopped = projectProfit({ project: advance, payments: [{ ...paid[0], paidDay: null, removed: true }], from, to });
assert.equal(stopped.owed, 0);
assert.equal(stopped.contract.total, 1599);

// A fee due long before the project was put in Lighthouse is the old system's, unless asked for.
const carried = { ...advance, start: "2026-05-08", loaded: "2026-11-20" };
const may = [{ ...paid[0], due: "2026-05-01", paidDay: null }];
assert.equal(projectProfit({ project: carried, payments: may, from: "2026-01-01", to }).setup, 0);
assert.equal(projectProfit({ project: carried, payments: may, from: "2026-01-01", to, old: true }).setup, 399);

// Another Sales Rep's: no profit given, and out of the totals whole.
const theirs = projectProfit({ project: { ...advance, id: 9, funding: null, hidden: true }, delivered: { leads: 0, appts: 2 }, pay: { production: 60, other: 0 }, from, to });
assert.equal(theirs.profitDelivered, null);
assert.deepEqual(addUp([a, theirs]), addUp([a]));

// The Signature Select collected in the first payment (Sean, Dec 2026): counted as the subscription, from its charges, not
// as the program's money too; the contract its program alone. Still owed: all of a payment's amount.
const withSelect = { ...advance, funding: { ...advance.funding, select_fee: 399 } };
const sel = projectProfit({ project: withSelect, payments: [{ ...paid[0], amount: 1998, select: 399 }], from, to });
assert.equal(sel.received, 1599, "received: the program's part");
assert.equal(sel.contract.total, 1599, "the contract: the program alone");
assert.equal(projectProfit({ project: withSelect, payments: [{ ...paid[0], amount: 1998, select: 399, paidDay: null }], from, to }).owed, 1998, "owed: the whole payment");

console.log("profit: ok");
