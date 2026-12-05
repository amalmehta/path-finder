// What a plan sits near, the plan as a maps file, its cost in one currency,
// and the lists that offer what is still open and what nobody has touched.
// Run with: npm test
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { nearPins, overlaps, planKml, directionsUrl } = await import("../server/nearby.js");
const { parseEcb } = await import("../server/rates.js");
const { parseCost, convertCost, costText, homeCurrency, stillOpen, untouchedPlans } = await import("../public/lib.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const bodo = { name: "Bodø", lat: 67.28, lng: 14.40, nights: 1, whyHere: "The ferry." };
const vaeroy = { name: "Værøy", lat: 67.66, lng: 12.68, nights: 4, whyHere: "The cliffs." };
const reine = { name: "Reine", lat: 67.93, lng: 13.09, nights: 3, whyHere: "The walls." };
const plan = (id, basecamps, extra = {}) => ({ id, destination: id, itinerary: { title: `Plan ${id}`, basecamps, days: [
  { day: 1, theme: "Arrive" }, { day: 2, theme: "The bird cliffs" }, { day: 3, theme: "Wait for weather" },
] }, ...extra });

console.log("\nnearby, maps, costs\n");

test("pins within reach of a base, nearest first, the base itself left out", () => {
  const pins = [
    { id: "pin:1", name: "Reine", lat: 67.93, lng: 13.09, yourNote: "The walls at dawn" },
    { id: "pin:2", name: "Bodø", lat: 67.28, lng: 14.40 },
    { id: "pin:3", name: "Kyoto", lat: 35.0, lng: 135.7 },
    { id: "pin:4", name: "Nowhere", lat: null, lng: null },
  ];
  const near = nearPins(plan("v", [bodo, vaeroy]), pins);
  assert.deepEqual(near.map((p) => p.name), ["Reine"]);
  assert.equal(near[0].base, "Værøy");
  assert.ok(near[0].km > 20 && near[0].km < 50, `about 33 km, got ${near[0].km}`);
  assert.equal(near[0].note, "The walls at dawn");
  assert.deepEqual(nearPins(plan("x", []), pins), [], "a plan with no placed base is near nothing");
});

test("two plans that stay on the same ground say so; a plan set aside does not count", () => {
  const a = plan("a", [bodo, vaeroy]);
  const b = plan("b", [{ ...bodo, name: "Bodø" }, reine]);
  const c = plan("c", [{ name: "Kyoto", lat: 35, lng: 135.7 }]);
  const d = plan("d", [bodo], { archivedAt: "2026-11-01" });
  const o = overlaps(a, [a, b, c, d]);
  assert.deepEqual(o.map((x) => x.id), ["b"]);
  assert.equal(o[0].here, "Bodø");
  assert.equal(o[0].km, 0);
  const copy = plan("e", [vaeroy], { copyOf: "a" });
  assert.equal(overlaps(a, [copy])[0].copy, true, "a copy is said to be one");
});

test("the plan as KML: each base with its nights and days, the route, the pins nearby", () => {
  const kml = planKml(plan("v", [bodo, vaeroy]), [{ name: "Reine & Hamnøy", lat: 67.93, lng: 13.09, km: 33, base: "Værøy", note: "" }]);
  assert.ok(kml.startsWith("<?xml"), "a file a maps app opens");
  assert.ok(kml.includes("<name>1. Bodø</name>") && kml.includes("<name>2. Værøy</name>"), "bases in order");
  assert.ok(kml.includes("Day 1: Arrive"), "the first base holds day 1");
  assert.ok(kml.includes("Day 2: The bird cliffs"), "the next base holds the days after");
  assert.ok(kml.includes("<LineString>"), "the route between them");
  assert.ok(kml.includes("Reine &amp; Hamnøy"), "names are escaped");
  assert.ok(kml.includes("14.4,67.28,0"), "longitude first, as KML wants");
});

test("directions open in Google Maps with the bases in order", () => {
  const url = new URL(directionsUrl(plan("v", [bodo, vaeroy, reine])));
  assert.equal(url.searchParams.get("origin"), "67.28,14.4");
  assert.equal(url.searchParams.get("destination"), "67.93,13.09");
  assert.equal(url.searchParams.get("waypoints"), "67.66,12.68");
  assert.ok(directionsUrl(plan("o", [bodo])).includes("/maps/search/"), "one base is a place, not a route");
  assert.equal(directionsUrl(plan("n", [])), null);
});

test("a cost is read from a plan's own words, the first sum it names", () => {
  assert.deepEqual(parseCost("Roughly 12,000–15,000 DKK (1,600–2,000 EUR) all in per person"), { lo: 12000, hi: 15000, cur: "DKK" });
  assert.deepEqual(parseCost("≈ 900–1,000 USD (≈830–920 EUR) for four days"), { lo: 900, hi: 1000, cur: "USD" });
  assert.deepEqual(parseCost("~4,100 EUR all-in, or ~3,890 EUR if you cut a day"), { lo: 4100, hi: 4100, cur: "EUR" });
  assert.deepEqual(parseCost("€2,400 per person"), { lo: 2400, hi: 2400, cur: "EUR" });
  assert.deepEqual(parseCost("NZ$3k–4k"), { lo: 3000, hi: 4000, cur: "NZD" });
  assert.equal(parseCost("Moderate"), null, "no sum, no guess");
  assert.equal(parseCost("12 days"), null, "a number with no currency is not a cost");
});

test("converted at the day's rate and rounded to look like the estimate it is", () => {
  const fx = { base: "EUR", rates: { USD: 1.0957, DKK: 7.4737 } };
  assert.equal(costText(convertCost(parseCost("12,000–15,000 DKK"), fx, "USD")), "≈ 1,750–2,200 USD");
  assert.equal(costText(convertCost(parseCost("~740 USD"), fx, "USD")), "≈ 740 USD");
  assert.equal(costText(convertCost(parseCost("~740 USD"), fx, "EUR")), "≈ 680 EUR");
  assert.equal(convertCost(parseCost("1,000 XYZ"), fx, "USD"), null, "no rate, no number");
  assert.equal(homeCurrency("San Jose, CA"), "USD");
  assert.equal(homeCurrency("Edinburgh, Scotland"), "GBP");
  assert.equal(homeCurrency("Lisbon"), "EUR");
});

test("the ECB's daily file read into rates against the euro", () => {
  const xml = `<gesmes:Envelope><Cube><Cube time='2026-11-27'><Cube currency='USD' rate='1.0957'/><Cube currency='DKK' rate='7.4737'/></Cube></Cube></gesmes:Envelope>`;
  assert.deepEqual(parseEcb(xml), { base: "EUR", date: "2026-11-27", rates: { USD: 1.0957, DKK: 7.4737 } });
  assert.equal(parseEcb("<html>maintenance</html>"), null);
});

test("ten days out, what is still open; nothing said further off, after leaving, or with nothing open", () => {
  const trip = {
    departure: "2027-03-10", itinerary: { packing: ["Boots", "Shell", "Cash"] }, packed: { Boots: true },
    bookings: [{ item: "Ferry", bookedAt: null }, { item: "Room", bookedAt: "2027-01-01" }], factsNews: { claims: ["New rule"] },
  };
  assert.deepEqual(stillOpen(trip, "2027-03-03"), { days: 7, bookings: ["Ferry"], packing: 2, news: 1 });
  assert.equal(stillOpen(trip, "2027-02-20"), null, "too far off");
  assert.equal(stillOpen(trip, "2027-03-11"), null, "already left");
  assert.equal(stillOpen({ ...trip, departure: null }, "2027-03-03"), null);
  const done = { ...trip, packed: { Boots: true, Shell: true, Cash: true }, bookings: [], factsNews: null };
  assert.equal(stillOpen(done, "2027-03-03"), null, "nothing open, nothing said");
});

test("plans untouched for two months are offered, oldest first; dated, booked or building ones never", () => {
  const t = (id, lastTouched, extra = {}) => ({ id, lastTouched, ...extra });
  const out = untouchedPlans([
    t("recent", "2026-11-20T00:00:00Z"),
    t("old", "2026-09-20T00:00:00Z"),
    t("older", "2026-09-01T00:00:00Z"),
    t("dated", "2026-09-01T00:00:00Z", { departure: "2027-03-10" }),
    t("booked", "2026-09-01T00:00:00Z", { booked: 1 }),
    t("aside", "2026-09-01T00:00:00Z", { archivedAt: "2026-10-01" }),
    t("writing", "2026-09-01T00:00:00Z", { building: true }),
  ], "2026-11-28");
  assert.deepEqual(out.map((x) => x.id), ["older", "old"]);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
