/**
 * An import's review (Sean, Dec 2026: "a quick import audit"): what it left out and why, as the batch kept it
 * (import_batches.report), and as CSVs to work from. Pure: the page and its tests use it.
 */
import { csvLine } from "./lead-export.js";

/** The reasons a name is left off, in the order the review lists them. */
export const LEFT_OFF_ORDER = ["Not saved", "Duplicate in the file", "Already on the project", "On another client's list"];
const rank = (why) => {
  const i = LEFT_OFF_ORDER.indexOf(why);
  return i >= 0 ? i : why.startsWith("Taken off before") ? LEFT_OFF_ORDER.length : LEFT_OFF_ORDER.length + 1;
};

/** A kept report made safe to read: every part there, lists as lists. */
export function readReport(raw) {
  if (!raw || typeof raw !== "object") return null;
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    carriers: list(raw.carriers), results: list(raw.results), people: list(raw.people), notSaved: list(raw.notSaved),
    leftOff: list(raw.leftOff), noDate: list(raw.noDate), blank: Number(raw.blank) || 0,
  };
}

/** The reasons names were left off, each with how many: [{ why, n }], in the review's order. */
export function leftOffReasons(leftOff) {
  const counts = new Map();
  for (const r of leftOff ?? []) counts.set(r.why, (counts.get(r.why) ?? 0) + 1);
  return [...counts].map(([why, n]) => ({ why, n })).sort((a, b) => rank(a.why) - rank(b.why) || b.n - a.n);
}

/**
 * The carriers not recognised, to load into Insurance Companies (its Import carriers reads the column headed
 * Carrier): one a line, most used first, with how many times the list had it.
 */
export const carriersCsv = (carriers) => [csvLine(["Carrier", "Times on the list"]), ...(carriers ?? []).map((c) => csvLine([c.text, c.n]))].join("\r\n");

/** The names left off (all, or those of one reason): the business, its phone and place, why, and where it already is. */
export const leftOffCsv = (leftOff) => [
  csvLine(["Company", "Phone", "City", "State", "Why left off", "Where / detail"]),
  ...(leftOff ?? []).map((r) => csvLine([r.company, r.phone, r.city, r.state, r.why, r.where])),
].join("\r\n");

/** Counted texts (results, managers, reasons not saved): the text and how many rows had it. */
export const countedCsv = (heading, rows) => [csvLine([heading, "Rows"]), ...(rows ?? []).map((r) => csvLine([r.text, r.n]))].join("\r\n");

/** Appointment results with no appointment date, brought in as Lead-No Contact. */
export const noDateCsv = (rows) => [csvLine(["Company", "Phone", "Result in the file"]), ...(rows ?? []).map((r) => csvLine([r.company, r.phone, r.said]))].join("\r\n");
