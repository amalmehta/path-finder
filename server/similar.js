// Is this somewhere you have already written down?
//
// Pasting a list is how most places arrive, and a list pasted twice - or a
// place typed once and pasted again under a slightly different name - used to
// go in silently. "The Faroe Islands" and "faroe islands" are the same place
// and the map ended up holding both.
//
// Exact string equality is not enough for that, and full fuzzy matching is too
// much: it starts pairing Milos with Melos with Miloš and asking about things
// nobody typed. Three rules, in order of how confident each one is.

// Case, accents, punctuation and a leading article are never the difference
// between two places.
const LETTERS = { "\u00f0": "d", "\u00fe": "th", "\u00f8": "o", "\u00e6": "ae",
                  "\u0153": "oe", "\u00df": "ss", "\u0142": "l", "\u0111": "d", "\u0131": "i" };

function normalise(name) {
  return String(name || "")
    .toLowerCase()
    // These are letters in their own right, not accented forms, so NFD leaves
    // them whole and stripping punctuation would eat them. Half this map is
    // Nordic - Suduroy, Vaeroy, Moskenesoya, Bodo - and the plain-keyboard
    // spelling means the same place.
    .replace(/[\u00f0\u00fe\u00f8\u00e6\u0153\u00df\u0142\u0111\u0131]/g, (c) => LETTERS[c])
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // combining accents
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an)\s+/, "");
}

// Each name as last normalised. The map compares every place you added with
// every other place on it - a few thousand pairs for fifty pins, on every
// load of the map - and it was normalising both names afresh for each pair.
const normalised = new Map();

export function normalisePlace(name) {
  const key = String(name || "");
  let value = normalised.get(key);
  if (value === undefined) {
    if (normalised.size >= 5000) normalised.clear(); // names, not a corpus; never let it grow without end
    value = normalise(key);
    normalised.set(key, value);
  }
  return value;
}

const tokens = (name) => normalisePlace(name).split(" ").filter(Boolean);

// A name made only of these says nothing on its own: "islands" must not match
// every island, nor "national park" every park.
const WEAK = new Set([
  "island", "islands", "isle", "isles", "national", "park", "city", "town",
  "bay", "coast", "cape", "mount", "mt", "lake", "river", "valley", "fjord",
  "north", "south", "east", "west", "upper", "lower", "new", "old", "st",
  "saint", "de", "la", "le", "los", "las", "del", "and", "of",
]);

const allWeak = (list) => list.length > 0 && list.every((t) => WEAK.has(t));

/** Edit distance, capped - these are place names, not documents. */
function distance(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const row = [i];
    for (let j = 1; j <= n; j++) {
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = row;
  }
  return prev[n];
}

// Close enough to be a typo rather than a different place.
const TYPO_RATIO = 0.86;

/**
 * How two place names relate: "identical", "similar", or null for unrelated.
 *
 * "identical" means the same place written differently - the same words once
 * case, accents and a leading "The" are set aside. "similar" is a judgement
 * call worth putting to the person who typed it, not a fact.
 */
export function placeMatch(a, b) {
  const na = normalisePlace(a);
  const nb = normalisePlace(b);
  if (!na || !nb) return null;
  if (na === nb) return "identical";

  const ta = tokens(a);
  const tb = tokens(b);

  // One name inside the other: "Burney Falls" against "Burney Falls, CA".
  const setA = new Set(ta);
  const setB = new Set(tb);
  const aInB = ta.every((t) => setB.has(t));
  const bInA = tb.every((t) => setA.has(t));
  if ((aInB && !allWeak(ta)) || (bInA && !allWeak(tb))) return "similar";

  // A typo or a plural. Only worth testing on names of a similar length.
  const longer = Math.max(na.length, nb.length);
  if (Math.min(na.length, nb.length) / longer >= 0.7) {
    if (1 - distance(na, nb) / longer >= TYPO_RATIO) return "similar";
  }
  return null;
}

/**
 * The first thing already on file that this name clashes with.
 *
 * `known` is [{ name, what }], where `what` says where it was found so the
 * question can be specific about it. Identical beats similar, so an exact
 * clash is never reported as a maybe.
 */
export function findClash(name, known) {
  let best = null;
  for (const entry of known) {
    const how = placeMatch(name, entry.name);
    if (!how) continue;
    if (how === "identical") return { ...entry, how };
    if (!best) best = { ...entry, how };
  }
  return best;
}
