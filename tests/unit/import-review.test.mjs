import assert from "node:assert/strict";
import { carriersCsv, leftOffCsv, leftOffReasons, readReport } from "../../src/lib/import-review.js";
import { parseCsv } from "../../src/lib/csv.js";
import { carrierNamesFromRows } from "../../src/lib/coverage.js";

// The carriers not recognised (Sean, Dec 2026): "if it could kick it out as an export, I could just load it into the
// insurance carrier section". What the export writes, Insurance Companies' Import carriers reads.
const carriers = [{ text: "Wcf Mutual", n: 67 }, { text: "Auto Owners", n: 129 }, { text: "Smith, Jones & Co", n: 2 }];
assert.deepEqual(carrierNamesFromRows(parseCsv(carriersCsv(carriers))), ["Wcf Mutual", "Auto Owners", "Smith, Jones & Co"]);

// The names left off, each reason counted, in the review's order.
const leftOff = [
  { company: "A", why: "Already on the project", where: "UT Appts · Lead-No Contact" },
  { company: "B", why: "Taken off before: Don't call" },
  { company: "C", why: "Duplicate in the file" },
  { company: "D", why: "Already on the project" },
  { company: "E", why: "Not saved", where: "canceling statement due to statement timeout" },
];
assert.deepEqual(leftOffReasons(leftOff), [
  { why: "Not saved", n: 1 }, { why: "Duplicate in the file", n: 1 }, { why: "Already on the project", n: 2 }, { why: "Taken off before: Don't call", n: 1 },
]);
const csv = parseCsv(leftOffCsv(leftOff));
assert.deepEqual(csv[0], ["Company", "Phone", "City", "State", "Why left off", "Where / detail"]);
assert.deepEqual(csv[1], ["A", "", "", "", "Already on the project", "UT Appts · Lead-No Contact"]);

// A batch from before reviews were kept: none; a partial one read safely.
assert.equal(readReport(null), null);
assert.deepEqual(readReport({ carriers: [{ text: "X", n: 1 }] }), { carriers: [{ text: "X", n: 1 }], results: [], people: [], notSaved: [], leftOff: [], noDate: [], blank: 0 });

console.log("import review: ok");
