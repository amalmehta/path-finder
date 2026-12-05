// What the eval can judge about a plan without taste, and what it can only
// approximate. Kept apart from eval.mjs so the checks are tested for free
// (test/eval-checks.test.mjs) and only the run itself costs money.

/** Every block of every day, with where it sits. */
export function blocksOf(itinerary) {
  const out = [];
  for (const d of itinerary?.days || []) {
    for (const slot of ["morning", "afternoon", "evening", "meal", "backup"]) {
      const b = d[slot];
      if (!b) continue;
      const text = typeof b === "string" ? b : `${b.title || ""}. ${b.detail || ""}`;
      out.push({ day: d.day, slot, text });
    }
  }
  return out;
}

/**
 * Phrases that could be pasted into anyone's trip to anywhere. A block using
 * one is not necessarily generic, so this is a rate to watch move between
 * runs, not a verdict; the second reader is meant to rewrite exactly these.
 */
export const GENERIC = [
  /\bexplore the (old town|city|area|streets|town)\b/i,
  /\benjoy (the )?(local|regional) (cuisine|food|dishes|specialities|specialties)\b/i,
  /\bsoak (in|up) the (atmosphere|views|vibe)\b/i,
  /\btake in the (views|sights|scenery)\b/i,
  /\bwander (the|through the) (streets|old town|lanes)\b/i,
  /\bhidden gems?\b/i,
  /\bimmerse yourself\b/i,
  /\bvibrant\b/i,
  /\bbustling\b/i,
  /\bat your (own )?leisure\b/i,
  /\bfree time to explore\b/i,
  /\bsomething for everyone\b/i,
  /\bmust[- ]see\b/i,
];

/** How many blocks use a stock phrase, and which. */
export function genericBlocks(itinerary) {
  const hits = [];
  for (const b of blocksOf(itinerary)) {
    const phrase = GENERIC.map((re) => re.exec(b.text)?.[0]).find(Boolean);
    if (phrase) hits.push({ day: b.day, slot: b.slot, phrase });
  }
  return hits;
}

/**
 * The checks on what a plan does with its brief, beyond the mechanics:
 * hard constraints the brief stated, how much stock phrasing got through, and
 * whether the second read ran. `c.forbid` are patterns no day may contain
 * ("no driving" -> /\b(rent|hire)(ing)? a car\b/); `c.notDestination` a
 * place the brief ruled out; `c.basecamps` an exact count asked for.
 */
export function qualityChecks(c, trip, { genericLimit = 2 } = {}) {
  const it = trip.itinerary || {};
  const blocks = blocksOf(it);
  const generic = genericBlocks(it);
  const broke = (c.forbid || []).flatMap((re) => blocks.filter((b) => re.test(b.text)).map((b) => `day ${b.day} ${b.slot}: ${re.exec(b.text)[0]}`));
  return {
    "keeps the brief's hard limits": broke.length === 0 || broke.slice(0, 3).join("; "),
    "goes nowhere the brief ruled out": !c.notDestination || !c.notDestination.test(`${trip.destination} ${it.destination || ""}`) || `planned ${trip.destination}`,
    "as many bases as asked": !c.basecamps || (it.basecamps || []).length === c.basecamps || `${(it.basecamps || []).length} basecamps, asked for ${c.basecamps}`,
    [`stock phrases in ${genericLimit} blocks or fewer`]: generic.length <= genericLimit || `${generic.length}: ${generic.slice(0, 4).map((g) => `day ${g.day} "${g.phrase}"`).join(", ")}`,
    "the second read ran": Boolean(it.review?.verdict) || "no review on the plan",
    "says what it must get right": Boolean(it.brief?.mustGetRight) || "no brief stated before the days",
  };
}

/**
 * A sample of blocks for the judge: spread across the days, the same blocks
 * for the same plan every run, so two runs are compared like for like.
 */
export function judgeSample(itinerary, size = 8) {
  const all = blocksOf(itinerary).filter((b) => b.slot !== "backup");
  if (all.length <= size) return all;
  const step = all.length / size;
  return Array.from({ length: size }, (_, i) => all[Math.floor(i * step)]);
}

export const JUDGE_SYSTEM = `You judge one thing about blocks from a travel plan: could this block be pasted,
unchanged or with the place name swapped, into anyone's trip to this destination? A block is generic when
it names no specific place, time, route, person, dish or reason that belongs to this trip; when it is
what everyone does there; or when it is mood without content. A block is specific when someone who knows
the place would recognise a real choice in it. Be strict: most travel writing is generic.`;

export const JUDGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdicts"],
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["n", "generic", "why"],
        properties: {
          n: { type: "integer", description: "The block's number" },
          generic: { type: "boolean", description: "True if it could be in anyone's trip there" },
          why: { type: "string", description: "Under 15 words" },
        },
      },
    },
  },
};

export const judgePrompt = (destination, sample) =>
  `Destination: ${destination}\n\n${sample.map((b, i) => `${i + 1}. (day ${b.day}, ${b.slot}) ${b.text.slice(0, 600)}`).join("\n\n")}`;
