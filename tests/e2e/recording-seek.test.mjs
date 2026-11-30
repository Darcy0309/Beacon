/**
 * Jumping to a point in a recording (Sean, Nov 2026: pressed further along, it went back to the start). The
 * recording's address answers a Range request with just that part (206, Content-Range, Accept-Ranges), even when
 * Twilio sends the whole file, so a player can jump anywhere in it.
 *
 * Needs the app started with the Twilio stand-in: TWILIO_API_URL=http://127.0.0.1:4811 and test TWILIO_* values.
 *
 *   node tests/run.mjs tests/e2e/recording-seek.test.mjs
 */
import http from "node:http";
import { check, finish, section } from "../support/assert.mjs";
import { launchBrowser } from "../support/browser.mjs";

const SID = `RE${"ab12".repeat(8)}`;
const FILE = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
// Twilio, as a stand-in that ignores Range and always sends the whole file (the harder case).
const twilio = http.createServer((req, res) => {
  if (!req.url.endsWith(`/Recordings/${SID}.mp3`)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": "audio/mpeg", "content-length": FILE.length });
  res.end(FILE);
}).listen(4811);

const browser = await launchBrowser();
try {
  const admin = await (await browser.newContext({ as: "admin@beacon.test" })).newPage();
  await admin.go("/reports/calls", 5000);
  const ask = (range) => admin.ev(`fetch('/api/phone/recordings/${SID}', { headers: ${range ? `{ range: '${range}' }` : "{}"} })
    .then(async (r) => ({ status: r.status, range: r.headers.get('content-range'), accepts: r.headers.get('accept-ranges'), length: r.headers.get('content-length'), first: new Uint8Array(await r.arrayBuffer())[0] ?? null }))`);

  section("A player jumping to a point");
  const mid = await ask("bytes=600-");
  check("from 600 on: just that part (206), its place in the whole said", mid.status === 206 && mid.range === "bytes 600-999/1000" && mid.length === "400" && mid.first === 600 % 256, JSON.stringify(mid));
  check("…and it says it takes ranges", mid.accepts === "bytes");
  const whole = await ask(null);
  check("no range: the whole file, its length said", whole.status === 200 && whole.length === "1000" && whole.accepts === "bytes", JSON.stringify(whole));
  const past = await ask("bytes=5000-");
  check("past its end: 416, with its length", past.status === 416 && past.range === "bytes */1000", JSON.stringify(past));
} finally {
  browser.close();
  twilio.close();
}

finish("recording seek");
