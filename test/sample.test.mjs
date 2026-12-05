// The sample store opens: every screen's data can be worked out from it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-sample-"));
fs.copyFileSync(new URL("../samples/store.json", import.meta.url), path.join(dir, "store.json"));
process.env.PATH_FINDER_DATA_DIR = dir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
process.env.ANTHROPIC_API_KEY = "";

const { load } = await import("../server/store.js");
const { tripsDue, departureOffers, publicTrip, bookingsFor } = await import("../server/trips.js");
const { buildMap } = await import("../server/map.js");
const { searchPlans } = await import("../server/search.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

test("it reads as a store, nothing in it lost to the migration", () => {
  const s = load();
  assert.equal(s.trips.length, 2);
  assert.equal(s.profile.derived.travelerType, "Slow walker of edges");
  assert.equal(s.settings.apiKey, null, "no key in it, ever");
});

test("the trips, their bookings and dates work out", () => {
  const s = load();
  for (const t of s.trips) {
    assert.ok(publicTrip(t).itinerary.days.length >= 3);
    assert.ok(bookingsFor(t).length >= 2);
  }
  assert.equal(departureOffers(s).size, 2, "both undated plans are offered a date");
  tripsDue(s);
});

test("the map places every pin, and search finds words inside the plans", () => {
  const map = buildMap();
  assert.equal(map.unplaced.length, 0);
  assert.ok(searchPlans(load().trips, "ferry").length > 0);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\n${failures} failing\n` : "\nsample: all good\n");
process.exit(failures ? 1 : 0);
