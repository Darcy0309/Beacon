/**
 * Installments split two ways, the client's Signature Select collected in the payments (Sean, Dec 2026: "Mike breaks
 * up installments on his projects several different ways to accommodate the monthly budget his clients have. Most of
 * the time, the list fee, setup, & signature select is paid on the 1st payment and then he will split the balance over a
 * # of installments. Adding even payment option will be good too").
 *
 * 125 leads at $15 ($1,875), setup $500, list $350, Signature Select $399: $3,124 collected over 4 payments.
 *   fees first, no leads in the first: $1,249, then three of $625
 *   even: four of $781
 *
 * Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/funding-split.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const TAG = `FSPLIT ${Date.now()}`;
const company = Number(sql(`insert into public.companies (name) values (${lit(`${TAG} Insurance`)}) returning id`));
const P = Number(sql(`insert into public.projects (name, company_id, project_type_id, status_id, bill_lead_rate, bill_appointment_rate, start_date, end_date)
  values (${lit(`${TAG} DBDev`)}, ${company}, (select id from public.project_types where code = 'DBDV'), 1, 15, 75, current_date + 5, current_date + 185) returning id`));
const browser = await launchBrowser({ mouse: true });
const when = (page, expr, timeout = 20000) => until(() => page.ev(expr), { timeout });
const amounts = () => sql(`select string_agg(amount::text || ':' || select_fee::text, ',' order by seq) from public.project_payments where project_id = ${P}`);
const previewOf = (page, re) => when(page, `(() => { const t = document.querySelector('[data-funding-preview]')?.innerText.replace(/\\s+/g, ' '); return t && ${re}.test(t) ? t : null; })()`);

try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1440, height: 1000 });

  section("Fees and Signature Select in the first, the balance split evenly");
  await admin.go(`/projects/${P}`, 6000);
  await when(admin, "!!document.querySelector('[data-program-funding]')");
  await admin.click("button", "Edit");
  await when(admin, "!!document.querySelector('[data-funding-form]')");
  check("no Signature Select while billed monthly", !(await admin.ev("!!document.querySelector('[data-funding-select-fee]')")));
  await admin.fill("[data-funding-plan]", "installments");
  await when(admin, "!!document.querySelector('[data-funding-split]')");
  check("installments: fees first to begin with", (await admin.ev("document.querySelector('[data-funding-split]').value")) === "first");
  await admin.fill("[data-funding-leads]", "125");
  await admin.fill("[data-funding-appts]", "0");
  await admin.fill("[data-funding-setup-fee]", "500");
  await admin.fill("[data-funding-list-fee]", "350");
  await admin.fill("[data-funding-select-fee]", "399");
  await admin.fill("[data-funding-payments]", "4");
  await admin.fill("[data-funding-first-leads]", "0");
  const first = (await previewOf(admin, "/Payment 4 of 4.*\\$625\\.00/")) ?? "";
  check("the preview: $3,124 in all, $1,249 first with the fees and Signature Select, then $625s",
    /Total \$3,124\.00/.test(first) && /Signature Select \$399\.00/.test(first) && /Payment 1 of 4.*\+ fees \+ Signature Select \$1,249\.00/.test(first), first);
  await admin.click("[role=dialog] button[type=submit]", "Save changes");
  check("saved: the Signature Select on the first", Boolean(await until(() => amounts() === "1249.00:399.00,625.00:0.00,625.00:0.00,625.00:0.00" || null, { timeout: 10000 })), amounts());
  check("…and on the plan", sql(`select split || '/' || select_fee from public.project_funding where project_id = ${P}`) === "first/399.00");
  await admin.go(`/projects/${P}`, 6000);
  const card = (await when(admin, "document.querySelector('[data-program-funding]')?.innerText.replace(/\\s+/g, ' ')")) ?? "";
  check("the card: the program $2,725 plus the Signature Select, billed $3,124", /Program \$2,725\.00/.test(card) && /\+ \$399\.00 Signature Select/.test(card) && /Billed \$3,124\.00/.test(card), card.slice(0, 400));
  check("…the first payment says what it collects", /fees \$850\.00 · Signature Select \$399\.00/.test(await admin.ev("document.querySelector('[data-program-funding] [data-payment]').innerText")));

  section("Even payments");
  await admin.click("button", "Edit");
  await when(admin, "!!document.querySelector('[data-funding-split]')");
  await admin.fill("[data-funding-split]", "even");
  const even = (await previewOf(admin, "/Payment 4 of 4.*\\$781\\.00/")) ?? "";
  check("the preview: four of $781", (even.match(/\$781\.00/g) ?? []).length === 4, even);
  check("…no leads-in-the-first to fill in", !(await admin.ev("!!document.querySelector('[data-funding-first-leads]')")));
  await admin.click("[role=dialog] button[type=submit]", "Save changes");
  check("saved: equal payments, the Signature Select collected by the first", Boolean(await until(() => amounts() === "781.00:399.00,781.00:0.00,781.00:0.00,781.00:0.00" || null, { timeout: 10000 })), amounts());
  check("…the plan even, its first block of leads kept", sql(`select split || '/' || first_leads from public.project_funding where project_id = ${P}`) === "even/0");
  await admin.go(`/projects/${P}`, 6000);
  check("the card: even payments", /4 even payments/.test((await when(admin, "document.querySelector('[data-funding-plan-name]')?.innerText")) ?? ""));
} finally {
  browser.close();
  sql(`delete from public.projects where id = ${P}`);
  sql(`delete from public.companies where id = ${company}`);
}

finish("funding split");
