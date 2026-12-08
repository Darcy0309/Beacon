// The date and who at the start of each new note line ("10/8/26 seanf: "),
// so a lead's notes read as a trail of who wrote what, when. Pure, for the
// note boxes and the tests.

import { todayIn, todayIso } from "./dates.js";

/**
 * "10/8/26 kmillar:" — the day is the business's (`timeZone`), the name the first initial and last name on the user
 * (Sean, Dec 2026: a manager whose name changed on marrying still showed as the username from her old email); the
 * username only when there's no name.
 */
export function noteStamp(user, timeZone) {
  const [y, m, d] = (timeZone ? todayIn(timeZone) : todayIso()).split("-");
  const first = String(user?.first_name ?? "").trim();
  const last = String(user?.last_name ?? "").trim();
  const name = last ? `${first.slice(0, 1)}${last}` : first;
  const who = (name || user?.username || "me").toLowerCase().replace(/\s+/g, "");
  return `${Number(m)}/${Number(d)}/${y.slice(2)} ${who}:`;
}

/** The notes with a new line begun under them, stamped: what to add goes after it. */
export function withNewLine(value, stamp) {
  const text = String(value ?? "").replace(/\s+$/, "");
  return text ? `${text}\n${stamp} ` : `${stamp} `;
}

/** A new line that was begun but never written in says nothing: it goes. */
export function dropEmptyLine(value, stamp) {
  const text = String(value ?? "");
  const escaped = stamp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(^|\\n)${escaped}\\s*$`), "");
}
