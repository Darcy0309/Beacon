// What a delivery address gets emailed (Sean, Dec 2026: "Most of Mike's clients don't like to get the lead emails and only
// the appointments… some clients only want their producers to get leads and not the appts"): each project's delivery
// emails, and each producer ticked in Project Info, get leads and appointments, leads only, or appointments only.

/** The choices, as kept ('both' unless set) and as said. */
export const DELIVERS = [
  ["both", "Leads and appointments"],
  ["leads", "Leads only"],
  ["appointments", "Appointments only"],
];

/** A choice as kept: one of DELIVERS, else 'both'. */
export const delivers = (v) => (DELIVERS.some(([k]) => k === v) ? v : "both");

/** Whether an address set to `setting` gets a delivery of `kind` ('leads' or 'appointments'; null: anything). */
export const wantsDelivery = (setting, kind) => !kind || delivers(setting) === "both" || delivers(setting) === kind;

/**
 * What a delivery is: 'leads' for one a call made a lead (effect 'promote'); 'appointments' for one an appointment was
 * set, confirmed, rescheduled or cancelled by, or (sent again by hand) a name with an appointment; else 'leads'.
 */
export const deliveryKind = ({ effect = null, appointmentId = null } = {}) =>
  effect === "promote" ? "leads"
    : ["appointment", "confirm", "not_confirmed", "reschedule", "appointment_invalid"].includes(effect) || appointmentId ? "appointments" : "leads";
