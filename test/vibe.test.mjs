// Reading a trip's character off the plan it already carries.
import assert from "node:assert/strict";
import { vibeOf, vibeDistance, coldness, statedTemp, VIBE_AXES } from "../server/vibe.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nvibe\n");

// The real plans, trimmed to the sentences that carry the character.
const PAINE = {
  destination: "Torres del Paine O Circuit, Magallanes, Chile",
  headline: "Nine nights carrying everything you need around the back of the Paine massif in mid-March, with the pass as the one hard appointment.",
  season: "Mid-March — trek 12 to 21 March, the last clean window",
  lat: -51.7236, months: [3], tripLength: 13,
  permits: ["Campsite booking", "Park entry", "Refugio slot"],
};
const OAHU = {
  destination: "Windward Oʻahu — Punaluʻu, Hawaiʻi",
  headline: "Three days of warm water asking nothing of you, and one morning on the Manamana crest where a slip is fatal, all run from one beach studio you never move out of.",
  season: "October — the shoulder between the dry trades and the wet season",
  lat: 21.5876, months: [10], tripLength: 4, permits: [],
};
const VAEROY = {
  destination: "Værøy, Lofoten, Norway",
  headline: "Seven nights on a 19 km² island in the Moskenstraumen, with a table by a window, one guided ridge day that hurts, and two dawn-to-dusk sits above the strongest tidal water in Europe.",
  season: "Late September into the first days of October — equinox spring tides",
  lat: 67.2804, months: [9, 10], tripLength: 10, permits: [],
};
const MOSKENES = {
  destination: "Moskenesøya, Lofoten, Norway",
  headline: "One fishing village at the end of the E10, seven days inside the same four square kilometres, and a maelstrom that reinvents itself four times a day while you sit still and watch it do it.",
  season: "Mid-October — the second and third weeks",
  lat: 67.2804, months: [10], tripLength: 10, permits: [],
};

test("a trip that is carried on your back scores nothing like one run from a studio", () => {
  const paine = vibeOf(PAINE);
  const oahu = vibeOf(OAHU);
  assert.ok(paine.physicality > 75, `the O circuit should be hard work, got ${paine.physicality}`);
  assert.ok(paine.comfort < 35, `carrying everything is not comfort, got ${paine.comfort}`);
  assert.ok(paine.pace > 70, `a circuit moves, got ${paine.pace}`);
  assert.ok(oahu.physicality < 50, `"asking nothing of you" is not effort, got ${oahu.physicality}`);
  assert.ok(oahu.comfort > paine.comfort, "a beach studio beats a tent");
  assert.ok(oahu.pace < paine.pace, "never moving out beats a circuit for stillness");
});

test("one fatal sentence is enough to make a gentle trip a risky one", () => {
  const oahu = vibeOf(OAHU);
  // Three days of warm water, and one morning where a slip kills you. The
  // second fact is the one that decides what to pack.
  assert.ok(oahu.risk > 70, `"a slip is fatal" should read as risk, got ${oahu.risk}`);
});

test("three permits is structure whatever the prose says", () => {
  const withPermits = vibeOf(PAINE);
  const without = vibeOf({ ...PAINE, permits: [] });
  assert.ok(withPermits.structure > without.structure, "permits add structure");
  assert.ok(withPermits.structure > 70, `got ${withPermits.structure}`);
});

test("a stated temperature is believed over the latitude guess", () => {
  assert.equal(statedTemp("water around 25–26°C, southeast trades"), 25.5);
  assert.equal(statedTemp("air around 21–24°C, nights 18°C"), 21);
  assert.equal(statedTemp("no numbers here"), null);
  // Tonga in August is a southern winter by latitude, and warm in fact.
  const stated = coldness(-21.1, [8], "water around 25–26°C");
  const guessed = coldness(-21.1, [8], "");
  assert.ok(stated < guessed, `stated ${stated} should beat the guess ${guessed}`);
  assert.ok(stated < 20, `25°C water is not cold, got ${stated}`);
});

test("the tropics do not get a winter", () => {
  // The first cut scored October in Hawaii at 48, as cold as a Patagonian
  // shoulder month, because being off-peak counted as cold on its own.
  assert.ok(coldness(21.6, [10], "") < 40, "Oahu in October is not cold");
  assert.ok(coldness(1.3, [1], "") < 20, "Singapore has no winter");
  assert.ok(coldness(78, [1], "") > 90, "Svalbard in January does");
  assert.ok(coldness(67.3, [10], "") > coldness(67.3, [7], ""), "October beats July at the same latitude");
});

const TONGA = {
  destination: "Vava'u, Kingdom of Tonga",
  headline: "Eight nights on one hill above Port of Refuge, four full days on a small boat scanning empty water for a blow, and one breath-hold entry into a cave.",
  season: "Late August into the first days of September — water around 25–26°C",
  lat: -21.1394, months: [8, 9], tripLength: 11, permits: ["In-water whale swim licence"],
};

test("the cold Atlantic weeks sit closer to each other than to anything else", () => {
  // Not a claim that neighbouring islands score alike - Vaeroy has a ridge day
  // that hurts and Moskenesoya is a week of sitting still, and the measure is
  // right to separate them. The claim is that a cold cliff week is nearer
  // another cold cliff week than it is to a trek or a boat.
  const [vaeroy, moskenes, paine, tonga] = [VAEROY, MOSKENES, PAINE, TONGA].map(vibeOf);
  const atlantic = vibeDistance(vaeroy, moskenes);
  for (const [name, other] of [["the O circuit", paine], ["Vava'u", tonga]]) {
    assert.ok(
      vibeDistance(vaeroy, other) > atlantic,
      `Vaeroy should sit nearer Moskenesoya (${atlantic.toFixed(3)}) than ${name} (${vibeDistance(vaeroy, other).toFixed(3)})`
    );
  }
  // A self-supported cold trek and a warm week on a boat are the two poles.
  assert.ok(vibeDistance(paine, tonga) > 0.28, `got ${vibeDistance(paine, tonga)}`);
});

test("distance is symmetric, zero against itself, and never leaves 0-1", () => {
  const a = vibeOf(VAEROY), b = vibeOf(OAHU);
  assert.equal(vibeDistance(a, a), 0);
  assert.equal(vibeDistance(a, b), vibeDistance(b, a));
  assert.ok(vibeDistance(a, b) > 0 && vibeDistance(a, b) < 1);
  // Opposite on every axis is the ceiling.
  const low = Object.fromEntries(VIBE_AXES.map((k) => [k, 0]));
  const high = Object.fromEntries(VIBE_AXES.map((k) => [k, 100]));
  assert.equal(vibeDistance(low, high), 1);
});

test("a plan with nothing to go on lands in the middle rather than at an edge", () => {
  const v = vibeOf({ destination: "Somewhere", headline: "", season: "", lat: 45, months: [6] });
  for (const axis of VIBE_AXES) {
    if (axis === "cold") continue;
    assert.equal(v[axis], 50, `${axis} should be unremarkable without evidence, got ${v[axis]}`);
  }
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
