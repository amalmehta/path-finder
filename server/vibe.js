// What a trip feels like, as numbers.
//
// The profile already reads the traveller on eight axes - pace, density,
// novelty, structure, sociality, physicality, risk, comfort. Seven of those can
// be read off a trip too: a plan that says "seven days inside the same four
// square kilometres" is making a claim about pace, and "carrying everything you
// need around the back of the massif" is making one about comfort.
//
// Novelty is the exception. It compares a trip to where you have already been,
// so it is a fact about the pairing and not about the trip, and it is left out.
// Two dimensions are added that the axes do not carry and these plans lean on
// constantly: how much of the trip happens in or on water, and how cold it is.
//
// Nothing here calls the model. The plans describe themselves in a consistent
// enough vocabulary that scoring them is honest work for a lexicon, and the
// course has to keep working with no API key - which is the whole point of
// having an offline path at all.

export const VIBE_AXES = [
  "pace", "density", "structure", "sociality",
  "physicality", "risk", "comfort", "water", "cold",
];

// Each cue is [pattern, weight]. Weights are points on a 0-100 axis starting at
// 50, so a couple of strong cues move an axis decisively and a lone weak one
// only nudges it. Phrases are preferred over bare words: "sit" is nothing,
// "dawn-to-dusk sit" is the whole temperament.
const CUES = {
  // Low = one base for the week. High = moving through.
  pace: [
    [/\bone (?:base|village|hill|apartment|studio|cottage|house|room)\b/i, -18],
    [/\b(?:never move|same (?:village|island|valley|base|four square|cliff))\b/i, -16],
    [/\bseven (?:days|nights) inside\b/i, -14],
    [/\b(?:based in|all one base|out of one)\b/i, -14],
    [/\b(?:circuit|traverse|crossing|point to point|hut to hut)\b/i, 22],
    [/\bcarrying everything\b/i, 16],
    [/\b(?:road trip|island hop|three countries)\b/i, 20],
  ],
  // Low = one objective a day. High = a stacked itinerary.
  density: [
    [/\bthe rest of the (?:light|day|time) (?:left|unprogrammed)\b/i, -20],
    [/\b(?:left entirely alone|nobody at your shoulder|left alone)\b/i, -12],
    [/\bone (?:guided )?(?:ridge |long |committing |hard )?day\b/i, -12],
    [/\b(?:dawn-to-dusk|all-day) sit\b/i, -14],
    [/\b(?:packed|stacked|back to back|every morning and)\b/i, 18],
  ],
  // Low = turn up and see. High = tide tables and permits.
  structure: [
    [/\b(?:permit|licence|license|reservation|booked as|single block)\b/i, 16],
    [/\btide (?:tables?|times)|spring tides?\b/i, 14],
    [/\bone hard appointment|the pass as\b/i, 12],
    [/\b(?:turn up|see what|no plan|unbooked)\b/i, -16],
  ],
  // Low = mostly alone. High = crowd-fed.
  sociality: [
    [/\b(?:nobody at your shoulder|empty water|alone|quietest|fifty-person|you never move)\b/i, -14],
    [/\bafter the last (?:summer )?traffic\b/i, -12],
    [/\b(?:guided|operator|small boat|outfitter)\b/i, 8],
    [/\b(?:festival|nightlife|bars|crowd|busy)\b/i, 20],
  ],
  // Low = gentle. High = all-day effort.
  physicality: [
    [/\b(?:that hurts|costs you (?:something|everything))\b/i, 20],
    [/\b(?:carrying everything|nine nights carrying)\b/i, 24],
    [/\b(?:ridge|scramble|summit|ascent|climb|trek|escarpment|crest|caldera rim)\b/i, 14],
    [/\b(?:committing day|all-day)\b/i, 12],
    [/\b(?:asking nothing of you|gentle|easy days|flat)\b/i, -22],
    [/\b(?:boat mornings?|from the boat|sit still|watching)\b/i, -8],
  ],
  // Low = handrails. High = grade 3 and drysuits.
  risk: [
    [/\ba slip is fatal\b/i, 30],
    [/\b(?:breath-hold|free ?dive|drysuit|crevasse|exposed|unroped)\b/i, 22],
    [/\b(?:maelstrom|tidal|strongest tidal|swell|committing)\b/i, 12],
    [/\b(?:grade [2-9]|technical|scrambl)/i, 14],
    [/\b(?:handrail|boardwalk|guided throughout|no exposure)\b/i, -20],
  ],
  // Low = bothy and a stove. High = hot shower nightly.
  comfort: [
    [/\b(?:carrying everything|camp|tent|bothy|refugio|bivvy)\b/i, -24],
    [/\b(?:apartment|studio|guesthouse|hotel|lodge|cabin|a table by a window)\b/i, 16],
    [/\b(?:settlement|village)\b/i, 4],
  ],
  // Low = dry land. High = in or on the sea all week.
  water: [
    [/\b(?:dive|diving|breath-hold|in-water|snorkel|free ?dive)\b/i, 26],
    [/\b(?:boat (?:mornings?|days?)|on a small boat|whale|humpback|sperm whale)\b/i, 22],
    [/\bsea at|water (?:around )?\d|put your body in\b/i, 16],
    [/\b(?:tidal|strait|maelstrom|harbour|fjord|coast)\b/i, 8],
    [/\b(?:inland|massif|forest|desert|steppe)\b/i, -12],
  ],
};

// Sea and air temperatures are stated outright often enough to be worth reading
// rather than guessing at: "water 18-19C", "sea 23C", "around 21-24C".
const TEMP_RE = /(-?\d{1,2})\s*(?:[–—-]\s*(-?\d{1,2})\s*)?°\s*C/gi;

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));

/** Degrees stated in the text, averaged. Null when the text names none. */
export function statedTemp(text) {
  const found = [];
  for (const m of String(text || "").matchAll(TEMP_RE)) {
    found.push(Number(m[1]));
    if (m[2] !== undefined) found.push(Number(m[2]));
  }
  return found.length ? found.reduce((a, b) => a + b, 0) / found.length : null;
}

/**
 * How cold the trip is, 0-100, high being cold.
 *
 * A stated temperature wins outright. Otherwise latitude and the month it runs
 * in carry it: the same island is a different trip in February and in July, and
 * the hemispheres run opposite to each other.
 */
export function coldness(lat, months, text) {
  const stated = statedTemp(text);
  // 28C reads as 0, 0C as 100; anything in between scales between them.
  if (stated !== null) return clamp(100 - (stated / 28) * 100);
  if (!Number.isFinite(lat)) return 50;

  const month = months?.length ? months[Math.floor(months.length / 2)] : 7;
  // Distance from that hemisphere's midsummer, 0 (summer) to 1 (winter).
  const peak = lat >= 0 ? 7 : 1;
  const off = Math.abs(((month - peak + 6 + 12) % 12) - 6) / 6;
  const base = Math.min(1, Math.abs(lat) / 70);
  // Season only bites with latitude. Scoring the off-season as cold on its own
  // put Oahu in October at 48, as though the tropics had a winter.
  return clamp(10 + base * (50 + 40 * off));
}

/** The trip as a point in vibe space. Every axis 0-100, 50 being unremarkable. */
export function vibeOf(trip) {
  const text = [
    trip.destination, trip.headline, trip.season,
    ...(trip.permits || []),
  ].filter(Boolean).join(" \n ");

  const v = {};
  for (const axis of Object.keys(CUES)) {
    let score = 50;
    for (const [re, weight] of CUES[axis]) if (re.test(text)) score += weight;
    v[axis] = clamp(score);
  }

  // A permit is structure whatever the prose says, and three of them is a trip
  // built around appointments.
  const permits = trip.permits?.length || 0;
  if (permits) v.structure = clamp(v.structure + Math.min(3, permits) * 7);

  v.cold = coldness(trip.lat, trip.months, text);
  return v;
}

/**
 * How far apart two trips feel, 0 (identical) to 1 (opposite on everything).
 *
 * Mean absolute difference rather than Euclidean: one axis disagreeing wildly
 * should not swamp seven that agree, because a cold week of diving and a cold
 * week of walking really are neighbours.
 */
export function vibeDistance(a, b) {
  let sum = 0;
  for (const axis of VIBE_AXES) sum += Math.abs((a[axis] ?? 50) - (b[axis] ?? 50));
  return sum / (VIBE_AXES.length * 100);
}
