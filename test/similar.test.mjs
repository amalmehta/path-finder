// Deciding whether somewhere has already been written down.
import assert from "node:assert/strict";
import { tidyName } from "../server/places.js";
import { normalisePlace, placeMatch, findClash } from "../server/similar.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nsimilar places\n");

test("the same place written differently is the same place", () => {
  assert.equal(placeMatch("The Faroe Islands", "faroe islands"), "identical");
  assert.equal(placeMatch("new zealand", "New Zealand "), "identical");
  assert.equal(placeMatch("The Pyrenees", "Pyrenees"), "identical");
  assert.equal(placeMatch("Oaxaca, Mexico", "oaxaca mexico"), "identical");
});

test("a plain-keyboard spelling of a Nordic name is the same place", () => {
  // Half this map is Nordic and these letters are not accents - NFD leaves
  // them whole, so stripping punctuation used to eat them and Suduroy matched
  // nothing at all.
  assert.equal(normalisePlace("Suðuroy"), "suduroy");
  assert.equal(normalisePlace("Værøy"), "vaeroy");
  assert.equal(normalisePlace("Bodø"), "bodo");
  assert.equal(placeMatch("Suðuroy", "Suduroy"), "identical");
  assert.equal(placeMatch("Værøy, Lofoten", "vaeroy lofoten"), "identical");
});

test("one name inside another is worth asking about", () => {
  assert.equal(placeMatch("Kyoto, Japan", "kyoto"), "similar");
  assert.equal(placeMatch("Burney Falls, CA", "burney falls"), "similar");
  assert.equal(placeMatch("Lofoten", "Lofoten Islands"), "similar");
});

test("a typo or a plural is worth asking about", () => {
  assert.equal(placeMatch("faroe islands", "faroe island"), "similar");
  assert.equal(placeMatch("Patagonia", "Patagonis"), "similar");
});

test("different places are left alone", () => {
  // The whole risk of fuzzy matching is here: nagging about places that are
  // merely spelled a bit alike.
  for (const [a, b] of [
    ["Tokyo", "Kyoto"], ["Porto", "Portugal"], ["Milos", "Miyajima Island"],
    ["Oslo", "Oaxaca"], ["Bergen", "Bodø"], ["Vancouver", "Hong Kong"],
  ]) assert.equal(placeMatch(a, b), null, `${a} vs ${b} should not match`);
});

test("a name made only of filler words matches nothing", () => {
  // Otherwise "Islands" pairs with every island on the map.
  assert.equal(placeMatch("Islands", "Faroe Islands"), null);
  assert.equal(placeMatch("National Park", "Torres del Paine National Park"), null);
  assert.equal(placeMatch("North", "North Coast"), null);
});

test("an exact clash is never reported as a maybe", () => {
  const known = [
    { name: "Kyoto, Japan", what: "a trip you have planned" },
    { name: "kyoto", what: "already on your map" },
  ];
  const hit = findClash("Kyoto", known);
  assert.equal(hit.how, "identical");
  assert.equal(hit.name, "kyoto", "the exact one wins over the one it merely resembles");
});

test("nothing on file means nothing to ask", () => {
  assert.equal(findClash("Tbilisi", []), null);
  assert.equal(findClash("", [{ name: "Tbilisi", what: "x" }]), null);
});

test("names typed in lowercase are written as names, and nothing else is touched", () => {
  assert.equal(tidyName("athens"), "Athens");
  assert.equal(tidyName("acadia nat park"), "Acadia Nat Park");
  assert.equal(tidyName("isle of skye"), "Isle of Skye", "small words stay small");
  assert.equal(tidyName("burney falls, ca"), "Burney Falls, CA", "a state code goes to capitals");
  assert.equal(tidyName("burney falls, CA"), "Burney Falls, CA", "each part on its own");
  assert.equal(tidyName("cappadocia (horse riding & hot air balloons)"), "Cappadocia (horse riding & hot air balloons)", "a note in brackets stays as written");
  assert.equal(tidyName("Barcelona, Spain"), "Barcelona, Spain", "written on purpose");
  assert.equal(tidyName("McMurdo"), "McMurdo");
  assert.equal(tidyName(""), "");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
