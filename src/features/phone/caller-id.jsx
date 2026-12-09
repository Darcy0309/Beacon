"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { lineNumberLabel } from "@/lib/phone-lines";
import { Select } from "@/components/ui/field";
import { previewCallerId } from "@/features/phone/caller-id-actions";

const KEY = "lighthouse.phone.callerId";
const AUTO = "";

/** The caller ID chosen in this browser ("" for Auto), kept between calls and visits. */
export function useCallerId() {
  const [value, setValue] = useState(AUTO);
  useEffect(() => {
    try {
      setValue(localStorage.getItem(KEY) ?? AUTO);
    } catch {
      // No storage (a private window): Auto.
    }
  }, []);
  const choose = (v) => {
    setValue(v);
    try {
      if (v) localStorage.setItem(KEY, v);
      else localStorage.removeItem(KEY);
    } catch {
      // Kept for this visit only.
    }
  };
  return [value, choose];
}

/**
 * Which number a call goes out from (Sean, Nov 2026: managers call all over the country from a local caller ID,
 * "changing it 2-3x per hour"): Auto, the local line in the area code of the lead's project (its office phone,
 * as Project Info shows), or any of the lines, picked here and kept until changed back. A list to search, in state
 * order (Dec 2026): typing a state, a place, an area code or digits of the number finds it.
 */
export default function CallerIdPicker({ value, onChange, leadId = null, disabled = false }) {
  const [lines, setLines] = useState([]);
  useEffect(() => {
    let gone = false;
    createClient().from("phone_lines").select("*").order("number").then(({ data }) => {
      if (!gone) setLines(data ?? []);
    }, () => {});
    return () => {
      gone = true;
    };
  }, []);
  // A pick that is no longer one of the lines reads as Auto.
  const current = lines.some((l) => l.number === value) ? value : AUTO;

  // The number the next call goes out from, as the call itself will pick it (Sean, Dec 2026: "how can he tell what
  // the # is for his local callerID", and a Wisconsin call that showed the company number with no 262 line listed).
  const [from, setFrom] = useState(null);
  useEffect(() => {
    let gone = false;
    previewCallerId({ leadId, requested: current || null }).then((r) => { if (!gone) setFrom(r); }, () => {});
    return () => {
      gone = true;
    };
  }, [leadId, current]);

  // In state order, by their labels ("NE", "WI (Kenosha/Waukesha)"), to find one on a list of ~90 (Sean, Dec 2026);
  // unlabelled ones after, by number.
  const byState = (a, b) => (a.label ? 0 : 1) - (b.label ? 0 : 1) || String(a.label ?? "").localeCompare(String(b.label ?? "")) || a.number.localeCompare(b.number);
  const local = lines.filter((l) => l.kind === "local").sort(byState);
  const others = lines.filter((l) => l.kind !== "local").sort(byState);
  const option = (l) => (
    // The place first, then the area codes it calls for (an overlay's line both: "402/531"), then the number: typing
    // a state ("WI"), a place, an area code or a number's digits finds it.
    <option key={l.number} value={l.number}>{[l.label, l.serves ? `${l.serves}/${l.area_code}` : l.area_code, lineNumberLabel(l.number)].filter(Boolean).join(" · ")}</option>
  );
  // No local line for the lead's project: said plainly, with the number it will show instead.
  const missing = from && from.how === "default" && from.areaCode;
  return (
    <div className="mt-2 flex flex-col items-center gap-0.5" data-caller-id>
      {lines.length ? (
        <label className="flex items-center justify-center gap-1.5 text-[0.7rem] text-muted-foreground">
          <span className="shrink-0">Call from</span>
          <Select value={current} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label="Caller ID for calls out" searchable
            title="Auto: the local number for the project's area code. Type a state, a place or an area code to find one."
            className="h-6 min-w-0 max-w-[14rem] rounded-md border border-[var(--panel-border)] bg-transparent px-1.5 text-[0.7rem] font-medium text-foreground"
            data-caller-id-select>
            <option value={AUTO}>Auto · the project&apos;s area code</option>
            {local.length ? <optgroup label="Local numbers">{local.map(option)}</optgroup> : null}
            {others.length ? <optgroup label="Company lines">{others.map(option)}</optgroup> : null}
          </Select>
        </label>
      ) : null}
      {from ? (
        <p className={missing ? "text-center text-[0.68rem] font-medium text-amber-500" : "text-center text-[0.68rem] text-muted-foreground"}
          data-caller-id-shows={from.number} data-caller-id-how={from.how}>
          {missing
            ? <>No {from.areaCode} number yet · they&apos;ll see <span className="tabular-nums">{lineNumberLabel(from.number)}</span></>
            : <>They&apos;ll see <span className="tabular-nums">{lineNumberLabel(from.number)}</span>{from.how === "project" ? ` · local to ${from.areaCode}` : ""}</>}
        </p>
      ) : null}
    </div>
  );
}
