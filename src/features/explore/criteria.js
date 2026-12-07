// The explorer's criteria live in the URL as comma-separated lists —
//   /explore?sic=1711&zips=85018,85016&months=7&emp_min=10&emp_max=50
// so a question worth asking twice can be bookmarked, and a list someone
// wants can be sent as a link rather than exported and emailed.

import { employeeCount, employeesRangeLabel } from "@/lib/call-list-filter";

export const MONTHS = [
  { value: "1", label: "January" }, { value: "2", label: "February" }, { value: "3", label: "March" },
  { value: "4", label: "April" }, { value: "5", label: "May" }, { value: "6", label: "June" },
  { value: "7", label: "July" }, { value: "8", label: "August" }, { value: "9", label: "September" },
  { value: "10", label: "October" }, { value: "11", label: "November" }, { value: "12", label: "December" },
];

/** The most leads one CSV export holds; beyond this, narrow the question. */
export const EXPORT_LIMIT = 20000;

/** Every criterion, in the order the panel lays them out. */
export const FIELDS = [
  { key: "sic", label: "Industry", options: "industries", hint: "SIC code" },
  { key: "months", label: "Renewal month", options: "months", hint: "Ultimate X-date, else the soonest line" },
  { key: "states", label: "State", options: "states" },
  { key: "counties", label: "County", options: "counties" },
  // Where each lead stands now: its call result (the old system's statuses no longer say).
  { key: "results", label: "Call result", options: "results" },
  { key: "clients", label: "Client", options: "clients" },
  { key: "projects", label: "Project", options: "projects", hint: "A DB dev project: the leads it developed" },
  { key: "groups", label: "Agency group", options: "groups", hint: "The carrier group a client belongs to" },
  { key: "carriers", label: "Current carrier", options: "carriers" },
  { key: "reps", label: "Assigned rep", options: "reps" },
];

const LIST_KEYS = FIELDS.map((f) => f.key);

/** The days asked about in the URL (Dec 2026): their ends, and what is dated: "developed" (the lead) or "set" (an appointment). */
export const DATE_KEYS = ["from", "to", "when"];

/** "2026-01-31" as "1/31/2026". */
const usDay = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(0, 4)}`;

/** The days asked about in words ("developed 1/1/2025 – 12/31/2025"), or "" for none. */
export function datesLabel(criteria) {
  const { from, to } = criteria;
  if (!from && !to) return "";
  const what = criteria.when === "set" ? "appointment set" : "developed";
  if (from && to) return `${what} ${usDay(from)} – ${usDay(to)}`;
  return from ? `${what} from ${usDay(from)}` : `${what} through ${usDay(to)}`;
}

/** The employees range's keys in the URL: its ends, and "1" to exclude it. */
export const EMPLOYEE_KEYS = ["emp_min", "emp_max", "emp_not"];

// Keys whose values are numbers in the database. Anything else typed into
// the URL is dropped here rather than reaching Postgres as a cast error.
// (Carriers are named by carrier_key(), "the hartford"; an old link's
// numeric carrier id still works too.)
const VALID = {
  months: (v) => /^(?:[1-9]|1[0-2])$/.test(v),
  clients: (v) => /^\d{1,12}$/.test(v),
  projects: (v) => /^\d{1,12}$/.test(v),
  groups: (v) => /^\d{1,12}$/.test(v),
  reps: (v) => /^\d{1,12}$/.test(v),
};

const list = (key, v) =>
  [
    ...new Set(
      String(v ?? "")
        .split(",")
        .map((s) => s.trim().slice(0, 80))
        .filter((s) => s && (VALID[key] ? VALID[key](s) : true))
    ),
  ].slice(0, 50);

/** The employees range in words ("10 – 50", "10 or more"), or "" for none. */
export const employeesRange = (criteria) =>
  employeesRangeLabel({ min: employeeCount(criteria.emp_min) ?? undefined, max: employeeCount(criteria.emp_max) ?? undefined });

/** Read the criteria out of a page's searchParams. */
export function readCriteria(sp) {
  const criteria = {};
  for (const key of LIST_KEYS) {
    const values = list(key, sp?.[key]);
    if (values.length) criteria[key] = values;
  }
  // ZIPs are typed, not picked: "85018 85016" and "85018,85016" both work.
  const zips = String(sp?.zips ?? "")
    .split(/[\s,;]+/)
    .map((z) => z.trim().slice(0, 5))
    .filter((z) => /^\d{5}$/.test(z))
    .slice(0, 100);
  if (zips.length) criteria.zips = [...new Set(zips)];

  // Employees (the total) in a range, either end open, or not in it.
  let min = employeeCount(sp?.emp_min);
  let max = employeeCount(sp?.emp_max);
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  if (min !== null) criteria.emp_min = String(min);
  if (max !== null) criteria.emp_max = String(max);
  if ((min !== null || max !== null) && sp?.emp_not === "1") criteria.emp_not = "1";

  // Developed, or an appointment set, in these days (Sean, Dec 2026: "run by date range to show us how many leads or
  // appts were developed during that time"). Either end may be open.
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) && !Number.isNaN(Date.parse(String(v))) ? String(v) : "");
  let from = day(sp?.from);
  let to = day(sp?.to);
  if (from && to && from > to) [from, to] = [to, from];
  if (from) criteria.from = from;
  if (to) criteria.to = to;
  if ((from || to) && sp?.when === "set") criteria.when = "set";

  const q = String(sp?.q ?? "").trim().slice(0, 100);
  if (q) criteria.q = q;
  return criteria;
}

/** True when nothing is selected — the explorer opens on the whole book. */
export const isEmpty = (criteria) => Object.keys(criteria).length === 0;

/** Criteria back to a query string, for links and the CSV export. */
export function criteriaToParams(criteria, extra = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    params.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  for (const [key, value] of Object.entries(extra)) {
    if (value != null && value !== "") params.set(key, String(value));
  }
  return params;
}

/** A plain-English summary of what is being asked, for the results header. */
export function describe(criteria, options) {
  if (isEmpty(criteria)) return "Every lead promoted to an appointment project";
  const labelFor = (field, value) => {
    const source = field.options === "months" ? MONTHS : options?.[field.options] ?? [];
    return source.find((o) => String(o.value) === String(value))?.label ?? value;
  };
  const parts = [];
  for (const field of FIELDS) {
    const values = criteria[field.key];
    if (values?.length) parts.push(`${field.label.toLowerCase()}: ${values.map((v) => labelFor(field, v)).join(", ")}`);
  }
  if (criteria.zips?.length) parts.push(`ZIP: ${criteria.zips.join(", ")}`);
  const employees = employeesRange(criteria);
  if (employees) parts.push(`${criteria.emp_not ? "not employees" : "employees"}: ${employees}`);
  const dates = datesLabel(criteria);
  if (dates) parts.push(dates);
  if (criteria.q) parts.push(`matching “${criteria.q}”`);
  return parts.join(" · ");
}
