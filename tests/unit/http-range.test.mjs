#!/usr/bin/env node
/** Unit tests for HTTP Range requests (Nov 2026): a recording's part, as a player asks for it to jump to a point. */
import { parseRange } from "../../src/lib/http-range.js";

let failures = 0;
const check = (label, cond, detail = "") => {
  if (cond) console.log(`✓ ${label}`);
  else { console.error(`✗ ${label}${detail ? ` — ${detail}` : ""}`); failures++; }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check("from a point to the end (as a player asks)", eq(parseRange("bytes=500-", 1000), [500, 999]));
check("a span", eq(parseRange("bytes=0-99", 1000), [0, 99]));
check("a span past the end: cut to the end", eq(parseRange("bytes=900-5000", 1000), [900, 999]));
check("the last N bytes", eq(parseRange("bytes=-200", 1000), [800, 999]) && eq(parseRange("bytes=-5000", 1000), [0, 999]));
check("past the end: unsatisfiable", parseRange("bytes=1000-", 1000) === "unsatisfiable" && parseRange("bytes=50-10", 1000) === "unsatisfiable");
check("none, or one not understood: the whole file", parseRange(null, 1000) === null && parseRange("bytes=-", 1000) === null && parseRange("items=0-5", 1000) === null && parseRange("bytes=0-5,10-20", 1000) === null);

if (failures) { console.error(`\n${failures} failed`); process.exit(1); }
console.log("\nhttp range: all passed");
