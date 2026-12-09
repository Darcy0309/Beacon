/**
 * The lead sheet's right side on a short screen (David and Kristy, Dec 2026: "we just don't wanna have to deal with
 * more below"). The column goes with the page instead of scrolling in a box of its own, so nothing in it is ever
 * hidden behind "More below"; Send to a manager and the call-back reminder sit in the top bar beside Transfer.
 *
 *   node tests/run.mjs tests/e2e/lead-side-scroll.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const SHOTS = process.env.SHOTS;
// A name on an appointment project the administrator can record a result on: calendar and Call Result both shown.
const LEAD = Number(sql(`select l.id from public.leads l join public.projects p on p.id = l.project_id
  join public.project_types t on t.id = p.project_type_id
  where l.deleted_at is null and p.deleted_at is null and t.code = 'APPT' order by l.id limit 1`));

const browser = await launchBrowser();
try {
  section("A short screen: the side goes with the page");
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1500, height: 760 });
  await admin.go(`/leads/${LEAD}`, 8000);
  await until(() => admin.ev(`!!document.querySelector('[data-side-column] [data-call-result]')`), { timeout: 15000 });
  check("the right side doesn't scroll on its own", await admin.ev(`(() => { const c = document.querySelector('[data-side-column]'); return c.scrollHeight <= c.clientHeight + 1 && getComputedStyle(c).overflowY !== "auto"; })()`));
  check("…and there is no “More below”", await admin.ev(`!document.querySelector('[data-more-below]')`));
  check("Send to a manager and the call-back reminder are in the top bar, beside Transfer",
    await admin.ev(`(() => { const bar = document.querySelector('[data-lead-actions]'); return !!bar && !!bar.querySelector('[data-transfer-lead]') && !!bar.querySelector('[data-send-lead]') && !!bar.querySelector('[data-set-reminder]'); })()`));
  check("…not over the call result", await admin.ev(`!document.querySelector('[data-side-column] [data-send-lead], [data-side-column] [data-set-reminder]')`));
  // Scrolled down the page, the last of the call result is on screen: the page's own scroll reaches it.
  await admin.ev(`document.querySelector('[data-side-column]').lastElementChild.scrollIntoView({ block: "end" })`);
  check("the page's own scroll reaches the foot of the side", await admin.ev(`(() => { const r = document.querySelector('[data-side-column]').lastElementChild.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.bottom > 0; })()`));
  if (SHOTS) await admin.screenshot(`${SHOTS}/lead-side.png`);
} finally {
  browser.close();
}

finish("lead side scroll");
