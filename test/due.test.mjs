// What is due across trips, including a plan with no date whose offered
// date's first booking is coming up.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-due-"));
process.env.PATH_FINDER_DATA_DIR = dir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

// Sixty days out, named the way a plan's season names it: "20 January".
const ahead = new Date(Date.now() + 60 * 86400000);
const season = `${ahead.getUTCDate()} ${ahead.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })}`;
const plan = (id, extra = {}) => ({
  id, destination: `Place ${id}`, status: "planned", qa: [], createdAt: "2026-10-01T00:00:00Z",
  itinerary: { title: `Trip ${id}`, season, tripLength: 3, days: [{ day: 1 }, { day: 2 }, { day: 3 }],
    bookNow: [{ item: "The one boat", whenToBook: "6 weeks", kind: "booking" }] },
  ...extra,
});
fs.writeFileSync(path.join(dir, "store.json"), JSON.stringify({ trips: [plan("a")] }));

const { tripsDue, departureTrouble } = await import("../server/trips.js");
const { load } = await import("../server/store.js");

test("a plan with no date says when its offered date has to be chosen by", () => {
  const due = tripsDue(load());
  assert.equal(due.length, 1);
  const [line] = due[0].items;
  assert.equal(line.kind, "date");
  assert.match(line.item, /^Choose a date: leaving \d+ \w+ \d{4} needs its first booking by then/);
  assert.equal(line.stage, "month", "about eighteen days out");
});

test("once it has a date, the plan's own bookings are what is due", () => {
  load().trips[0].departure = ahead.toISOString().slice(0, 10);
  const [line] = tripsDue(load())[0].items;
  assert.equal(line.item, "The one boat");
});

test("a permit whose window has shut says the trip can't run then, and when it next can", () => {
  const leaving = ahead.toISOString().slice(0, 10);
  const trip = plan("p", { departure: leaving, itinerary: { ...plan("p").itinerary,
    bookNow: [{ item: "The trek permit", whenToBook: "6 months", kind: "permit" }] } });
  const [gone] = departureTrouble(trip, load()).filter((x) => x.kind === "window-gone");
  assert.ok(gone, "said");
  assert.match(gone.says, /^The window for “The trek permit” shut on /);
  assert.match(gone.says, /this trip can't run on /);
  assert.ok(gone.moveTo > leaving, "a later date that can still be booked");
});

test("once the permit is ticked off, it says nothing", () => {
  const leaving = ahead.toISOString().slice(0, 10);
  const trip = plan("q", { departure: leaving, booked: { "the-trek-permit": "2026-01-01" }, itinerary: { ...plan("q").itinerary,
    bookNow: [{ item: "The trek permit", whenToBook: "6 months", kind: "permit" }] } });
  assert.equal(departureTrouble(trip, load()).filter((x) => x.kind === "window-gone").length, 0);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\n${failures} failing\n` : "\ndue: all good\n");
process.exit(failures ? 1 : 0);
