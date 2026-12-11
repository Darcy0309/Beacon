/**
 * SIC codes: reading a master list of codes and descriptions from a file,
 * and matching a description to its code. Pure functions.
 */

const norm = (h) => String(h ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const CODE_HEADS = ["siccode", "sic", "code", "siccodes", "sicnumber"];
const DESC_HEADS = ["sicdesc", "sicdescription", "description", "desc", "industry", "siccodedescription", "title"];

/**
 * A code as kept: trimmed, no inner spaces, and one form for each code.
 * The leading zero a spreadsheet takes off the agricultural codes is put
 * back (Sean, Oct 2026): a code of an odd number of digits has lost it, so
 * "111" is 0111 and "11101" is 011101. A 6-digit code is kept without its
 * dash (Oct 2026: the client's SIC sheets write 422505, SalesGenie writes
 * 4225-05; one code), so "4225-05" is 422505 and "111-01" is 011101. The
 * database does the same (sic_pad), whatever writes the code.
 */
export const sicCode = (v) => {
  let t = String(v ?? "").replace(/\s+/g, "").slice(0, 20);
  if (/^\d{3,4}-\d{2}$/.test(t)) t = t.replace("-", "");
  if (/^(\d|\d{3}|\d{5}|\d{7})$/.test(t)) return `0${t}`;
  return t || null;
};
/**
 * The codes to find a description under, most exact first: the code itself,
 * then its industry (4 digits) and its group (2): a 6-digit code not in the
 * list still reads as its industry.
 */
export const sicLookup = (v) => {
  const c = sicCode(v);
  return c ? [...new Set([c, c.slice(0, 4), c.slice(0, 2)].filter((x) => /^\d{2}/.test(x)))] : [];
};

// The short forms the vendors' SIC lists use (Oct 2026: the client's 6-digit sheet), read as the words.
const ABBR = {
  svcs: "services", svc: "service", srvcs: "services", equip: "equipment", eqpt: "equipment", rehab: "rehabilitation",
  mfg: "manufacturing", mfrs: "manufacturers", whls: "wholesale", dlrs: "dealers", supls: "supplies", prods: "products",
  bldg: "building", bldgs: "buildings", contr: "contractors", contrs: "contractors", mach: "machinery", misc: "miscellaneous",
  assn: "association", assns: "associations", org: "organization", orgs: "organizations", dept: "department", mgmt: "management",
  elec: "electric", natl: "national", govt: "government", gen: "general", ind: "industrial",
};

/**
 * A description as compared (Oct 2026): lower case, letters and digits
 * only, & read as "and", "Not Elsewhere Classified" as NEC, the lists' short
 * forms as the words, and the little words (and, or, of, the) left out. So
 * the old system's "Wood Pallets and Skids" is the new list's
 * "WOOD PALLETS & SKIDS", and "Structural Wood Members, Not Elsewhere
 * Classified" is "STRUCTURAL WOOD MEMBERS NEC".
 */
export const sicKey = (v) => String(v ?? "").toLowerCase()
  .replace(/not elsewhere classified/g, " nec ").replace(/&/g, " and ").replace(/['’]/g, "")
  .split(/[^a-z0-9]+/).filter(Boolean).map((w) => ABBR[w] ?? w)
  .filter((w) => !["and", "or", "of", "the"].includes(w)).join("");

/**
 * Which code a description is, from the SIC list ([{ code, description }]):
 *
 *   const codeFor = sicMatcher(list);  codeFor("Wood Pallets and Skids") → "2448"
 *
 * The same description under several levels of one industry (64, 6411,
 * 641198) is its 4-digit code, else its 6-digit, else its 2-digit. One that
 * names two industries (OPHTHALMIC GOODS, made and sold) is none: a wrong
 * code is worse than none. A description the list has cut short (its long
 * ones are) is found by its start, when that start is long enough to be
 * one thing. Null when nothing fits.
 */
export function sicMatcher(list) {
  const byKey = new Map();
  for (const { code, description } of list ?? []) {
    const c = sicCode(code);
    const k = sicKey(description);
    if (c && k) byKey.set(k, [...(byKey.get(k) ?? []), c]);
  }
  const rank = (c) => (c.length === 4 ? 0 : c.length === 6 ? 1 : 2);
  const pick = (codes) => {
    if (!codes) return null;
    if (new Set(codes.filter((c) => c.length >= 4).map((c) => c.slice(0, 4))).size > 1) return null;
    return [...codes].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0];
  };
  const starts = [...byKey.keys()].filter((k) => k.length >= 24).sort((a, b) => b.length - a.length);
  return (description) => {
    const k = sicKey(description);
    if (!k) return null;
    if (byKey.has(k)) return pick(byKey.get(k));
    const start = starts.find((x) => k.startsWith(x));
    return start ? pick(byKey.get(start)) : null;
  };
}

/**
 * Code and description pairs from a sheet (header row first, its columns
 * found by their headings: SIC Code / SICCode / Code, and SIC Description /
 * SICDesc / Description), blanks and repeats dropped. Without recognisable
 * headings, the first two columns.
 */
export function sicPairsFromRows(rows) {
  if (!rows.length) return [];
  const head = rows[0].map(norm);
  let c = head.findIndex((h) => CODE_HEADS.includes(h));
  let d = head.findIndex((h) => DESC_HEADS.includes(h));
  const body = c >= 0 || d >= 0 ? rows.slice(1) : rows;
  if (c < 0) c = 0;
  if (d < 0) d = c === 0 ? 1 : 0;
  const seen = new Set();
  const out = [];
  for (const row of body) {
    const code = sicCode(row[c]);
    const description = String(row[d] ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || null;
    if (!code || !/\d/.test(code) || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, description });
  }
  return out;
}

/**
 * Counts by SIC code put together by their 4-digit group (Sean, Nov 2026: Lead Explorer's By
 * Industry, a shorter list): 078101 and 078102 count as 0781. `items`: [{ code, count }]; those with
 * no code stay one row. The label is left for the group's own name to fill in.
 */
export function bySicGroup(items) {
  const out = new Map();
  for (const i of items ?? []) {
    const digits = String(i.code ?? "").replace(/\D/g, "");
    const group = digits.length >= 4 ? digits.slice(0, 4) : i.code || null;
    const key = group ?? "";
    const row = out.get(key) ?? out.set(key, { code: group, count: 0 }).get(key);
    row.count += Number(i.count ?? 0);
  }
  return [...out.values()];
}

/**
 * The SIC major groups, by their 2 digits (Sean, Dec 2026: Reports' Top Business Classes). The groups are the US
 * government's SIC Manual's; the names shortened to fit a row.
 */
export const SIC_GROUPS = {
  "01": "Agricultural Production - Crops", "02": "Agricultural Production - Livestock", "07": "Agricultural Services",
  "08": "Forestry", "09": "Fishing, Hunting & Trapping", "10": "Metal Mining", "12": "Coal Mining",
  "13": "Oil & Gas Extraction", "14": "Nonmetallic Minerals Mining", "15": "General Building Contractors",
  "16": "Heavy Construction", "17": "Special Trade Contractors", "20": "Food Products", "21": "Tobacco Products",
  "22": "Textile Mill Products", "23": "Apparel & Textile Products", "24": "Lumber & Wood Products",
  "25": "Furniture & Fixtures", "26": "Paper Products", "27": "Printing & Publishing", "28": "Chemical Products",
  "29": "Petroleum Refining", "30": "Rubber & Plastic Products", "31": "Leather Products",
  "32": "Stone, Clay, Glass & Concrete", "33": "Primary Metal Industries", "34": "Fabricated Metal Products",
  "35": "Industrial Machinery & Equipment", "36": "Electronic & Electrical Equipment", "37": "Transportation Equipment",
  "38": "Instruments & Related Products", "39": "Misc. Manufacturing", "40": "Railroad Transportation",
  "41": "Local & Suburban Transit", "42": "Trucking & Warehousing", "43": "U.S. Postal Service",
  "44": "Water Transportation", "45": "Air Transportation", "46": "Pipelines", "47": "Transportation Services",
  "48": "Communications", "49": "Electric, Gas & Sanitary Services", "50": "Wholesale - Durable Goods",
  "51": "Wholesale - Nondurable Goods", "52": "Building Materials & Garden Supply", "53": "General Merchandise Stores",
  "54": "Food Stores", "55": "Auto Dealers & Service Stations", "56": "Apparel & Accessory Stores",
  "57": "Furniture & Home Furnishings Stores", "58": "Eating & Drinking Places", "59": "Misc. Retail",
  "60": "Banks & Depository Institutions", "61": "Credit Institutions", "62": "Security & Commodity Brokers",
  "63": "Insurance Carriers", "64": "Insurance Agents & Brokers", "65": "Real Estate",
  "67": "Holding & Investment Offices", "70": "Hotels & Lodging", "72": "Personal Services", "73": "Business Services",
  "75": "Auto Repair & Services", "76": "Misc. Repair Services", "78": "Motion Pictures",
  "79": "Amusement & Recreation", "80": "Health Services", "81": "Legal Services", "82": "Educational Services",
  "83": "Social Services", "84": "Museums & Gardens", "86": "Membership Organizations",
  "87": "Engineering & Management Services", "88": "Private Households", "89": "Misc. Services",
  "91": "Executive & Legislative", "92": "Justice & Public Safety", "93": "Public Finance & Taxation",
  "94": "Human Resource Programs", "95": "Environmental & Housing Programs", "96": "Economic Programs",
  "97": "National Security", "99": "Nonclassifiable Establishments",
};

/** A 2-digit SIC group as Reports names it: "17 · Special Trade Contractors", or "SIC 66" for one not in the list. */
export const sicGroupLabel = (group) => (SIC_GROUPS[group] ? `${group} · ${SIC_GROUPS[group]}` : `SIC ${group}`);
