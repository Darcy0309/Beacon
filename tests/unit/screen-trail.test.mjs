import assert from "node:assert/strict";
import { MAX_SCREENS, arrive, ourAddress, readTrail } from "../../src/lib/screen-trail.js";

const urls = (t) => t.map((s) => s.url).join(" ");
let t = arrive([], { path: "/projects", url: "/projects" });
t = arrive(t, { path: "/projects", url: "/projects?rep=all" });
assert.equal(urls(t), "/projects?rep=all", "a filter is the same screen, its address kept up");
t[0].kept.search = "elliott";
t = arrive(t, { path: "/projects/5", url: "/projects/5" });
t = arrive(t, { path: "/calendar", url: "/calendar?d=2026-12-01" });
t = arrive(t, { path: "/calendar", url: "/calendar?d=2027-01-01" });
assert.equal(urls(t), "/projects?rep=all /projects/5 /calendar?d=2027-01-01", "months stepped through are one screen");
const back = arrive(t, { path: "/projects/5", url: "/projects/5", back: true });
assert.equal(urls(back), "/projects?rep=all /projects/5", "gone back to: what came after is dropped");
const list = arrive(back, { path: "/projects", url: "/projects?rep=all", back: true });
assert.equal(list[0].kept.search, "elliott", "…with what it kept");
assert.equal(urls(arrive(back, { path: "/projects", url: "/projects" })), "/projects?rep=all /projects/5 /projects", "opened afresh, it is a new screen: Back goes to the project");
assert.equal(arrive(list, { path: "/projects", url: "/projects?rep=all" }), list, "nothing changed, nothing new");
let long = [];
for (let i = 0; i < 50; i++) long = arrive(long, { path: `/leads/${i}`, url: `/leads/${i}` });
assert.equal(long.length, MAX_SCREENS);

// Only our own addresses, whatever the tab's storage holds.
for (const bad of ["//evil.test", "https://evil.test", "javascript:alert(1)", "/\\evil.test", "", null]) assert.equal(ourAddress(bad), false, String(bad));
assert.equal(readTrail('[{"path":"/a","url":"//evil.test"},{"path":"/b","url":"/b?x=1"}]').length, 1);
assert.deepEqual(readTrail("not json"), []);
console.log("screen-trail: ok");
