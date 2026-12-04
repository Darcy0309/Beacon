/**
 * A page that fails on the server keeps what failed (Dec 2026: Sean, David and Mike got "Something went wrong"
 * over and over, and all the browser could keep was React's "error #441", production builds hiding the server's
 * message): the database's own words, the page, and the reference the error screen shows, in client_errors; and the
 * read that timed out, by its table and columns (Dec 2026: the error kept said a statement ran too long, not which).
 *
 * A restrictive policy that raises stands in for the database failing a read. Removes everything it made.
 *
 *   node tests/run.mjs tests/e2e/server-errors.test.mjs
 */
import { check, finish, section, until } from "../support/assert.mjs";
import { sql, lit } from "../support/db.mjs";
import { launchBrowser } from "../support/browser.mjs";

const SAID = `test ${Date.now()}: canceling statement due to statement timeout`;
const since = sql("select now()");
sql(`create or replace function public.test_server_error() returns boolean language plpgsql as $$
  begin raise exception '${SAID}' using errcode = '57014'; end $$`);
// A row to read: the policy is asked about each row, so an empty board never fails.
const POST = Number(sql(`insert into public.bulletin_board (message) values (${lit(SAID)}) returning id`));
sql("create policy test_server_error on public.bulletin_board as restrictive for select to authenticated using (public.test_server_error())");

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage({ width: 1280, height: 900 });

  section("A page the database fails");
  await admin.go("/bulletin", 4000);
  const shown = await until(() => admin.ev(`/Something went wrong/.test(document.body.innerText) && (document.body.innerText.match(/Reference: (\\S+)/)?.[1] ?? null)`), { timeout: 40000 });
  check("the error screen, with its reference", Boolean(shown), await admin.ev("document.body.innerText.slice(0, 300)"));

  section("Kept on the server, as it was");
  const kept = await until(() => {
    const r = sql(`select coalesce(message, '') || '|' || coalesce(digest, '') || '|' || coalesce(component, '') || '|' || coalesce(path, '')
      from public.client_errors where at >= '${since}' and component like 'server %' order by id desc limit 1`);
    return r || null;
  }, { timeout: 15000 });
  const [message, digest, component, path] = (kept ?? "|||").split("|");
  check("the database's own words, with its code", /57014/.test(message) && message.includes(SAID), message);
  check("…the page", path === "/bulletin" && /server render .*bulletin/.test(component), `${path} ${component}`);
  check("…and the reference the screen showed", Boolean(digest) && digest === shown, `${digest} vs ${shown}`);

  section("Which read the database gave up on");
  const read = await until(() => sql(`select message from public.client_errors where at >= '${since}' and component = 'query timeout'
    and message like '%/bulletin_board%' order by id desc limit 1`) || null, { timeout: 15000 });
  check("the read by its table and columns, how long it ran, no values", /^\[57014\] statement timeout after \d+ms: GET \/bulletin_board select=/.test(read ?? ""), read);
} finally {
  browser.close();
  sql("drop policy if exists test_server_error on public.bulletin_board");
  sql("drop function if exists public.test_server_error()");
  sql(`delete from public.bulletin_board where id = ${POST}`);
  sql(`delete from public.client_errors where at >= '${since}' and (path like '/bulletin%' or (component = 'query timeout' and message like '%/bulletin_board%'))`);
}

finish("server errors");
