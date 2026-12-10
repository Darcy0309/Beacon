/**
 * What a delivery address gets (Sean, Dec 2026: "Most of Mike's clients don't like to get the lead emails and only the
 * appointments… some clients only want their producers to get leads and not the appts"): leads and appointments,
 * leads only, or appointments only; a project's delivery emails by its setting, each producer by theirs.
 *
 *   node tests/run.mjs tests/unit/delivers.test.mjs
 */
import { check, finish, section } from "../support/assert.mjs";
import { DELIVERS, delivers, deliveryKind, wantsDelivery } from "../../src/lib/delivers.js";
import { cleanProducers, producerAddresses } from "../../src/lib/project-info.js";
import { schemas, validate } from "../../src/lib/validate.js";

const is = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

section("The choice");
is("three, both first", DELIVERS.map(([k]) => k), ["both", "leads", "appointments"]);
is("kept as one of them, else both", [delivers("leads"), delivers("appointments"), delivers(""), delivers(null), delivers("texts")], ["leads", "appointments", "both", "both", "both"]);

section("Who wants what");
is("both: everything", [wantsDelivery("both", "leads"), wantsDelivery("both", "appointments")], [true, true]);
is("leads only", [wantsDelivery("leads", "leads"), wantsDelivery("leads", "appointments")], [true, false]);
is("appointments only", [wantsDelivery("appointments", "leads"), wantsDelivery("appointments", "appointments")], [false, true]);
is("unset (a project or producer from before): everything", [wantsDelivery(undefined, "leads"), wantsDelivery(null, "appointments")], [true, true]);
check("no kind given: everyone", wantsDelivery("leads", null) && wantsDelivery("appointments", null));

section("What a delivery is");
is("a call that made a lead", deliveryKind({ effect: "promote", appointmentId: 7 }), "leads");
is("one that set, confirmed, moved or cancelled an appointment",
  ["appointment", "confirm", "not_confirmed", "reschedule", "appointment_invalid"].map((effect) => deliveryKind({ effect })), Array(5).fill("appointments"));
is("sent again by hand: an appointment if it has one, else a lead", [deliveryKind({ appointmentId: 7 }), deliveryKind({})], ["appointments", "leads"]);

section("Producers");
const producers = cleanProducers([
  { first: "Josh", email: "josh@agency.test", leads: true },
  { first: "Amy", email: "amy@agency.test", leads: true, gets: "leads" },
  { first: "Bo", email: "bo@agency.test", leads: true, gets: "appointments" },
  { first: "Cy", email: "cy@agency.test", leads: false, gets: "leads" },
]);
is("each keeps their choice (both unless set)", producers.map((p) => p.gets), ["both", "leads", "appointments", "leads"]);
is("a lead: to those getting leads", producerAddresses(producers, "leads"), ["josh@agency.test", "amy@agency.test"]);
is("an appointment: to those getting appointments", producerAddresses(producers, "appointments"), ["josh@agency.test", "bo@agency.test"]);
is("never one not ticked", producerAddresses(producers).includes("cy@agency.test"), false);

section("The forms take it");
const only = (v) => validate({ delivers: v }, { delivers: schemas.project.delivers }).errors.delivers ?? null;
check("a project's: the three, or left out", !only("appointments") && !only("") && Boolean(only("nope")));

finish("what delivery emails get");
