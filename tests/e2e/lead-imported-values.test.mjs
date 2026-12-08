/**
 * A lead's imported values don't stop it being saved (Sean, Dec 2026: an 8-digit SIC code from the old system
 * stopped a manager saving an appointment's Business tab). What's on the record and left as it was isn't checked
 * again, nor rewritten; what's typed now is still held to the rules. 8-digit SIC codes are taken as typed too.
 * Puts the lead back after.
 *
 *   node tests/run.mjs tests/e2e/lead-imported-values.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const lead = sql(`select id from public.leads where deleted_at is null order by id limit 1`);
const before = JSON.parse(sql(`select json_build_object('sic', sic_code, 'ein', ein, 'years', years_in_business) from public.leads where id = ${lead}`));
const browser = await launchBrowser();
try {
  // As the old system had them: an 8-digit SIC and an EIN that isn't 9 digits.
  sql(`update public.leads set sic_code = '73420000', ein = '1234', years_in_business = '3' where id = ${lead}`);
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1400, height: 950 });
  const open = async () => {
    await sean.go(`/leads/${lead}`, 4000);
    await sean.click("[data-edit-business]");
    await until(() => sean.ev(`!!document.querySelector('[data-business-form] input[name="years_in_business"]')`));
  };

  section("Imported values left as they were");
  await open();
  await sean.fill('[role=dialog] input[name="years_in_business"]', "12");
  await sean.click("[role=dialog] button[type=submit]");
  check("the record saves", Boolean(await until(() => sql(`select years_in_business from public.leads where id = ${lead}`) === "12", { timeout: 8000 })));
  check("…the 8-digit SIC code kept as it was", sql(`select sic_code from public.leads where id = ${lead}`) === "73420000");
  check("…and the EIN too", sql(`select ein from public.leads where id = ${lead}`) === "1234");

  section("What's typed now");
  await open();
  await sean.fill('[role=dialog] input[name="ein"]', "12345");
  await sean.click("[role=dialog] button[type=submit]");
  const err = await until(() => sean.ev(`[...document.querySelectorAll('[role=dialog] [role=alert]')].map((a) => a.textContent).join(' ') || null`));
  check("a changed EIN is still checked", /9 digits/.test(err ?? ""), err);
  await sean.fill('[role=dialog] input[name="ein"]', "1234");
  await sean.fill('[role=dialog] input[name="sic_code"]', "64110100");
  await sean.click("[role=dialog] button[type=submit]");
  check("an 8-digit SIC code typed in saves", Boolean(await until(() => sql(`select sic_code from public.leads where id = ${lead}`) === "64110100", { timeout: 8000 })));
} finally {
  browser.close();
  sql(`update public.leads set sic_code = ${before.sic == null ? "null" : lit(before.sic)}, ein = ${before.ein == null ? "null" : lit(before.ein)}, years_in_business = ${before.years == null ? "null" : lit(String(before.years))} where id = ${lead}`);
}

finish("lead imported values");
