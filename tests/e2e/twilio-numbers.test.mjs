/**
 * Settings → Phone Lines → Numbers in Twilio (Sean, Dec 2026: "Where can I pull a list of all of the #s we
 * purchased?"): the account's numbers read from Twilio, each shown as listed here or not, with Add to put it in the
 * Add line row; a line listed that Twilio doesn't have, said so. Only reads Twilio (the stand-in turns down anything
 * else).
 *
 * Needs the app started with the stand-in: TWILIO_API_URL=http://127.0.0.1:4814, TWILIO_ACCOUNT_SID=AC… (any),
 * TWILIO_AUTH_TOKEN (any), TWILIO_CALLER_ID=+18885550142. Removes what it made. Add all lists the rest as local caller IDs.
 *
 *   node tests/run.mjs tests/e2e/twilio-numbers.test.mjs
 */
import http from "node:http";
import { check, finish, section, until } from "../support/assert.mjs";
import { sql } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const NUMBERS = ["+18885550142", "+17155550143", "+15135550144", "+14025550146", "+12625550147"];
// Their names in Twilio: the first and the last named; the rest just their numbers.
const NAMES = { "+18885550142": "Main office", "+12625550147": "Kenosha office" };
const LISTED_ONLY = "+16025550145";
let writes = 0, pages = 0;
const twilio = http.createServer((req, res) => {
  if (req.method !== "GET") { writes++; res.writeHead(405).end("{}"); return; }
  if (!/\/IncomingPhoneNumbers\.json/.test(req.url)) { res.writeHead(404).end("{}"); return; }
  pages++;
  // Two pages, as Twilio gives them past PageSize.
  const second = /Page=1/.test(req.url);
  const these = second ? NUMBERS.slice(2) : NUMBERS.slice(0, 2);
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
    incoming_phone_numbers: these.map((n) => ({ phone_number: n, friendly_name: NAMES[n] ?? n, capabilities: { voice: true, sms: true } })),
    next_page_uri: second ? null : "/2010-04-01/Accounts/AC11111111111111111111111111111111/IncomingPhoneNumbers.json?PageSize=2&Page=1",
  }));
}).listen(4814);

const before = sql(`select coalesce(string_agg(number, ','), '') from public.phone_lines where number in (${[...NUMBERS, LISTED_ONLY].map((n) => `'${n}'`).join(",")})`);
const browser = await launchBrowser();
try {
  check("none of the test numbers listed to begin with", before === "", before);
  sql(`insert into public.phone_lines (number, kind) values ('${NUMBERS[1]}', 'local'), ('${LISTED_ONLY}', 'local')`);
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1400, height: 950 });
  await admin.go("/settings/phone", 5000);
  await until(() => admin.ev(`!!document.querySelector('[data-twilio-check]')`));
  await admin.click("[data-twilio-check]");

  section("The numbers in Twilio");
  check("all of them, from both pages", Boolean(await until(() => admin.ev(`document.querySelectorAll('[data-twilio-number]').length === 5`), { timeout: 10000 })), `${pages} page(s) read`);
  check("…with its name in Twilio", await admin.ev(`document.querySelector('[data-twilio-number="${NUMBERS[0]}"]').innerText.includes('Main office')`));
  check("…the one calls go out from by default, marked", await admin.ev(`document.querySelector('[data-twilio-number="${NUMBERS[0]}"]').innerText.includes('by default')`));
  check("a listed one says what it's listed as", await admin.ev(`document.querySelector('[data-twilio-number="${NUMBERS[1]}"] [data-twilio-listed]')?.innerText.includes('Local caller ID')`));
  check("…others have Add", await admin.ev(`!!document.querySelector('[data-twilio-number="${NUMBERS[2]}"] [data-twilio-add]') && !document.querySelector('[data-twilio-number="${NUMBERS[1]}"] [data-twilio-add]')`));
  check("a line listed here but not in Twilio, said so", await admin.ev(`(document.querySelector('[data-twilio-missing]')?.innerText ?? '').includes('(602) 555-0145')`));

  section("Add");
  await admin.click(`[data-twilio-number="${NUMBERS[2]}"] [data-twilio-add]`);
  check("puts the number in the Add line row", Boolean(await until(() => admin.ev(`document.querySelector('[data-add-phone-line] input[name="number"]').value === '(513) 555-0144'`))));
  await admin.click("[data-add-phone-line] button[type=submit]");
  check("…and it's added", Boolean(await until(() => sql(`select count(*) from public.phone_lines where number = '${NUMBERS[2]}'`) === "1", { timeout: 8000 })));

  section("Add all (Sean, Dec 2026: the ~90 caller IDs bought, none listed)");
  const offer = await admin.ev(`document.querySelector('[data-twilio-add-all]')?.innerText ?? null`);
  check("offered for those not listed, not the default number", /Add all 3/i.test(offer ?? ""), offer);
  await admin.click("[data-twilio-add-all]");
  const lines = await until(() => {
    const got = sql(`select string_agg(number || '=' || kind || '=' || coalesce(label, ''), ',' order by number) from public.phone_lines where number in ('${NUMBERS[3]}', '${NUMBERS[4]}')`);
    return got && got.split(",").length === 2 ? got : null;
  }, { timeout: 10000 });
  check("…each listed as a local caller ID, named by Twilio's name or else its area's place", lines === `${NUMBERS[4]}=local=Kenosha office,${NUMBERS[3]}=local=NE`, lines);
  check("…the default number left off", sql(`select count(*) from public.phone_lines where number = '${NUMBERS[0]}'`) === "0");
  check("…the one added before kept as it was", sql(`select count(*) from public.phone_lines where number = '${NUMBERS[2]}'`) === "1");
  check("…and the offer gone once they're listed", Boolean(await until(() => admin.ev(`!document.querySelector('[data-twilio-add-all]') && !!document.querySelector('[data-twilio-number="${NUMBERS[3]}"] [data-twilio-listed]')`), { timeout: 8000 })));

  section("Only read");
  check("nothing sent to Twilio but reads", writes === 0, `${writes} write(s)`);

  section("Not an administrator");
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1400, height: 950 });
  await sean.go("/settings/phone", 5000);
  check("no Numbers in Twilio for a manager", !(await sean.ev(`!!document.querySelector('[data-twilio-check]')`)));
} finally {
  browser.close();
  twilio.close();
  sql(`delete from public.phone_lines where number in (${[...NUMBERS, LISTED_ONLY].map((n) => `'${n}'`).join(",")})`);
}

finish("Twilio numbers");
