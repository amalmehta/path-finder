// Searching an order for the trips that you could actually fly.
import assert from "node:assert/strict";
import { planCourse, explainCourse, legCost, kmBetween, DEFAULT_WEIGHTS } from "../server/course.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};
const TODAY = new Date("2026-10-04T00:00:00Z");
const day = (iso) => Date.parse(`${iso}T00:00:00Z`);

console.log("\ncourse\n");

const trip = (id, destination, lat, lng, months, extra = {}) => ({
  id, destination, lat, lng, months,
  tripLength: 10, leadDays: 30, permits: [], headline: "", season: "",
  ...extra,
});

// Two Septembers in the North Atlantic and one March in Patagonia: enough that
// a route has to choose, and small enough to check by hand.
const TRIPS = [
  trip("fo", "Suðuroy, Faroes", 62.01, -6.78, [9]),
  trip("no", "Værøy, Lofoten", 67.28, 14.40, [9, 10]),
  trip("cl", "Torres del Paine", -51.72, -72.4, [3], { tripLength: 13, permits: ["Campsite"] }),
];

test("the course never has you in two places at once", () => {
  const out = planCourse(TRIPS, { today: TODAY });
  assert.ok(out.legs.length, "a course came back");
  let home = null;
  for (const leg of out.legs) {
    const start = day(leg.on);
    if (home !== null) {
      assert.ok(start >= home, `${leg.to.name} starts ${leg.on}, before you are home from the leg before`);
    }
    home = start + leg.nights * 86400000;
  }
});

test("the course runs forward in time", () => {
  // The first version of this drew the trips in ranking order, which is a
  // preference list: it ran Mar 2028, then Sep 2027, then Nov 2027. Every leg
  // drew and every distance was right, and the course was still a lie.
  const out = planCourse(TRIPS, { today: TODAY, start: { name: "Edinburgh", lat: 55.95, lng: -3.19 } });
  const dates = out.legs.map((l) => l.on);
  assert.deepEqual(dates, [...dates].sort(), `went backwards: ${dates.join(" -> ")}`);
});

test("no trip is moved outside the months it can run", () => {
  const out = planCourse(TRIPS, { today: TODAY });
  const byId = new Map(TRIPS.map((t) => [t.id, t]));
  for (const leg of out.legs) {
    const month = new Date(`${leg.on}T00:00:00Z`).getUTCMonth() + 1;
    assert.ok(byId.get(leg.to.id).months.includes(month), `${leg.to.name} put in month ${month}`);
  }
});

test("every trip is visited once, and only once", () => {
  const out = planCourse(TRIPS, { today: TODAY });
  assert.equal(out.order.length, TRIPS.length);
  assert.equal(new Set(out.order).size, TRIPS.length);
  assert.ok(out.complete);
});

test("asking for fewer stops gets fewer stops, and the best of them", () => {
  const two = planCourse(TRIPS, { today: TODAY, length: 2 });
  assert.equal(two.order.length, 2);
  // Patagonia is a continent away from both of the others, so a two-stop course
  // has no reason to include it.
  assert.ok(!two.order.includes("cl"), `got ${two.order.join(", ")}`);
});

test("a start pin puts a leg in front of the first trip", () => {
  const from = { id: "home", name: "Edinburgh", lat: 55.95, lng: -3.19 };
  const withStart = planCourse(TRIPS, { today: TODAY, start: from });
  const without = planCourse(TRIPS, { today: TODAY });
  assert.equal(withStart.legs.length, TRIPS.length, "every trip is flown to");
  assert.equal(without.legs.length, TRIPS.length - 1, "without a start, the first trip is where you begin");
  assert.equal(withStart.legs[0].from.name, "Edinburgh");
  assert.equal(without.head.name, without.legs[0].from.name);
});

test("where you leave from changes which way round the course runs", () => {
  // Same three trips, opposite corners of the planet to start from.
  const north = planCourse(TRIPS, { today: TODAY, start: { name: "Reykjavik", lat: 64.1, lng: -21.9 } });
  const south = planCourse(TRIPS, { today: TODAY, start: { name: "Punta Arenas", lat: -53.2, lng: -70.9 } });
  assert.notEqual(north.legs[0].to.id, south.legs[0].to.id, "the first hop should follow the start");
  assert.equal(south.legs[0].to.id, "cl", "from Patagonia, the Patagonian trip is the near one");
});

test("character decides when distance cannot", () => {
  // Two trips on the same pin in the same month: geography and timing are
  // identical, so the only thing left to separate them is what they are like.
  const base = { lat: 67.28, lng: 14.4, months: [9], tripLength: 7, leadDays: 30, permits: [], season: "" };
  const pair = [
    trip("start", "Start", 67.28, 14.4, [8], { ...base, months: [8], headline: "One guided ridge day that hurts, carrying everything." }),
    { ...base, id: "hard", destination: "Hard", headline: "One guided ridge day that hurts, carrying everything you need." },
    { ...base, id: "soft", destination: "Soft", headline: "Three days of warm water asking nothing of you, from one beach studio you never move out of." },
  ];
  const out = planCourse(pair, { today: TODAY, length: 2, weights: { geo: 1, vibe: 2, wait: 0.1 } });
  assert.equal(out.order[1], "hard", `a hard week should follow a hard week, got ${out.order.join(", ")}`);
});

test("a leg flown from a map pin has no character gap, rather than a gap of zero", () => {
  // A pin is a place, not a trip. Scoring the jump as 0 made the panel say
  // "much the same trip" about leaving Kyoto for east Greenland.
  const from = { id: "home", name: "Kyoto", lat: 35.0, lng: 135.8 };
  const out = planCourse(TRIPS, { today: TODAY, start: from });
  assert.equal(out.legs[0].vibeGap, null, "the first leg has nothing to compare to");
  for (const leg of out.legs.slice(1)) {
    assert.ok(typeof leg.vibeGap === "number", `${leg.to.name} should carry a gap`);
  }
  const steps = explainCourse(TRIPS, { today: TODAY, start: from }).steps;
  assert.equal(steps[0].vibeGap, null);
});

test("a leg costs nothing when it goes nowhere, changes nothing and waits for nothing", () => {
  const here = { lat: 10, lng: 10 };
  const cost = legCost(here, here, { fromVibe: null, toVibe: null, waitDays: 0 });
  assert.equal(cost.total, 0);
  assert.equal(cost.km, 0);
});

test("distance is the great-circle one, not a straight line on a flat map", () => {
  // London to New York, which no one disputes.
  assert.ok(Math.abs(kmBetween({ lat: 51.5, lng: -0.13 }, { lat: 40.71, lng: -74 }) - 5570) < 40);
  // Either side of the dateline is a short hop, not a trip round the world.
  assert.ok(kmBetween({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 }) < 120);
});

test("it reports what it turned down, and says so honestly when it was second", () => {
  const out = explainCourse(TRIPS, { today: TODAY });
  assert.equal(out.steps.length, out.order.length);
  for (const step of out.steps) {
    assert.ok(step.considered >= 1);
    assert.ok(step.rank >= 1 && step.rank <= step.considered);
    // A step cannot both have beaten the field and have been passed over.
    assert.ok(!(step.runnerUp && step.passedOver), `${step.name} claims both`);
    if (step.rank === 1 && step.considered > 1 && !step.opening) {
      assert.ok(step.runnerUp, `${step.name} ranked first but names nothing it beat`);
      assert.ok(step.runnerUp.lostBy >= 0, "a winner cannot win by a negative margin");
    }
    if (step.rank > 1) {
      assert.ok(step.passedOver, `${step.name} ranked ${step.rank} but names nothing cheaper`);
      assert.ok(step.passedOver.cheaperBy > 0, "something passed over must have been cheaper");
    }
  }
});

test("the working counts what it actually did", () => {
  const out = explainCourse(TRIPS, { today: TODAY });
  assert.equal(out.stats.trips, 3);
  assert.equal(out.stats.orders, 6, "3 trips in order is 3! = 6");
  assert.ok(out.stats.examined > 0);
  assert.equal(explainCourse(TRIPS, { today: TODAY, length: 2 }).stats.orders, 6, "3x2 = 6");
});

test("trips with no season or no place are left out rather than guessed at", () => {
  const out = planCourse([
    ...TRIPS,
    trip("nowhere", "Unplaced", null, null, [5]),
    trip("whenever", "No season", 10, 10, []),
  ], { today: TODAY });
  assert.equal(out.order.length, 3);
  assert.ok(!out.order.includes("nowhere") && !out.order.includes("whenever"));
});

test("one trip, or none, does not crash", () => {
  assert.deepEqual(planCourse([], { today: TODAY }).legs, []);
  const one = planCourse([TRIPS[0]], { today: TODAY });
  assert.equal(one.legs.length, 0, "nowhere to fly to");
  assert.equal(one.order.length, 1);
});

test("the default weights are the ones the panel is explained with", () => {
  // The panel says a leg was decided "on distance" or "on character", and that
  // sentence is only true if it was costed with these.
  assert.deepEqual(DEFAULT_WEIGHTS, { geo: 1, vibe: 0.75, wait: 0.5 });
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
