// Structured outputs reject some JSON Schema keywords outright - a 400 on every
// call - and the mock-API tests can't see that, because a mock accepts any
// schema. This walks every schema the app sends and fails on anything the API
// refuses. It also sanity-checks the offline dataset's map coordinates.
// Run with: npm test
import assert from "node:assert/strict";
import * as schemas from "../server/schemas.js";
import { learningsInUse, LEARNINGS_IN_USE, pinBlock, feedPrompt, promptText } from "../server/prompts.js";
import { DESTINATIONS, COORDS, offlineFeed, offlineProfile, offlineDestinationFor, offlineItinerary, datasetCoordsForName } from "../server/offline.js";
import { parsePlaceList } from "../server/places.js";
import { pinStats, offlineInsight, distanceKm } from "../server/insight.js";
import { offlineSuggestions } from "../server/offline.js";
import { regionOf, REGION_NAMES } from "../server/regions.js";
import fs from "node:fs";

// Per the structured outputs docs: numeric constraints, string length
// constraints, and array constraints beyond minItems 0/1 are not supported.
const UNSUPPORTED = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems"];

function lint(node, where, problems) {
  if (!node || typeof node !== "object") return;
  for (const k of UNSUPPORTED) if (k in node) problems.push(`${where}: "${k}" is rejected by the API`);
  if ("minItems" in node && ![0, 1].includes(node.minItems)) problems.push(`${where}: minItems must be 0 or 1`);
  if (node.enum?.some((v) => v !== null && typeof v === "object")) problems.push(`${where}: enum values must be primitives`);
  if (node.type === "object") {
    if (node.additionalProperties !== false) problems.push(`${where}: additionalProperties must be false`);
    const props = Object.keys(node.properties || {});
    // Our own convention, not an API rule: every field is always present.
    const optional = props.filter((p) => !(node.required || []).includes(p));
    if (optional.length) problems.push(`${where}: not in required: ${optional.join(", ")}`);
    for (const p of props) lint(node.properties[p], `${where}.${p}`, problems);
  }
  if (node.type === "array") lint(node.items, `${where}[]`, problems);
}

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`); }
};

console.log("\nschemas and offline data\n");

for (const [name, schema] of Object.entries(schemas)) {
  test(`${name} uses only keywords the API accepts`, () => {
    const problems = [];
    lint(schema, name, problems);
    assert.deepEqual(problems, []);
  });
}

test("every offline destination has sane coordinates", () => {
  for (const d of DESTINATIONS) {
    const c = COORDS[d.slug];
    assert.ok(c, `${d.slug} has no coordinates`);
    assert.ok(Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180, `${d.slug} is off the planet`);
  }
  const extra = Object.keys(COORDS).filter((k) => !DESTINATIONS.some((d) => d.slug === k));
  assert.deepEqual(extra, [], "coordinates for destinations that don't exist");
});

test("offline feed cards carry coordinates", () => {
  const { cards } = offlineFeed({ taste: { music: [], film: [], books: [], places: [], notes: "" }, exclude: [], count: 30 });
  assert.equal(cards.length, 30);
  assert.ok(cards.every((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng)));
});

test("offline cards only call a match core, and name the country before the region", () => {
  const { cards } = offlineFeed({ taste: { music: [], film: [], books: [], places: [], notes: "" }, exclude: [], count: 5 });
  assert.ok(cards.every((c) => c.pitchAngle === "stretch"), "nothing matched, so nothing is core");
  const matched = offlineFeed({ taste: { music: ["Grouper"], film: [], books: [], places: [], notes: "" }, exclude: [], count: 5 }).cards;
  assert.equal(matched[0].pitchAngle, "core");
  const highlands = DESTINATIONS.find((d) => d.slug === "scottish-highlands");
  assert.deepEqual([highlands.country, highlands.region], ["United Kingdom", "Scotland"]);
});

test("the offline profile says which answer implied what", () => {
  const { translations } = offlineProfile({ music: ["Grouper"], film: [], books: ["Sebald"], places: [], notes: "" });
  assert.ok(translations.length >= 2);
  assert.ok(translations.some((t) => t.from === "Grouper" && t.fromKind === "music"));
  assert.ok(translations.some((t) => t.from === "Sebald" && t.fromKind === "books"));
  assert.ok(translations.every((t) => !t.from.includes("keyword match")));
  assert.deepEqual(offlineProfile({ music: [], film: [], books: [], places: [], notes: "" }).translations, []);
});

test("offline mode takes a destination the description names", () => {
  assert.equal(offlineDestinationFor({ text: "a week hiking in the Dolomites", taste: {} }).destination, "The Dolomites");
});

test("offline mode otherwise matches the description and taste, and says so", () => {
  const pick = offlineDestinationFor({
    text: "somewhere with fog and solitude",
    taste: { music: ["Grouper"], film: [], books: [], places: [], notes: "" },
  });
  assert.ok(DESTINATIONS.some((d) => d.name === pick.destination));
  assert.match(pick.how, /keyword matching/);
});

test("offline itineraries carry their assumptions", () => {
  const it = offlineItinerary({ destination: "Porto", qa: [], assumptions: ["Chose Porto."] });
  assert.deepEqual(it.assumptions, ["Chose Porto."]);
});

test("logged trips find offline coordinates by place name, not by country", () => {
  assert.deepEqual(datasetCoordsForName("Porto in the spring"), { lat: 41.141, lng: -8.611 });
  assert.equal(datasetCoordsForName("a week in Japan"), null);
  assert.equal(datasetCoordsForName("Lisbon"), null);
});

const names = (text) => parsePlaceList(text).map((p) => p.name);

test("a pasted list survives bullets, numbering and repeats", () => {
  assert.deepEqual(
    names("- Porto\n2. Tbilisi\n• Oaxaca\n\nPORTO\n   \n> The Westfjords"),
    ["Porto", "Tbilisi", "Oaxaca", "The Westfjords"]
  );
});

test("one line of commas is a list, but a place with a comma is not", () => {
  assert.deepEqual(names("Tbilisi, Yerevan, Baku"), ["Tbilisi", "Yerevan", "Baku"]);
  assert.deepEqual(names("Lofoten, Norway"), ["Lofoten, Norway"]);
  assert.deepEqual(parsePlaceList("   \n  "), []);
});

test("a line can say what you want to do somewhere, not just where", () => {
  assert.deepEqual(parsePlaceList("scuba diving in hawaii"), [{ name: "hawaii", experience: "scuba diving" }]);
  assert.deepEqual(parsePlaceList("surfing at nazaré"), [{ name: "nazaré", experience: "surfing" }]);
  assert.deepEqual(parsePlaceList("northern lights in tromsø"), [{ name: "tromsø", experience: "northern lights" }]);
  // Either order, when the halves are spelled out.
  assert.deepEqual(parsePlaceList("Hawaii — scuba diving"), [{ name: "Hawaii", experience: "scuba diving" }]);
});

test("a place is not mistaken for an experience", () => {
  // The tempting rule is "ends in -ing", and these are why it is wrong.
  for (const line of ["Beijing in China", "Wyoming in winter", "Hastings in Sussex"]) {
    assert.equal(parsePlaceList(line)[0].experience, "", `${line} is a place`);
    assert.equal(parsePlaceList(line)[0].name, line, `${line} is left whole`);
  }
  // Nothing recognised means nothing split, which is how it behaved before.
  assert.deepEqual(parsePlaceList("Kyoto"), [{ name: "Kyoto", experience: "" }]);
  // Two commas on one line is still a list, as it was before this.
  assert.deepEqual(
    parsePlaceList("Lajes do Pico, Azores"),
    [{ name: "Lajes do Pico, Azores", experience: "" }]
  );
});

test("the same place twice is one pin, unless you want two different things there", () => {
  assert.deepEqual(parsePlaceList("hawaii\nhawaii"), [{ name: "hawaii", experience: "" }]);
  assert.deepEqual(parsePlaceList("diving in hawaii\ndiving in hawaii"), [{ name: "hawaii", experience: "diving" }]);
  assert.equal(parsePlaceList("diving in hawaii\nhiking in hawaii").length, 2);
});

test("a distance converts the way a reader expects", () => {
  // The helper lives in the browser, so the arithmetic it relies on is
  // checked here rather than the formatting.
  const MILES_PER_KM = 0.621371;
  assert.equal(Math.round(8668 * MILES_PER_KM), 5386, "San Jose to Kyoto");
  assert.equal(Math.round(100 * MILES_PER_KM), 62);
  assert.equal(Math.round(1 * MILES_PER_KM), 1, "short hops do not round to nothing");
});

test("a pasted list is capped", () => {
  const many = Array.from({ length: 150 }, (_, i) => `Place ${i}`).join("\n");
  assert.equal(parsePlaceList(many).length, 100);
});

test("the map's arithmetic reads its own shape", () => {
  const pins = [
    { kind: "been", name: "Reykjavik", lat: 64.15, lng: -21.94 },
    { kind: "been", name: "Bergen", lat: 60.39, lng: 5.32 },
    { kind: "want", name: "Ushuaia", lat: -54.8, lng: -68.3 },
    { kind: "stay", name: "A guesthouse", lat: 64.1, lng: -21.9 }, // a plan's detail, not a place
    { kind: "want", name: "Nowhere yet", lat: null, lng: null },
  ];
  const stats = pinStats(pins);
  assert.equal(stats.total, 3, "basecamps and unplaced pins don't count as places");
  assert.equal(stats.unplaced, 1);
  assert.deepEqual(stats.counts, { been: 2, want: 1, trips: 0 });
  assert.deepEqual(stats.hemispheres, { north: 2, south: 1, east: 1, west: 2 });
  assert.equal(stats.northernmost, "Reykjavik");
  assert.equal(stats.southernmost, "Ushuaia");
  assert.equal(stats.widest.km > 12000, true, "Reykjavik to Ushuaia is most of the planet");
  assert.equal(stats.reachKm > 12000, true, "the one place they want is far past anywhere they've been");
});

test("longitudes average across the dateline instead of through Africa", () => {
  const stats = pinStats([
    { kind: "been", name: "Suva", lat: -18, lng: 178 },
    { kind: "been", name: "Apia", lat: -13, lng: -172 },
  ]);
  assert.equal(Math.abs(stats.centroid.lng) > 170, true, `centroid landed at ${stats.centroid.lng}`);
  assert.equal(Math.round(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })), 111);
});

test("an unread map says so rather than inventing a pattern", () => {
  const empty = offlineInsight(pinStats([]));
  assert.equal(empty.offline, true);
  assert.equal(empty.headline, "An empty map");
  assert.match(empty.reading, /Nothing is pinned yet/);

  const read = offlineInsight(pinStats([
    { kind: "been", name: "Tromso", lat: 69.6, lng: 18.9 },
    { kind: "want", name: "Svalbard", lat: 78.2, lng: 15.6 },
    { kind: "want", name: "Ilulissat", lat: 69.2, lng: -51.1 },
  ]));
  assert.match(read.headline, /cold/i, "two arctic pins read as a cold map");
  assert.match(read.blindSpot, /north of the equator/);
  assert.ok(read.observations.length >= 3, "it says several concrete things");
});

test("a map leaning south counts its southern pins, and says which side the mean is", () => {
  const read = offlineInsight(pinStats([
    { kind: "want", name: "Queenstown", lat: -45.0, lng: 168.7 },
    { kind: "want", name: "Hobart", lat: -42.9, lng: 147.3 },
    { kind: "been", name: "London", lat: 51.5, lng: -0.1 },
  ]));
  const where = read.observations.find((o) => o.label === "Where it sits").detail;
  assert.match(where, /^2 of 3 sit in the southern hemisphere/, where);
  assert.match(where, /°S\.$/, "the mean says which side it is on");
});

test("pins land in the part of the world they are actually in", () => {
  const cases = [
    ["Europe", 36.7, 24.4, "Milos, south of Tunis, is still Europe"],
    ["Europe", 64.1, -21.9, "Reykjavik"],
    ["Europe", 37.7, -25.6, "the Azores"],
    ["East Asia", 22.3, 114.2, "Hong Kong is not Southeast Asia"],
    ["East Asia", 28.4, 117.0, "Jiangxi"],
    ["Southeast Asia", 21.0, 105.8, "Hanoi is, though"],
    ["Southeast Asia", -0.5, 130.5, "Raja Ampat"],
    ["Latin America", 21.6, -99.1, "Mexico reads as Latin America, not North"],
    ["North America", 40.7, -74.0, "New York"],
    ["Africa", 30.0, 31.2, "Cairo"],
    ["Middle East", 25.2, 55.3, "Dubai"],
    ["South Asia", 28.6, 77.2, "Delhi"],
    ["Oceania", -36.8, 174.8, "Auckland"],
    ["Polar", 78.2, 15.6, "Svalbard"],
    // Greenland fell between the Europe and North America boxes and came back
    // "Elsewhere"; Iceland has to stay European despite sitting inside its box.
    ["North America", 65.61, -37.64, "Tasiilaq, on Greenland's east coast"],
    ["North America", 64.18, -51.72, "Nuuk"],
    ["North America", 70.48, -21.96, "Ittoqqortoormiit, further east than Iceland's west coast"],
    ["Europe", 64.15, -21.94, "Reykjavik is still Europe"],
    ["Europe", 65.68, -18.09, "and so is Akureyri"],
  ];
  for (const [want, lat, lng, why] of cases) assert.equal(regionOf(lat, lng), want, why);
  assert.equal(regionOf(null, 10), null, "an unplaced pin has no region");
  assert.equal(regionOf(-8.6, 116.3 + 360), "Southeast Asia", "a wrapped longitude still lands");
});

// The front-end file that holds the map's region colours, wherever it lives.
const regionsFile = () => {
  const dir = new URL("../public/", import.meta.url);
  const name = fs.readdirSync(dir).filter((f) => f.endsWith(".js"))
    .find((f) => fs.readFileSync(new URL(f, dir), "utf8").includes("const REGIONS = {"));
  assert.ok(name, "no front-end file defines the region colours");
  return { name: `public/${name}`, text: fs.readFileSync(new URL(name, dir), "utf8") };
};

test("the map's region colours cover every region the server can return", () => {
  // The names live in server/regions.js and the colours in the front end; a rename
  // in one and not the other would silently grey out a whole part of the world.
  const { name: file, text: app } = regionsFile();
  const listed = [...app.matchAll(/^\s{2}"([^"]+)": "#[0-9a-f]{6}",$/gm)].map((m) => m[1]);
  for (const name of REGION_NAMES) {
    assert.ok(listed.includes(name), `${file} has no colour for "${name}"`);
  }
});

test("an exported map is painted the same colours as the one on screen", () => {
  // The palette is written out twice - once for the pins the app draws itself,
  // once for the standalone file you send someone - and a map that arrives in
  // different colours from the one you were looking at is a quiet lie.
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
  const palette = (text, after) => {
    const from = text.indexOf(after);
    assert.ok(from > -1, `${after} not found`);
    const block = text.slice(from, text.indexOf("};", from));
    return Object.fromEntries([...block.matchAll(/"([^"]+)":\s*"(#[0-9a-f]{6})"/g)].map((m) => [m[1], m[2]]));
  };

  const app = palette(regionsFile().text, "const REGIONS = {");
  const server = palette(read("../server/map.js"), "const REGION_COLOURS = {");

  assert.deepEqual(Object.keys(server).sort(), Object.keys(app).sort(), "both list the same regions");
  for (const [name, colour] of Object.entries(app))
    assert.equal(server[name], colour, `"${name}" is ${colour} in the app`);
  for (const name of REGION_NAMES) assert.ok(server[name], `the export has no colour for "${name}"`);
});

test("offline suggestions come with coordinates that can actually be pinned", () => {
  const found = offlineSuggestions({ text: "somewhere cold and quiet for a week" });
  assert.ok(found.length, "the dataset has something for cold and quiet");
  for (const s of found) {
    // The server drops anything unplaceable, so a suggestion without real
    // coordinates is silently no suggestion at all.
    assert.equal(Number.isFinite(s.lat) && Number.isFinite(s.lng), true, `${s.name} has no coordinates`);
    assert.ok(Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180, `${s.name} is off the planet`);
    assert.ok(s.name && s.why, "each one says what it is and why");
  }
  assert.deepEqual(offlineSuggestions({ text: "a" }), [], "nothing to go on, nothing suggested");
  assert.equal(
    offlineSuggestions({ text: "cold quiet", exclude: found.map((s) => s.name) }).some((s) => found.some((f) => f.name === s.name)),
    false,
    "somewhere already on the map is never suggested"
  );
});

test("no schema compiles to a grammar the API will refuse", () => {
  // Structured outputs compile the schema into a decoding grammar, and a big one is
  // rejected outright: "The compiled grammar is too large". ITINERARY_SCHEMA hit that
  // at 67 properties and had to be cut to 52. The API gives no published limit, so
  // this is a budget with headroom rather than the real ceiling.
  const BUDGET = 56;
  const countProps = (node) => {
    let n = 0;
    const walk = (x) => {
      if (!x || typeof x !== "object") return;
      if (x.properties) {
        n += Object.keys(x.properties).length;
        for (const key of Object.keys(x.properties)) walk(x.properties[key]);
      }
      if (x.items) walk(x.items);
    };
    walk(node);
    return n;
  };

  for (const [name, schema] of Object.entries(schemas)) {
    if (!name.endsWith("_SCHEMA")) continue;
    const n = countProps(schema);
    assert.ok(n <= BUDGET, `${name} has ${n} properties, over the ${BUDGET} budget - the API may refuse it`);
  }
});

test("a feed card says what you would do there, and is required to", () => {
  const card = schemas.FEED_SCHEMA.properties.cards.items;
  assert.equal(card.properties.activities?.type, "array");
  assert.ok(card.required.includes("activities"), "asked for on every card, not left to chance");
});

test("the learnings a prompt gets: kept ones first, then the newest, never more than the limit", () => {
  const many = (n, kept = []) => ({ learnings: Array.from({ length: n }, (_, i) => ({ text: `L${i}`, pinned: kept.includes(i) || undefined })) });
  const names = (c) => learningsInUse(c).map((l) => l.text);
  assert.deepEqual(names(many(3)), ["L0", "L1", "L2"], "a few: all of them");
  const lots = names(many(86));
  assert.equal(lots.length, LEARNINGS_IN_USE);
  assert.equal(lots[0], `L${86 - LEARNINGS_IN_USE}`, "the newest, not the oldest");
  const kept = names(many(86, [0, 1]));
  assert.equal(kept.length, LEARNINGS_IN_USE);
  assert.deepEqual(kept.slice(0, 2), ["L0", "L1"], "the ones kept on purpose, however old");
  assert.ok(kept.includes("L85"), "with the newest after them");
  assert.deepEqual(names({}), []);
});

test("the feed is told what was pinned by hand, with the note given, and nothing else", () => {
  const pins = [
    { id: "a", name: "Lofoten, Norway", kind: "want" },
    { id: "b", name: "Some festival", kind: "event" },
    { id: "c", name: "Raja Ampat", kind: "want" },
  ];
  const block = pinBlock(pins, { "pin:a": "  winter light,\n  not summer  " });
  assert.match(block, /PINNED ON THEIR OWN MAP/);
  assert.match(block, /- Lofoten, Norway - their note: "winter light, not summer"/);
  assert.match(block, /- Raja Ampat\n/);
  assert.doesNotMatch(block, /Some festival/, "an event pin is not a place they want to go");
  assert.equal(pinBlock([], {}), "", "nothing pinned, nothing said");
  const many = Array.from({ length: 60 }, (_, i) => ({ id: String(i), name: `P${i}`, kind: "want" }));
  const lines = pinBlock(many, {}).split("\n").filter((l) => l.startsWith("- "));
  assert.equal(lines.length, 40, "the newest forty");
  assert.equal(lines[0], "- P20");
  const prompt = feedPrompt({ taste: {}, derived: null, cache: {}, trips: [], taken: [], signals: [], cards: [], pins, notes: {}, exclude: [], count: 3 });
  assert.match(promptText(prompt), /Lofoten/);
  assert.match(prompt.context, /Lofoten/, "pins change rarely, so they sit in the cached part");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
