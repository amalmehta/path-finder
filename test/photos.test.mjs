// Which Wikipedia images are pictures of a place, and which are pictures of a
// thing that happens to be filed under one.
import assert from "node:assert/strict";
import { isTravelPhoto, placeQueries, UA, rankByPlace } from "../server/photos.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nphoto choice\n");

test("the real categories behind real covers are kept", () => {
  for (const [place, cats] of [
    ["Lajes do Pico", "Lajes do Pico|Harbours in the Azores|Pico Island"],
    ["Sermilik", "Fjords of Greenland|Helheim Glacier|Sermilik"],
    ["Suðuroy", "Suðuroy|Villages in the Faroe Islands|Botnur"],
    ["La Palma", "Volcanoes of La Palma|Canary Islands landscapes"],
  ]) assert.ok(isTravelPhoto(cats), `${place} should be kept`);
});

test("the Hawaii state quarter is not a picture of windward Oʻahu", () => {
  // Verbatim from the file that actually illustrated that trip. It is 1064px
  // square, so every size test passed it.
  const quarter = "Symbols of Hawaii|PD US money|Location not applicable|With currency" +
    "|50 State quarter (Hawaii)|Files that may be protected by currency protection laws" +
    "|United States coins with transparent background";
  assert.ok(!isTravelPhoto(quarter));
});

test("other symbols that illustrate place articles are refused too", () => {
  for (const cats of [
    "Flags of Norway", "Coats of arms of Chile", "Seals of Hawaii",
    "Logos of airlines", "Postage stamps of Greenland", "Medals of France",
    "Banknotes of Tonga", "Emblems of Portugal",
  ]) assert.ok(!isTravelPhoto(cats), `"${cats}" should be refused`);
});

test("a map of a place is not a picture of it", () => {
  // Both verbatim from covers this actually chose once the coin was blocked.
  const bathymetry = "Volcanism of Hawaii|PD USGS|Geological maps of Hawaii" +
    "|Bathymetric maps of the Pacific Ocean|Bathymetric maps of volcanoes";
  assert.ok(!isTravelPhoto(bathymetry), "a seafloor map of Hawaii");
  assert.ok(!isTravelPhoto("1770s maps of Oceania"), "an eighteenth-century chart of Tonga");
  assert.ok(!isTravelPhoto("Nautical charts of Norway"), "a nautical chart");
});

test("the older exclusions still hold", () => {
  for (const cats of ["Engravings of Rome", "Old maps of Iceland", "19th-century photographs"])
    assert.ok(!isTravelPhoto(cats), `"${cats}" should be refused`);
});

test("nothing at all is not a reason to refuse", () => {
  assert.ok(isTravelPhoto(""));
  assert.ok(isTravelPhoto(null));
});

test("a destination written for a traveller is simplified until it is searchable", () => {
  // These two had no cover at all: searched whole, they match no article.
  assert.deepEqual(placeQueries("Værøy, Lofoten, Norway (with Bodø as the hinge)"),
    ["Værøy, Lofoten, Norway (with Bodø as the hinge)", "Værøy, Lofoten, Norway", "Værøy"]);
  assert.deepEqual(placeQueries("La Palma, Canary Islands — based in San Andrés y Sauces, north-east coast"),
    ["La Palma, Canary Islands — based in San Andrés y Sauces, north-east coast", "La Palma, Canary Islands", "La Palma"]);
});

test("a name that is already a place is asked for once and no more", () => {
  // No extra requests for the names that were working all along.
  assert.deepEqual(placeQueries("Suðuroy"), ["Suðuroy"]);
  assert.deepEqual(placeQueries("Tasiilaq and Sermilik Fjord"), ["Tasiilaq and Sermilik Fjord"]);
});

test("the most specific form is always tried first", () => {
  for (const name of [
    "Windward Oʻahu — Punaluʻu, Hawaiʻi",
    "Vava'u, Kingdom of Tonga",
    "Moskenesøya, Lofoten, Norway (with Bodø as the buffer end)",
  ]) assert.equal(placeQueries(name)[0], name, `${name} is asked for as written first`);
});

test("nothing in, nothing out", () => {
  assert.deepEqual(placeQueries(""), []);
  assert.deepEqual(placeQueries(null), []);
  assert.deepEqual(placeQueries("   "), []);
  // A name that is nothing but a parenthetical still yields something to ask for.
  assert.deepEqual(placeQueries("(somewhere)"), ["(somewhere)"]);
});

test("the user-agent carries a contact, because Wikimedia throttles ones that don't", () => {
  // Measured back to back against the same endpoint: the old string, which said
  // only "personal local trip planner", answered 429 while one carrying a URL
  // answered 200. That was why trips kept ending up with no cover at all.
  assert.match(UA, /^PathFinder\/\d/, "it names the tool");
  assert.match(UA, /https?:\/\/\S+|\S+@\S+\.\S+/, "and gives a way to reach whoever runs it");
});

const titles = (pages, dest) => rankByPlace(pages.map((title) => ({ title })), dest).map((p) => p.title);

test("the article about the place beats the article about the region it is in", () => {
  // Searching the whole destination returns the STATE of Hawaii, whose pictures
  // are of another island, and Lofoten rather than Værøy.
  assert.deepEqual(titles(["Hawaii", "Oʻahu"], "Windward Oʻahu — Punaluʻu, Hawaiʻi"), ["Oʻahu", "Hawaii"]);
  assert.deepEqual(titles(["Lofoten", "Værøy Municipality"], "Værøy, Lofoten, Norway (with Bodø as the hinge)"),
    ["Værøy Municipality", "Lofoten"]);
  assert.deepEqual(titles(["Lofoten", "Moskenesøya"], "Moskenesøya, Lofoten, Norway (with Bodø as the buffer end)"),
    ["Moskenesøya", "Lofoten"]);
});

test("an exact title beats one that merely contains the name", () => {
  assert.deepEqual(titles(["Værøy Municipality", "Værøy"], "Værøy, Lofoten, Norway"), ["Værøy", "Værøy Municipality"]);
});

test("ranking is stable, so the same search always gives the same cover", () => {
  // Nothing matches, so the order the searches found them in is kept.
  assert.deepEqual(titles(["Alpha", "Beta", "Gamma"], "Somewhere Else"), ["Alpha", "Beta", "Gamma"]);
  assert.deepEqual(titles([], "Anywhere"), []);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
