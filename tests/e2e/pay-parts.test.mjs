/**
 * What a person's commission is made of (Sean, Dec 2026: David's $5 of commission was a confirmation's): on Pay & Hours,
 * each kind's pay beside its count, adding up to the commission, for an administrator and for the manager themselves;
 * the same in the CSV, whose Total row adds every column; a hybrid with neither side higher no longer "Commission".
 *
 * Its days are in 2031, where there is no other pay. Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/pay-parts.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `PP ${Date.now()}`;
const id = (email) => Number(sql(`select id from public.users where email = ${lit(email)}`));
const [SEAN, MIKE] = [id("sean@beacon.test"), id("mike@beacon.test")];
const DAYS = "period=custom&from=2031-03-03&to=2031-03-07";
const pay = (kind, amount, reverses = null) => Number(sql(`insert into public.pay_events (user_id, kind, amount, reverses_id, note, created_at)
  values (${SEAN}, ${lit(kind)}, ${amount}, ${reverses ?? "null"}, ${lit(TAG)}, '2031-03-04T18:00:00Z') returning id`));
pay("lead", 8);
const taken = pay("appointment", 30);
pay("appointment", 30);
pay("confirmation", 5);
pay("appointment", -30, taken);
pay("dec_sheet", 10);
const before = sql(`select coalesce((select pay_model || '|' || coalesce(hourly_rate::text, '') from public.pay_profiles where user_id = ${MIKE}), '')`);
sql(`insert into public.pay_profiles (user_id, pay_model, hourly_rate) values (${MIKE}, 'hybrid', 20) on conflict (user_id) do update set pay_model = 'hybrid', hourly_rate = 20`);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1600, height: 1200 });
  const line = (page, label) => page.ev(`document.querySelector('[data-summary-line="${label}"]')?.innerText.replace(/\\s+/g, ' ').trim() ?? null`);
  const summary = async (page, who) => {
    await until(() => line(page, "Confirmations"));
    const got = [];
    for (const l of ["Leads", "Appointments", "Confirmations", "Chargebacks", "Total commission", "Dec sheets", "Pay due"]) got.push(await line(page, l));
    check(`${who}: each kind's count and pay, the total, the pay due`, got.join(" | ")
      === "Leads 1 $8.00 | Appointments 2 $60.00 | Confirmations 1 $5.00 | Chargebacks 1 -$30.00 | Total commission $43.00 | Dec sheets 1 $10.00 | Pay due $53.00", got.join(" | "));
  };

  section("The manager's summary: an administrator's view, and their own");
  await admin.go(`/reports/pay?${DAYS}&user=${SEAN}`, 6000);
  await summary(admin, "an administrator");
  check("…and under the commission in the list", /\$43\.00 \$8\.00 lead · \$60\.00 appt · \$5\.00 conf · -\$30\.00 charged back/.test(await admin.ev(`document.querySelector('[data-person="${SEAN}"]').innerText.replace(/\\s+/g, ' ')`)),
    await admin.ev(`document.querySelector('[data-person="${SEAN}"]').innerText.replace(/\\s+/g, ' ')`));
  if (process.env.SHOT) { await admin.ev(`document.querySelector('[data-pay-summary]').scrollIntoView({ block: 'center' })`); await admin.screenshot(process.env.SHOT); }
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1440, height: 1000 });
  await sean.go(`/reports/pay?${DAYS}`, 6000);
  await summary(sean, "the manager");
  check("…their own alone", (await sean.ev(`document.querySelectorAll('[data-person]').length`)) === 1);

  section("The CSV");
  const csv = (await admin.ev(`fetch('/api/reports/pay?${DAYS}').then((r) => r.text())`)).replace(/^﻿/, "").trim().split(/\r?\n/).map((l) => l.split(","));
  const at = (row, name) => row[csv[0].indexOf(name)];
  const mine = csv.find((r) => r[1] === "sean@beacon.test");
  const total = csv.at(-1);
  const parts = ["Lead pay (USD)", "Appointment pay (USD)", "Confirmation pay (USD)", "Chargebacks (USD)"];
  check("the four parts, adding up to the commission", parts.map((c) => at(mine, c)).join() === "8.00,60.00,5.00,-30.00" && at(mine, "Commission (USD)") === "43.00", parts.map((c) => at(mine, c)).join());
  check("the Total row adds them, and the dec sheets", at(total, "Confirmation pay (USD)") === "5.00" && at(total, "Dec Sheet Pay (USD)") === "10.00" && at(total, "Dec sheets") === "1" && at(total, "Pay due (USD)") === "53.00", total.join());
  const mike = csv.find((r) => r[1] === "mike@beacon.test");
  check("a hybrid with nothing earned: Even, not Commission", at(mike, "Pay type") === "Hybrid" && at(mike, "Hybrid paid on") === "Even", `${at(mike, "Pay type")} / ${at(mike, "Hybrid paid on")}`);
  check("…and blank for one paid by commission alone", at(mine, "Pay type") !== "Commission" || at(mine, "Hybrid paid on") === "", `${at(mine, "Pay type")} / ${at(mine, "Hybrid paid on")}`);
} finally {
  browser.close();
  sql(`delete from public.pay_events where note = ${lit(TAG)} and reverses_id is not null`);
  sql(`delete from public.pay_events where note = ${lit(TAG)}`);
  if (before) sql(`update public.pay_profiles set pay_model = ${lit(before.split("|")[0])}, hourly_rate = ${before.split("|")[1] || "null"} where user_id = ${MIKE}`);
  else sql(`delete from public.pay_profiles where user_id = ${MIKE}`);
}

finish("pay parts");
