// A pin named after a whole country is too coarse to be a destination: "Norway"
// is not a place you go, it is 385,000 square kilometres you have to choose
// within. The bundled Natural Earth atlas already names every country, so this
// is a lookup rather than a judgement call.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const world = require("world-atlas/countries-110m.json");

// Strip accents, punctuation and the leading article so "the Netherlands",
// "Côte d'Ivoire" and "cote divoire" all land on the same key.
const key = (name) =>
  String(name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const COUNTRIES = new Set(
  (world.objects.countries.geometries || [])
    .map((g) => g.properties && g.properties.name)
    .filter(Boolean)
    .map(key)
);

// Names the atlas spells differently from the way people write them.
for (const [said, atlas] of [
  ["usa", "united states of america"],
  ["us", "united states of america"],
  ["united states", "united states of america"],
  ["uk", "united kingdom"],
  ["britain", "united kingdom"],
  ["great britain", "united kingdom"],
  ["holland", "netherlands"],
  ["czechia", "czech republic"],
  ["burma", "myanmar"],
  ["ivory coast", "cote d ivoire"],
]) {
  if (COUNTRIES.has(key(atlas))) COUNTRIES.add(key(said));
}

/** True when a pin is named after a whole country and nothing narrower. */
export function isCountry(name) {
  const k = key(name);
  return Boolean(k) && COUNTRIES.has(k);
}

export const COUNTRY_COUNT = COUNTRIES.size;
