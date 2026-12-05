// The front end's reasoning, checked without a browser.
//
// These are the small readings-out-loud that every screen depends on: how far
// somewhere is, what a place is called in a narrow row, which month a date
// falls in. Each has been wrong at some point, and each was wrong silently.
import assert from "node:assert/strict";
import {
  unitsForLocale, distance, shortName, plural, shortWhen, weekendDates, lines, kindOf,
  firstRunProgress,
  hasBeen, onBucketList, inView, bucketTally, tripListOrder, tripsToAsk, departureMonth, factsRecheck, briefCoverage, startingPoints, briefWithPlace,
} from "../public/lib.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

test("miles for the handful of places that use them, km for everyone else", () => {
  assert.equal(unitsForLocale("en-US"), "mi");
  assert.equal(unitsForLocale("en-us"), "mi");
  assert.equal(unitsForLocale("my-MM"), "mi");
  assert.equal(unitsForLocale("en-LR"), "mi");

  assert.equal(unitsForLocale("en-GB"), "km");
  assert.equal(unitsForLocale("de-DE"), "km");
  assert.equal(unitsForLocale("ja-JP"), "km");

  // "en-USX" is not a locale, but neither is it the United States; the point
  // is that the test anchors on the prefix rather than a bare substring.
  assert.equal(unitsForLocale("fr-CA"), "km", "not matched by 'en-us' anywhere inside");
  assert.equal(unitsForLocale(""), "km", "no locale at all still reads");
  assert.equal(unitsForLocale(undefined), "km");
});

test("a distance in the units asked for, with the thousands separated", () => {
  assert.equal(distance(0, "km"), "0 km");
  assert.equal(distance(1, "km"), "1 km");
  assert.equal(distance(8471, "km"), "8,471 km");

  assert.equal(distance(100, "mi"), "62 mi");
  assert.equal(distance(8471, "mi"), "5,264 mi");

  // Defaults to km rather than guessing, and rounds rather than showing 12
  // decimal places of a converted float.
  assert.equal(distance(42.4), "42 km");
  assert.equal(distance(42.6), "43 km");
});

test("a distance that is not a number comes out empty, not NaN", () => {
  // This matters: the map draws a hairline label with this string, and a pin
  // with no coordinates yet used to read "NaN km".
  for (const bad of [undefined, null, NaN, Infinity, "far", {}]) {
    assert.equal(distance(bad, "mi"), "", `${String(bad)} reads as nothing`);
  }
});

test("a place name narrowed down to the name", () => {
  assert.equal(shortName("Kyoto, Japan"), "Kyoto, Japan");

  // The author's own asides come off.
  assert.equal(shortName("Værøy, Norway (with Bodø as the hinge)"), "Værøy, Norway");
  assert.equal(shortName("Hakone — the ryokan one"), "Hakone");
  assert.equal(shortName("Hakone – the ryokan one"), "Hakone", "en dash too");

  assert.equal(shortName(""), "");
  assert.equal(shortName(null), "");
});

test("a name too long for the row loses its tail, not its middle", () => {
  const long = "Puerto Natales, Magallanes y de la Antártica Chilena, Chile";
  const short = shortName(long);
  assert.ok(short.length <= 27, `fits the row (${short.length} chars)`);
  assert.ok(short.startsWith("Puerto Natales"), `keeps the name: ${short}`);
  assert.ok(short.endsWith("…"), "and says that it was cut");

  // A long single word has nowhere better to cut, so it is cut.
  assert.equal(shortName("Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch").length, 26);
});

test("one trip and three trips", () => {
  assert.equal(plural(1, "trip", "trips"), "1 trip");
  assert.equal(plural(3, "trip", "trips"), "3 trips");
  assert.equal(plural(0, "trip", "trips"), "0 trips", "none is plural, in English");
  assert.equal(plural(1200, "mile", "miles"), "1,200 miles");
});

test("a date read in UTC, so it does not slip a month behind Greenwich", () => {
  assert.equal(shortWhen("2027-04-09"), "Apr 2027");
  assert.equal(shortWhen("2027-04"), "Apr 2027", "a month on its own reads the same");
  assert.equal(shortWhen("2027-01-01"), "Jan 2027");

  // The one that bit: midnight on the 1st, read in a zone behind UTC, is the
  // last day of the month before.
  assert.equal(shortWhen("2027-12-01"), "Dec 2027");
  assert.equal(shortWhen("2027-03-31"), "Mar 2027");
});

test("a date that is not one reads as nothing", () => {
  assert.equal(shortWhen("someday"), "");
  assert.equal(shortWhen(""), "");
  assert.equal(shortWhen(undefined), "");
});

test("a weekend written the way people say it", () => {
  assert.equal(weekendDates({ friday: "2026-10-16", sunday: "2026-10-18" }), "16–18 October");

  // Across a month boundary both months are named. Shortened to the Friday's
  // it read "30-1 October", and the reader had to work out which 1st.
  assert.equal(weekendDates({ friday: "2026-10-30", sunday: "2026-11-01" }), "30 October – 1 November");
  assert.equal(weekendDates({ friday: "2026-12-31", sunday: "2027-01-02" }), "31 December – 2 January");

  // And the digits are the calendar's, not the local zone's.
  assert.equal(weekendDates({ friday: "2027-01-01", sunday: "2027-01-03" }), "1–3 January");
});

test("a pasted block becomes its lines, trimmed, without the blanks", () => {
  assert.deepEqual(lines("Kyoto\nLisbon\n"), ["Kyoto", "Lisbon"]);
  assert.deepEqual(lines("  Kyoto  \n\n\n  Lisbon"), ["Kyoto", "Lisbon"]);
  assert.deepEqual(lines(""), []);
  assert.deepEqual(lines("   "), [], "whitespace alone is not a place");
  assert.deepEqual(lines(undefined), []);
  assert.deepEqual(lines("scuba diving in hawaii"), ["scuba diving in hawaii"]);
});

test("a pin kind this version has never heard of still draws", () => {
  const KINDS = { want: { colour: "amber" }, been: { colour: "ink" } };

  assert.equal(kindOf(KINDS, { kind: "been" }).colour, "ink");

  // This is the crash: a store written by a newer build held a kind this one
  // did not know, and reaching into the table for it took the whole map down.
  assert.equal(kindOf(KINDS, { kind: "dreaming" }).colour, "amber", "falls back to 'want'");
  assert.equal(kindOf(KINDS, {}).colour, "amber");
  assert.equal(kindOf(KINDS, undefined).colour, "amber", "and so does no pin at all");
  assert.equal(kindOf(KINDS, null).colour, "amber");
});

test("trips are listed by what is coming up and what is waiting on you", () => {
  const trips = [
    { id: "old-undated", status: "planned", createdAt: "2026-01-01" },
    { id: "new-undated", status: "planned", createdAt: "2026-09-01" },
    { id: "later", status: "planned", departure: "2027-06-01" },
    { id: "soon", status: "planned", departure: "2026-11-20" },
    { id: "asking", status: "interviewing", createdAt: "2026-10-21" },
    { id: "gone", status: "planned", departure: "2026-03-01" },
  ];
  assert.deepEqual(tripListOrder(trips, "2026-10-21").map((t) => t.id),
    ["soon", "later", "asking", "new-undated", "old-undated", "gone"]);
  assert.deepEqual(tripListOrder([], "2026-10-21"), []);
});

test("somewhere you have been is been, whatever kind of pin it is", () => {
  assert.equal(hasBeen({ kind: "been" }), true, "a been pin");
  assert.equal(hasBeen({ kind: "want", visited: { on: "2025-06" } }), true, "a want, ticked off");
  assert.equal(hasBeen({ kind: "trip", visited: { on: null } }), true, "a trip taken, month unknown");
  assert.equal(hasBeen({ kind: "want", visited: null }), false);
  assert.equal(hasBeen(null), false);
});

test("the bucket list is what you mean to go to and haven't", () => {
  for (const kind of ["want", "saved", "event", "trip"]) assert.equal(onBucketList({ kind }), true, kind);
  assert.equal(onBucketList({ kind: "want", visited: { on: "2025-06" } }), false, "ticked off leaves it");
  for (const kind of ["been", "home", "stay"]) assert.equal(onBucketList({ kind }), false, kind);
});

test("each view of the map shows its own pins, and home in all of them", () => {
  const pins = [
    { id: "h", kind: "home" }, { id: "b", kind: "been" }, { id: "w", kind: "want" },
    { id: "t", kind: "want", visited: { on: "2024-01" } }, { id: "s", kind: "stay" },
  ];
  const ids = (view) => pins.filter((p) => inView(p, view)).map((p) => p.id).join("");
  assert.equal(ids("all"), "hbwts");
  assert.equal(ids("been"), "hbt");
  assert.equal(ids("bucket"), "hw");
  assert.equal(ids("nonsense"), "hbwts", "an unknown view shows everything");
});

test("the tally counts been and to-go once each, and not home or basecamps", () => {
  assert.deepEqual(bucketTally([
    { kind: "home" }, { kind: "stay" }, { kind: "been" }, { kind: "want" }, { kind: "saved" },
    { kind: "event", visited: { on: "2025-01" } },
  ]), { been: 2, toGo: 2 });
  assert.deepEqual(bucketTally(), { been: 0, toGo: 0 });
});

test("a brand new account is read as a brand new account", () => {
  const p = firstRunProgress({ profile: {}, trips: [], feed: [], handPins: 0 });
  assert.equal(p.newcomer, true);
  assert.equal(p.done, 0);
  assert.equal(p.total, 4);
  assert.equal(p.next, "taste", "and taste is where it points first");

  // A state that has not finished loading must not read as a finished account.
  assert.equal(firstRunProgress({}).newcomer, true);
  assert.equal(firstRunProgress().newcomer, true);
});

test("any one thing done means they have started", () => {
  const started = [
    { profile: { derived: { tone: "slow" } } },
    { home: { name: "San Jose, CA" } },
    { handPins: 1 },
    { feed: [{ slug: "kyoto" }] },
    { trips: [{ id: "a" }] },
  ];
  for (const state of started) {
    const p = firstRunProgress(state);
    assert.equal(p.newcomer, false, `${JSON.stringify(state)} has started`);
    assert.ok(p.done >= 1);
  }
});

test("cards in the feed count as somewhere to go, as the server sends the feed", () => {
  // { cards, daily } - read as an array, its length was undefined.
  const p = firstRunProgress({ profile: { derived: {} }, home: {}, feed: { cards: [{ slug: "kyoto" }], daily: null } });
  assert.equal(p.steps.find((s) => s.id === "places").done, true);
  assert.equal(firstRunProgress({ feed: { cards: [] } }).steps.find((s) => s.id === "places").done, false);
});

test("the next step skips what is already done", () => {
  assert.equal(firstRunProgress({ profile: { derived: {} } }).next, "home");
  assert.equal(firstRunProgress({ profile: { derived: {} }, home: {} }).next, "places");
  assert.equal(firstRunProgress({ profile: { derived: {} }, home: {}, handPins: 3 }).next, "trip");
  assert.equal(
    firstRunProgress({ profile: { derived: {} }, home: {}, handPins: 3, trips: [{ id: "a" }] }).next,
    null,
    "and runs out when there is nothing left to suggest",
  );
});

test("an archived trip is not a trip you are planning", () => {
  // Somebody who filed their only trip away is back to having none, and the
  // step should say so rather than claiming credit for it.
  const filed = { trips: [{ id: "a", archivedAt: "2026-02-01T00:00:00Z" }] };
  assert.equal(firstRunProgress(filed).newcomer, true);

  const mixed = { trips: [{ id: "a", archivedAt: "2026-02-01T00:00:00Z" }, { id: "b" }] };
  assert.equal(firstRunProgress(mixed).steps.find((s) => s.id === "trip").done, true);
});

test("somebody well into the app is never shown a welcome", () => {
  // Three trips in and no home base is a choice, not an unfinished setup.
  const settled = { profile: { derived: {} }, trips: [{ id: "a" }, { id: "b" }, { id: "c" }], handPins: 20 };
  assert.equal(firstRunProgress(settled).newcomer, false);
  assert.equal(firstRunProgress(settled).next, "home", "though it still knows what is missing");
});

test("facts are offered a fresh check when missing, old, or for another month", () => {
  assert.equal(departureMonth("2027-06-01"), "June 2027", "the 1st is still June wherever this runs");
  const june = { checkedOn: "2027-05-01", forWhen: "June 2027", items: [{ claim: "x", sources: [] }] };
  assert.match(factsRecheck(null, "2027-06-10", "2027-05-02"), /Nothing was looked up/);
  assert.match(factsRecheck({ ...june, items: [] }, "2027-06-10", "2027-05-02"), /found nothing/);
  assert.equal(factsRecheck(june, "2027-06-10", "2027-05-31"), "", "thirty days is still fresh");
  assert.match(factsRecheck(june, "2027-06-10", "2027-06-01"), /31 days ago/);
  assert.equal(factsRecheck(june, "2027-10-02", "2027-05-02"), "Checked for June 2027; you now leave in October 2027.");
  assert.equal(factsRecheck(june, null, "2027-05-02"), "", "no date set is not a different month");
  assert.match(factsRecheck({ ...june, forWhen: "June, July" }, "2027-06-10", "2027-05-02"), /Checked for June, July/, "best months aren't a date");
  const unrecorded = { checkedOn: june.checkedOn, items: june.items };
  assert.equal(factsRecheck(unrecorded, "2027-10-02", "2027-05-02"), "", "facts from before the month was kept are judged on age alone");
});

const covered = (text) => Object.fromEntries(briefCoverage(text).map((p) => [p.key, p.met ? (p.partly ? "partly" : "yes") : "no"]));

test("a brief shows what it covers and what it leaves out", () => {
  assert.deepEqual(covered("Ten days in November, lots of walking and good food. Somewhere quiet, maybe Japan?"),
    { when: "yes", length: "yes", where: "partly", days: "yes", why: "no", ruin: "no" });
  assert.deepEqual(covered("A week in Lisbon in March because I finally finished my thesis. It's wasted if every day is a museum."),
    { when: "yes", length: "yes", where: "yes", days: "yes", why: "yes", ruin: "yes" });
});

test("a month is not a place", () => {
  assert.equal(covered("Ten days in November").where, "no");
  assert.equal(covered("Ten days in Japan").where, "yes");
});

test("a line started from a part's stem counts once it is finished", () => {
  assert.equal(covered("Ten days in Japan. Why now: ").why, "no");
  assert.equal(covered("Ten days in Japan. Why now: I've had a loud year.").why, "yes");
  assert.equal(covered("Ten days in Japan. It's wasted if every day is a queue.").ruin, "yes");
});

test("a place picked from the feed counts as settled", () => {
  assert.equal(covered("Somewhere like Kiso, Japan.").where, "yes");
});

test("an empty brief covers nothing", () => {
  assert.ok(briefCoverage("").every((p) => !p.met));
});

const card = (slug, photo = true) => ({ slug, name: slug, ...(photo ? { photo: { id: `${slug}.jpg` } } : {}) });

test("starting points have a photo, skip what was dismissed, and put pinned ones first", () => {
  const cards = [card("a"), card("b", false), card("c"), card("d"), card("e")];
  const picks = startingPoints(cards, { day: "2026-11-19", skip: new Set(["c"]), pinned: new Set(["e"]) }).map((c) => c.slug);
  assert.equal(picks.length, 3);
  assert.equal(picks[0], "e");
  assert.ok(!picks.includes("b") && !picks.includes("c"));
});

test("starting points hold still within a day and change between days", () => {
  const cards = "abcdefghijkl".split("").map((x) => card(x));
  const on = (day) => startingPoints(cards, { day }).map((c) => c.slug).join("");
  assert.equal(on("2026-11-19"), on("2026-11-19"));
  assert.ok(["2026-11-20", "2026-11-21", "2026-11-22"].some((d) => on(d) !== on("2026-11-19")));
});

test("a place goes into the brief once, and a second one replaces it", () => {
  assert.equal(briefWithPlace("", "Suðuroy, Faroe Islands"), "Somewhere like Suðuroy, Faroe Islands. ");
  const once = briefWithPlace("Ten days in November", "Kiso, Japan");
  assert.equal(once, "Ten days in November. Somewhere like Kiso, Japan. ");
  assert.equal(briefWithPlace(once, "Gjógv, Faroe Islands"), "Ten days in November. Somewhere like Gjógv, Faroe Islands.");
});

test("the top of Trips asks about trips that ended, trips left half-started, and plans with no date", () => {
  const today = "2026-11-26";
  const t = (id, more) => ({ id, status: "planned", createdAt: "2026-10-01T00:00:00Z", ...more });
  const trips = [
    t("went", { departure: "2026-11-10", tripLength: 5 }), // last day 14 Nov
    t("going", { departure: "2026-11-24", tripLength: 5 }), // still on it
    t("logged", { departure: "2026-10-01", tripLength: 3, logged: true }),
    t("stuck", { status: "interviewing", createdAt: "2026-10-21T00:00:00Z" }),
    t("fresh", { status: "ready", createdAt: "2026-11-25T00:00:00Z" }),
    t("later", { suggestedDeparture: { date: "2027-09-20" } }),
    t("sooner", { suggestedDeparture: { date: "2027-03-12" } }),
    t("noseason", {}),
    t("shelved", { suggestedDeparture: { date: "2027-01-01" }, archivedAt: "2026-11-01" }),
  ];
  const ask = tripsToAsk(trips, today);
  assert.deepEqual(ask.howDidItGo.map((x) => x.id), ["went"]);
  assert.equal(ask.howDidItGo[0].endsOn, "2026-11-14");
  assert.deepEqual(ask.unfinished.map((x) => x.id), ["stuck"], "a day-old draft is not stuck");
  const cut = tripsToAsk([t("cut", { status: "ready", createdAt: "2026-11-26T08:00:00Z", buildCutOff: "2026-11-26T09:00:00Z" }),
    t("busy", { status: "ready", createdAt: "2026-10-01T00:00:00Z", building: true })], today);
  assert.deepEqual(cut.unfinished.map((x) => x.id), ["cut"], "cut off: asked at once; being written now: left alone");
  assert.deepEqual(ask.undated.map((x) => x.id), ["sooner", "later"], "soonest window first, set-aside left out");
  assert.deepEqual(tripsToAsk([t("one", { suggestedDeparture: { date: "2027-01-01" } })], today).undated, [], "one plan is not a choice");
  assert.deepEqual(tripsToAsk([], today), { howDidItGo: [], unfinished: [], undated: [] });
});

test("facts checked for a guessed passport are worth checking again once one is named", () => {
  const facts = { checkedOn: "2026-11-20", forWhen: "", items: [{ claim: "x" }] };
  assert.equal(factsRecheck(facts, null, "2026-11-27"), "", "no passport named, nothing to say");
  assert.match(factsRecheck(facts, null, "2026-11-27", "Indian"), /^Checked before you said which passport/);
  assert.match(factsRecheck({ ...facts, passport: "British" }, null, "2026-11-27", "Indian"), /British passport; you've since said Indian/);
  assert.equal(factsRecheck({ ...facts, passport: "Indian" }, null, "2026-11-27", "Indian"), "");
});

console.log(failures ? `\n${failures} failing\n` : "\nlib: all good\n");
process.exit(failures ? 1 : 0);
