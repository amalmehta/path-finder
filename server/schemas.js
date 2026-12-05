// JSON schemas handed to the Messages API via `output_config.format`, so every
// model response comes back as a shape the UI can render without defensive
// parsing. All objects are closed (`additionalProperties: false`) and list every
// property in `required` - the constrained decoder needs the full shape.
//
// Structured outputs reject numeric and length constraints (minimum, maximum,
// minLength, maxItems...) with a 400, so bounds live in descriptions and the
// server enforces them after the response arrives. test/schemas.test.mjs
// guards this.

const str = (description) => ({ type: "string", description });
const strList = (description) => ({ type: "array", items: { type: "string" }, description });
const int = (description) => ({ type: "integer", description });

const LAT = { type: "number", description: "Latitude in decimal degrees, -90 to 90" };
const LNG = { type: "number", description: "Longitude in decimal degrees, -180 to 180" };

const obj = (properties, description) => ({
  type: "object",
  description,
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

// `why` used to be its own field. The itinerary schema compiles to a decoding
// grammar, and at 67 properties the API refused the whole call as too large, so
// the reason now rides inside `detail`. See test/schemas.test.mjs for the budget.
const BLOCK = obj(
  {
    title: str("Short name for what they are doing"),
    detail: str("Two or three sentences: where, roughly how long, how to get there, what it actually feels like. End with why THIS traveller, tying back to their stated motive or taste."),
  },
  "A single scheduled block of a day"
);

export const PROFILE_SCHEMA = obj({
  travelerType: str("A two-to-four word archetype, invented for this person, not a generic label"),
  summary: str("Three or four sentences describing how this person moves through a place, addressed to them as 'you'"),
  axes: {
    type: "array",
    description: "Six to eight scored dimensions of travel temperament",
    items: obj({
      key: str("lowercase slug, e.g. 'pace'"),
      label: str("Human label, e.g. 'Pace'"),
      lowLabel: str("What a score near 0 means, 1-3 words"),
      highLabel: str("What a score near 100 means, 1-3 words"),
      score: int("0 to 100"),
      read: str("One sentence on why this score, citing their taste"),
    }),
  },
  translations: {
    type: "array",
    description: "Explicit bridges from a specific thing they like to a travel implication. At least five.",
    items: obj({
      from: str("The exact artist, film, book or place they named"),
      fromKind: { type: "string", enum: ["music", "film", "books", "places", "notes"] },
      implication: str("What that implies about where and how they should travel"),
    }),
  },
  signatureMoves: strList("Things this person should always do on a trip, 3-5 items"),
  avoid: strList("Things that would waste this particular person's trip, 3-5 items"),
  openQuestions: strList("What the profile still cannot tell, 2-4 items"),
});

export const FEED_SCHEMA = obj({
  cards: {
    type: "array",
    description: "Destination recommendations, ordered strongest fit first",
    items: obj({
      slug: str("lowercase-hyphenated unique id, e.g. 'porto-portugal'"),
      name: str("Place name as a traveller would say it"),
      country: str("Country or territory"),
      region: str("Sub-region or continent, e.g. 'Northern Portugal'"),
      lat: { ...LAT, description: "Latitude of the destination's centre in decimal degrees, -90 to 90" },
      lng: { ...LNG, description: "Longitude of the destination's centre in decimal degrees, -180 to 180" },
      oneLiner: str("One vivid sentence on what the place is"),
      whyYou: str("Two or three sentences addressed as 'you', naming at least one specific thing from their taste"),
      tasteHooks: strList("The exact taste items this draws on, 2-4"),
      vibeTags: strList("Four to six short lowercase tags"),
      activities: strList("Three to five things they would actually do there, two to five plain words each, the main one first - 'boat to the ice edge', 'dog-sled a day', 'scramble the granite'. What they would be doing, not what the place is like."),
      bestMonths: strList("Two to four month names that suit this trip"),
      idealLength: str("e.g. '5-7 days'"),
      budgetBand: { type: "string", enum: ["shoestring", "moderate", "splurge"] },
      pitchAngle: {
        type: "string",
        enum: ["core", "sleeper", "stretch"],
        description: "core = squarely their taste; sleeper = under-visited fit; stretch = deliberately outside the comfort zone",
      },
      // Kept apart from the pitch on purpose. How well a place fits someone and
      // how hard it is to get to are different questions, and rolling them
      // together is what makes a feed where everything is a fjord with a ferry.
      reach: {
        type: "string",
        enum: ["easy", "fair", "far"],
        description: "easy = a direct or one-stop flight to a real airport, then little or nothing; fair = two legs, or a flight and a drive; far = three legs, a ferry, a season, a permit, or a long road",
      },
      signatureDay: str("One sentence sketching the single best day here for them"),
    }),
  },
});

// What you would do at places already in the feed, for cards drawn before
// cards were asked for it. Keyed by slug so the answer lands on the right card.
export const ACTIVITIES_SCHEMA = obj({
  cards: {
    type: "array",
    description: "One entry per card you were given, in the same order",
    items: obj({
      slug: str("The card's slug, copied exactly as given"),
      activities: strList("Three to five things they would actually do there, two to five plain words each, the main one first - 'boat to the ice edge', 'dog-sled a day', 'scramble the granite'. What they would be doing, not what the place is like."),
    }),
  },
});

export const INTERVIEW_SCHEMA = obj({
  title: str("A working name for this trip, two to six words, from what they have said so far - the kind of trip, not only the place. Its title until the itinerary names it properly."),
  ready: { type: "boolean", description: "True when the answers so far are enough to build a genuinely tailored itinerary" },
  readSoFar: str("One or two sentences on the shape of trip you are now planning to build for them, in practical terms - not a reading of their motives. Empty string on the first round."),
  questions: {
    type: "array",
    description: "The next questions to ask. Empty array when ready is true.",
    items: obj({
      id: str("lowercase-hyphenated id"),
      prompt: str("The question, addressed as 'you'"),
      why: str("One short line telling them what this question changes about the itinerary"),
      kind: { type: "string", enum: ["open", "choice", "scale"] },
      choices: strList("Options for kind='choice' (3-5), or the two poles for kind='scale'. Empty array for kind='open'."),
      placeholder: str("Example answer for kind='open'. Empty string otherwise."),
    }),
  },
});

// Written first, on purpose: output is generated in schema order, so the plan
// commits to what it must get right, and to the generic version it is not
// writing, before any day exists to rationalise afterwards. Three top-level
// fields rather than one object: the wrapper would be a property of its own,
// one past the grammar budget the API accepts. The server folds them into
// \`brief\` once the plan is back.
const BRIEF = {
  briefMustGetRight: str("The one thing this plan has to get right for this trip, in one sentence, in terms of what they told you"),
  briefTensions: strList("Where what they asked for pulls against itself, the season or the place - 'quiet' and 'Kyoto in November' - and how the plan settles each, one sentence apiece. At most three. Empty array if there are none; never invent one."),
  briefNotThis: str("The generic version of this trip a guidebook would write, in one sentence: the plan you are deliberately not writing"),
};

export const ITINERARY_SCHEMA = obj({
  ...BRIEF,
  title: str("A name for this specific trip, not the destination name"),
  destination: str("Place name"),
  headline: str("One sentence pitching this itinerary back to them"),
  premise: str("Two or three sentences restating why THEY are going, drawn from their interview answers"),
  tripLength: int("Number of days, 1 to 30"),
  season: str("When this itinerary assumes they are going"),
  assumptions: strList("Everything you had to decide that they did not tell you - destination, dates, length, budget, who is coming - each phrased so they can correct it. Empty array if nothing was assumed."),
  basecamps: {
    type: "array",
    description: "Where they sleep, in the order they stay there",
    items: obj({
      name: str("Neighbourhood, town or area to sleep in"),
      lat: { ...LAT, description: "Latitude of this base in decimal degrees, -90 to 90" },
      lng: { ...LNG, description: "Longitude of this base in decimal degrees, -180 to 180" },
      nights: int("Nights here, at least 1"),
      whyHere: str("Why this base and not the obvious one"),
      lodgingStyle: str("The kind of place to book, with a rough nightly figure"),
    }),
  },
  days: {
    type: "array",
    items: obj({
      day: int("Day number, starting at 1"),
      theme: str("Three to six words naming the shape of the day"),
      morning: BLOCK,
      afternoon: BLOCK,
      evening: BLOCK,
      meal: BLOCK,
      backup: str("The fallback if the day falls apart: what to do instead, and what it covers for - rain, closure, low energy"),
      budgetNote: str("Rough spend for the day"),
    }),
  },
  bookNow: {
    type: "array",
    items: obj({
      item: str("What to book, apply for or arrange"),
      whenToBook: str("How far ahead, as a lead time: 'four months ahead', 'six to nine months ahead'"),
      note: str("The catch, or the trick to getting it"),
      kind: {
        type: "string",
        enum: ["permit", "booking", "gear", "admin"],
        description: "permit = anything rationed by an authority (permit, licence, quota, lottery, visa, protected-area entry) where missing the window means you cannot do it at all; booking = a reservation that can usually be found elsewhere; gear = something to buy or hire; admin = cash, insurance, documents",
      },
    }),
  },
  budget: obj({
    band: { type: "string", enum: ["shoestring", "moderate", "splurge"] },
    perDay: str("Rough per-person daily spend excluding flights, with currency"),
    total: str("Rough all-in per-person total, with currency"),
    breakdown: strList("One line per category, e.g. 'Lodging - 90 EUR/night - guesthouse in Tvoroyri, booked direct'"),
  }),
  packing: strList("Five to eight items specific to THIS trip, not a generic list"),
  pacingNote: str("How hard this itinerary runs, and what to drop first if it's too much"),
  oneStretch: str("One deliberately uncomfortable thing outside their defaults: what it is, and why it is worth being uncomfortable for"),
  tasteCallbacks: {
    type: "array",
    description: "Where their music, film and book taste literally shows up in the plan, one line each",
    items: { type: "string" },
  },
  learnings: strList("Durable facts about this traveller learned from the interview, worth remembering for their NEXT trip. Phrase each as a standalone sentence. 3-6 items."),
  constraints: obj(
    {
      budget: str("Their budget reality, or empty string if unknown"),
      pace: str("Preferred pace, or empty string"),
      tripLength: str("Typical trip length, or empty string"),
      dietary: str("Food constraints, or empty string"),
      mobility: str("Physical constraints, or empty string"),
      travelStyle: str("Solo/partner/group and how they book, or empty string"),
    },
    "Reusable constraints to carry into future trips. Use empty strings for anything not established."
  ),
});

// A brief for a place the feed suggested and they kept: what it would be like
// to go, for someone deciding whether to. Moments rather than a schedule, and
// named places for the pictures, since a Wikipedia article on "the Faroe
// Islands" leads with a cannon as often as a cliff.
export const PLACE_BRIEF_SCHEMA = obj({
  title: str("A name for this trip, three to six words, not the place name"),
  dek: str("One sentence under the title saying what the trip is, in plain words"),
  pullQuote: str("The trip in under twelve words, as a line worth setting large. No quotation marks."),
  whyYou: str("Two or three sentences on why this suits them, naming specific things from their taste or their log"),
  wrongIf: str("One sentence on what would make this the wrong trip for them, in their terms - the honest reason to say no"),
  moments: {
    type: "array",
    description: "Three or four moments from the trip as it would feel, in the order they would come. Not a day plan: no times, no 'day 1'.",
    items: obj({
      title: str("Two to five words"),
      text: str("Two sentences: where exactly, and what it is like to be there"),
      photoOf: str("A real, specific landmark, island, valley, street or building this moment happens at, named as its Wikipedia article would be, e.g. 'Mykines' or 'Gásadalur'. Empty string if none fits."),
    }),
  },
  when: str("When to go and why, and when not to, in two sentences"),
  howLong: str("How long, and the shape of it - how many bases, how much moving - in one sentence"),
  cost: str("A rough per-person cost for the length suggested, with currency, flights excluded, and what drives it. One sentence; it is an estimate and should read like one."),
  gettingThere: str("How they would get there from where they live, with the legs and rough travel time, in one sentence. If home is not known, from the nearest international hub."),
  knowBefore: strList("Three to five practical things to know before deciding: entry, permits and when they open, closures, the thing everyone gets wrong. Prefer the checked facts given; never invent a rule."),
  theCatch: str("The honest trade-off of this place, in one or two sentences"),
});

// A second read of a finished plan, against its own brief. It rewrites only
// blocks that fail, so a good plan comes back unchanged.
export const CRITIQUE_SCHEMA = obj({
  verdict: str("One plain sentence on how well the plan answers its brief, naming the weakest part if there is one"),
  fixes: {
    type: "array",
    description: "Blocks to rewrite, at most four, worst first. Empty array if every block earns its place.",
    items: obj({
      day: int("The day number as it appears in the plan"),
      slot: { type: "string", enum: ["morning", "afternoon", "evening", "meal"] },
      problem: str("What is wrong with the block as written, under fifteen words: generic, ignores the brief, unworkable geography, contradicts what they said"),
      block: BLOCK,
    }),
  },
});

export const LOCATE_SCHEMA = obj({
  places: {
    type: "array",
    description: "One entry per input id",
    items: obj({
      id: str("The id exactly as given"),
      lat: LAT,
      lng: LNG,
      confidence: {
        type: "string",
        enum: ["exact", "approximate", "unknown"],
        description: "exact = a specific town, neighbourhood or landmark; approximate = a region or anything broader; unknown = too vague to place, with 0 for both coordinates",
      },
    }),
  },
});

// What is in this photograph, and where was it taken.
//
// `placed` is separate from the coordinates on purpose: a picture of a hotel
// room or somebody's dinner has no location in it, and the honest answer is
// that it cannot be placed rather than a plausible-looking guess. The
// alternatives exist for the same reason - a great many old towns look alike,
// and offering the second and third reading is better than picking one and
// sounding certain.
export const PHOTO_PLACE_SCHEMA = obj({
  placed: {
    type: "boolean",
    description: "True only if you can name an actual place this was taken. False for a photo with no location in it - a meal, an interior, a document, a close-up of an animal, a screenshot.",
  },
  name: str("The place, as a traveller would write it: 'Cinque Terre, Italy', 'Kinkaku-ji, Kyoto'. Empty string if placed is false."),
  lat: LAT,
  lng: LNG,
  confidence: {
    type: "string",
    enum: ["exact", "approximate", "unknown"],
    description: "exact = you recognise the specific spot; approximate = you can name the region or a likely city but not the spot; unknown = you cannot place it, with 0 for both coordinates",
  },
  what: str("What is actually in the picture, in one plain sentence. Always filled in, even when you cannot place it - it is what tells the reader you looked at the right photo."),
  how: str("What gave it away: the named things you recognised, or the evidence you reasoned from - architecture, vegetation, light, signage, number plates, the shape of the coast. Say 'nothing specific enough' rather than inventing a reason."),
  alternatives: {
    type: "array",
    description: "Up to three other readings, best first, when the photo genuinely could be elsewhere. Empty when you are sure, or when you could not place it at all.",
    items: obj({
      name: str("The other place it could be"),
      lat: LAT,
      lng: LNG,
      why: str("One line on why this one is also possible"),
    }),
  },
});

// One thing worth telling somebody about each person in your crew.
//
// `who` has to come back exactly as given: these are matched against the crew
// list on arrival and anything that does not match is dropped, because a nudge
// about a person who is not there is worse than no nudge.
//
// `months` and `avoid` turn a sentence in a group chat - "after March
// sometime, not August" - into something the calendar can be held against.
// They are what the person said, read into months, and nothing more: the
// checking against your own year happens on the server, where the dates are
// real.
export const NUDGE_SCHEMA = obj({
  nudges: {
    type: "array",
    description: "At most one per person, and only for people there is genuinely something to say about. Leave somebody out rather than inventing a reason to mention them.",
    items: obj({
      who: str("The person's name, exactly as given in the list"),
      headline: str("The one thing worth acting on, in a line. Specific: a place and a shape, not 'plan something with them'."),
      because: str("What they actually said that this rests on, quoted or closely paraphrased. This is the part the reader checks you on."),
      fitsKind: {
        type: "string",
        enum: ["trip", "weekend", "place", "nothing"],
        description: "What of theirs it lines up with: a trip already planned, a weekend, somewhere on the map, or nothing yet",
      },
      fitsName: str("The name of that trip, weekend or place, exactly as given. Empty string when fitsKind is 'nothing'."),
      months: strList("Months they said would work, as YYYY-MM, soonest first. Empty if they never said. Never guess a month from nothing."),
      avoid: strList("Months they ruled out, as YYYY-MM. Empty if they ruled out nothing."),
      urgency: {
        type: "string",
        enum: ["now", "soon", "someday"],
        description: "now = something has to be decided or booked shortly; soon = worth a message this month; someday = keep in mind",
      },
    }),
  },
});

// One day of a plan rewritten, with the rest left as it is. The day has the
// same shape as the day it replaces, so everything that reads a plan reads it.
export const DAY_CHANGE_SCHEMA = obj({
  day: ITINERARY_SCHEMA.properties.days.items,
  newBookings: {
    ...ITINERARY_SCHEMA.properties.bookNow,
    description: "Anything the new day needs booked that the plan does not already list. Empty array if nothing.",
  },
  knockOn: str("One sentence on what this change leaves wrong elsewhere in the plan and that you were not allowed to touch: a booking no longer needed, a total that moved, a night that now has to be elsewhere. Empty string if nothing."),
});

// Laying a planned trip onto real dates.
//
// This does not rewrite the itinerary. The days already exist, with their
// mornings and afternoons and their backup plan; what is missing is which
// date each one should fall on and what time to start, given what the weather
// will actually be doing and when it will be light.
//
// So the model moves days around and says why, and the writing stays where it
// was. `planDay` is the number of a day in the itinerary - a small integer,
// for the same reason the trip order uses one: a long id copied back wrong
// fails silently and takes a day's plan with it.
export const SCHEDULE_SCHEMA = obj({
  headline: str("Three to seven words for the shape of this schedule. Not 'Your Itinerary'."),
  reading: str("Two or three sentences on how the week was laid out and what drove it - the weather, the light, a tide, a market day."),
  days: {
    type: "array",
    description: "One entry per date given to you, in date order, every date used exactly once.",
    items: obj({
      date: str("The date, YYYY-MM-DD, exactly as given"),
      planDay: int("Which numbered day of the existing plan goes here. Every planned day must be used exactly once."),
      why: str("One sentence on why this planned day belongs on this date. Name the condition: the clear window, the wind dropping, the long light. Empty string if the order simply did not matter."),
      start: str("When to start, as HH:MM in local time, chosen against first light rather than habit. Empty string if nothing turns on the hour."),
      useBackup: {
        type: "boolean",
        description: "True when the weather on this date means the day's backup plan is the better one. Only when the conditions genuinely call for it.",
      },
      slots: {
        type: "array",
        description: "Only the parts of this day whose timing or order you are changing, or that the weather bears on. Leave it empty when the day runs as written.",
        items: obj({
          slot: {
            type: "string",
            enum: ["morning", "afternoon", "evening", "meal"],
            description: "Which part of the planned day this is about",
          },
          at: str("When to do it, HH:MM local. Empty string if no particular time."),
          note: str("One line on the timing or the weather bearing on it - 'the wind drops after three', 'low tide at 06:40'. Never repeat the plan itself."),
        }),
      },
    }),
  },
  moved: strList("Each day you moved from its original position, said plainly: 'the ridge walk moved from day 2 to day 5, which is the only dry one'. Empty if nothing moved."),
  watch: str("What to check again nearer the time, given how far off this is and whether it came from a forecast or from the record. One or two sentences."),
});

export const RESUME_SCHEMA = obj({
  headline: str("A one-line title for this traveller, the way a CV headline works. Specific to them, never generic."),
  summary: str("Three or four sentences addressed as 'you', describing how they travel, drawn only from the record below"),
  strengths: {
    type: "array",
    description: "Four to six things this traveller is genuinely good at, each earned by the record",
    items: obj({
      title: str("Two to four words, e.g. 'Cold-weather walking'"),
      evidence: str("One sentence citing the actual trips, ratings or notes that prove it"),
    }),
  },
  patterns: {
    type: "array",
    description: "Three to five patterns visible in the record that they may not have noticed themselves",
    items: obj({
      pattern: str("The pattern, in one line"),
      evidence: str("The trips or numbers it comes from"),
    }),
  },
  signatureTrip: obj(
    {
      destination: str("One of the trips they have actually logged"),
      why: str("Why this one stands for how they travel"),
    },
    "The trip that best represents them"
  ),
  growthEdges: {
    type: "array",
    description: "Two or three things the record shows they have never done, worth trying",
    items: obj({ title: str("Short name"), why: str("Why it would suit them, and why it would stretch them") }),
  },
  nextMoves: {
    type: "array",
    description: "Two or three specific places that follow from the record",
    items: obj({ destination: str("A real place"), why: str("The line from their record to this place") }),
  },
});

export const ORDER_SCHEMA = obj({
  headline: str("Three to six words naming the shape of this run of trips. Not 'Your Travel Plan'."),
  reading: str("Two sentences at most on why this is the order, as 'you'."),
  order: {
    type: "array",
    description: "Every trip given to you, best first. Use the exact tripId from the input.",
    items: obj({
      // A number, not the id.
      //
      // This asked for a 36-character UUID copied back exactly, and a
      // mis-copied one does not fail loudly - the trip is dropped from the
      // ranking and appended at the end with no reason against it, which
      // reads as the model having nothing to say about it. The same echo
      // failed two runs in three in the pick-three feature. Small integers
      // are the fix there and here.
      trip: int("The number of the trip, from the numbered list given to you"),
      why: str("ONE sentence, under 30 words, on why it sits here. Name the real reason - a window, a permit, what it builds on."),
      pairWith: int("The number of another trip to run in the same journey, when geography makes that obvious. 0 when there is none."),
    }),
  },
  waiting: str("One sentence on what is blocked and what to do about it, or an empty string if nothing is."),
});

export const WEEKEND_SCHEMA = obj({
  reading: str("ONE sentence, as 'you', on what is actually within reach of where they live - the shape of their weekends, not a greeting."),
  weekends: {
    type: "array",
    description: "One entry per weekend you are proposing something for, in date order. Only the free ones you were given, and only the ones where something is genuinely worth doing.",
    items: obj({
      friday: str("The Friday of that weekend, YYYY-MM-DD, copied exactly from the list you were given"),
      name: str("Where to go. Specific enough to drive to: a valley, a town, a stretch of coast, a trailhead."),
      goingTo: str("The town or place to put into a map search, as you would type it. A place name only, no commentary."),
      hours: str("How long it takes to get there from where they live, one way, in a few words. Say how - 'two hours up 101', 'forty minutes then a ferry'."),
      why: str("ONE sentence on why this place on this particular weekend. The season, the tide, the light, what is open or shut, what is happening there."),
      doing: str("What they would actually do with the two days, in one sentence. Not a list of sights."),
      night: str("Where to sleep, or 'back the same night' when it does not need one. A few words."),
      stretch: {
        type: "string",
        enum: ["easy", "full", "big"],
        description: "easy = a day out with time to spare; full = both days used properly; big = leaving Friday night and getting back late Sunday",
      },
    }),
  },
  nearby: str("ONE sentence naming something good within range that you did NOT put on a weekend, and what it is waiting for - a season, a booking, a longer trip. Empty string if nothing stands out."),
});

export const YEAR_SCHEMA = obj({
  reading: str("ONE or TWO sentences, as 'you', on the shape of this year: what it is built around and what it gives up."),
  slots: {
    type: "array",
    description: "The months you are planning, in order, earliest first. Only months worth going somewhere - a month with nothing in it is not a slot.",
    items: obj({
      month: str("The month, as YYYY-MM, from the list of months you were given"),
      n: int("The number of the place or event from the numbered list, or 0 when you are proposing something that is not on their list yet"),
      what: str("What this month is: the place or event. If n is 0, name what you are proposing."),
      span: str("How long to give it, in a few words: a long weekend, a week, ten days"),
      dates: str("The actual dates, as YYYY-MM-DD to YYYY-MM-DD, ONLY when you were given free runs and these sit inside one. Empty string when you were given no calendar - do not guess a week."),
      why: str("ONE sentence: why this, this month. The specific reason - the light, the swell, the permits, the fact it is the only month it is open."),
      weather: str("What the weather and the daylight are actually doing there that month, in a few words. Not a forecast - the pattern."),
      holidays: str("Public or school holidays that change the price or close things, theirs or the destination's, in a few words. Empty string when none matter."),
      doing: str("ONE thing worth doing there that is specific to that month and would not be true in another one"),
      book: str("What has to be booked and roughly when, in a few words. Empty string when nothing needs booking ahead."),
      // These two are typed into a flight search and a hotel search exactly as
      // given, so they are place names and nothing else. Anything with a
      // reason in it - "Tromsø centre, for the darker skies" - breaks both.
      flyTo: str("The city or town to fly into, written the way you would type it into a flight search. A place name only: no airport code, no commentary, no 'or'."),
      stayIn: str("The town to stay in, written the way you would type it into a hotel search. A place name only. Say WHY that town in `why` or `doing`, never here."),
    }),
  },
  leftOut: str("ONE sentence on what from their list has no month in this horizon, and why. Empty string when nothing was left out."),
});

export const CREW_SCHEMA = obj({
  reading: str("ONE sentence, as 'you', on what this conversation is actually about. Not a summary of it."),
  together: str("What the group as a whole is up for, if it is acting as a group at all. Empty string when it is only individuals talking."),
  people: {
    type: "array",
    description: "Everyone in this conversation who said anything about travelling. Leave out people who only talked about something else.",
    items: obj({
      who: str("Their name as it appears in the conversation. Never invent one; use what is written."),
      upFor: str("What they are up for, in a few words: a place, a kind of trip, a month, or 'anything'"),
      firmness: {
        type: "string",
        enum: ["mentioned", "keen", "planning"],
        description: "mentioned = said it in passing; keen = said yes to something specific; planning = dates, money or bookings are being discussed",
      },
      when: str("Any timing they gave, in a few words. Empty string if they gave none."),
      blockers: str("What they said would stop them - money, dates, work, a visa, a baby. Empty string if nothing."),
      said: str("The shortest quote from them that shows it, copied exactly. Never paraphrase into quotes."),
    }),
  },
});

export const EVENT_SCHEMA = obj({
  name: str("What it is actually called, properly spelled"),
  place: str("Where it happens, specific enough to put a pin in: the town or site, with the country"),
  lat: LAT,
  lng: LNG,
  when: str("When it runs, in a few words - the months or the part of the month. Not a year."),
  moves: str("Why the dates move year to year, in a few words, or an empty string when they do not"),
  howLong: str("How long it lasts, and how long someone should actually give it, in a few words"),
  gettingIn: str("How you get in: on sale when, a lottery, a ballot, registration, or just turn up. The specific mechanism."),
  actBy: str("How far ahead you have to do something about it, in a few words. Empty string if you can decide late."),
  whatItIs: str("TWO sentences at most, in the same voice as everything else: what this actually is, not what a listing would say."),
  knowThis: str("ONE sentence: the unglamorous thing people find out too late. Heat, dust, cost, the walk back, the year it sells out in minutes."),
  unsure: str("Say what you are not certain of, if anything - a date pattern, which city, whether it still runs. Empty string when you are confident."),
});

export const NEXT_SCHEMA = obj({
  reading: str("One sentence on why these three and not the rest, as 'you'. Not a summary of the list."),
  picks: {
    type: "array",
    description: "Exactly three places from the list given, best first. Use the exact id from the input.",
    items: obj({
      // A line number, not an id. Asking a model to echo a 36-character uuid
      // is a coin toss: it came back wrong in two runs out of three, every
      // pick was dropped, and the fallback answered instead.
      n: int("The number of the place, from the numbered list given"),
      why: str("ONE sentence, under 30 words, on why this one next. Name the real reason - a season about to open, a thing it builds on, a trip it sits beside."),
      when: str("The months this wants, in a few words. Empty string only if it genuinely does not matter."),
      pairsWith: int("The number of another place it could be joined to, or 0 for none. A planned trip is not on this list, so name it in `why` instead."),
    }),
  },
  holdOff: str("One sentence naming something on the list not worth doing yet, and why. Empty string if nothing stands out."),
});

export const INSIGHT_SCHEMA = obj({
  headline: str("Two to five words naming what this map is, invented for this person. Never 'Wanderlust'."),
  reading: str("ONE sentence, under 30 words, reading the map back to them as 'you'. The one thing that matters."),
  observations: {
    type: "array",
    description: "Exactly three things the map shows that back up the reading, each naming real pins from it",
    items: obj({
      label: str("Two or three words"),
      detail: str("ONE line, under 15 words, naming at most three actual places from the map"),
    }),
  },
  blindSpot: str("One sentence, under 20 words, on what the map leaves out. Honest, not scolding."),
  nextMove: str("One sentence, under 20 words, starting with a verb and naming one place to look at next"),
});

export const SUGGEST_SCHEMA = obj({
  reading: str("One short sentence saying what you take the vague line to mean"),
  suggestions: {
    type: "array",
    description: "Real places that would satisfy it, best first. Give exactly as many as you were asked for.",
    items: obj({
      name: str("A place specific enough to put a pin in: a park, a town, a valley, a coast"),
      country: str("The country it is in"),
      lat: LAT,
      lng: LNG,
      why: str("One short sentence: why this one for this traveller, and what it costs them"),
    }),
  },
});

export const EXPLORE_SCHEMA = obj({
  reading: str("One short sentence saying what you take the ask to mean for THIS traveller"),
  places: {
    type: "array",
    description: "Five real places answering the ask, best first, mixing ones near what they already want with fresh ground",
    items: obj({
      name: str("A place specific enough to put a pin in: a trail, a coast, a valley, a town"),
      country: str("The country it is in"),
      lat: LAT,
      lng: LNG,
      why: str("One or two sentences: why this answers the ask for them, and what it costs"),
      tie: {
        type: "string",
        enum: ["near", "fresh"],
        description: "near = within reach of somewhere already on their map; fresh = new ground for them",
      },
      anchor: str("For 'near', the pin on their map it sits near, named exactly as they have it. Empty string for 'fresh'."),
    }),
  },
});

// Tidying the learnings: merged lines that name the ones they replace, and
// the few no longer true, each with why. Positions, not text, as everywhere
// a list is echoed back - a mis-copied line would be lost without a word.
export const TIDY_SCHEMA = obj({
  learnings: {
    type: "array",
    description: "One entry per merged learning. Leave out anything you would keep exactly as it is.",
    items: obj({
      text: str("The merged learning, one sentence, as specific as the most specific line it replaces. Under 40 words."),
      from: { type: "array", items: { type: "integer" }, description: "The numbers of every line this replaces, two or more." },
    }),
  },
  dropped: {
    type: "array",
    description: "Lines a newer line shows are no longer true. Usually none.",
    items: obj({
      n: int("The number of the line that is no longer true"),
      why: str("Under 20 words: which newer line overrides it, by number, and how."),
    }),
  },
});

/** A pasted booking confirmation, matched to the plan's own booking lines. */
export const CONFIRMATION_SCHEMA = obj({
  matches: {
    type: "array",
    description: "One entry per booking line in the list that this confirmation covers. Usually one; none if it covers nothing on the list.",
    items: obj({
      n: int("The number of the booking line it covers"),
      reference: str("The booking or confirmation reference exactly as written, or empty string"),
      when: str("The date and time it is for, as written or plainly restated (e.g. '14 Mar 2027, 09:10'), or empty string"),
      note: str("Anything else worth having to hand: where to check in, what to bring, the cancellation deadline. Under 25 words, or empty string."),
    }),
  },
  unmatched: str("If it covers something not on the list, what it is, in under 15 words; otherwise empty string."),
});

/** A question asked across every plan, answered from the plans alone. */
export const ACROSS_SCHEMA = obj({
  answer: str("The answer in two to four sentences, from the plans given and nothing else. Say plainly if they don't settle it."),
  plans: {
    type: "array",
    description: "The plans the answer rests on, best first, at most five.",
    items: obj({
      n: int("The plan's number in the list"),
      why: str("Under 20 words: what in that plan bears on the question."),
    }),
  },
});
