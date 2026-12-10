#!/usr/bin/env node
/** Unit tests for pay: the rates an administrator picks from, pay periods, hours, and production totals. */
import { hourLabel, hoursDecimal, hoursLabel, parsePeriodDays, payPeriod, periodView, rateOptions, readPayPeriod, scheduledPeriod, specialPayLabel, stepView, tileRange, viewRange, workDays } from "../../src/lib/pay.js";
import { generateTempPassword } from "../../src/lib/temp-password.js";
import { CSV_COLUMNS, GROUPINGS, groupProduction, totalOf, totalRow, withGroups } from "../../src/features/reports/production.js";

let failures = 0;
const check = (label, cond, detail = "") => {
  if (cond) console.log(`✓ ${label}`);
  else {
    console.error(`✗ ${label}${detail ? ` — ${detail}` : ""}`);
    failures++;
  }
};
const eq = (label, actual, expected) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)}`);

// --- the rates to pick from ----------------------------------------------------
eq("lead pay: $0, then $8–$12 in 50¢ steps", rateOptions({ min: 8, max: 12, step: 0.5 }), [0, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12]);
eq("special pay: $0, then $5–$20 in $1 steps", rateOptions({ min: 5, max: 20, step: 1 }).length, 17);
eq("a current rate outside the range stays listed", rateOptions({ min: 8, max: 12, step: 0.5 }, 15).at(-1), 15);
eq("…and one between the steps too", rateOptions({ min: 8, max: 12, step: 1 }, 10.25).includes(10.25), true);
eq("no rounding drift in cents", rateOptions({ min: 0.1, max: 0.3, step: 0.1 }), [0, 0.1, 0.2, 0.3]);
eq("a step that misses the top still offers the top", rateOptions({ min: 30, max: 50, step: 7 }).at(-1), 50);

// --- hours --------------------------------------------------------------------
eq("7h 30m", hoursLabel(450), "7h 30m");
eq("45m", hoursLabel(45), "45m");
eq("1h", hoursLabel(60), "1h");
eq("0m", hoursLabel(0), "0m");
eq("decimal hours for payroll", [hoursDecimal(450), hoursDecimal(90), hoursDecimal(0)], ["7.50", "1.50", "0.00"]);
eq("hours of the day", [hourLabel(0), hourLabel(8), hourLabel(12), hourLabel(13), hourLabel(23)], ["12 AM", "8 AM", "12 PM", "1 PM", "11 PM"]);

// --- pay periods ----------------------------------------------------------------
const weekly = { pay_period: "weekly", period_start: "2026-10-05" };
eq("weekly: the week containing today", payPeriod("2026-10-08", weekly), { from: "2026-10-05", to: "2026-10-11" });
eq("weekly: the week before", payPeriod("2026-10-08", weekly, -1), { from: "2026-09-28", to: "2026-10-04" });
eq("weekly: before the start date, counted back", payPeriod("2026-10-01", weekly), { from: "2026-09-28", to: "2026-10-04" });
eq("weekly: the last day of a period", payPeriod("2026-10-11", weekly), { from: "2026-10-05", to: "2026-10-11" });
const biweekly = { pay_period: "biweekly", period_start: "2026-10-05" };
eq("two-weekly: the first fortnight", payPeriod("2026-10-18", biweekly), { from: "2026-10-05", to: "2026-10-18" });
eq("two-weekly: the next", payPeriod("2026-10-20", biweekly), { from: "2026-10-19", to: "2026-11-01" });
eq("two-weekly: the one before", payPeriod("2026-10-20", biweekly, -1), { from: "2026-10-05", to: "2026-10-18" });
const semi = { pay_period: "semimonthly" };
eq("twice a month: 1st–15th", payPeriod("2026-10-08", semi), { from: "2026-10-01", to: "2026-10-15" });
eq("twice a month: 16th–end", payPeriod("2026-10-20", semi), { from: "2026-10-16", to: "2026-10-31" });
eq("twice a month: before the 1st is last month's second half", payPeriod("2026-10-08", semi, -1), { from: "2026-09-16", to: "2026-09-30" });
eq("twice a month: across a year", payPeriod("2026-01-05", semi, -1), { from: "2025-12-16", to: "2025-12-31" });
eq("twice a month: February's second half", payPeriod("2026-02-20", semi), { from: "2026-02-16", to: "2026-02-28" });
const monthly = { pay_period: "monthly" };
eq("monthly", payPeriod("2026-10-08", monthly), { from: "2026-10-01", to: "2026-10-31" });
eq("monthly: the month before", payPeriod("2026-03-31", monthly, -1), { from: "2026-02-01", to: "2026-02-28" });

eq("the report opens on this pay period", (({ period, from, to }) => ({ period, from, to }))(readPayPeriod({}, "2026-10-08", weekly)),
  { period: "current", from: "2026-10-05", to: "2026-10-11" });
eq("…or the last one", (({ period, from }) => ({ period, from }))(readPayPeriod({ period: "previous" }, "2026-10-08", weekly)),
  { period: "previous", from: "2026-09-28" });
eq("a custom range", (({ period, from, to, error }) => ({ period, from, to, error }))(readPayPeriod({ period: "custom", from: "2026-09-01", to: "2026-09-30" }, "2026-10-08", weekly)),
  { period: "custom", from: "2026-09-01", to: "2026-09-30", error: null });
const reversed = readPayPeriod({ period: "custom", from: "2026-09-30", to: "2026-09-01" }, "2026-10-08", weekly);
check("a reversed range says so and shows this pay period", reversed.error && reversed.period === "current" && reversed.from === "2026-10-05", JSON.stringify(reversed));

// --- production totals ------------------------------------------------------------
const row = (o) => ({ calls: 0, leads: 0, appointments: 0, confirmations: 0, chargebacks: 0, specials: 0, leadPay: 0, appointmentPay: 0, confirmationPay: 0, specialPay: 0, chargebackAmount: 0, amount: 0, ...o });
const rows = [
  row({ day: "2026-10-05", userId: 1, rep: "Sean", projectId: 10, project: "DBDev", clientId: 7, client: "Capital", calls: 20, leads: 2, leadPay: 20, specials: 2, specialPay: 2, amount: 22 }),
  row({ day: "2026-10-06", userId: 1, rep: "Sean", projectId: 11, project: "Appts", clientId: 7, client: "Capital", appointments: 1, confirmations: 1, appointmentPay: 30, confirmationPay: 5, amount: 35 }),
  row({ day: "2026-10-06", userId: 2, rep: "Mike", projectId: 12, project: "Other", clientId: 8, client: "Bender", calls: 5, chargebacks: 1, chargebackAmount: -30, amount: -30 }),
];
const byRep = groupProduction(rows, "rep");
eq("by account manager: Sean's two days added", byRep.map((r) => [r.rep, r.calls, r.amount]), [["Sean", 20, 57], ["Mike", 5, -30]]);
eq("by client: Capital's two projects added, confirmation pay and Special Pay apart", groupProduction(rows, "client").map((r) => [r.client, r.leadPay, r.appointmentPay, r.confirmationPay, r.specialPay, r.amount]),
  [["Capital", 20, 30, 5, 2, 57], ["Bender", 0, 0, 0, 0, -30]]);
eq("by project: one row each", groupProduction(rows, "project").length, 3);
eq("day by day: rows as they are", groupProduction(rows, "day"), rows);
const total = totalOf(rows);
eq("the total", [total.calls, total.amount, total.chargebackAmount, total.specials], [25, 27, -30, 2]);
eq("the CSV's Total row: names blank, figures summed", totalRow(CSV_COLUMNS.project, total),
  ["Total", "", 25, 2, 1, 1, 1, "20.00", "30.00", "5.00", "2.00", "-30.00", "27.00"]);
eq("the CSV's pay columns: confirmation pay and Special Pay by name", CSV_COLUMNS.client.map(([h]) => h).slice(6),
  ["Lead pay (USD)", "Appointment pay (USD)", "Confirmation pay (USD)", "Special Pay (USD)", "Chargebacks (USD)", "Total pay (USD)"]);

// --- Special Pay, as the pages say it ----------------------------------------------
eq("Special Pay: $1.00 a lead at 5 leads a pay period", specialPayLabel(5, 1), "$1.00 a lead at 5 leads a pay period");
eq("…an appointment project's on its appointments (Nov 2026)", specialPayLabel(10, 5, "APPT"), "$5.00 an appointment at 10 appointments a pay period");
eq("…none without a goal or an amount", [specialPayLabel(null, 1), specialPayLabel(5, 0)], [null, null]);
// A client's agency group: the carrier group it belongs to.
const grouped = withGroups(rows, { 7: { id: 31, name: "Farmers" } });
eq("each row carries its client's agency group, or says there is none", grouped.map((r) => [r.client, r.groupId, r.group]), [["Capital", 31, "Farmers"], ["Capital", 31, "Farmers"], ["Bender", null, "No agency group"]]);
eq("…kept to one group when asked", withGroups(rows, { 7: { id: 31, name: "Farmers" } }, 31).map((r) => r.project), ["DBDev", "Appts"]);
eq("…and to nothing for a group no client is in", withGroups(rows, { 7: { id: 31, name: "Farmers" } }, 99), []);
eq("by agency group: a group's clients added, the rest together", groupProduction(grouped, "group").map((r) => [r.group, r.calls, r.amount]), [["Farmers", 20, 57], ["No agency group", 5, -30]]);
eq("the CSV by agency group: the group, then the figures", [CSV_COLUMNS.group[0][0], CSV_COLUMNS.group.length, GROUPINGS.at(-1)], ["Agency group", 12, ["group", "Totals by agency group"]]);
eq("every layout ends with the total pay", Object.values(CSV_COLUMNS).every((cols) => cols.at(-1)[0] === "Total pay (USD)"), true);

// --- a custom schedule (the business's 2026 pay periods) ---------------------
const planned = (id, starts_on, ends_on, pay_date, closed = [], optional = []) =>
  periodView({ id, starts_on, ends_on, pay_date, closed_dates: closed, optional_dates: optional });
const schedule = [
  planned(1, "2025-12-30", "2026-01-13", "2026-01-15", ["2025-12-31", "2026-01-01", "2026-01-02"]),
  planned(2, "2026-01-14", "2026-01-28", "2026-01-31", [], ["2026-01-19"]),
  planned(19, "2026-09-30", "2026-10-13", "2026-10-15", [], ["2026-10-12"]),
  planned(20, "2026-10-14", "2026-10-28", "2026-10-30"),
  planned(22, "2026-11-12", "2026-11-24", "2026-12-01", ["2026-11-25", "2026-11-26", "2026-11-27"]),
];
eq("work days: weekdays less the closed days (12/30–1/13, closed 12/31, 1/1, 1/2: 8)", schedule[0].workDays, 8);
eq("…an optional day still counts (1/14–1/28: 11)", schedule[1].workDays, 11);
eq("…9/30–10/13: 10, 10/14–10/28: 11", [schedule[2].workDays, schedule[3].workDays], [10, 11]);
eq("…closed days after the period's end change nothing (11/12–11/24: 9)", workDays("2026-11-12", "2026-11-24", ["2026-11-25"]), 9);
eq("closed days typed: “12/31, 1/1, 1/2” in 12/30–1/13 take the year that puts them in it",
  parsePeriodDays("12/31, 1/1, 1/2", "2025-12-30", "2026-01-13"), { dates: ["2025-12-31", "2026-01-01", "2026-01-02"], bad: [] });
eq("…with the weekday written too (“Mon 1/19”), and once each", parsePeriodDays("Mon 1/19; mon 1/19", "2026-01-14", "2026-01-28").dates, ["2026-01-19"]);
eq("…a day outside the period is named", parsePeriodDays("1/19, 2/2, soon", "2026-01-14", "2026-01-28").bad, ["2/2", "soon"]);
const custom = { pay_period: "custom", period_start: "2026-10-05", schedule };
eq("custom: the period containing today, with its pay date", payPeriod("2026-10-08", custom), { from: "2026-09-30", to: "2026-10-13", payDate: "2026-10-15", scheduled: true });
eq("…the one before it", payPeriod("2026-10-08", custom, -1), { from: "2026-01-14", to: "2026-01-28", payDate: "2026-01-31", scheduled: true });
eq("…a day between two periods counts in the one begun", scheduledPeriod(schedule, "2026-11-01")?.from, "2026-10-14");
eq("…before the first, the first", scheduledPeriod(schedule, "2025-06-01")?.from, "2025-12-30");
eq("…a step past the end: one as long as the last, after it", payPeriod("2026-11-20", custom, 1), { from: "2026-11-25", to: "2026-12-07" });
eq("…no schedule yet: two weeks from the start day", payPeriod("2026-10-08", { pay_period: "custom", period_start: "2026-10-05", schedule: [] }), { from: "2026-10-05", to: "2026-10-18" });
// Sean, Dec 2026: the setting left on Weekly, the schedule still counts for the days it covers.
const weeklyWithSchedule = { pay_period: "weekly", period_start: "2026-10-05", schedule };
eq("weekly with a schedule: a day it covers is in its period", payPeriod("2026-10-08", weeklyWithSchedule), { from: "2026-09-30", to: "2026-10-13", payDate: "2026-10-15", scheduled: true });
eq("…a day it doesn't cover: the week, as set", payPeriod("2027-03-03", weeklyWithSchedule), { from: "2027-03-01", to: "2027-03-07" });
const label = readPayPeriod({}, "2026-10-08", custom).label;
check("this pay period is named with its pay date", /This pay period · Sep 30 – Oct 13, 2026 · paid Oct 15/.test(label), label);
const picked = readPayPeriod({ period: "custom", from: "2026-10-14", to: "2026-10-28" }, "2026-10-08", custom);
check("a period picked from the schedule is called a pay period, with its pay date", /^Pay period · Oct 14 – Oct 28, 2026 · paid Oct 30$/.test(picked.label) && picked.payDate === "2026-10-30", picked.label);

// --- the dashboard tiles' periods -----------------------------------------------
eq("a tile's week runs Monday to Sunday", tileRange("week", "2026-10-08"), { key: "week", from: "2026-10-05", to: "2026-10-11", label: "this week" });
eq("…a Sunday is the end of its week", tileRange("week", "2026-10-11").from, "2026-10-05");
eq("a tile's month is the calendar month", tileRange("month", "2026-10-08"), { key: "month", from: "2026-10-01", to: "2026-10-31", label: "this month" });
eq("the pay period by default, following the schedule", tileRange("anything", "2026-10-08", custom), { key: "period", from: "2026-09-30", to: "2026-10-13", label: "this pay period" });

// --- the Daily Production card's views: a day, or the period around it ---------------
eq("a day is just that day", viewRange("day", "2026-10-08"), { key: "day", from: "2026-10-08", to: "2026-10-08" });
eq("…the week, pay period or month around a chosen day", [viewRange("week", "2026-09-17").from, viewRange("month", "2026-09-17").to, viewRange("period", "2026-10-20", custom).from], ["2026-09-14", "2026-09-30", "2026-10-14"]);
eq("stepping back and on: a day", [stepView(viewRange("day", "2026-10-01"), -1), stepView(viewRange("day", "2026-10-31"), 1)], ["2026-09-30", "2026-11-01"]);
eq("…a week", stepView(viewRange("week", "2026-10-08"), -1), "2026-09-28");
eq("…a month, from the 31st too", stepView(viewRange("month", "2026-10-31"), -1), "2026-09-01");
eq("…a pay period, into the one before or after", [stepView(viewRange("period", "2026-10-08", custom), -1), stepView(viewRange("period", "2026-10-08", custom), 1)], ["2026-09-29", "2026-10-14"]);

// --- temporary passwords -----------------------------------------------------------
const temps = Array.from({ length: 200 }, () => generateTempPassword());
check("a temporary password: three groups of four, easy to read out", temps.every((t) => /^[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}$/.test(t)), temps.find((t) => !/^[A-Za-z2-9-]{14}$/.test(t)));
check("…long enough for the password rule (10+), with no 0, O, 1, l or I", temps.every((t) => t.length >= 10 && !/[0O1lI]/.test(t)));
check("…a capital and a digit in it", temps.every((t) => /[A-Z]/.test(t) && /\d/.test(t)));
check("…and a different one each time", new Set(temps).size === temps.length);

if (failures) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll pay checks passed.");
