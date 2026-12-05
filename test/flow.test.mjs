// End-to-end walk through the online path - taste -> profile -> feed ->
// interview -> itinerary -> learnings cache - with the Messages API mocked.
// Confirms the routes wire together and that each call actually receives the
// context it is supposed to (profile, prior answers, remembered learnings).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const prompts = [];
// What the second read of the next plan answers, and whether it fails; each is
// used once and then goes back to "nothing to fix".
let critiqueReply = null;
let critiqueFails = false;

// Minimal but schema-valid payloads, chosen by which system prompt arrived.
const REPLIES = {
  profile: {
    travelerType: "Slow reader of places",
    summary: "You move slowly.",
    axes: [{ key: "pace", label: "Pace", lowLabel: "Slow", highLabel: "Packed", score: 140, read: "Because of the records." }],
    translations: [{ from: "Grouper", fromKind: "music", implication: "Wants fog." }],
    signatureMoves: ["Stay put longer."], avoid: ["Day trips."], openQuestions: ["Budget?"],
  },
  schedule: {
    headline: "Built around the one dry morning",
    reading: "The walking goes where the wind drops.",
    // Deliberately awkward: a date not in the run, a planned day used twice,
    // one planned day never mentioned, a start time that is not a time, and
    // a slot that is not a slot.
    days: [
      { date: "@D1", planDay: 2, why: "The clear one.", start: "06:40", useBackup: true,
        slots: [{ slot: "morning", at: "06:40", note: "Low tide at seven." },
                { slot: "nonsense", at: "09:00", note: "Should be dropped." },
                { slot: "evening", at: "not-a-time", note: "A time that is not one." }] },
      // An invented date, carrying the only mention of planned day 1 - so day
      // 1 has to be recovered onto the date that is left.
      { date: "1999-01-01", planDay: 1, why: "A date not in the run.", start: "08:00", useBackup: false, slots: [] },
      // And the same planned day offered a second time.
      { date: "@D0", planDay: 2, why: "The same planned day twice.", start: "", useBackup: false, slots: [] },
    ],
    moved: ["the ridge walk moved from day 2 to day 1"],
    watch: "Check the forecast again a week out.",
  },
  photo: {
    placed: true,
    name: "Vernazza, Cinque Terre, Italy",
    lat: 44.1350, lng: 9.6840,
    confidence: "exact",
    what: "A stack of pastel houses above a small harbour, with a stepped breakwater.",
    how: "The breakwater and the shape of the harbour are Vernazza's.",
    alternatives: [
      { name: "Manarola, Italy", lat: 44.1065, lng: 9.7275, why: "The same coast and the same colours." },
      // Unplaceable alternatives must be dropped rather than offered.
      { name: "Somewhere else entirely", lat: 999, lng: 999, why: "Not a real spot." },
    ],
  },
  feed: {
    cards: [
      { slug: "faroes", name: "The Faroe Islands", country: "Denmark", region: "North Atlantic", lat: 62.05, lng: -6.9, oneLiner: "Basalt.", whyYou: "Because of Grouper.", tasteHooks: ["Grouper"], vibeTags: ["fog"], bestMonths: ["June"], idealLength: "6 days", budgetBand: "moderate", pitchAngle: "core", reach: "far", signatureDay: "Ferry." },
      { slug: "oaxaca", name: "Oaxaca", country: "Mexico", region: "South", lat: 0, lng: 0, oneLiner: "Markets.", whyYou: "A stretch.", tasteHooks: ["Dillard"], vibeTags: ["food"], bestMonths: ["November"], idealLength: "7 days", budgetBand: "shoestring", pitchAngle: "stretch", reach: "easy", signatureDay: "Market." },
    ],
  },
  // Today's picks: places the scrolling feed above never offers, so they are
  // new to it rather than deduped away.
  daily: {
    cards: [
      { slug: "svalbard", name: "Svalbard", country: "Norway", region: "Arctic", lat: 78.22, lng: 15.65, oneLiner: "Ice.", whyYou: "The light goes in a fortnight.", tasteHooks: ["Grouper"], vibeTags: ["cold"], bestMonths: ["October"], idealLength: "5 days", budgetBand: "splurge", pitchAngle: "core", reach: "far", signatureDay: "Glacier." },
      { slug: "galicia", name: "Galicia", country: "Spain", region: "Northwest Spain", lat: 42.88, lng: -8.54, oneLiner: "Rain.", whyYou: "Chestnut season.", tasteHooks: ["Dillard"], vibeTags: ["rain"], bestMonths: ["November"], idealLength: "6 days", budgetBand: "moderate", pitchAngle: "sleeper", reach: "easy", signatureDay: "Coast." },
    ],
  },
  // Five moments and six things to know, so the trims are tested; and markup
  // in a field, which the page must print as text.
  placeBrief: {
    title: "Weather as the main event",
    dek: "A week of ferries and cliffs <script>alert(1)</script>",
    pullQuote: "Six hours of puffins and horizontal rain",
    whyYou: "Because Grouper records are mostly fog.",
    wrongIf: "You need the ferry to run on time.",
    moments: [
      { title: "The Mykines crossing", text: "A small boat from Sørvágur. Then cliffs.", photoOf: "Mykines" },
      { title: "Gásadalur at dusk", text: "The waterfall. Nothing else.", photoOf: "Gásadalur" },
      { title: "Tórshavn rain", text: "Turf roofs on Tinganes.", photoOf: "" },
      { title: "Fourth", text: "Four.", photoOf: "" },
      { title: "Fifth, trimmed", text: "Five.", photoOf: "" },
    ],
    when: "June to August, when the ferries run.",
    howLong: "Six days, one base.",
    cost: "About 150 EUR a day.",
    gettingThere: "Two legs via Copenhagen.",
    knowBefore: ["a", "b", "c", "d", "e", "f, trimmed"],
    theCatch: "The weather cancels the boat as often as not.",
  },
  weekend: {
    reading: "You live two hours from cold water and ninety minutes from rock.",
    nearby: "Año Nuevo is a January weekend, not a November one.",
    weekends: [
      { friday: "@W0", name: "Point Lobos", goingTo: "Carmel-by-the-Sea",
        hours: "an hour and a quarter down 101", why: "October is the clearest water of the year.",
        doing: "Shore dive on the Saturday and walk the headland after.", night: "a motel in Monterey", stretch: "full" },
      { friday: "@W1", name: "Pinnacles High Peaks", goingTo: "Soledad",
        hours: "ninety minutes down 101", why: "Unbearable in summer, good from late October.",
        doing: "The High Peaks loop with the cut steps.", night: "back the same night", stretch: "easy" },
      // A weekend they are away for: must never come through.
      { friday: "1999-01-01", name: "Somewhere they are away", goingTo: "Nowhere",
        hours: "no time at all", why: "Should be dropped.", doing: "Nothing.", night: "none", stretch: "full" },
    ],
  },
  year: {
    reading: "A year built around cold light.",
    leftOut: "The warm half of the list has no month here.",
    slots: [
      { month: "@M0", n: 1, what: "ignored, the place comes from the number", span: "a week",
        dates: "2099-01-01 to 2099-01-08",
        why: "The light does something in December that it does in no other month.",
        weather: "Blue dusk all day", holidays: "Shuts over Christmas",
        doing: "The winter-only boat", book: "Beds now", flyTo: "Tromsø", stayIn: "Tromsø" },
      // Outside the horizon on purpose: it must be dropped, not shown.
      { month: "1999-01", n: 1, what: "last century", span: "a week", why: "Should never appear.",
        weather: "", holidays: "", doing: "", book: "", stayIn: "Nowhere" },
      // A number nobody gave it: also dropped.
      { month: "@M1", n: 999, what: "", span: "", why: "No such place.",
        weather: "", holidays: "", doing: "", book: "", stayIn: "" },
      // Not on their map, which is allowed when it says so.
      { month: "@M1", n: 0, what: "Somewhere they have not listed", span: "four days",
        why: "Proposed rather than picked.", weather: "", holidays: "", doing: "", book: "", flyTo: "A city", stayIn: "A town" },
    ],
  },
  nudges: {
    nudges: [
      { who: "Priya", headline: "Lofoten in February, while her leave still covers it.",
        because: "She's put the leave in for the 7th-15th.", fitsKind: "place", fitsName: "Lofoten",
        months: ["@M2"], avoid: [], urgency: "now" },
      { who: "Sam", headline: "Anywhere cold, but not before March.",
        because: "He said he's in but not till payday in March.", fitsKind: "place", fitsName: "The Westfjords",
        months: ["@M4", "@M5"], avoid: ["@M2"], urgency: "soon" },
      // A second one for somebody already covered: only the first is kept.
      { who: "Sam", headline: "A duplicate that should be dropped.", because: "x",
        fitsKind: "nothing", fitsName: "", months: [], avoid: [], urgency: "now" },
      // Not in the crew at all.
      { who: "Someone Who Was Never There", headline: "Invented.", because: "Nothing.",
        fitsKind: "nothing", fitsName: "", months: [], avoid: [], urgency: "now" },
      // No headline, so there is nothing to show.
      { who: "Tom", headline: "", because: "He only mentioned Japan.",
        fitsKind: "nothing", fitsName: "", months: ["not-a-month", "2027-13"], avoid: [], urgency: "someday" },
    ],
  },
  crew: {
    reading: "Two of them have gone past saying it and the rest are being nice.",
    together: "A week somewhere with snow, loosely, in February",
    people: [
      { who: "Priya", upFor: "Lofoten, or anywhere with snow", firmness: "planning",
        when: "February, has the leave booked", blockers: "", said: "I've put the leave in for the 7th-15th" },
      { who: "Sam", upFor: "anything cold", firmness: "keen", when: "", blockers: "money until March",
        said: "I'm in but not till payday in March" },
      { who: "Tom", upFor: "Japan someday", firmness: "mentioned", when: "", blockers: "", said: "we should do Japan at some point" },
    ],
  },
  event: {
    name: "Carnaval de Salvador",
    place: "Salvador, Bahia, Brazil",
    lat: -12.97, lng: -38.5,
    when: "February or early March, the five days before Ash Wednesday",
    moves: "Tied to Lent, so it follows Easter",
    howLong: "Six days; four is plenty",
    gettingIn: "The street costs nothing; a bloco needs an abadá, sold from about October",
    actBy: "October for a bloco, earlier for a bed",
    whatItIs: "A city-wide street party built around sound trucks rather than a parade ground.",
    knowThis: "It is high summer and you will be on your feet in it for eight hours at a stretch.",
    unsure: "Rio is what most people mean by the word; confirm you want Bahia's street version.",
  },
  suggest: {
    reading: "You want animals at close range, not a city.",
    suggestions: [
      { name: "Maasai Mara", country: "Kenya", lat: -1.5, lng: 35.14, why: "Open plains, and the crossing if you time it." },
      { name: "South Luangwa", country: "Zambia", lat: -13.09, lng: 31.62, why: "Walking safaris, and far fewer vehicles." },
      { name: "Nowhere At All", country: "", lat: 999, lng: 999, why: "Junk coordinates that must be dropped." },
    ],
  },
  explore: {
    reading: "You mean walking with the sea in view, not beaches.",
    places: [
      { name: "Vágar sea cliffs", country: "Faroe Islands", lat: 62.09, lng: -7.28, why: "An hour from where you already want to be.", tie: "near", anchor: "The Faroe Islands" },
      { name: "Cinque Terre", country: "Italy", lat: 44.13, lng: 9.71, why: "Warm, busy, and nothing like your map.", tie: "fresh", anchor: "" },
      { name: "Nowhere", country: "", lat: 999, lng: 999, why: "Junk coordinates, must be dropped.", tie: "fresh", anchor: "" },
    ],
  },
  insight: {
    headline: "A cold, narrow map",
    reading: "You pin the same weather everywhere.",
    observations: [{ label: "The lean", detail: "Everything sits north." }],
    blindSpot: "No warm water anywhere on it.",
    nextMove: "Try the Azores.",
  },
  interviewRound1: {
    title: "Somewhere with no signal",
    ready: false, readSoFar: "",
    questions: [{ id: "why-now", prompt: "Why now?", why: "Sets the shape.", kind: "open", choices: [], placeholder: "..." }],
  },
  interviewDone: { ready: true, readSoFar: "You are going to be unreachable.", questions: [] },
  resume: {
    headline: "Cold-weather walker",
    summary: "You go north, and you go alone more often than not.",
    strengths: [{ title: "Cold walking", evidence: "Two trips above sixty north." }],
    patterns: [{ pattern: "You rate loose plans higher.", evidence: "Both five-star trips were barely planned." }],
    signatureTrip: { destination: "The Faroe Islands", why: "Six days, mostly weather." },
    growthEdges: [{ title: "Somewhere hot", why: "Nothing warm anywhere in the record." }],
    nextMoves: [{ destination: "The Westfjords", why: "An emptier version of what you already rate highest." }],
  },
  itinerary: {
    briefMustGetRight: "A week you cannot be reached in, not a week of sights.",
    briefTensions: ["Unreachable and June pull apart: the Faroes are busiest then, so the bases are the empty villages."],
    briefNotThis: "Torshavn, Mulafossur and a boat to Mykines, back by dinner.",
    title: "Faroes: off the grid", destination: "The Faroe Islands",
    headline: "Six days without signal.", premise: "You said you want to be unreachable.",
    tripLength: 2, season: "June",
    assumptions: ["Assumed June, because you said cold."],
    basecamps: [
      { name: "Gjogv", lat: 62.325, lng: -6.94, nights: 2, whyHere: "Empty.", lodgingStyle: "Guesthouse, ~120 EUR." },
      { name: "Torshavn", lat: 62.01, lng: -6.77, nights: 1, whyHere: "The ferry.", lodgingStyle: "Hotel, ~150 EUR." },
    ],
    days: [1, 2].map((day) => ({
      day, theme: "Walk",
      morning: { title: "Cliff", detail: "Walk it. Solitude, which is what you asked for." },
      afternoon: { title: "Rest", detail: "Nothing. Pace." },
      evening: { title: "Read", detail: "Sit. Quiet." },
      meal: { title: "Fish", detail: "Eat it. Local." },
      backup: "Stay in if it rains.",
      budgetNote: "80 EUR",
    })),
    bookNow: [
      { item: "Car", whenToBook: "2 months", note: "They run out." },
      { item: "Cash", whenToBook: "On arrival", note: "No ATM." },
      // A shorter lead than the car, to prove a permit still outranks it.
      { item: "Ridge permit", whenToBook: "3 weeks", note: "Capped.", kind: "permit" },
    ],
    budget: {
      band: "moderate",
      perDay: "150 EUR per day, excluding flights",
      total: "900 EUR all in per person",
      breakdown: ["Lodging - 240 EUR - two nights."],
    },
    packing: ["Waterproofs"], pacingNote: "Gentle.",
    oneStretch: "Mykines by ferry, which is worth the crossing.",
    tasteCallbacks: ["Grouper - the fog on day two."],
    learnings: ["Travels alone and wants to be unreachable.", "Prefers one base to three."],
    constraints: { budget: "moderate", pace: "slow", tripLength: "6-8 days", dietary: "", mobility: "", travelStyle: "solo" },
  },
};

REPLIES.dayChange = {
  // A day number other than the one asked for, which must not move the day.
  day: {
    day: 99, theme: "Harbour, slowly",
    morning: { title: "Harbour", detail: "Sit by it. Slow, as you asked." },
    afternoon: { title: "Rest", detail: "Nothing. Pace." },
    evening: { title: "Read", detail: "Sit. Quiet." },
    meal: { title: "Soup", detail: "Eat it. Local." },
    backup: "Stay in if it rains.",
    budgetNote: "40 EUR",
  },
  newBookings: [
    { item: "Harbour boat", whenToBook: "1 week", note: "Small boat.", kind: "booking" },
    // Already on the plan's list, so it must not appear twice.
    { item: "Car", whenToBook: "2 months", note: "Again.", kind: "booking" },
  ],
  knockOn: "The car is no longer needed on this day.",
};

let interviewCalls = 0;
// Set to make the next interview call fail the way a bad request does - not
// retried, straight back as an error.
let failNextInterview = false;
// Set to have the next interview call ask questions rather than say it's done.
let askNextInterview = false;

/** N months on from this one, as YYYY-MM, so the tests never go stale. */
const monthAhead = (n) => {
  const d = new Date(`${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    // The key is tried by looking the model up, and work that can wait is
    // offered as a batch; this mock takes no batches, so it runs live.
    if (req.url.includes("/v1/models/")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "model", id: "claude-opus-5-5", display_name: "Opus", created_at: "2026-01-01T00:00:00Z" }));
    }
    if (req.url.includes("/v1/messages/batches")) {
      res.writeHead(404, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "not_found_error", message: "no batches here" } }));
    }
    const body = JSON.parse(raw || "{}");
    const system = body.system.map((s) => s.text).join("");
    // A string for everything but the vision call, which sends content blocks.
    const content = body.messages[0].content;
    const user = typeof content === "string"
      ? content
      : content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    prompts.push({ system, user, content, effort: body.output_config?.effort });
    if (failNextInterview && system.includes("interviewing someone")) {
      failNextInterview = false;
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "made to fail" } }));
    }

    let reply;
    if (system.includes("putting someone's planned trips into the order")) {
      // Deliberately perverse: reversed, one trip dropped, one position that
      // is not on the list, and a trip paired with itself.
      const ns = [...user.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1])).reverse();
      reply = {
        headline: "Two autumns",
        reading: "Soonest first.",
        waiting: "",
        order: [
          ...ns.slice(0, -1).map((n, i) => ({ trip: n, why: `Reason ${i}`, pairWith: i === 0 ? (ns[1] ?? 0) : 0 })),
          { trip: 99, why: "A position that does not exist", pairWith: 0 },
          { trip: ns[0], why: "The same trip again", pairWith: ns[0] },
        ],
      };
    }
    else if (system.includes("changing one day of a plan")) reply = REPLIES.dayChange;
    else if (system.includes("something they want to be at")) reply = REPLIES.event;
    else if (system.includes("who in it is actually up for going")) reply = REPLIES.crew;
    else if (system.includes("the one thing worth")) {
      // Months are written relative to today, so the test does not go stale.
      reply = JSON.parse(JSON.stringify(REPLIES.nudges).replace(/@M(\d+)/g, (_, n) => monthAhead(Number(n))));
    }
    else if (system.includes("filling in someone's next few weekends")) {
      const fridays = [...user.matchAll(/^(\d{4}-\d{2}-\d{2}) \(Sat /gm)].map((m) => m[1]);
      reply = {
        ...REPLIES.weekend,
        weekends: REPLIES.weekend.weekends.map((w) => ({
          ...w,
          friday: w.friday === "@W0" ? fridays[0] : w.friday === "@W1" ? fridays[1] : w.friday,
        })),
      };
    }
    else if (system.includes("laying out the next stretch")) {
      // The months are only known at run time, so fill them in from the prompt.
      const months = (/The months you are laying out: (.+)/.exec(user)?.[1] || "").split(", ");
      reply = {
        ...REPLIES.year,
        slots: REPLIES.year.slots.map((slot) => ({
          ...slot,
          month: slot.month === "@M0" ? months[0] : slot.month === "@M1" ? months[1] : slot.month,
        })),
      };
    }
    else if (system.includes("read a booking confirmation")) {
      // The first line on the list, with a reference and a time.
      reply = { matches: [{ n: 1, reference: "FERRY-7781", when: "14 Mar 2027, 09:10", note: "Check in 30 minutes before." }, { n: 99, reference: "x", when: "", note: "" }], unmatched: "a hotel breakfast" };
    }
    else if (system.includes("their own set of travel plans")) {
      reply = { answer: "The Faroes plan fits March: no permits and a short season of its own.", plans: [{ n: 1, why: "No permits, and spring is in its season." }, { n: 42, why: "not a plan" }] };
    }
    else if (system.includes("tidying the notes you have kept")) {
      // Merge the first two lines it was shown, drop the third, and try to
      // touch a line marked KEPT, which must be refused.
      const kept = [...user.matchAll(/^(\d+)\. \[KEPT\]/gm)].map((m) => Number(m[1]));
      reply = { learnings: [{ text: "Merged: the first two, said once", from: [1, 2, ...kept] }], dropped: [{ n: 3, why: "Line 4 says otherwise." }] };
    }
    else if (system.includes("second reader of a plan")) {
      reply = critiqueReply || { verdict: "It holds: every day is built around not being reachable.", fixes: [] };
      critiqueReply = null;
      if (critiqueFails) { critiqueFails = false; res.writeHead(400, { "content-type": "application/json" }); return res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } })); }
    }
    else if (system.includes("travel résumé")) reply = REPLIES.resume;
    else if (system.includes("reading someone's map back to them")) reply = REPLIES.insight;
    else if (system.includes("asking you for places")) reply = REPLIES.explore;
    else if (system.includes("too vague to put on a map")) reply = REPLIES.suggest;
    else if (system.includes("working out where it was taken")) reply = REPLIES.photo;
    else if (system.includes("putting a trip that has already been planned onto real dates")) {
      // The dates are only known at run time, so take them from the prompt.
      const dates = [...user.matchAll(/^- (\d{4}-\d{2}-\d{2}):/gm)].map((m) => m[1]);
      reply = JSON.parse(
        JSON.stringify(REPLIES.schedule).replace(/@D(\d+)/g, (_, i) => dates[Number(i)] || dates[0])
      );
    }
    else if (system.includes("place travel destinations on a map")) {
      // Place everything except taste places and anything literally called
      // "Nowhere", both of which come back "unknown".
      const items = [...user.matchAll(/- id: (\S+)\n  name: (.+)/g)].map((m) => [m[1], m[2]]);
      reply = {
        places: items.map(([id, name]) =>
          id.startsWith("taste:") || name === "Nowhere"
            ? { id, lat: 0, lng: 0, confidence: "unknown" }
            : { id, lat: 17.06, lng: -96.72, confidence: "approximate" }
        ),
      };
    } else if (system.includes("filling in one missing line on destination cards")) {
      // One answer per slug in the prompt - and one slug it was never asked
      // about, which has to be ignored rather than land on a card.
      const slugs = [...user.matchAll(/- slug: (\S+)/g)].map((m) => m[1]);
      reply = { cards: [...slugs.map((slug) => ({ slug, activities: [`walk ${slug}`, `eat in ${slug}`, `walk ${slug}`] })), { slug: "not-asked", activities: ["x"] }] };
    } else if (system.includes("writing a short brief on a place")) reply = REPLIES.placeBrief;
    else if (system.includes("building a travel profile")) reply = REPLIES.profile;
    else if (system.includes("scrolling feed")) reply = user.includes("THESE ARE TODAY'S PICKS") ? REPLIES.daily : REPLIES.feed;
    else if (system.includes("interviewing someone")) {
      reply = ++interviewCalls === 1 || askNextInterview ? REPLIES.interviewRound1 : REPLIES.interviewDone;
      askNextInterview = false;
    }
    else if (system.includes("answer one practical question")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({
        id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: "text", text: "Hire cars can go on the Suðuroy ferry if booked ahead.", citations: [
          { type: "web_search_result_location", url: "https://ssl.fo/en", title: "Strandfaraskip", cited_text: "cars", encrypted_index: "z" },
        ] }],
      }));
    }
    else if (system.includes("check the practical facts")) {
      // A searched answer: sentences carrying the pages they came from, and
      // one carrying none, which must not be kept as a checked fact.
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({
        id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: 2 } },
        content: [
          { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "Faroe Islands entry" } },
          { type: "web_search_tool_result", tool_use_id: "s1", content: [] },
          { type: "text", text: "UK passport holders need no visa for the Faroe Islands.", citations: [
            { type: "web_search_result_location", url: "https://www.gov.uk/foreign-travel-advice/faroe-islands", title: "Faroe Islands travel advice", cited_text: "No visa", encrypted_index: "x" },
            { type: "web_search_result_location", url: "https://www.gov.uk/foreign-travel-advice/faroe-islands", title: "Faroe Islands travel advice", cited_text: "dup", encrypted_index: "y" },
          ] },
          { type: "text", text: "It is lovely in June." },
        ],
      }));
    }
    else reply = REPLIES.itinerary;

    const text = JSON.stringify(reply);
    if (body.stream) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (e, d) => res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
      const msg = { id: "m", type: "message", role: "assistant", model: "claude-opus-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
      send("message_start", { type: "message_start", message: msg });
      send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
      send("content_block_stop", { type: "content_block_stop", index: 0 });
      send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } });
      send("message_stop", { type: "message_stop" });
      return res.end();
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5", content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
  });
});

await new Promise((r) => api.listen(0, r));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-test-"));
// A weather service of our own, so the tests neither reach the network nor
// pretend the real one answered. It serves a forecast shaped exactly like
// Open-Meteo's, with one deliberately clear day among the wet ones.
const weatherAsked = [];
const weather = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  weatherAsked.push(url.pathname);
  const from = url.searchParams.get("start_date");
  const to = url.searchParams.get("end_date");

  const days = [];
  for (let d = Date.parse(`${from}T00:00:00Z`); d <= Date.parse(`${to}T00:00:00Z`); d += 86400000) {
    days.push(new Date(d).toISOString().slice(0, 10));
  }
  // The second day is the clear, still one; the rest blow.
  const clear = (i) => i === 1;

  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({
    utc_offset_seconds: 3600,
    timezone: "Atlantic/Faroe",
    daily: {
      time: days,
      weather_code: days.map((_, i) => (clear(i) ? 0 : 61)),
      temperature_2m_max: days.map((_, i) => (clear(i) ? 12.1 : 7.4)),
      temperature_2m_min: days.map(() => 3.2),
      precipitation_sum: days.map((_, i) => (clear(i) ? 0 : 8.5)),
      precipitation_probability_max: days.map((_, i) => (clear(i) ? 5 : 80)),
      wind_speed_10m_max: days.map((_, i) => (clear(i) ? 9 : 48)),
    },
  }));
});
await new Promise((r) => weather.listen(0, r));
const weatherPort = weather.address().port;
process.env.WEATHER_FORECAST_URL = `http://127.0.0.1:${weatherPort}/forecast`;
process.env.WEATHER_ARCHIVE_URL = `http://127.0.0.1:${weatherPort}/archive`;

process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${api.address().port}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-test-key";
process.env.PATH_FINDER_DATA_DIR = dataDir;
// The tests check what the route does, not what the Keychain does, and a test
// run has no business writing a secret into somebody's login keychain.
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
process.env.PORT = "0";

const appModule = await import("../server/index.js");
await new Promise((r) => setTimeout(r, 250));
const APP = `http://127.0.0.1:${appModule.server.address().port}`;

const call = async (p, method = "GET", body) => {
  const res = await fetch(APP + p, {
    method, headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${p} -> ${res.status} ${data.error}`);
  return data;
};

const text = async (p) => {
  const res = await fetch(APP + p);
  if (!res.ok) throw new Error(`${p} -> ${res.status}`);
  return res.text();
};

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nfull online flow against a mocked Messages API\n");

let tripId;

await test("taste input derives a profile", async () => {
  const { profile } = await call("/api/taste", "POST", {
    music: ["Grouper"], film: ["Stalker"], books: ["Annie Dillard"], places: ["a wet week in Galway"], notes: "I like fog.",
  });
  assert.equal(profile.derived.travelerType, "Slow reader of places");
  assert.equal(profile.derived.axes[0].score, 100, "an out-of-range score is clamped");
  const p = prompts.at(-1);
  assert.ok(p.user.includes("Grouper"), "taste reached the prompt");
  assert.ok(p.user.includes("I like fog."), "free-text notes reached the prompt");
});

await test("the feed returns cards and records them as seen", async () => {
  const { cards } = await call("/api/feed", "POST", { count: 2 });
  assert.equal(cards.length, 2);
  const state = await call("/api/state");
  assert.deepEqual(state.feed.seen, ["faroes", "oaxaca"]);
  assert.ok(prompts.at(-1).user.includes("Slow reader of places"), "the derived profile is fed to the recommender");
});

await test("the feed never repeats a destination", async () => {
  const { cards, exhausted } = await call("/api/feed", "POST", { count: 2 });
  assert.equal(cards.length, 0, "both cards were already seen");
  assert.equal(exhausted, true);
  assert.ok(prompts.at(-1).user.includes("faroes"), "prior slugs are sent as exclusions");
});

await test("cards drawn before they said what you'd do there get it filled in, once", async () => {
  const before = (await call("/api/state")).feed.cards;
  const missing = before.filter((c) => !(c.activities || []).length);
  assert.ok(missing.length, "there are some to fill");
  // Asked twice at once - two windows opening the Feed - it is one call.
  const askedBefore = prompts.length;
  const [out, twin] = await Promise.all([call("/api/feed/activities", "POST"), call("/api/feed/activities", "POST")]);
  assert.equal(prompts.length, askedBefore + 1, "one call between them, not two");
  assert.deepEqual(twin, out, "and both get its answer");
  assert.equal(out.filled, missing.length);
  assert.equal(out.left, 0);
  const after = (await call("/api/state")).feed.cards;
  for (const c of missing) {
    assert.deepEqual(after.find((x) => x.slug === c.slug).activities, [`walk ${c.slug}`, `eat in ${c.slug}`], "on the right card, without repeats");
  }
  assert.ok(!after.some((c) => c.slug === "not-asked"), "an answer for a card nobody asked about goes nowhere");
  const asked = prompts.length;
  assert.equal((await call("/api/feed/activities", "POST")).filled, 0);
  assert.equal(prompts.length, asked, "and nothing is asked a second time");
});

await test("feed signals are recorded and fed back", async () => {
  await call("/api/feed/signal", "POST", { slug: "faroes", action: "saved" });
  await call("/api/feed", "POST", { count: 1 });
  assert.ok(prompts.at(-1).user.includes("Saved: The Faroe Islands"), "saves are sent back to the recommender");
});

await test("a saved card can be taken off the map without losing the card", async () => {
  // Before any trip exists, so the card still stands for itself on the map -
  // once a trip covers a destination, its pin replaces the card's.
  await call("/api/feed/signal", "POST", { slug: "oaxaca", action: "saved" });
  const before = await call("/api/map");
  assert.ok(before.pins.concat(before.unplaced).some((p) => p.id === "card:oaxaca"), "it reaches the map");

  const map = await call("/api/pins/card:oaxaca", "DELETE");
  assert.ok(!map.pins.concat(map.unplaced).some((p) => p.id === "card:oaxaca"), "off the map");
  // The card itself survives, so pinning it again brings it back.
  assert.ok((await call("/api/state")).feed.cards.some((c) => c.slug === "oaxaca"), "the card is still in the feed");

  await assert.rejects(call("/api/pins/card:oaxaca", "DELETE"), /404/, "and removing it twice is not a thing");
});

await test("saving a card for later keeps it without putting it on the map", async () => {
  const { signals } = await call("/api/feed/signal", "POST", { slug: "oaxaca", action: "later" });
  assert.deepEqual(signals.filter((x) => x.slug === "oaxaca").map((x) => x.action), ["later"], "one reaction per card");
  const map = await call("/api/map");
  assert.ok(!map.pins.concat(map.unplaced).some((p) => p.id === "card:oaxaca"), "undecided isn't the bucket list");
  await call("/api/feed", "POST", { count: 1 });
  assert.match(prompts.at(-1).user, /Saved for later \(interested, not decided\): Oaxaca/, "the recommender hears it as mild interest");
  await call("/api/feed/signal", "POST", { slug: "oaxaca", action: "cleared" });
});

await test("planning a trip opens an interview", async () => {
  const res = await call("/api/trips", "POST", { slug: "faroes" });
  tripId = res.trip.id;
  assert.equal(res.ready, false);
  assert.equal(res.questions.length, 1);
  assert.ok(
    prompts.at(-1).user.includes("what they want it to be like"),
    "the interview asks about the trip"
  );
  // The questions are about the trip, not about the traveller. This one drifted
  // once already - "what version of yourself are you hoping shows up" is a
  // question a travel planner has no business asking.
  const system = prompts.at(-1).system;
  assert.ok(system.includes("not a therapist"), "the interview is told where the line is");
  assert.ok(system.includes("Never ask what they are recovering from"), "and what it must not ask");
  // Two questions don't need the itinerary's deliberation; at high effort this
  // call burned half a minute of spinner to show sixty words.
  assert.equal(prompts.at(-1).effort, "medium", "the interview round runs at medium effort");
  for (const gone of ["motive and emotional shape", "version of themselves"]) {
    assert.ok(!system.includes(gone), `the interview no longer asks about "${gone}"`);
  }
  assert.ok(prompts.at(-1).user.includes("Basalt."), "the card they clicked is passed as context");
  assert.equal(res.trip.title, "Somewhere with no signal", "named from the interview before there is a plan");
});

await test("planning a place already being planned opens that trip, not a second one", async () => {
  const before = (await call("/api/state")).trips.length;
  const asked = prompts.length;
  const again = await call("/api/trips", "POST", { slug: "faroes" });
  assert.equal(again.existing, true);
  assert.equal(again.trip.id, tripId, "the same trip");
  assert.equal((await call("/api/state")).trips.length, before, "no duplicate in the list");
  assert.equal(prompts.length, asked, "and no second interview paid for");
  assert.ok((await call("/api/state")).trips.some((t) => t.slug === "faroes"), "the list knows which card a trip came from");
});

await test("coming back to an interview shows the same questions, without asking again", async () => {
  const asked = prompts.length;
  const again = await call(`/api/trips/${tripId}/resume`, "POST");
  assert.equal(prompts.length, asked, "no second call to the model");
  assert.equal(again.ready, false);
  assert.deepEqual(again.questions.map((q) => q.id), ["why-now"], "the questions it was already on");
});

await test("an interview can be stopped, and the trip built from what was said", async () => {
  askNextInterview = true;
  const { trip } = await call("/api/trips/describe", "POST", { description: "Three days of hot springs somewhere cold.", askFirst: true });
  try {
    assert.equal(trip.status, "interviewing");
    const done = await call(`/api/trips/${trip.id}/ready`, "POST");
    assert.equal(done.trip.status, "ready", "ready to build, with the rest left as assumptions");
    const back = await call(`/api/trips/${trip.id}/resume`, "POST");
    assert.equal(back.ready, true, "and it stays that way");
  } finally {
    await call(`/api/trips/${trip.id}`, "DELETE");
    await call("/api/trips/undelete", "POST").catch(() => null); // and the undo slot it left
    const s = await call("/api/state");
    const again = s.trips.find((x) => x.id === trip.id);
    if (again) await call(`/api/trips/${trip.id}`, "DELETE");
  }
});

await test("answers a failed round could not use are not kept, so sending them again is safe", async () => {
  const before = await call(`/api/trips/${tripId}`);
  failNextInterview = true;
  await assert.rejects(call(`/api/trips/${tripId}/answers`, "POST", {
    answers: [{ id: "why-now", prompt: "Why now?", answer: "I need to be unreachable." }],
  }));
  const after = await call(`/api/trips/${tripId}`);
  assert.equal(after.trip.qa.length, before.trip.qa.length, "the answers were not recorded twice over");
  assert.equal(after.trip.round, before.trip.round, "and the round did not move on");
  assert.equal(after.trip.status, "interviewing");
});

await test("answers are stored and sent into the next round", async () => {
  const res = await call(`/api/trips/${tripId}/answers`, "POST", {
    answers: [{ id: "why-now", prompt: "Why now?", answer: "I need to be unreachable." }],
  });
  assert.equal(res.ready, true);
  assert.equal(res.trip.qa.length, 1);
  assert.ok(prompts.at(-1).user.includes("I need to be unreachable."), "the answer reached the next prompt");
});

await test("the itinerary is built from the interview, not the destination", async () => {
  const { trip } = await call(`/api/trips/${tripId}/itinerary`, "POST");
  assert.equal(trip.itinerary.days.length, 2);
  assert.equal(trip.status, "planned");
  const p = prompts.findLast((x) => x.system.includes("writing the full itinerary"));
  assert.ok(p.user.includes("I need to be unreachable."), "interview answers reached the itinerary prompt");
  assert.ok(p.user.includes("outranks everything above"), "and are marked as outranking the profile");
  // The deliverable keeps the deliberation the interview gave up.
  assert.equal(p.effort, "high", "the itinerary still runs at high effort");
});

await test("a plan states its brief first, and a second reader goes over it", async () => {
  const before = prompts.length;
  const { trip } = await call(`/api/trips/${tripId}/itinerary`, "POST");
  const it = trip.itinerary;
  assert.equal(it.brief.mustGetRight, "A week you cannot be reached in, not a week of sights.");
  assert.equal(it.brief.tensions.length, 1);
  assert.equal(it.briefMustGetRight, undefined, "folded into brief, not left at the top level");
  assert.ok(it.review, "the second read is kept on the plan");
  assert.deepEqual(it.review.fixes, [], "nothing rewritten when nothing fails");
  const asked = prompts.slice(before);
  const plan = asked.findIndex((x) => x.system.includes("writing the full itinerary"));
  const read = asked.findIndex((x) => x.system.includes("second reader of a plan"));
  assert.ok(plan >= 0 && read > plan, "the second read comes after the plan");
  assert.ok(asked[read].user.includes("A week you cannot be reached in"), "and is read against the plan's own brief");
  assert.ok(asked[read].user.includes("I need to be unreachable."), "and against their own words");
  assert.equal(asked[read].effort, "medium");
});

await test("the second read rewrites only the blocks it names, and never one that isn't there", async () => {
  critiqueReply = {
    verdict: "Day 1's afternoon could be anyone's.",
    fixes: [
      { day: 1, slot: "afternoon", problem: "Generic: rest could be anywhere.", block: { title: "Lie in the Gjogv gorge", detail: "Below the guesthouse, out of the wind, phone in the room. Why you: unreachable was the point." } },
      { day: 99, slot: "morning", problem: "No such day.", block: { title: "x", detail: "y" } },
      { day: 1, slot: "afternoon", problem: "Twice.", block: { title: "z", detail: "z" } },
      { day: 2, slot: "brunch", problem: "No such slot.", block: { title: "z", detail: "z" } },
    ],
  };
  const { trip } = await call(`/api/trips/${tripId}/itinerary`, "POST");
  const it = trip.itinerary;
  assert.equal(it.days[0].afternoon.title, "Lie in the Gjogv gorge");
  assert.equal(it.days[0].morning.title, REPLIES.itinerary.days[0].morning.title, "the rest is word for word");
  assert.deepEqual(it.review.fixes, [{ day: 1, slot: "afternoon", problem: "Generic: rest could be anywhere.", was: "Rest" }]);
  assert.equal(it.review.verdict, "Day 1's afternoon could be anyone's.");
});

await test("a second read that fails leaves the plan as it was written", async () => {
  critiqueFails = true;
  const { trip } = await call(`/api/trips/${tripId}/itinerary`, "POST");
  assert.equal(trip.status, "planned");
  assert.equal(trip.itinerary.review, undefined, "no review rather than an invented one");
  assert.equal(trip.itinerary.days[0].afternoon.title, "Rest");
});

await test("a plan is written with facts checked on the web, and keeps their sources", async () => {
  const { trip } = await call(`/api/trips/${tripId}/itinerary`, "POST");
  const plan = prompts.findLast((x) => x.system.includes("never WHAT they asked for"));
  assert.ok(plan.user.includes("CHECKED ON THE WEB TODAY"), "the itinerary is told what was checked");
  assert.ok(plan.user.includes("UK passport holders need no visa"), "and what it found");
  assert.equal(trip.facts.items.length, 1, "only sentences with a source are kept");
  assert.deepEqual(trip.facts.items[0].sources, [{ url: "https://www.gov.uk/foreign-travel-advice/faroe-islands", title: "Faroe Islands travel advice" }], "each source once");
  assert.match(trip.facts.checkedOn, /^\d{4}-\d{2}-\d{2}$/, "and says when it was checked");
});

await test("what was checked on the web goes into both exports with its sources", async () => {
  const html = await text(`/api/trips/${tripId}/export.html`);
  assert.match(html, /<h2>Checked on the web<\/h2>/);
  assert.match(html, /<ul class="checked"><li>UK passport holders need no visa[^<]* <a href="https:\/\/www\.gov\.uk\/foreign-travel-advice\/faroe-islands" title="Faroe Islands travel advice">\[1\]<\/a><\/li><\/ul>/);
  assert.match(html, /Confirm visas, permits and safety with the official source/);
  const md = await text(`/api/trips/${tripId}/export.md`);
  assert.match(md, /^## Checked on the web$/m);
  assert.match(md, /^- UK passport holders need no visa.* \[Faroe Islands travel advice\]\(https:\/\/www\.gov\.uk\/foreign-travel-advice\/faroe-islands\)$/m);
});

await test("a slow build can run as a job: answered at once, collected later", async () => {
  const res = await fetch(`${APP}/api/trips/${tripId}/itinerary?async=1`, { method: "POST" });
  assert.equal(res.status, 202, "accepted, not waited for");
  const { job } = await res.json();
  assert.equal(job.state, "running");
  let seen = job;
  for (let i = 0; i < 100 && seen.state === "running"; i++) {
    await new Promise((r) => setTimeout(r, 20));
    seen = (await call(`/api/jobs/${job.id}`)).job;
  }
  assert.equal(seen.state, "done");
  assert.equal(seen.result.trip.itinerary.days.length, 2, "the result is what the route would have answered");
  assert.ok((await call("/api/jobs")).jobs.some((j) => j.id === job.id), "and it is listed, so a reloaded page can find it");
  assert.equal((await fetch(`${APP}/api/jobs/not-a-job`)).status, 404);
});

await test("only the slow routes can be run as a job", async () => {
  const res = await fetch(`${APP}/api/state?async=1`);
  assert.equal(res.status, 200, "an ordinary route just answers");
  assert.ok((await res.json()).trips, "with its ordinary answer");
});

await test("booking deadlines are counted back from a departure date", async () => {
  const before = (await call(`/api/trips/${tripId}`)).trip;
  assert.equal(before.departure, null);
  // With no date there is nothing to count back from, so nothing is dated.
  assert.deepEqual(before.bookings.map((b) => b.deadline), [null, null, null]);
  assert.equal(before.bookings.find((b) => b.item === "Car").lead, "2 months", "the readable lead is surfaced");
  assert.equal(before.bookings.find((b) => b.item === "Cash").lead, null, "and 'On arrival' is left alone");
  // The permit leads even with no dates in play, since it outranks on kind.
  assert.equal(before.bookings[0].item, "Ridge permit");

  const { trip } = await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-08-25" });
  assert.equal(trip.departure, "2027-08-25");
  assert.equal(trip.bookings.find((b) => b.item === "Car").deadline, "2027-06-25", "two months back, on the calendar");
  assert.equal(trip.bookings.find((b) => b.item === "Cash").deadline, null, "an item with no lead stays undated");
  // The thing that shuts first comes first.
  // A permit comes first whatever its lead - there is no substitute for it -
  // then the longest lead, because that window shuts first.
  assert.deepEqual(trip.bookings.map((b) => b.item), ["Ridge permit", "Car", "Cash"]);
  assert.equal(trip.bookings[0].deadline, "2027-08-04", "three weeks back");
});

await test("a plan with no date is offered one, and taking it puts deadlines on the bookings", async () => {
  const { trip: was } = await call(`/api/trips/${tripId}`);
  const held = was.departure;
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "" });

  const { trip } = await call(`/api/trips/${tripId}`);
  const offer = trip.suggestedDeparture;
  assert.ok(offer?.date > new Date().toISOString().slice(0, 10), "somewhere ahead");
  assert.equal(trip.itinerary.season, "June");
  assert.equal(offer.date.slice(5, 7), "06", "in the plan's season");

  const dated = (await call(`/api/trips/${tripId}/departure`, "POST", { date: offer.date })).trip;
  assert.equal(dated.suggestedDeparture, null, "no offer once there's a date");
  assert.equal(dated.bookings.map((b) => b.deadline).filter(Boolean).sort()[0], offer.bookBy, "it said the first booking truly");

  await call(`/api/trips/${tripId}/departure`, "POST", { date: held || "" });
});

await test("a plan's packing ticks, notes, questions, copy and maps file", async () => {
  const before = (await call(`/api/trips/${tripId}`)).trip;
  assert.ok(before.itinerary.packing.length, "the plan has something to bring");
  const item = before.itinerary.packing[0];
  let t = (await call(`/api/trips/${tripId}/packed`, "POST", { item, done: true })).trip;
  assert.equal(t.packed[item], true, "ticked");
  t = (await call(`/api/trips/${tripId}/packed`, "POST", { item, done: false })).trip;
  assert.equal(t.packed[item], undefined, "and unticked");

  t = (await call(`/api/trips/${tripId}/notes`, "POST", { day: null, text: "Ask Jóhanna about the boat." })).trip;
  t = (await call(`/api/trips/${tripId}/notes`, "POST", { day: before.itinerary.days[0].day, text: "Early night." })).trip;
  assert.equal(t.myNotes.plan, "Ask Jóhanna about the boat.");
  assert.deepEqual(t.myNotes.days[before.itinerary.days[0].day], { text: "Early night.", theme: before.itinerary.days[0].theme }, "kept with its day's theme");
  const mine = await text(`/api/trips/${tripId}/export.html?notes=1`);
  assert.match(mine, /Ask Jóhanna about the boat\./, "asked for, the notes are in their own copy");
  assert.match(mine, /Early night\./);
  assert.match(await text(`/api/trips/${tripId}/export.md?notes=1`), /_Your note:_ Early night\./);
  const found = await call(`/api/search?q=${encodeURIComponent("Jóhanna")}`);
  assert.ok(found.found.some((r) => r.tripId === tripId && /note/i.test(r.where)), "search reads the notes");
  await assert.rejects(call(`/api/trips/${tripId}/notes`, "POST", { day: 999, text: "x" }), /400/, "no such day");
  const page = await text(`/api/trips/${tripId}/export.html`);
  assert.doesNotMatch(page, /Jóhanna|Early night/, "a note is not in the saved copy");

  const asked = await call(`/api/trips/${tripId}/ask`, "POST", { question: "Can a hire car go on the ferry?" });
  assert.equal(asked.entry.answer[0].sources[0].url, "https://ssl.fo/en", "answered with its source");
  assert.equal(asked.trip.asked[0].question, "Can a hire car go on the ferry?");
  assert.ok((await call(`/api/search?q=${encodeURIComponent("hire car")}`)).found.some((r) => r.tripId === tripId && r.where === "You asked"), "search reads the questions");
  const touched = (await call("/api/state")).trips.find((x) => x.id === tripId).lastTouched;
  assert.ok(Date.now() - Date.parse(touched) < 60_000, "asking counts as touching the plan");
  t = (await call(`/api/trips/${tripId}/ask/${asked.entry.id}`, "DELETE")).trip;
  assert.equal(t.asked.length, 0, "and removed");

  const kml = await text(`/api/trips/${tripId}/plan.kml`);
  assert.match(kml, /<kml[\s\S]*<Placemark>/, "a maps file with the bases in it");
  assert.ok("nearPins" in before && "overlaps" in before, "opening a plan says what it sits near");

  const { trip: copy } = await call(`/api/trips/${tripId}/copy`, "POST");
  try {
    assert.notEqual(copy.id, tripId);
    assert.equal(copy.copyOf, tripId);
    assert.match(copy.title, /\(copy\)$/);
    assert.deepEqual(copy.itinerary, (await call(`/api/trips/${tripId}`)).trip.itinerary, "the same plan to change");
    assert.equal(copy.departure, null, "not the original's date");
    assert.equal(copy.myNotes, null, "nor its notes");
    assert.equal(copy.share, null, "nor its link");
    const combined = (await call("/api/trips/combine", "POST", { ids: [tripId, copy.id] })).trip;
    try {
      assert.equal(combined.status, "ready", "ready to build");
      assert.deepEqual(combined.combinedFrom, [tripId, copy.id]);
      assert.match(combined.qa[0].answer, /Make one trip out of two plans/);
      assert.ok(combined.qa.some((q) => q.id.startsWith("a-")) && combined.qa.some((q) => q.id.startsWith("b-")), "both interviews");
      assert.equal(new Set(combined.qa.map((q) => q.id)).size, combined.qa.length, "with no two answers sharing an id");
    } finally {
      await call(`/api/trips/${combined.id}`, "DELETE").catch(() => null);
    }
    await assert.rejects(call("/api/trips/combine", "POST", { ids: [tripId, tripId] }), /400/, "two different plans");
    const original = (await call(`/api/trips/${tripId}`)).trip;
    if (original.itinerary.basecamps?.some((b) => Number.isFinite(b.lat))) {
      assert.ok(original.overlaps.some((o) => o.id === copy.id && o.copy), "and each says the other is on the same ground");
    }
  } finally {
    await call(`/api/trips/${copy.id}`, "DELETE").catch(() => null);
  }
  await call(`/api/trips/${tripId}/notes`, "POST", { day: null, text: "" });
  await call(`/api/trips/${tripId}/notes`, "POST", { day: before.itinerary.days[0].day, text: "" });
});

await test("a usual kit, a pasted confirmation, a question across plans, a copy folder and every plan in one page", async () => {
  const { kit } = await call("/api/kit", "POST", { text: "- Passport\nEarplugs\n\nPassport" });
  assert.deepEqual(kit, ["Passport", "Earplugs"], "one a line, bullets and repeats dropped");
  assert.deepEqual((await call("/api/state")).kit, ["Passport", "Earplugs"]);

  const s = (await call("/api/state")).trips.filter((t) => t.status === "planned");
  const planned = { id: tripId };
  const before = (await call(`/api/trips/${planned.id}`)).trip;
  if (before.bookings.length) {
    const res = await call(`/api/trips/${planned.id}/confirmation`, "POST", { text: "Your ferry is booked. Reference FERRY-7781, 14 March 2027 at 09:10." });
    const first = res.trip.bookings.find((b) => b.confirmation);
    assert.equal(res.matched.length, 1, "the made-up line 99 is not taken");
    assert.equal(first.confirmation.reference, "FERRY-7781");
    assert.ok(first.bookedAt, "and it is marked booked");
    assert.equal(res.unmatched, "a hotel breakfast");
    const off = await call(`/api/trips/${planned.id}/booked`, "POST", { item: first.item, done: false });
    assert.equal(off.trip.bookings.find((b) => b.item === first.item).confirmation, null, "unticked, its reference goes too");
  }
  await assert.rejects(call(`/api/trips/${planned.id}/confirmation`, "POST", { text: "short" }), /400/);

  if (s.length > 1) {
    const across = await call("/api/trips/ask-across", "POST", { question: "Which works in March?" });
    assert.match(across.answer, /March/);
    assert.equal(across.plans.length, 1, "a plan number that isn't one is left out");
    assert.ok(across.plans[0].id && across.plans[0].title);
  }

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pf-copies-"));
  try {
    const set = await call("/api/store/copy-folder", "POST", { folder });
    assert.equal(set.copyFolder, folder);
    const copy = JSON.parse(fs.readFileSync(path.join(folder, set.wrote), "utf8"));
    assert.equal(copy.settings.apiKey, null, "no key in a copy that may sync somewhere");
    assert.equal(copy.settings.copyFolder, null);
    assert.ok(copy.trips.every((t) => t.share === null), "no live links");
    await assert.rejects(call("/api/store/copy-folder", "POST", { folder: "relative/path" }), /400/);
    await assert.rejects(call("/api/store/copy-folder", "POST", { folder: path.join(folder, "missing") }), /400/);
    assert.equal((await call("/api/store/copy-folder", "POST", { folder: "" })).copyFolder, null, "and it can be stopped");
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }

  const every = await text("/api/trips/all.html");
  assert.match(every, /<h1>Every plan<\/h1>/);
  assert.ok((every.match(/id="plan-\d+"/g) || []).length >= 1, "each plan its own section");

  const first = await call("/api/state");
  assert.ok(first.feed && first.feedTag, "the feed comes the first time");
  const again = await call(`/api/state?feedTag=${first.feedTag}`);
  assert.equal(again.feedSame, true);
  assert.equal(again.feed, undefined, "and not again while it hasn't changed");
  assert.ok((await call("/api/state?feedTag=stale")).feed, "a stale copy gets it again");
});

await test("rooms on real nights, a plan brought in, trips from a Timeline, a monthly limit, one calendar, the Monday note", async () => {
  const t = (await call(`/api/trips/${tripId}`)).trip;
  assert.equal(t.searches.stays.length, (t.itinerary.basecamps || []).length, "a room search for every base");
  assert.ok(t.searches.stays.every((x) => /booking\.com/.test(x.url)));
  if (t.searches.from) assert.ok(t.searches.stays[0].checkin, "with nights when the trip has a date or an offered one");

  const plan = "Day 1: fly into Bodø, ferry to Værøy in the evening, stay at the harbour guesthouse.\nDay 2: walk to the bird cliffs at Måstad.\nDay 3: wait out the weather, boat to Røst if it clears.";
  const brought = (await call("/api/trips/import", "POST", { text: plan })).trip;
  try {
    assert.equal(brought.status, "planned", "a plan at once, no interview");
    assert.equal(brought.source, "imported");
    assert.deepEqual(brought.itinerary.learnings, [], "nothing learned about them from their own plan");
    assert.match(brought.qa[0].answer, /Måstad/, "their words kept with it");
  } finally {
    await call(`/api/trips/${brought.id}`, "DELETE").catch(() => null);
  }
  await assert.rejects(call("/api/trips/import", "POST", { text: "too short" }), /400/);

  const found = (await call("/api/past-trips/timeline", "POST", { trips: [
    { start: "2025-09-20", end: "2025-09-24", days: 5, lat: 67.66, lng: 12.68, km: 7900, names: ["Værøy harbour"] },
    { start: "nonsense", lat: 1, lng: 1 },
  ] })).trips;
  assert.equal(found.length, 1, "only trips with a date and a place");
  assert.ok(found[0].name, "named");
  assert.equal(found[0].already, null);
  const before = (await call("/api/state")).pastTrips.length;
  const logged = await call("/api/past-trips/bulk", "POST", { trips: [{ destination: found[0].name, when: "2025-09", days: 5, lat: 67.66, lng: 12.68 }] });
  assert.equal(logged.added, 1);
  const entry = logged.pastTrips.find((p) => p.source === "timeline");
  assert.equal(entry.when, "2025-09");
  assert.equal((await call("/api/state")).pastTrips.length, before + 1);
  const again = (await call("/api/past-trips/timeline", "POST", { trips: [{ start: "2025-09-21", end: "2025-09-23", days: 3, lat: 67.7, lng: 12.7, km: 7900, names: [] }] })).trips;
  assert.equal(again[0].already, entry.destination, "a trip that month, near there, is said to be logged already");
  await call(`/api/past-trips/${entry.id}`, "DELETE");

  const limit = await call("/api/spend/limit", "POST", { usd: 25 });
  assert.equal(limit.spendLimit, 25);
  assert.equal((await call("/api/state")).spendLimit, 25);
  await assert.rejects(call("/api/spend/limit", "POST", { usd: -3 }), /400/);
  assert.equal((await call("/api/spend/limit", "POST", { usd: "" })).spendLimit, null, "and it can be taken off");

  const cal = await fetch(`${APP}/api/calendar.ics`);
  if (cal.ok) assert.match(await cal.text(), /BEGIN:VCALENDAR/);
  else assert.equal(cal.status, 400, "no dated trip, said so");

  const week = await call("/api/reminders/week", "POST");
  assert.ok("note" in week);
  assert.equal((await call("/api/reminders/week", "POST")).note, null, "said once a week");
});

await test("what's new once a build, kit ideas, a calendar file, set aside until, golden hours, a plan read aloud", async () => {
  const st = await call("/api/state");
  assert.ok(st.build?.commit, "the state says which build this is");
  const news = await call("/api/whats-new");
  assert.ok(Array.isArray(news.news));
  await call("/api/whats-new/seen", "POST");
  assert.deepEqual((await call("/api/whats-new")).news, [], "said once for a build");

  const ideas = await call("/api/kit/suggest");
  assert.ok(Array.isArray(ideas.suggest) && Number.isInteger(ideas.of));

  const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270310\r\nDTEND;VALUE=DATE:20270320\r\nSUMMARY:Away\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  const cal = (await call("/api/calendar/file", "POST", { text: ics, name: "Work.ics" })).calendar;
  assert.equal(cal.fromFile, "Work.ics");
  assert.equal(cal.url, undefined, "no address to keep");
  await assert.rejects(call("/api/calendar/file", "POST", { text: "not a calendar" }), /400/);
  await call("/api/calendar", "DELETE");

  const t = (await call(`/api/trips/${tripId}`)).trip;
  if (t.light) {
    const first = Object.values(t.light.days)[0];
    assert.ok(first.sunrise && first.date, "each day's light, on the date it would be");
  }
  const spoken = await text(`/api/trips/${tripId}/spoken.txt`);
  assert.match(spoken, /^.+\.\n/);
  assert.match(spoken, /Day 1\./);

  const past = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await call("/api/trips/archive", "POST", { id: tripId, until: past });
  const back = (await call("/api/state")).trips.find((x) => x.id === tripId);
  assert.equal(back.archivedAt, null, "set aside until a day that has come: back on its own");
  const later = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  await call("/api/trips/archive", "POST", { id: tripId, until: later });
  const aside = (await call("/api/state")).trips.find((x) => x.id === tripId);
  assert.ok(aside.archivedAt && aside.backOn === later, "and until then, aside, saying when it comes back");
  await call("/api/trips/archive", "POST", { id: tripId, put: "back" });
  assert.equal((await call("/api/state")).trips.find((x) => x.id === tripId).backOn, null);
});

await test("a calendar block asked about once, and your own order of the plans", async () => {
  const asked = (await call("/api/calendar/away-asked", "POST", { from: "2026-01-12", what: "Chamonix trip" })).awayAsked;
  assert.ok(asked.includes("2026-01-12|Chamonix trip"));
  assert.ok((await call("/api/state")).awayAsked.includes("2026-01-12|Chamonix trip"), "kept, so it isn't asked again");
  await assert.rejects(call("/api/calendar/away-asked", "POST", { from: "soon" }), /400/);

  const mine = (await call("/api/trips/my-order", "POST", { ids: [tripId, "not-a-plan"], picks: 3 })).myOrder;
  assert.deepEqual(mine.ids, [tripId], "only live plans kept");
  assert.equal((await call("/api/state")).myOrder.ids[0], tripId);
  assert.equal((await call("/api/trips/my-order", "POST", { ids: [] })).myOrder, null, "an empty order clears it");

  const t = (await call(`/api/trips/${tripId}`)).trip;
  if (t.suggestedDeparture) assert.ok(Array.isArray(t.suggestedDeparture.choices), "an offered date carries the other choices");
});

await test("a booking stays ticked, and is keyed by the item not its position", async () => {
  const { trip } = await call(`/api/trips/${tripId}/booked`, "POST", { item: "Car", done: true });
  assert.ok(trip.bookings.find((b) => b.item === "Car").bookedAt, "recorded");
  assert.equal(trip.bookings.find((b) => b.item === "Cash").bookedAt, null, "and only that one");

  // Survives a reload of the store, which is the whole point.
  const again = (await call(`/api/trips/${tripId}`)).trip;
  assert.ok(again.bookings.find((b) => b.item === "Car").bookedAt);

  const cleared = (await call(`/api/trips/${tripId}/booked`, "POST", { item: "Car", done: false })).trip;
  assert.equal(cleared.bookings.find((b) => b.item === "Car").bookedAt, null, "and can be undone");
});

await test("a booking coming due is listed across trips and told once", async () => {
  const before = (await call(`/api/trips/${tripId}`)).trip.departure;
  const inDays = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA");
  // Fifty days out: the car's two months have gone by, the permit's three weeks are a month off.
  await call(`/api/trips/${tripId}/departure`, "POST", { date: inDays(50) });

  const due = (await call("/api/state")).due.find((t) => t.tripId === tripId);
  assert.deepEqual(due.items.map((b) => [b.item, b.stage]), [["Car", "late"], ["Ridge permit", "month"]]);

  const told = (await call("/api/reminders/tell", "POST")).notices.find((n) => n.tripId === tripId);
  assert.match(told.body, /^Car: was due .*, plus 1 more$/);
  assert.equal(told.urgent, true);
  const again = (await call("/api/reminders/tell", "POST")).notices;
  assert.equal(again.find((n) => n.tripId === tripId), undefined, "not said twice");

  await call(`/api/trips/${tripId}/booked`, "POST", { item: "Car", done: true });
  const left = (await call("/api/state")).due.find((t) => t.tripId === tripId);
  assert.deepEqual(left.items.map((b) => b.item), ["Ridge permit"], "ticked is no longer due");

  await call(`/api/trips/${tripId}/booked`, "POST", { item: "Car", done: false });
  await call(`/api/trips/${tripId}/departure`, "POST", { date: before || "" });
});

await test("a departure date that isn't one is refused", async () => {
  await assert.rejects(call(`/api/trips/${tripId}/departure`, "POST", { date: "late August" }), /400/);
  await assert.rejects(call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-02-31" }), /400/);
  // Clearing it is allowed, and puts the deadlines back to prose.
  const { trip } = await call(`/api/trips/${tripId}/departure`, "POST", { date: "" });
  assert.equal(trip.departure, null);
  assert.equal(trip.bookings.find((b) => b.item === "Car").deadline, null);
});

await test("the trips list says what each trip is waiting on, unopened", async () => {
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "2020-01-01" }); // long past
  const listed = (await call("/api/state")).trips.find((t) => t.id === tripId);
  assert.equal(listed.bookings, 3);
  assert.equal(listed.permits, 1, "an outstanding permit is counted");
  assert.equal(listed.overdue, 2, "both dated items are past; the undated one can't be");

  // Booking something drops it out of both counts.
  await call(`/api/trips/${tripId}/booked`, "POST", { item: "Ridge permit", done: true });
  const after = (await call("/api/state")).trips.find((t) => t.id === tripId);
  assert.equal(after.permits, 0, "a booked permit is no longer outstanding");
  assert.equal(after.overdue, 1);
  assert.equal(after.booked, 1);

  await call(`/api/trips/${tripId}/booked`, "POST", { item: "Ridge permit", done: false });
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "" });
});

await test("a trip with no itinerary has nothing to be overdue on", async () => {
  const { trip } = await call("/api/trips/describe", "POST", { description: "Somewhere quiet for a long weekend." });
  const listed = (await call("/api/state")).trips.find((t) => t.id === trip.id);
  assert.deepEqual(
    { bookings: listed.bookings, overdue: listed.overdue, permits: listed.permits },
    { bookings: 0, overdue: 0, permits: 0 }
  );
  await call(`/api/trips/${trip.id}`, "DELETE");
});

await test("an order needs two trips before there is one to find", async () => {
  await assert.rejects(call("/api/trips/order", "POST"), /400/);
});

let orderExtraId = null;

await test("the order is the model's, but the facts and the roster stay ours", async () => {
  // A second planned trip, so there is something to order.
  const { trip: second } = await call("/api/trips/describe", "POST", { description: "A week somewhere cold with a boat." });
  orderExtraId = second.id;
  await call(`/api/trips/${second.id}/itinerary`, "POST");

  const { order } = await call("/api/trips/order", "POST");
  const ids = order.ranked.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "no trip appears twice");
  assert.equal(ids.length, 2, "and every planned trip appears, including the one it dropped");
  assert.ok(order.ranked.every((r) => r.id), "a position it invented is discarded");

  // The whole reason this is numbered: a trip the model named is never
  // confused for one it did not, and a trip it says nothing about is
  // distinguishable from one it got wrong.
  assert.ok(order.ranked.some((r) => r.why), "the reasons landed on real trips");

  // The dates are computed here, not taken from the model.
  const faroes = order.ranked.find((r) => r.destination === "The Faroe Islands");
  assert.deepEqual(faroes.months, [6], "June, read off the itinerary's own season");
  assert.equal(faroes.nextFeasible.month, 6);
  assert.ok(faroes.nextFeasible.bookBy < faroes.nextFeasible.start, "booking comes before going");

  // A pairing only survives if it names a trip that exists.
  const paired = order.ranked.filter((r) => r.pairWith);
  for (const p of paired) {
    assert.ok(ids.includes(p.pairWith), "a pairing points at a real trip");
    assert.notEqual(p.pairWith, p.id, "and never at itself");
  }
});

await test("the order survives a reload", async () => {
  const { tripOrder } = await call("/api/state");
  assert.ok(tripOrder?.ranked?.length, "it is kept, so the screen isn't blank next visit");
  assert.ok(tripOrder.headline);
  // Put the roster back for the tests that count trips after this one.
  if (orderExtraId) await call(`/api/trips/${orderExtraId}`, "DELETE");
});

await test("learnings and constraints land in the cache", async () => {
  const { cache } = await call("/api/state");
  assert.equal(cache.learnings.length, 2);
  assert.equal(cache.learnings[0].source, "The Faroe Islands");
  assert.equal(cache.constraints.pace, "slow");
  assert.equal(cache.constraints.dietary, undefined, "empty constraints are not stored");
});

await test("a learning can be kept in every plan, and forgotten with a way back", async () => {
  const { cache } = await call("/api/state");
  const first = cache.learnings[0];
  assert.equal(first.inUse, true, "with only a few, every one is in use");
  const kept = await call("/api/cache/pin", "POST", { text: first.text, pinned: true });
  assert.equal(kept.cache.learnings.find((l) => l.text === first.text).pinned, true);
  const gone = await call("/api/cache/forget", "POST", { text: first.text });
  assert.ok(!gone.cache.learnings.some((l) => l.text === first.text));
  assert.equal(gone.forgotten.text, first.text, "what was forgotten comes back with the answer");
  const back = await call("/api/cache/remember", "POST", { learning: gone.forgotten });
  assert.ok(back.cache.learnings.some((l) => l.text === first.text && l.pinned), "and is put back as it was");
  await call("/api/cache/pin", "POST", { text: first.text, pinned: false });
});

await test("tidying what it remembers merges, drops with a reason, leaves kept ones, and undoes", async () => {
  for (const text of ["Tidy test: one", "Tidy test: two", "Tidy test: three", "Tidy test: four"])
    await call("/api/cache/remember", "POST", { learning: { text, source: "Test", at: new Date().toISOString() } });
  const before = (await call("/api/state")).cache.learnings;
  assert.ok(before.length >= 4);
  await call("/api/cache/pin", "POST", { text: before[0].text, pinned: true });
  const out = await call("/api/cache/tidy", "POST");
  assert.equal(out.before, before.length);
  const texts = out.cache.learnings.map((l) => l.text);
  assert.ok(texts.includes(before[0].text), "a kept learning is never merged away");
  assert.ok(texts.includes("Merged: the first two, said once"));
  assert.ok(!texts.includes(before[1].text) && !texts.includes(before[2].text), "the merged lines are replaced");
  assert.equal(out.dropped[0].why, "Line 4 says otherwise.");
  assert.equal(out.cache.canUndoTidy, true);
  const undone = await call("/api/cache/tidy/undo", "POST");
  assert.deepEqual(undone.cache.learnings.map((l) => l.text), before.map((l) => l.text), "undo puts the list back exactly");
  assert.equal(undone.cache.canUndoTidy, false);
  await call("/api/cache/pin", "POST", { text: before[0].text, pinned: false });
  for (const text of ["Tidy test: one", "Tidy test: two", "Tidy test: three", "Tidy test: four"])
    await call("/api/cache/forget", "POST", { text });
});

await test("a constraint that stopped being true can be removed, and put back", async () => {
  const { cache } = await call("/api/state");
  const [key, value] = Object.entries(cache.constraints).find(([, v]) => v) || [];
  assert.ok(key, "there is a constraint to remove");
  const gone = await call("/api/cache/constraint/forget", "POST", { key });
  assert.ok(!(key in gone.cache.constraints));
  assert.deepEqual(gone.forgotten, { key, value });
  const back = await call("/api/cache/constraint/remember", "POST", gone.forgotten);
  assert.equal(back.cache.constraints[key], value);
});

await test("the cache is carried into the NEXT trip's prompts", async () => {
  await call("/api/trips", "POST", { slug: "oaxaca" });
  const p = prompts.at(-1);
  assert.ok(p.user.includes("Travels alone and wants to be unreachable."), "prior learnings recalled");
  assert.ok(p.user.includes("pace: slow"), "prior constraints recalled");
  assert.ok(p.user.includes("The Faroe Islands (2 days)"), "prior trip recalled");
});

await test("history survives a restart", async () => {
  await new Promise((r) => setTimeout(r, 400)); // writes are debounced
  const raw = JSON.parse(fs.readFileSync(path.join(dataDir, "store.json"), "utf8"));
  assert.equal(raw.trips.length, 2);
  assert.equal(raw.cache.learnings.length, 2);
  assert.ok(raw.profile.derived, "profile persisted");
});

let map;

await test("the map shows trips and their basecamps, folding pinned cards into trips", async () => {
  map = await call("/api/map");
  const trip = map.pins.find((p) => p.id === `trip:${tripId}`);
  assert.ok(trip, "the planned trip is on the map");
  assert.equal(trip.lat, 62.05, "the trip uses its card's coordinates");
  assert.ok(!map.pins.some((p) => p.id === "card:faroes"), "the pinned card is folded into its trip, not doubled");
  const stays = map.pins.filter((p) => p.kind === "stay" && p.tripId === tripId);
  assert.deepEqual(stays.map((p) => [p.name, p.order]), [["Gjogv", 0], ["Torshavn", 1]]);
});

await test("anything without usable coordinates is listed as unplaced", async () => {
  // Oaxaca's card came back at (0, 0); the taste place never had coordinates.
  assert.deepEqual(map.unplaced.map((p) => p.name).sort(), ["Oaxaca", "a wet week in Galway"]);
});

await test("the model places what it can and reports what it can't", async () => {
  const res = await call("/api/map/locate", "POST");
  assert.equal(res.located, 1);
  assert.deepEqual(res.unknown, ["a wet week in Galway"]);
  assert.ok(res.pins.some((p) => p.name === "Oaxaca" && p.lat === 17.06), "Oaxaca placed");
  assert.ok(prompts.at(-1).user.includes("context: South, Mexico"), "the card's region is sent as context");
});

await test("dragging a generated pin overrides its position", async () => {
  const res = await call("/api/pins/move", "POST", { id: `trip:${tripId}`, lat: 61.5, lng: -6.8 });
  const trip = res.pins.find((p) => p.id === `trip:${tripId}`);
  assert.equal(trip.lat, 61.5);
  assert.equal(trip.moved, true);
});

await test("a hand-dropped pin can be added, moved and removed", async () => {
  let res = await call("/api/pins", "POST", { name: "Lisbon", kind: "been", note: "2019", lat: 38.72, lng: -9.14 });
  const pin = res.pins.find((p) => p.name === "Lisbon");
  assert.equal(pin.kind, "been");
  res = await call("/api/pins/move", "POST", { id: pin.id, lat: 38.7, lng: -9.1 });
  assert.equal(res.pins.find((p) => p.id === pin.id).lat, 38.7);
  res = await call(`/api/pins/${encodeURIComponent(pin.id)}`, "DELETE");
  assert.ok(!res.pins.some((p) => p.id === pin.id));
});

await test("a place you added can be renamed, and lowercase names tidied in one go", async () => {
  const made = await call("/api/pins", "POST", { name: "acadia nat park", lat: 44.35, lng: -68.21, kind: "want", allow: true });
  const pin = made.pins.find((p) => p.name === "acadia nat park");
  const tidied = await call("/api/pins/tidy-names", "POST");
  assert.ok(tidied.changed >= 1);
  assert.ok(tidied.pins.some((p) => p.id === pin.id && p.name === "Acadia Nat Park"), "written as a name");
  const renamed = await call(`/api/pins/${encodeURIComponent(pin.id)}/name`, "POST", { name: "Acadia National Park" });
  assert.equal(renamed.pins.find((p) => p.id === pin.id).name, "Acadia National Park");
  const code = async (p, body) => (await fetch(APP + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;
  assert.equal(await code(`/api/pins/${encodeURIComponent(pin.id)}/name`, { name: "  " }), 400, "not to nothing");
  assert.equal(await code(`/api/pins/${encodeURIComponent("card:nowhere")}/name`, { name: "x" }), 404, "only your own");
  await call(`/api/pins/${encodeURIComponent(pin.id)}`, "DELETE");
});

await test("places that look like the same place twice are said to", async () => {
  const one = await call("/api/pins", "POST", { name: "burney falls", lat: 41.01, lng: -121.65, kind: "want", allow: true });
  const two = await call("/api/pins", "POST", { name: "Burney Falls, CA", lat: 41.01, lng: -121.65, kind: "want", allow: true });
  const a = one.pins.find((p) => p.name === "burney falls");
  const b = two.pins.find((p) => p.name === "Burney Falls, CA");
  const map = await call("/api/map");
  assert.ok(map.lookalikes.some((x) => [x.a.id, x.b.id].sort().join() === [a.id, b.id].sort().join()), JSON.stringify(map.lookalikes));
  assert.equal(map.lookalikes.filter((x) => [x.a.id, x.b.id].includes(a.id) && [x.a.id, x.b.id].includes(b.id)).length, 1, "each pair once");
  await call(`/api/pins/${encodeURIComponent(a.id)}`, "DELETE");
  await call(`/api/pins/${encodeURIComponent(b.id)}`, "DELETE");
});

await test("things that belong to a trip are not removed from the map behind its back", async () => {
  const trip = (await call("/api/state")).trips.find((t) => t.status === "planned");
  await assert.rejects(call(`/api/pins/trip:${trip.id}`, "DELETE"), /400/, "a trip");
  await assert.rejects(call(`/api/pins/stay:${trip.id}:0`, "DELETE"), /400/, "a basecamp inside one");
  // Still there afterwards.
  const map = await call("/api/map");
  assert.ok(map.pins.some((p) => p.id === `trip:${trip.id}`), "the trip keeps its pin");
});

await test("junk coordinates are refused", async () => {
  await assert.rejects(call("/api/pins", "POST", { name: "Nowhere", lat: 200, lng: 0 }), /400/);
  await assert.rejects(call("/api/pins/move", "POST", { id: "card:faroes", lat: "abc", lng: 1 }), /400/);
});

await test("the Leaflet assets are served locally", async () => {
  for (const file of ["leaflet.js", "leaflet.css"]) {
    const res = await fetch(`${APP}/vendor/leaflet/${file}`);
    assert.equal(res.status, 200, file);
  }
  for (const p of ["/vendor/world-atlas/countries-50m.json", "/vendor/topojson-client/topojson-client.min.js"]) {
    const res = await fetch(APP + p);
    assert.equal(res.status, 200, p);
  }
  const world = await (await fetch(`${APP}/vendor/world-atlas/countries-50m.json`)).json();
  assert.ok(world.objects.land && world.objects.countries, "the world outline has land and country shapes");
  assert.equal((await fetch(`${APP}/vendor/leaflet/../../package.json`)).status, 404, "no escaping the vendor root");
});

let describedId;

await test("an empty description is refused", async () => {
  await assert.rejects(call("/api/trips/describe", "POST", { description: "   " }), /400/);
});

await test("a description becomes a trip that is ready to build", async () => {
  const description = "A week of walking and not talking to anyone. Somewhere cold.";
  const res = await call("/api/trips/describe", "POST", { description });
  describedId = res.trip.id;
  assert.equal(res.ready, true);
  assert.equal(res.trip.status, "ready");
  assert.equal(res.trip.destination, "", "no destination until the plan picks one");
  assert.equal(res.trip.qa[0].answer, description, "the description is the first answer");
});

await test("the itinerary is written from the description and taste, and chooses where", async () => {
  const { trip } = await call(`/api/trips/${describedId}/itinerary`, "POST");
  const p = prompts.findLast((x) => x.system.includes("never WHAT they asked for"));
  assert.ok(p.user.includes("A week of walking and not talking to anyone."), "the description reaches the prompt");
  assert.ok(p.user.includes("you choose - and you choose from what they DESCRIBED"), "Claude is told to choose where, from the description");
  assert.ok(p.user.includes("Do not send them somewhere materially like one of"), "and told not to repeat a trip already planned");
  assert.ok(p.user.includes("Grouper"), "their taste is in the prompt");
  assert.ok(p.user.includes("outranks everything above"), "their words outrank the profile");
  assert.ok(p.system.includes("never WHAT they asked for"), "taste shapes how the trip runs, not what it is");
  assert.equal(trip.destination, "The Faroe Islands", "the plan's destination is adopted");
  assert.equal(trip.source, "description");
  assert.deepEqual(trip.itinerary.assumptions, ["Assumed June, because you said cold."]);
});

await test("a described trip lands on the map at its first basecamp", async () => {
  const pin = (await call("/api/map")).pins.find((p) => p.id === `trip:${describedId}`);
  assert.ok(pin, "on the map");
  assert.equal(pin.lat, 62.325);
});

await test("a description can ask follow-up questions first", async () => {
  const res = await call("/api/trips/describe", "POST", {
    description: "Ten days in November, eat well, somewhere I've never been.",
    askFirst: true,
  });
  const p = prompts.at(-1);
  assert.ok(p.system.includes("interviewing someone"), "the interview ran");
  assert.ok(p.user.includes("no destination is settled"), "it knows where isn't chosen");
  assert.ok(p.user.includes("Ten days in November"), "with the description as the first answer");
  assert.equal(res.trip.qa.length, 1);
});

await test("every trip has a title, and none is just a blank where a place would go", async () => {
  const { trips } = await call("/api/state");
  for (const t of trips) assert.ok(t.title && t.title.trim(), `${t.id} has a title`);

  // Built: the itinerary's own title, not the destination.
  const built = trips.find((t) => t.destination === "The Faroe Islands" && t.status === "planned");
  assert.equal(built.title, "Faroes: off the grid");

  // No place and no title from anywhere yet: their own words, one line of them.
  const unnamed = trips.find((t) => !t.destination && t.source === "description" && t.status !== "planned"
    && (t.title || "").startsWith("Ten days in November"));
  assert.ok(unnamed, JSON.stringify(trips.map((t) => t.title)));
  assert.ok(unnamed.title.length <= 61, "a line, not the paragraph");
});

await test("a trip can be called something of their own, and given its own name back", async () => {
  const { trips } = await call("/api/state");
  const t = trips.find((x) => x.title === "Faroes: off the grid");
  const named = await call(`/api/trips/${t.id}/title`, "POST", { title: "  The no-phone week  " });
  assert.equal(named.trip.title, "The no-phone week");
  assert.equal((await call("/api/state")).trips.find((x) => x.id === t.id).title, "The no-phone week", "and the list says so");
  assert.match(await text(`/api/trips/${t.id}/export.md`), /^# The no-phone week/m, "the download carries it too");
  const back = await call(`/api/trips/${t.id}/title`, "POST", { title: "" });
  assert.equal(back.trip.title, "Faroes: off the grid", "an empty name gives the plan's back");
});

await test("an unbuilt described trip stays off the map", async () => {
  const map = await call("/api/map");
  assert.ok(!map.unplaced.some((p) => p.name === ""), "no nameless unplaced entry");
});

// The download routes return files, not JSON, so they're fetched directly.
const file = (p) => fetch(APP + p);

await test("the itinerary downloads as a document with a schedule table", async () => {
  const res = await file(`/api/trips/${describedId}/export.html`);
  const body = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.match(res.headers.get("content-disposition"), /^attachment; filename=".+\.html"$/);
  assert.ok(body.includes('<table class="schedule">'), "has the schedule table");
  assert.equal((body.match(/<tr><th scope="row">/g) || []).length, 2, "a row per day");
  assert.ok(body.includes("<svg"), "and the route map drawn in");
  assert.ok(body.includes("Gjogv") && body.includes("Torshavn"), "both basecamps");
});

await test("the download stands alone and the print view doesn't", async () => {
  const download = await (await file(`/api/trips/${describedId}/export.html`)).text();
  const preview = await file(`/api/trips/${describedId}/preview.html`);
  assert.equal(preview.headers.get("content-disposition"), null, "the print view opens in place");
  assert.ok(!download.includes("/api/photos/"), "the download never points back at the app");
});

await test("the plain-text version is a markdown table", async () => {
  const res = await file(`/api/trips/${describedId}/export.md`);
  const body = await res.text();
  assert.match(res.headers.get("content-type"), /text\/markdown/);
  assert.match(res.headers.get("content-disposition"), /^attachment; filename=".+\.md"$/);
  assert.ok(body.includes("| Day | Morning | Afternoon | Evening | Eat |"), "schedule header");
  assert.ok(body.includes("| **Day 1** — Walk |"), "a row per day");
  assert.ok(body.includes("## Where you sleep"), "and the rest of the plan");
  // These fields arrive as finished sentences. The templates used to append
  // their own units on top, printing "excluding flights a day" and
  // "all in per person all in".
  assert.ok(body.includes("150 EUR per day, excluding flights"), "the per-day line is printed as written");
  assert.ok(!/excluding flights.{0,3}(a day|\/day)/.test(body), "with no second unit glued to it");
  assert.ok(!/all in per person all in/.test(body), "and no second 'all in' on the total");
  // The item with no substitute is marked on the copy you carry.
  assert.ok(body.includes("- PERMIT \u2014 **Ridge permit**"), "markdown marks permits");
  assert.ok(body.includes("- **Car**"), "and leaves ordinary bookings alone");
});

await test("the printed version doesn't double up the budget units either", async () => {
  const body = await (await file(`/api/trips/${describedId}/export.html`)).text();
  assert.ok(body.includes("150 EUR per day, excluding flights."), "per-day gets one full stop, not a suffix");
  assert.ok(!/excluding flights a day/.test(body), "and no 'a day' after it");
  assert.ok(!/all in per person all in/.test(body), "nor a second 'all in'");
  assert.match(body, /class="permit">permit<\/b>\s*Ridge permit/, "the printed plan marks permits");
  assert.ok(!/permit<\/b>\s*Car/.test(body), "and does not mark ordinary bookings");
});

await test("an itinerary is needed before photos or a download", async () => {
  const { trip } = await call("/api/trips/describe", "POST", { description: "Somewhere quiet for a long weekend." });
  await assert.rejects(call(`/api/trips/${trip.id}/photos`, "POST"), /400/);
  assert.equal((await file(`/api/trips/${trip.id}/export.html`)).status, 400);
  await call(`/api/trips/${trip.id}`, "DELETE");
});

await test("only the app's own cached photos are served", async () => {
  assert.equal((await file("/api/photos/not-an-id")).status, 404);
  assert.equal((await file("/api/photos/..%2F..%2Fpackage.json")).status, 404);
});

let pastId;

await test("a past trip can be logged, and bad input is refused", async () => {
  await assert.rejects(call("/api/past-trips", "POST", { destination: "  " }), /400/);
  await assert.rejects(call("/api/past-trips", "POST", { destination: "Lisbon", when: "April" }), /400/);
  await assert.rejects(call("/api/past-trips", "POST", { destination: "Lisbon", when: "2999-01" }), /400/, "future months refused");
  await assert.rejects(call("/api/past-trips", "POST", { destination: "Lisbon", rating: 9 }), /400/);
  await assert.rejects(call("/api/past-trips", "POST", { destination: "Lisbon", days: 2.5 }), /400/);
  const { pastTrips } = await call("/api/past-trips", "POST", {
    destination: "Lisbon", when: "2019-04", days: 5, with: "partner", rating: 4,
    loved: "Walking the hills at dusk.", didntWork: "Too many tram queues.", wouldReturn: "yes",
  });
  assert.equal(pastTrips.length, 1);
  pastId = pastTrips[0].id;
  assert.equal(pastTrips[0].rating, 4);
  assert.equal((await call("/api/state")).pastTrips.length, 1, "it's in the app state");
});

await test("the trip log is read into recommendations", async () => {
  await call("/api/feed", "POST", { count: 1 });
  const p = prompts.at(-1);
  assert.ok(p.user.includes("TRIPS THEY HAVE ACTUALLY TAKEN"), "the log is in the feed prompt");
  assert.ok(p.user.includes("- Lisbon (2019-04, 5 days, with a partner), rated 4/5."), "with its details");
  assert.ok(p.user.includes("Didn't work: Too many tram queues."), "including what didn't work");
  assert.ok(p.system.includes("Places in their trip log are already visited"), "and the recommender is told how to use it");
});

await test("a logged trip's pin carries its date, so the journey can be drawn in order", async () => {
  const map = await call("/api/map");
  // It hasn't been placed yet, so it's still waiting on the unplaced list.
  const pin = [...map.pins, ...map.unplaced].find((p) => p.id === `past:${pastId}`);
  assert.equal(pin.when, "2019-04");
  assert.equal(pin.rating, 4);
});

await test("a logged trip can be edited, and a new place drops its old map position", async () => {
  await call("/api/pins/move", "POST", { id: `past:${pastId}`, lat: 38.72, lng: -9.14 });
  let pin = (await call("/api/map")).pins.find((p) => p.id === `past:${pastId}`);
  assert.equal(pin.kind, "been");
  assert.equal(pin.lat, 38.72, "placed by hand");
  const { pastTrips } = await call("/api/past-trips", "POST", { id: pastId, destination: "Porto", when: "2019-04", rating: 5 });
  assert.equal(pastTrips.find((p) => p.id === pastId).destination, "Porto");
  pin = (await call("/api/map")).pins.find((p) => p.id === `past:${pastId}`);
  assert.equal(pin.lat, 41.141, "re-placed from the dataset, not left in Lisbon");
});

await test("logging a trip planned here links it to the plan and its position", async () => {
  const { pastTrips } = await call("/api/past-trips", "POST", { destination: "The Faroe Islands", plannedTripId: tripId, rating: 5 });
  const linked = pastTrips.find((p) => p.plannedTripId === tripId);
  assert.ok(linked, "linked to the planned trip");
  const pin = (await call("/api/map")).pins.find((p) => p.id === `past:${linked.id}`);
  assert.equal(pin.tripId, tripId, "its pin opens the planned trip");
  assert.equal(pin.lat, 62.325, "and sits at the plan's first basecamp");
});

await test("a logged trip can be deleted, and unknown ids are refused", async () => {
  const { pastTrips } = await call(`/api/past-trips/${pastId}`, "DELETE");
  assert.ok(!pastTrips.some((p) => p.id === pastId));
  await assert.rejects(call("/api/past-trips/nope", "DELETE"), /404/);
  await assert.rejects(call("/api/past-trips", "POST", { id: "nope", destination: "Anywhere" }), /404/);
});

await test("a deleted log can be taken back, once", async () => {
  const { pastTrips: before } = await call("/api/past-trips", "POST", { destination: "Bergen", when: "2018-09" });
  const id = before.find((p) => p.destination === "Bergen").id;
  const out = await call(`/api/past-trips/${id}`, "DELETE");
  assert.equal(out.undoable, true);
  assert.equal(out.name, "Bergen");
  const back = await call("/api/past-trips/undelete", "POST");
  assert.ok(back.pastTrips.some((p) => p.id === id), "it is back, with the same id");
  await assert.rejects(call("/api/past-trips/undelete", "POST"), /404/, "one step back, not two");
  await call(`/api/past-trips/${id}`, "DELETE");
});

// Wikipedia is the only outside service the app touches; tests stay offline.
const withoutWikipedia = async (work) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) =>
    String(url).includes("wikipedia.org") ? Promise.resolve(new Response("", { status: 404 })) : realFetch(url, init);
  try {
    return await work();
  } finally {
    globalThis.fetch = realFetch;
  }
};

// Wikipedia answering normally but knowing nothing, so the success path still runs.
const withEmptyWikipedia = async (work) => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (url, init) => {
    if (!String(url).includes("wikipedia.org")) return realFetch(url, init);
    calls++;
    return Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
  };
  try {
    return { result: await work(), calls: () => calls };
  } finally {
    globalThis.fetch = realFetch;
  }
};

await test("today's picks are drawn once a day, on top of the feed", async () => {
  const day = new Date().toLocaleDateString("en-CA");
  const asked = prompts.length;
  const first = await call("/api/feed/daily", "POST", { date: day });
  assert.equal(first.date, day);
  assert.equal(first.fresh, true);
  assert.deepEqual(first.cards.map((c) => c.slug), ["svalbard", "galicia"]);
  assert.ok(first.cards.every((c) => c.dailyOn === day), "each pick carries its day");
  assert.ok(prompts.at(-1).user.includes(`Today is ${day}`), "the model is told what day it is picking for");

  const again = await call("/api/feed/daily", "POST", { date: day });
  assert.equal(again.fresh, false, "asked again the same day, it answers from what it drew");
  assert.deepEqual(again.cards.map((c) => c.slug), ["svalbard", "galicia"]);
  assert.equal(prompts.length, asked + 1, "and pays for one batch, not two");

  const { feed } = await call("/api/state");
  assert.equal(feed.daily.date, day);
  assert.ok(feed.seen.includes("svalbard"), "the scrolling feed won't offer a pick again");
  assert.ok(feed.cards.some((c) => c.slug === "faroes"), "the longstanding cards are still there");
});

await test("a kept card gets a brief: checked, written, photographed and printed as a page", async () => {
  let { feed: before } = await call("/api/state");
  if (before.cards.length < 2) { await call("/api/feed", "POST", { count: 6 }); ({ feed: before } = await call("/api/state")); }
  const [card, other] = before.cards.filter((c) => !c.placeBrief);
  assert.ok(card && other, "two cards to work with");
  const slug = encodeURIComponent(card.slug);
  await call("/api/feed/signal", "POST", { slug: card.slug, action: "saved" });
  const asked = prompts.length;
  const { result } = await withEmptyWikipedia(() => call(`/api/feed/${slug}/brief`, "POST"));
  const b = result.card.placeBrief;
  assert.equal(b.title, "Weather as the main event");
  assert.equal(b.offline, false);
  assert.equal(b.moments.length, 4, "at most four moments");
  assert.equal(b.knowBefore.length, 5, "at most five things to know");
  assert.ok(b.facts?.items?.length, "the facts were checked on the web first");
  assert.ok(b.at);
  const mine = prompts.slice(asked);
  assert.ok(mine.some((x) => x.system.includes("check the practical facts")), "a search ran");
  const p = mine.find((x) => x.system.includes("writing a short brief on a place"));
  assert.ok(p, "the brief was written");
  assert.ok(p.user.includes(card.name), "about the card's place");
  assert.match(p.user, /CHECKED ON THE WEB TODAY/, "and told what was found");
  assert.match(p.user, /Grouper/, "against their taste");

  const { feed } = await call("/api/state");
  assert.equal(feed.cards.find((c) => c.slug === card.slug).placeBrief.title, b.title, "kept on the card");

  const page = await file(`/api/feed/${slug}/preview.html`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>Weather as the main event<\/title>/);
  assert.match(html, /Six hours of puffins/);
  assert.match(html, /Wrong for you if/);
  assert.match(html, /The catch/);
  assert.match(html, /Checked on the web/);
  assert.doesNotMatch(html, /Fifth, trimmed/);
  assert.doesNotMatch(html, /<script>alert/, "a field is text, never markup");
  assert.match(html, /&lt;script&gt;/);

  const download = await file(`/api/feed/${slug}/export.html`);
  assert.match(download.headers.get("content-disposition") || "", /weather-as-the-main-event-brief\.html/);

  assert.equal((await file(`/api/feed/${encodeURIComponent(other.slug)}/preview.html`)).status, 400, "no brief written yet");
  await assert.rejects(call("/api/feed/nowhere/brief", "POST"), /404/);
  await call("/api/feed/signal", "POST", { slug: card.slug, action: "cleared" });
});

await test("a made-up date can't buy another batch of picks", async () => {
  const asked = prompts.length;
  const { date, fresh } = await call("/api/feed/daily", "POST", { date: "1999-01-01" });
  assert.equal(date, new Date().toLocaleDateString("en-CA"), "it falls back to today");
  assert.equal(fresh, false);
  assert.equal(prompts.length, asked);
});

await test("a feed card's picture is looked for once, and kept", async () => {
  // Out of reach: said so, and not remembered as having no picture.
  await assert.rejects(withoutWikipedia(() => call("/api/feed/galicia/photo", "POST")), /502/);
  assert.equal((await call("/api/state")).feed.cards.find((c) => c.slug === "galicia").photo, undefined);

  const first = await withEmptyWikipedia(() => call("/api/feed/galicia/photo", "POST"));
  assert.equal(first.result.photo, null, "Wikipedia knew nothing");
  assert.equal(first.result.cached, false);
  assert.ok(first.calls() > 0, "it did go and look");

  const again = await call("/api/feed/galicia/photo", "POST");
  assert.equal(again.cached, true, "a place with no picture is remembered too");
  await assert.rejects(call("/api/feed/nowhere/photo", "POST"), /404/);
});

await test("the résumé counts the record and is written around those numbers", async () => {
  const { resume } = await withoutWikipedia(() => call("/api/resume", "POST"));
  assert.equal(resume.headline, "Cold-weather walker");
  assert.ok(resume.stats.trips >= 1, "trips counted");
  assert.equal(resume.stats.places, resume.stats.trips, "one place per logged trip here");
  assert.deepEqual(resume.photos, [], "no photos when Wikipedia can't be reached");
  const p = prompts.at(-1);
  assert.ok(p.user.includes("COUNTED FROM THEIR RECORD"), "the numbers go in as facts");
  assert.ok(p.user.includes("The Faroe Islands"), "along with the trips themselves");
  assert.ok(p.system.includes("Every claim is earned by the record"), "and the rule against inventing trips");
});

await test("the résumé downloads as a document and as markdown", async () => {
  const doc = await file("/api/resume/export.html");
  const body = await doc.text();
  assert.match(doc.headers.get("content-disposition"), /travel-resume\.html/);
  assert.ok(body.includes("Cold-weather walker"), "the headline");
  assert.ok(body.includes('class="stats"'), "the counted stats");
  assert.ok(body.includes("Signature trip"), "and the written sections");
  const md = await (await file("/api/resume/export.md")).text();
  assert.ok(md.startsWith("# Cold-weather walker"), "markdown leads with the headline");
});

await test("building the profile again keeps the places you saved, and what you've been shown", async () => {
  const before = await call("/api/state");
  // One no trip covers: a trip's pin stands in for its card on the map.
  const card = before.feed.cards.find((c) => !before.trips.some((t) => t.slug === c.slug));
  await call("/api/feed/signal", "POST", { slug: card.slug, action: "saved" });
  const seen = before.feed.seen.length;
  await call("/api/taste", "POST", {
    music: ["Grouper", "Stars of the Lid"], film: ["Stalker"], books: ["Annie Dillard"],
    activities: ["Long walks and hiking"], places: [], notes: "Cold places.",
  });
  const after = await call("/api/state");
  assert.ok(after.feed.cards.some((c) => c.slug === card.slug), "the saved card is still there");
  assert.ok((await call("/api/map")).pins.concat((await call("/api/map")).unplaced).some((p) => p.id === `card:${card.slug}`), "and still on the map");
  assert.ok(after.feed.seen.length >= seen, "places already shown are remembered, so they aren't offered again");
  await call("/api/feed/signal", "POST", { slug: card.slug, action: "cleared" });
});

await test("what they do goes in with what they like", async () => {
  await call("/api/taste", "POST", {
    music: ["Grouper"], film: ["Stalker"], books: ["Annie Dillard"],
    activities: ["Long walks and hiking", "Diving"], places: [], notes: "Cold places.",
  });
  const state = await call("/api/state");
  assert.deepEqual(state.profile.taste.activities, ["Long walks and hiking", "Diving"]);

  // The profile is derived from it, so the prompt has to carry it.
  const sent = prompts.at(-1).user;
  assert.match(sent, /WHAT THEY ACTUALLY DO WHEN THEY GET THERE:/);
  assert.match(sent, /Long walks and hiking/);
});

await test("activities alone are enough taste to derive from", async () => {
  await call("/api/taste", "POST", { music: [], film: [], books: [], activities: ["Diving"], places: [], notes: "" });
  const state = await call("/api/state");
  assert.deepEqual(state.profile.taste.activities, ["Diving"], "it did not refuse for want of taste");
});

await test("a pasted list becomes places you want to go", async () => {
  const res = await call("/api/places/import", "POST", { text: "- Porto\n2. Tbilisi\nPorto\n\nThe Westfjords", target: "want" });
  assert.equal(res.added, 3, "three distinct places");
  assert.ok(!res.needsConfirm, "nothing was on file yet, so there was nothing to ask about");
  assert.ok(res.pins.some((p) => p.kind === "want" && p.name === "Porto" && p.lat === 41.141), "Porto placed from the built-in list");
  assert.ok(res.unplaced.some((p) => p.name === "Tbilisi"), "Tbilisi waits to be placed");
});

await test("pasting the same list again stops and asks", async () => {
  // It used to add nothing and report a count nobody read. Silently doing
  // nothing looks identical to silently doing the wrong thing, so it asks.
  const res = await call("/api/places/import", "POST", { text: "Porto, Tbilisi, The Westfjords", target: "want" });
  assert.equal(res.needsConfirm, true);
  assert.equal(res.clashes.length, 3);
  assert.deepEqual(res.fresh, []);
});

await test("a pasted list of places you've been joins the trip log", async () => {
  const before = (await call("/api/state")).pastTrips.length;
  const res = await call("/api/places/import", "POST", { text: "Kyoto\nLisbon", target: "been" });
  assert.equal(res.added, 2);
  assert.equal(res.pastTrips.length, before + 2);
  assert.equal(res.pastTrips.find((p) => p.destination === "Kyoto").when, null, "no date until they fill one in");
  const onMap = res.pins.some((p) => p.name === "Kyoto") || res.unplaced.some((p) => p.name === "Kyoto");
  assert.ok(onMap, "and it reaches the map");
});

await test("an empty paste is refused", async () => {
  await assert.rejects(call("/api/places/import", "POST", { text: "   \n  ", target: "want" }), /400/);
});

await test("a pin can be made without coordinates, then placed", async () => {
  const res = await call("/api/pins", "POST", { name: "Somewhere unplaced", kind: "want" });
  const waiting = res.unplaced.find((p) => p.name === "Somewhere unplaced");
  assert.ok(waiting, "it waits on the unplaced list");
  const moved = await call("/api/pins/move", "POST", { id: waiting.id, lat: 10, lng: 10 });
  assert.ok(moved.pins.some((p) => p.id === waiting.id && p.lat === 10), "and can then be placed");
});

await test("every pin keeps a note of its own", async () => {
  const before = await call("/api/map");
  const trip = before.pins.find((p) => p.kind === "trip");
  const hand = before.pins.find((p) => p.id.startsWith("pin:"));
  assert.ok(trip && hand, "a generated pin and a hand-dropped one to annotate");

  await call("/api/pins/note", "POST", { id: trip.id, note: "Go back in winter." });
  const after = await call("/api/pins/note", "POST", { id: hand.id, note: "Someone else's recommendation." });

  const find = (id) => after.pins.find((p) => p.id === id);
  assert.equal(find(trip.id).yourNote, "Go back in winter.");
  assert.equal(find(hand.id).yourNote, "Someone else's recommendation.", "each pin keeps its own, not a shared one");
  assert.equal(find(before.pins.find((p) => p.kind === "saved")?.id ?? trip.id).yourNote !== undefined, true);
});

await test("a note is kept against the pin, not the record that drew it", async () => {
  const { pins } = await call("/api/map");
  const stay = pins.find((p) => p.kind === "stay");
  assert.ok(stay, "a basecamp pin");
  const after = await call("/api/pins/note", "POST", { id: stay.id, note: "The one with the harbour." });
  assert.equal(after.pins.find((p) => p.id === stay.id).yourNote, "The one with the harbour.");

  // And it survives the map being rebuilt from scratch.
  const again = await call("/api/map");
  assert.equal(again.pins.find((p) => p.id === stay.id).yourNote, "The one with the harbour.");
});

await test("clearing a note removes it, and junk pins are refused", async () => {
  const { pins } = await call("/api/map");
  const trip = pins.find((p) => p.kind === "trip");
  const after = await call("/api/pins/note", "POST", { id: trip.id, note: "   " });
  assert.equal(after.pins.find((p) => p.id === trip.id).yourNote, "", "an empty note is gone, not stored blank");
  await assert.rejects(call("/api/pins/note", "POST", { id: "nonsense", note: "hi" }), /400/);
});

await test("a note dies with the pin it was written on", async () => {
  const made = await call("/api/pins", "POST", { name: "Somewhere noted", kind: "want", lat: 5, lng: 5, note: "Worth it." });
  const pin = made.pins.find((p) => p.name === "Somewhere noted");
  assert.equal(pin.yourNote, "Worth it.", "the note given at creation is the pin's own note");

  const gone = await call(`/api/pins/${encodeURIComponent(pin.id)}`, "DELETE");
  assert.equal(gone.pins.some((p) => p.id === pin.id), false);

  // A new pin at the same spot must not inherit the dead one's note.
  const fresh = await call("/api/pins", "POST", { name: "Somewhere noted", kind: "want", lat: 5, lng: 5 });
  assert.equal(fresh.pins.find((p) => p.name === "Somewhere noted").yourNote, "");
});

await test("the map can be read as one picture", async () => {
  const { insight } = await call("/api/map/insight", "POST");
  assert.equal(insight.headline, "A cold, narrow map");
  assert.ok(insight.stats.total > 0, "the reading carries the arithmetic it was built from");
  assert.equal(insight.stats.counts.been >= 1, true);

  const sent = prompts.at(-1).user;
  assert.match(sent, /EVERY PIN ON IT:/);
  assert.match(sent, /their note: "The one with the harbour."/, "notes are handed to the model as evidence");

  // It comes back attached to the map, so the view has it without asking again.
  const map = await call("/api/map");
  assert.equal(map.insight.headline, "A cold, narrow map");
});

await test("a trip with no cover photo is asked about once a week, not on every launch", async () => {
  const cover = () => call(`/api/trips/${tripId}/photos`, "POST", { only: "cover" });
  // A dropped connection is not an answer, so it isn't remembered.
  await assert.rejects(withoutWikipedia(cover), /404|No photos/);
  const first = await withEmptyWikipedia(() => cover().catch((e) => e));
  assert.match(first.result.message, /No photos/);
  assert.ok(first.calls() > 0, "after a failure it still goes and looks");
  const second = await withEmptyWikipedia(() => cover().catch((e) => e));
  assert.match(second.result.message, /No photos/);
  assert.equal(second.calls(), 0, "a real miss is remembered");
  // Asking for another picture is a different question.
  const another = await withEmptyWikipedia(() => call(`/api/trips/${tripId}/photos`, "POST", { only: "cover", nextCover: true }).catch((e) => e));
  assert.ok(another.calls() > 0, "another picture still asks");
});

await test("a pin's pictures are fetched once and then remembered", async () => {
  const { pins } = await call("/api/map");
  const pin = pins.find((p) => p.kind === "trip");

  const first = await withEmptyWikipedia(() => call("/api/map/photos", "POST", { id: pin.id }));
  assert.deepEqual(first.result.photos, [], "Wikipedia knew nothing, so there are no pictures");
  assert.equal(first.result.cached, false);
  assert.ok(first.calls() > 0, "it did go and look");

  // Second time it must not go out again - the stub is gone, so a fetch would be real.
  const again = await call("/api/map/photos", "POST", { id: pin.id });
  assert.equal(again.cached, true, "a place that came back empty is remembered too");
  assert.deepEqual(again.photos, []);
});

await test("pictures are refused for a pin that isn't there", async () => {
  await assert.rejects(call("/api/map/photos", "POST", { id: "trip:nope" }), /404/);
  await assert.rejects(call("/api/map/photos", "POST", { id: "" }), /404/);
});

await test("automatic placing can be narrowed to the ones that were ticked", async () => {
  const waiting = (await call("/api/map")).unplaced;
  assert.ok(waiting.length >= 2, "at least two pins are waiting for coordinates");

  const only = waiting[0];
  const res = await call("/api/map/locate", "POST", { ids: [only.id] });
  const placed = res.pins.some((p) => p.id === only.id);
  const others = res.unplaced.map((p) => p.id);
  assert.equal(placed, true, "the ticked one got placed");
  for (const p of waiting.slice(1)) {
    assert.ok(others.includes(p.id), `${p.name} was not ticked, so it stayed where it was`);
  }

  // The prompt only ever heard about the one that was ticked.
  const sent = prompts.at(-1).user;
  assert.match(sent, new RegExp(`id: ${only.id}`));
  for (const p of waiting.slice(1)) assert.ok(!sent.includes(`id: ${p.id}`), "the rest were never sent");
});

await test("a line too vague to place gets real places suggested instead", async () => {
  const made = await call("/api/pins", "POST", { name: "Photo safari tour in Africa", kind: "want" });
  const vague = made.unplaced.find((p) => p.name === "Photo safari tour in Africa");
  assert.ok(vague, "it is waiting, with no coordinates");

  const res = await call("/api/map/suggest", "POST", { id: vague.id });
  assert.equal(res.suggestions.length, 2, "the one with junk coordinates is dropped");
  assert.deepEqual(res.suggestions.map((x) => x.name), ["Maasai Mara", "South Luangwa"]);
  assert.match(res.reading, /animals at close range/);

  // The model is told what is already pinned, so it can't suggest somewhere they have.
  const sent = prompts.at(-1).user;
  assert.match(sent, /ALREADY ON THEIR MAP/);
  assert.match(sent, /"Photo safari tour in Africa"/);

  // Taking one places it, renames it, and keeps what they actually wrote.
  const after = await call("/api/pins/resolve", "POST", {
    id: vague.id, name: "Maasai Mara", lat: -1.5, lng: 35.14,
  });
  const placed = after.pins.find((p) => p.id === vague.id);
  assert.equal(placed.name, "Maasai Mara", "the pin takes the real name");
  assert.equal(placed.lat, -1.5);
  assert.equal(placed.yourNote, "You wrote: Photo safari tour in Africa", "the original wording survives as the note");
  assert.equal(placed.region, "Africa", "and it lands in the right part of the world");
});

await test("a resolve is refused for junk coordinates or an unknown pin", async () => {
  await assert.rejects(call("/api/pins/resolve", "POST", { id: "pin:nope", name: "x", lat: 1, lng: 1 }), /404/);
  await assert.rejects(call("/api/pins/resolve", "POST", { id: "nonsense", name: "x", lat: 1, lng: 1 }), /400/);
  await assert.rejects(call("/api/map/suggest", "POST", { id: "pin:nope" }), /404/);
});

await test("a rebuild uses facts still good for the place and month, rather than searching again", async () => {
  const searches = () => prompts.filter((x) => x.system.includes("check the practical facts")).length;
  const before = searches();
  const { trip } = await call(`/api/trips/${tripId}/itinerary`, "POST");
  assert.equal(searches(), before, "no second web search for facts checked today");
  assert.equal(trip.facts.items.length, 1, "the facts are still on the plan");
  const plan = prompts.findLast((x) => x.system.includes("never WHAT they asked for"));
  assert.ok(plan.user.includes("UK passport holders need no visa"), "and still reach the itinerary");
});

await test("the traveller goes first in the plan's prompt, as the part that can be cached", async () => {
  const plan = prompts.findLast((x) => x.system.includes("never WHAT they asked for"));
  assert.ok(Array.isArray(plan.content), "sent as two blocks");
  assert.equal(plan.content[0].cache_control?.type, "ephemeral");
  assert.ok(plan.content[0].text.includes("REMEMBERED ABOUT THIS TRAVELLER"), "who they are is the cached part");
  assert.ok(!plan.content[0].text.includes("I need to be unreachable."), "their answers are not");
});

await test("a plan can be corrected after you have read it", async () => {
  const trip = (await call("/api/state")).trips.find((t) => t.status === "planned");
  assert.ok(trip, "there is a built itinerary to correct");
  const before = (await call(`/api/trips/${trip.id}`)).trip.qa.length;

  await call(`/api/trips/${trip.id}/itinerary`, "POST", { note: "Base me at Tiniteqilaaq instead." });

  const after = (await call(`/api/trips/${trip.id}`)).trip.qa;
  assert.equal(after.length, before + 1, "the correction joins the interview record");
  assert.equal(after.at(-1).answer, "Base me at Tiniteqilaaq instead.");
  assert.match(after.at(-1).id, /^correction-1$/);

  // It has to reach the model, or the rebuild ignores it.
  assert.match(prompts.at(-1).user, /Base me at Tiniteqilaaq instead\./);

  // And a second correction doesn't overwrite the first.
  await call(`/api/trips/${trip.id}/itinerary`, "POST", { note: "Nine nights, not ten." });
  const twice = (await call(`/api/trips/${trip.id}`)).trip.qa;
  assert.equal(twice.filter((x) => x.id.startsWith("correction-")).length, 2, "corrections accumulate");
  assert.match(prompts.at(-1).user, /Base me at Tiniteqilaaq instead\./, "the earlier correction still travels");
});

await test("a departure set against an older plan is flagged, not silently reused", async () => {
  const set = await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-08-25" });
  assert.equal(set.trip.departureStale, false, "fresh off the plan it was set against");

  // Rebuilding can move the trip to another season entirely; the date does not follow.
  await new Promise((r) => setTimeout(r, 5));
  await call(`/api/trips/${tripId}/itinerary`, "POST", { note: "Make it March instead." });
  const after = (await call(`/api/trips/${tripId}`)).trip;
  assert.equal(after.departure, "2027-08-25", "the date is kept - it is the traveller's");
  assert.equal(after.departureStale, true, "but it is no longer trusted silently");

  // Setting it again clears the flag.
  const again = await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-03-10" });
  assert.equal(again.trip.departureStale, false);
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "" });
});

await test("a country pin is marked coarse, a real place is not", async () => {
  const made = await call("/api/pins", "POST", { name: "Norway", kind: "want", lat: 61, lng: 8.5 });
  const country = made.pins.find((p) => p.name === "Norway");
  assert.equal(country.coarse, true, "a whole country is somewhere to choose within");

  // Somewhere inside a country already pinned reads as a possible duplicate,
  // so it is put to you; `allow` is the answer.
  const precise = (await call("/api/pins", "POST", { name: "Lofoten, Norway", kind: "want", lat: 68.2, lng: 14.5, allow: true }))
    .pins.find((p) => p.name === "Lofoten, Norway");
  assert.equal(precise.coarse, false, "a place inside one is not");
});

await test("a pin that looks like one you have is put to you, not made", async () => {
  // The paste importer has always asked this. A single pin never did, so the
  // same place arriving twice - once off the feed, once off a photograph -
  // made two pins and said nothing.
  const before = (await call("/api/map")).pins.length;

  const asked = await call("/api/pins", "POST", { name: "Norway", kind: "want", lat: 61, lng: 8.5 });
  assert.equal(asked.needsConfirm, true);
  assert.equal(asked.clash.match, "Norway");
  assert.ok(asked.clash.what, "and it says where the other one is");
  assert.equal(asked.pins, undefined, "nothing was made");
  assert.equal((await call("/api/map")).pins.length, before, "really nothing");

  // Answered, it goes through.
  const made = await call("/api/pins", "POST", { name: "Norway", kind: "want", lat: 61, lng: 8.5, allow: true });
  assert.equal(made.pins.length, before + 1, "because sometimes you do mean two");
  assert.equal(made.needsConfirm, undefined);

  // Put back, so the rest of the file sees the map it expects.
  const dupe = made.pins.filter((p) => p.name === "Norway").at(-1);
  await call(`/api/pins/${dupe.id}`, "DELETE");
  assert.equal((await call("/api/map")).pins.length, before);
});

await test("a trip you have planned counts as somewhere you already have", async () => {
  // Not only pins: pinning Kyoto when a Kyoto trip is planned is the case
  // that made pairs on the map.
  const planned = (await call("/api/state")).trips.find((t) => !t.archivedAt)?.destination;
  const asked = await call("/api/pins", "POST", { name: planned, kind: "want", lat: 1, lng: 1 });
  assert.equal(asked.needsConfirm, true, `${planned} is already a trip`);
  assert.match(asked.clash.what, /trip/i);
});

await test("somewhere genuinely new is just made", async () => {
  const out = await call("/api/pins", "POST", { name: "Ittoqqortoormiit", kind: "want", lat: 70.48, lng: -21.96 });
  assert.equal(out.needsConfirm, undefined, "no question where there is no clash");
  assert.ok(out.pins.some((p) => p.name === "Ittoqqortoormiit"));
  const made = out.pins.find((p) => p.name === "Ittoqqortoormiit");
  await call(`/api/pins/${made.id}`, "DELETE");
});

await test("a coarse pin splits into the places you pick", async () => {
  const country = (await call("/api/map")).pins.find((p) => p.name === "Norway");
  const note = "Been meaning to go for years.";
  await call("/api/pins/note", "POST", { id: country.id, note });

  const after = await call("/api/pins/split", "POST", {
    id: country.id,
    places: [
      { name: "Lofoten", lat: 68.2, lng: 14.5 },
      { name: "Senja", lat: 69.4, lng: 17.5 },
      { name: "Nowhere", lat: 999, lng: 999 },
    ],
  });

  assert.equal(after.split, 2, "the one with junk coordinates is dropped");
  assert.equal(after.pins.some((p) => p.id === country.id), false, "the country itself is gone");
  const pieces = after.pins.filter((p) => ["Lofoten", "Senja"].includes(p.name));
  assert.equal(pieces.length, 2, "and is replaced by the places inside it");
  for (const piece of pieces) {
    assert.equal(piece.kind, "want", "each piece keeps the kind the country had");
    assert.match(piece.yourNote, /Been meaning to go for years\. \(from Norway\)/, "the note carries onto each");
  }

  await assert.rejects(call("/api/pins/split", "POST", { id: "pin:nope", places: [{ name: "x", lat: 1, lng: 1 }] }), /404/);
  const one = after.pins.find((p) => p.name === "Lofoten");
  await assert.rejects(call("/api/pins/split", "POST", { id: one.id, places: [] }), /400/);
});

await test("asking for places splits them into near and fresh", async () => {
  const res = await call("/api/map/explore", "POST", { query: "super beautiful hikes along the coast" });
  assert.equal(res.places.length, 2, "junk coordinates are dropped");
  assert.match(res.reading, /sea in view/);

  const sent = prompts.at(-1).user;
  assert.match(sent, /super beautiful hikes along the coast/, "the ask reaches the model");
  assert.match(sent, /ALREADY ON THEIR MAP/, "and so does the map, for anchoring");

  // "near" is checked against the real map, not taken on trust.
  const near = res.places.find((p) => p.name === "Vágar sea cliffs");
  assert.equal(near.tie, "near");
  assert.ok(near.km < 400, `it really is close: ${near.km}km from ${near.anchor}`);

  const far = res.places.find((p) => p.name === "Cinque Terre");
  assert.equal(far.tie, "fresh", "and a far one stays fresh even if it claimed otherwise");

  await assert.rejects(call("/api/map/explore", "POST", { query: "x" }), /400/);
});

// A one-pixel JPEG, which is a real one as far as the route is concerned.
const TINY_JPEG =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof" +
  "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/E" +
  "ABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

await test("a photograph is read, and nothing is pinned by the reading", async () => {
  const before = (await call("/api/map")).pins.length;
  const found = await call("/api/map/photo", "POST", { image: TINY_JPEG, hint: "somewhere on the Italian coast" });

  assert.equal(found.placed, true);
  assert.equal(found.name, "Vernazza, Cinque Terre, Italy");
  assert.equal(found.confidence, "exact");
  assert.match(found.what, /pastel houses/);
  assert.match(found.how, /breakwater/, "it says what gave it away, not just the answer");
  assert.equal(found.source, "model");

  // The answer is offered, not acted on. A wrong guess should cost a glance.
  assert.equal((await call("/api/map")).pins.length, before, "nothing was pinned");
});

await test("the picture itself reaches the model, as an image", async () => {
  await call("/api/map/photo", "POST", { image: TINY_JPEG, hint: "the coast" });
  const sent = prompts.at(-1);

  const image = sent.content.find((b) => b.type === "image");
  assert.ok(image, "an image block, not a description of one");
  assert.equal(image.source.type, "base64");
  assert.equal(image.source.media_type, "image/jpeg");
  assert.ok(image.source.data.length > 50, "with the bytes in it");
  assert.ok(!image.source.data.startsWith("data:"), "and the data URI prefix stripped");

  assert.match(sent.user, /the coast/, "what they said about it is passed on");
  assert.match(sent.user, /Where was this taken/);
});

await test("what is already on the map is offered as context", async () => {
  await call("/api/map/photo", "POST", { image: TINY_JPEG });
  assert.match(prompts.at(-1).user, /Places already on their map/);
  assert.match(prompts.at(-1).user, /Kendal|Faroe|Oaxaca/, "with the actual places in it");
});

await test("an alternative that cannot be placed is dropped, not offered", async () => {
  // The mock returns one real alternative and one at (999, 999).
  const found = await call("/api/map/photo", "POST", { image: TINY_JPEG });
  assert.equal(found.alternatives.length, 1);
  assert.equal(found.alternatives[0].name, "Manarola, Italy");
  assert.match(found.alternatives[0].why, /same coast/);
});

await test("a photo with no place in it is refused rather than guessed at", async () => {
  const held = REPLIES.photo;
  REPLIES.photo = {
    placed: false, name: "", lat: 0, lng: 0, confidence: "unknown",
    what: "A bowl of noodles on a wooden table.",
    how: "Nothing specific enough.",
    alternatives: [{ name: "Tokyo", lat: 35.68, lng: 139.69, why: "A guess." }],
  };
  try {
    const found = await call("/api/map/photo", "POST", { image: TINY_JPEG });
    assert.equal(found.placed, false);
    assert.equal(found.lat, null, "no coordinates at all, rather than zeroes");
    assert.equal(found.lng, null);
    assert.match(found.what, /noodles/, "but it still says what it saw");
    assert.deepEqual(found.alternatives, [], "and offers nowhere to put it");
  } finally {
    REPLIES.photo = held;
  }
});

await test("a confident answer at coordinates that are not real is not trusted", async () => {
  const held = REPLIES.photo;
  REPLIES.photo = { ...held, lat: 91, lng: 0 };
  try {
    const found = await call("/api/map/photo", "POST", { image: TINY_JPEG });
    assert.equal(found.placed, false, "placed is the server's judgement, not the model's claim");
  } finally {
    REPLIES.photo = held;
  }
});

await test("what arrives has to be an image, and not an enormous one", async () => {
  const refused = async (image) => {
    const err = await call("/api/map/photo", "POST", { image }).catch((e) => e);
    assert.ok(err instanceof Error, "refused");
    return Number(/-> (\d+)/.exec(err.message)?.[1]);
  };

  assert.equal(await refused(""), 400);
  assert.equal(await refused("not a data uri"), 400);
  assert.equal(await refused("data:text/html;base64,PGI+aGk8L2I+"), 400);
  assert.equal(await refused("data:image/jpeg;base64,QQ=="), 400, "and an image of almost no bytes");
  assert.equal(
    await refused("data:image/gif;base64,R0lGODlhAQABAAAAACw="),
    400,
    "a type the API will not read is turned away here rather than there",
  );
  assert.equal(await refused(`data:image/png;base64,${"A".repeat(1_700_000)}`), 413);

  // And none of those were paid for.
  const asked = prompts.length;
  await refused("not a data uri");
  assert.equal(prompts.length, asked, "a refusal never reaches the model");
});

// --- what to say to each person ---------------------------------------------

await test("nothing can be said about people who have not been read yet", async () => {
  await call("/api/crew", "DELETE").catch(() => null);
  const err = await call("/api/crew/nudges", "POST").catch((e) => e);
  assert.match(err.message, /-> 400/);
  assert.match(err.message, /nobody/i, "and says why rather than failing blankly");
});

await test("each person gets one thing to say, resting on what they said", async () => {
  await call("/api/crew", "POST", {
    text: "Priya: I've put the leave in for the 7th-15th\nSam: I'm in but not till payday in March\nTom: we should do Japan at some point",
  });
  const out = await call("/api/crew/nudges", "POST");
  const people = out.nudges.people;

  const by = Object.fromEntries(people.map((n) => [n.who, n]));
  assert.ok(by.Priya, "the one with leave booked");
  assert.match(by.Priya.because, /leave in for the 7th/, "quoting what it rests on");
  assert.equal(by.Priya.urgency, "now");
  assert.equal(by.Priya.fits.kind, "place");
  assert.equal(by.Priya.fits.name, "Lofoten");

  assert.ok(by.Sam);
  assert.equal(by.Sam.urgency, "soon");

  // Sorted by what needs doing first, not by who was mentioned first.
  assert.equal(people[0].who, "Priya");
});

await test("a nudge about somebody who is not in the crew is dropped", async () => {
  const people = (await call("/api/crew/nudges", "POST")).nudges.people;
  assert.ok(!people.some((n) => n.who.includes("Never There")), "invented people do not appear");
  assert.equal(people.filter((n) => n.who === "Sam").length, 1, "and nobody appears twice");
  assert.ok(!people.some((n) => n.who === "Tom"), "nor does one with nothing to say");
});

await test("months they named are read, and ones that are not months are not", async () => {
  const out = await call("/api/crew/nudges", "POST");
  const sam = out.nudges.people.find((n) => n.who === "Sam");

  assert.equal(sam.theirs.length, 2, "the two he named");
  assert.ok(sam.theirs.every((m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)));
  assert.equal(sam.avoid.length, 1, "and the one he ruled out");

  // "not-a-month" and a thirteenth month came back for Tom and must not have
  // survived anywhere; Tom is dropped, but the filter is what matters.
  const everyMonth = out.nudges.people.flatMap((n) => [...n.theirs, ...n.avoid, ...n.months.map((m) => m.month)]);
  assert.ok(everyMonth.every((m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)), "nothing that is not a month got through");
});

await test("a year of months comes back per person, with your side worked out here", async () => {
  const sam = (await call("/api/crew/nudges", "POST")).nudges.people.find((n) => n.who === "Sam");

  assert.equal(sam.months.length, 12, "twelve months from this one");
  assert.ok(sam.months.every((m) => ["yes", "no", "unsaid"].includes(m.said)));

  const named = sam.months.filter((m) => m.said === "yes");
  assert.equal(named.length, 2, "the two he named read as yes");
  const ruled = sam.months.filter((m) => m.said === "no");
  assert.equal(ruled.length, 1);
  assert.equal(ruled[0].overlap, false, "a month ruled out is never an overlap");
});

await test("what you have seen and pencilled survives working it out again", async () => {
  const month = (await call("/api/crew/nudges", "POST")).nudges.people
    .find((n) => n.who === "Sam").months[3].month;

  await call("/api/crew/nudges/seen", "POST", { who: "Sam" });
  await call("/api/crew/nudges/pencil", "POST", { who: "Sam", month });

  const again = await call("/api/crew/nudges", "POST");
  assert.equal(again.nudges.pencilled.Sam, month, "the month you chose is yours, not the model's");
  assert.ok(again.nudges.seen.Sam, "and so is having looked");
});

await test("unread counts what changed since you last looked", async () => {
  const fresh = await call("/api/crew/nudges", "POST");
  assert.equal(fresh.unread, fresh.nudges.people.length, "a new reading is unread");

  const one = await call("/api/crew/nudges/seen", "POST", { who: "Priya" });
  assert.equal(one.unread, fresh.unread - 1, "looking at one person counts for one");

  const all = await call("/api/crew/nudges/seen", "POST", {});
  assert.equal(all.unread, 0);

  // And the count is in the state payload, so a reload still shows the badge.
  assert.equal((await call("/api/state")).unreadNudges, 0);
});

await test("a month can be pencilled in, changed and taken back", async () => {
  const sam = (await call("/api/crew/nudges", "POST")).nudges.people.find((n) => n.who === "Sam");
  const [first, second] = [sam.months[2].month, sam.months[5].month];

  assert.equal((await call("/api/crew/nudges/pencil", "POST", { who: "Sam", month: first })).nudges.pencilled.Sam, first);
  assert.equal((await call("/api/crew/nudges/pencil", "POST", { who: "Sam", month: second })).nudges.pencilled.Sam, second);

  const cleared = await call("/api/crew/nudges/pencil", "POST", { who: "Sam", month: "" });
  assert.equal(cleared.nudges.pencilled.Sam, undefined, "taking it back is a decision too");
});

await test("a month outside the year, or a person who is not there, is refused", async () => {
  const bad = async (body) => {
    const err = await call("/api/crew/nudges/pencil", "POST", body).catch((e) => e);
    assert.ok(err instanceof Error, JSON.stringify(body));
    return Number(/-> (\d+)/.exec(err.message)?.[1]);
  };
  assert.equal(await bad({ who: "Sam", month: "1999-01" }), 400);
  assert.equal(await bad({ who: "Nobody", month: "2027-01" }), 404);
  assert.equal(await bad({ who: "", month: "2027-01" }), 404);

  const err = await call("/api/crew/nudges/seen", "POST", { who: "Nobody" }).catch((e) => e);
  assert.match(err.message, /-> 404/);
});

await test("these can be forgotten without forgetting who said what", async () => {
  await call("/api/crew/nudges", "POST");
  const gone = await call("/api/crew/nudges", "DELETE");
  assert.equal(gone.nudges, null);
  assert.equal(gone.unread, 0);

  const state = await call("/api/state");
  assert.equal(state.nudges, null);
  assert.equal(state.unreadNudges, 0);
  assert.ok(state.crew?.people?.length, "the crew read is untouched");
});

// --- a plan put onto real dates ----------------------------------------------

await test("a trip with no departure date cannot be scheduled", async () => {
  const err = await call(`/api/trips/${tripId}/schedule`, "POST").catch((e) => e);
  assert.match(err.message, /-> 400/);
  assert.match(err.message, /departure/i, "and says what is missing");
});

await test("a departure that is not a real date cannot be scheduled from", async () => {
  for (const departure of ["2027-02-31", "2027-13-01"]) {
    const err = await call(`/api/trips/${tripId}/schedule`, "POST", { departure }).catch((e) => e);
    assert.match(err.message, /-> 400/, departure);
    assert.match(err.message, /doesn't exist/, departure);
  }
});

await test("the plan is laid onto real dates, one planned day each", async () => {
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-06-07" });
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");

  const planned = (await call(`/api/trips/${tripId}`)).trip.itinerary.days.length;
  assert.equal(schedule.days.length, planned, "a date for every planned day");

  const dates = schedule.days.map((d) => d.date);
  assert.deepEqual([...dates].sort(), dates, "in date order");
  assert.equal(new Set(dates).size, dates.length, "no date twice");
  assert.equal(dates[0], "2027-06-07", "starting when they leave");

  const used = schedule.days.map((d) => d.planDay);
  assert.equal(new Set(used).size, used.length, "no planned day used twice");
  assert.deepEqual([...used].sort((a, b) => a - b), Array.from({ length: planned }, (_, i) => i + 1),
    "and every planned day is somewhere");
});

await test("changing a day clears only that day's row of the schedule, and undoing brings it back", async () => {
  const { schedule: before } = await call(`/api/trips/${tripId}`).then((r) => r.trip);
  const target = before.days.find((r) => r.why || r.start) || before.days[0];
  const { trip: changed } = await call(`/api/trips/${tripId}/day`, "POST", { day: target.planDay, note: "Slower." });
  const row = changed.schedule.days.find((r) => r.planDay === target.planDay);
  assert.deepEqual([row.date, row.why, row.start, row.useBackup, row.slots], [target.date, "", "", false, []]);
  assert.ok(!changed.schedule.stale, "the other days still hold, so it isn't stale");
  assert.deepEqual(
    changed.schedule.days.filter((r) => r.planDay !== target.planDay),
    before.days.filter((r) => r.planDay !== target.planDay)
  );
  const { trip: back } = await call(`/api/trips/${tripId}/day/undo`, "POST");
  assert.deepEqual(back.schedule.days, before.days);
});

await test("moving the departure puts the schedule aside until it's worked out again", async () => {
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-06-21" });
  let { trip } = await call(`/api/trips/${tripId}`);
  assert.equal(trip.schedule.stale, true, "the old dates no longer describe this trip");
  assert.equal(trip.schedule.staleBecause, "departure");

  ({ trip } = await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-06-07" }));
  assert.equal(trip.schedule.stale, false, "back on the date it was worked out for, it holds again");
});

await test("a date it invented is discarded, and the day it dropped still lands", async () => {
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");
  assert.ok(!schedule.days.some((d) => d.date === "1999-01-01"), "the invented date is gone");

  // Planned day 1 was only ever offered against that invented date, and day 2
  // was offered twice. Both still end up placed exactly once: a slip costs a
  // reason, not a day.
  const one = schedule.days.find((d) => d.planDay === 1);
  assert.ok(one, "the day it fumbled is still on the schedule");
  assert.equal(one.why, "", "with no reason, rather than a borrowed one");
  assert.equal(one.start, "", "and none of the invented row's detail came with it");

  const two = schedule.days.filter((d) => d.planDay === 2);
  assert.equal(two.length, 1, "and the one offered twice appears once");
  assert.equal(two[0].why, "The clear one.", "keeping the first answer, not the second");
});

await test("only the slots that are slots survive", async () => {
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");
  const day = schedule.days.find((d) => d.planDay === 2);
  assert.equal(day.slots.length, 2, "the made-up one is dropped");
  assert.deepEqual(day.slots.map((s) => s.slot), ["morning", "evening"]);
  assert.equal(day.slots[0].at, "06:40");
  assert.equal(day.slots[1].at, "", "and a time that is not one is dropped, not shown");
});

await test("the backup is only used where the day actually has one", async () => {
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");
  const day = schedule.days.find((d) => d.planDay === 2);
  assert.equal(day.useBackup, true, "this plan's days do have a backup");
});

await test("a start time that is not a time is dropped, not shown", async () => {
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");
  for (const d of schedule.days) {
    if (d.start) assert.match(d.start, /^([01]\d|2[0-3]):[0-5]\d$/, `${d.date}: ${d.start}`);
    for (const sl of d.slots) {
      assert.ok(["morning", "afternoon", "evening", "meal"].includes(sl.slot), `slot ${sl.slot}`);
      if (sl.at) assert.match(sl.at, /^([01]\d|2[0-3]):[0-5]\d$/);
    }
  }
  const first = schedule.days[0];
  assert.equal(first.start, "", "'not-a-time' did not survive");
});

await test("the light is computed here, for every date", async () => {
  // Forecasts reach a fortnight and this trip is months out, so the light
  // cannot have been fetched - it is the one thing always available.
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");
  for (const d of schedule.days) {
    assert.ok(d.light, `${d.date} has light`);
    assert.equal(d.light.date, d.date);
    assert.ok(d.light.polar || (d.light.sunrise && d.light.sunset), "a sunrise, or a reason there isn't one");
  }
});

await test("it says what the weather claim rests on", async () => {
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");
  // No network in the tests, so it degrades rather than inventing a forecast.
  assert.ok(["forecast", "normals", "none"].includes(schedule.basis));
  assert.ok(schedule.headline, "and still produces a schedule");
  assert.ok(schedule.moved.length, "and still says what it moved");
});

await test("the schedule is kept, and can be thrown away", async () => {
  assert.ok((await call(`/api/trips/${tripId}`)).trip.schedule, "it survives a reload");
  assert.ok((await call("/api/state")).trips.find((t) => t.id === tripId).scheduled, "and the list knows");

  await call(`/api/trips/${tripId}/schedule`, "DELETE");
  assert.equal((await call(`/api/trips/${tripId}`)).trip.schedule, null);
});

await test("a trip with no itinerary has nothing to schedule", async () => {
  const { trip } = await call("/api/trips/describe", "POST", { description: "Somewhere, sometime.", askFirst: true });
  await call(`/api/trips/${trip.id}/departure`, "POST", { date: "2027-06-07" });
  const err = await call(`/api/trips/${trip.id}/schedule`, "POST").catch((e) => e);
  assert.match(err.message, /-> 400/);
  assert.match(err.message, /itinerary/i);
  await call(`/api/trips/${trip.id}`, "DELETE").catch(() => null);
});

await test("a scheduled trip carries its dates into what you print and send", async () => {
  // The export is the artifact somebody actually takes with them, and it said
  // "Day 1" with no dates on it even after the trip had real ones.
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-06-07" });
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");

  const html = await text(`/api/trips/${tripId}/export.html`);
  assert.ok(!/Day 1</.test(html), "no bare day numbers left");
  assert.match(html, /Mon 7 Jun|Jun/, "the real date is on the page");
  assert.match(html, /On the day/, "and what the date brought with it");

  const md = await text(`/api/trips/${tripId}/export.md`);
  assert.match(md, /\*\*Dates:\*\* 2027-06-07/);
  assert.match(md, /\| Date \|/, "the table is dated, not numbered");
  assert.ok(schedule.days.length >= 1);
});

await test("a schedule built against an older plan is left out of the export", async () => {
  // A wrong date on a printed page is worse than no date: nothing on the page
  // says it might be wrong.
  await call(`/api/trips/${tripId}/itinerary`, "POST");
  assert.equal((await call(`/api/trips/${tripId}`)).trip.schedule.stale, true, "rebuilding marks it");

  const html = await text(`/api/trips/${tripId}/export.html`);
  assert.match(html, /Day 1/, "back to day numbers rather than dates that may not hold");
});

await test("a scheduled trip can be handed to the calendar it was read from", async () => {
  await call(`/api/trips/${tripId}/schedule`, "POST");
  const res = await fetch(`${APP}/api/trips/${tripId}/calendar.ics`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/calendar/);
  assert.match(res.headers.get("content-disposition"), /\.ics"/);

  const ics = await res.text();
  assert.match(ics, /^BEGIN:VCALENDAR/);
  assert.match(ics, /UID:[^\r]+-trip@path-finder/, "one event for the whole trip");
  assert.equal((ics.match(/^UID:.+-\d{4}-\d{2}-\d{2}@path-finder\r$/gm) || []).length, 2, "and one per day");
  assert.equal(/[^\r]\n/.test(ics), false, "CRLF throughout, as the format requires");
});

await test("with a date and no schedule, the plan itself goes into the calendar", async () => {
  await call(`/api/trips/${tripId}/schedule`, "DELETE");
  const res = await fetch(`${APP}/api/trips/${tripId}/calendar.ics`);
  assert.equal(res.status, 200, "a departure is enough");
  assert.equal(((await res.text()).match(/BEGIN:VEVENT/g) || []).length, 3, "the trip, and a planned day an event");
});

await test("the times in the calendar file are in the zone the link says, not the server's", async () => {
  // A download is a plain link and cannot send the zone header, so it says ?tz=.
  await call(`/api/trips/${tripId}/schedule`, "POST");
  const get = async (tz) => (await fetch(`${APP}/api/trips/${tripId}/calendar.ics?tz=${encodeURIComponent(tz)}`)).text();
  const la = await get("America/Los_Angeles");
  const tokyo = await get("Asia/Tokyo");
  assert.match(la, /X-WR-TIMEZONE:America\/Los_Angeles/);
  assert.match(tokyo, /X-WR-TIMEZONE:Asia\/Tokyo/);
  const timed = (t) => [...t.matchAll(/^DTSTART:(\d{8}T\d{6}Z)\r$/gm)].map((m) => m[1]);
  // The schedule's clock times are the place's own (Atlantic/Faroe here), so
  // a 07:00 start is the same moment whoever downloads it.
  assert.deepEqual(timed(la), timed(tokyo), "the place's clock, not the downloader's");
  const ids = (t) => [...t.matchAll(/^UID:(.+)\r$/gm)].map((m) => m[1]);
  assert.deepEqual(ids(la), ids(tokyo), "and the ids do not depend on it");
  assert.doesNotMatch(await get("Not/AZone"), /X-WR-TIMEZONE:Not/, "a zone it does not know is not used");
  await call(`/api/trips/${tripId}/schedule`, "DELETE");
});

await test("there is nothing to hand over before the trip has dates", async () => {
  const undated = (await call("/api/state")).trips.find((t) => !t.departure && t.status === "planned");
  if (!undated) return; // every trip in this run has a date
  assert.equal((await fetch(`${APP}/api/trips/${undated.id}/calendar.ics`)).status, 400);
});


// A raw request, so tests can send the Host and Origin headers fetch won't.
await test("the weather reaches the schedule, and the prompt says which kind it is", async () => {
  // Far enough out that there is no forecast, so it asks the archive instead
  // and the prompt is careful about what that is.
  await call(`/api/trips/${tripId}/departure`, "POST", { date: "2027-06-07" });
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");

  assert.equal(schedule.basis, "normals", "months out, so it is the record, not a forecast");
  assert.ok(weatherAsked.includes("/archive"), "and the archive is what it asked");
  assert.equal(schedule.timezone, "Atlantic/Faroe");

  const sent = prompts.at(-1).user;
  assert.match(sent, /what this place has actually been like/, "the prompt says it is not a forecast");
  assert.ok(!/real forecast for these dates/.test(sent), "and does not claim to be one");
  for (const d of schedule.days) assert.ok(d.weather, `${d.date} carries its weather`);
});

await test("a trip inside the forecast window gets a forecast instead", async () => {
  const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  await call(`/api/trips/${tripId}/departure`, "POST", { date: soon });
  const { schedule } = await call(`/api/trips/${tripId}/schedule`, "POST");

  assert.equal(schedule.basis, "forecast");
  assert.ok(weatherAsked.includes("/forecast"));
  assert.match(prompts.at(-1).user, /a real forecast for these dates/);

  // And the numbers the service gave are the numbers that travel.
  const clear = schedule.days.find((d) => d.weather?.summary === "clear");
  assert.ok(clear, "the clear day came through");
  assert.equal(clear.weather.high, 12.1);
  assert.equal(clear.weather.rainChance, 5);
});

await test("the light in the prompt is in the place's own clock", async () => {
  // The service says Atlantic/Faroe, +1, and the times handed to the model
  // have to be the ones somebody standing there would read.
  const sent = prompts.at(-1).user;
  assert.match(sent, /light \d\d:\d\d\u2013\d\d:\d\d, sun \d\d:\d\d\u2013\d\d:\d\d \(\d+(\.\d)?h\)/,
    "every date carries its light");
});

const raw = (p, { method = "GET", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const u = new URL(APP);
    const req = http.request({ hostname: u.hostname, port: u.port, path: p, method, headers }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", reject);
    req.end(body);
  });

await test("the server listens on loopback only", async () => {
  assert.equal(appModule.server.address().address, "127.0.0.1");
});

await test("another website can't post changes to it", async () => {
  const status = await raw("/api/reset", {
    method: "POST",
    headers: { origin: "https://evil.example", "content-type": "text/plain" },
    body: "{}",
  });
  assert.equal(status, 403);
  assert.ok((await call("/api/state")).trips.length > 0, "nothing was erased");
});

await test("a request through a foreign hostname is refused (DNS rebinding)", async () => {
  assert.equal(await raw("/api/state", { headers: { host: "evil.example" } }), 403);
});

await test("the page's own same-origin requests still go through", async () => {
  const u = new URL(APP);
  const status = await raw("/api/feed/signal", {
    method: "POST",
    headers: { origin: `http://${u.host}`, "content-type": "application/json" },
    body: JSON.stringify({ slug: "faroes", action: "saved" }),
  });
  assert.equal(status, 200);
});

await test("the state reports where the data lives", async () => {
  const { storePath } = await call("/api/state");
  assert.equal(storePath, path.join(dataDir, "store.json"));
});

await test("a pinned place is folded into a trip to the same destination, even a described one", async () => {
  await call(`/api/trips/${tripId}`, "DELETE"); // leaves the described Faroes trip, which has no card
  const map = await call("/api/map");
  assert.ok(map.pins.some((p) => p.id === `trip:${describedId}`), "the described trip is on the map");
  assert.ok(!map.pins.some((p) => p.id === "card:faroes"), "and the pinned Faroes card isn't stacked on it");
});

// Like call(), but hands back the status instead of throwing on a refusal -
// several of these tests are about what gets turned away.
const status = async (p, method, body) => {
  const res = await fetch(APP + p, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  return res.status;
};

await test("a place you want becomes a place you have been, with a date on it", async () => {
  const made = await call("/api/pins", "POST", { name: "Saltstraumen", lat: 67.23, lng: 14.62 });
  const pin = made.pins.find((p) => p.name === "Saltstraumen");
  assert.equal(pin.kind, "want", "a new pin is somewhere you want to go");
  assert.equal(pin.visited, null);

  const after = await call(`/api/pins/${encodeURIComponent(pin.id)}/visited`, "POST",
    { on: "2024-07", note: "slack water, 40 minutes" });
  const now = after.pins.find((p) => p.id === pin.id);
  assert.equal(now.kind, "been", "it is drawn as somewhere you have been");
  assert.equal(now.visited.on, "2024-07");
  assert.equal(now.visited.note, "slack water, 40 minutes");
});

await test("a month that has not happened cannot be ticked off", async () => {
  const map = await call("/api/map");
  const pin = map.pins.find((p) => p.name === "Saltstraumen");
  assert.equal(await status(`/api/pins/${encodeURIComponent(pin.id)}/visited`, "POST", { on: "2099-01" }), 400);
  assert.equal(await status(`/api/pins/${encodeURIComponent(pin.id)}/visited`, "POST", { on: "July 2024" }), 400,
    "a month means 2024-07, not prose");
});

await test("experiences stack up at a place, newest month first", async () => {
  const map = await call("/api/map");
  const pin = map.pins.find((p) => p.name === "Saltstraumen");
  const id = encodeURIComponent(pin.id);
  await call(`/api/pins/${id}/logs`, "POST", { what: "Dived the maelstrom on slack", on: "2024-07", note: "viz 8m" });
  const after = await call(`/api/pins/${id}/logs`, "POST", { what: "Watched it turn from the bridge", on: "2024-07" });

  const now = after.pins.find((p) => p.id === pin.id);
  assert.equal(now.logs.length, 2);
  assert.deepEqual(now.logs.map((l) => l.what).sort(), [
    "Dived the maelstrom on slack",
    "Watched it turn from the bridge",
  ]);
  assert.equal(now.logs[0].note, "viz 8m");
  assert.ok(now.logs.every((l) => l.id), "each entry can be removed on its own");

  assert.equal(await status(`/api/pins/${id}/logs`, "POST", { what: "   " }), 400,
    "an experience has to say what it was");
});

await test("logging something at a place says you have been there", async () => {
  // Otherwise a place can hold a dive you logged and still be drawn as
  // somewhere you want to go, which is two answers to the same question.
  const made = await call("/api/pins", "POST", { name: "Sótano de las Golondrinas", lat: 21.6, lng: -99.1 });
  const pin = made.pins.find((p) => p.name === "Sótano de las Golondrinas");
  assert.equal(pin.visited, null);

  const after = await call(`/api/pins/${encodeURIComponent(pin.id)}/logs`, "POST",
    { what: "Watched the swifts come out at dawn", on: "2022-11" });
  const now = after.pins.find((p) => p.id === pin.id);
  assert.ok(now.visited, "it is somewhere you have been now");
  assert.equal(now.visited.on, "2022-11", "and it happened when the experience did");
  assert.equal(now.kind, "been");
});

await test("a visit can be taken back, and an experience removed on its own", async () => {
  const map = await call("/api/map");
  const pin = map.pins.find((p) => p.name === "Saltstraumen");
  const id = encodeURIComponent(pin.id);

  const dropped = await call(`/api/pins/${id}/logs/${encodeURIComponent(pin.logs[0].id)}`, "DELETE");
  assert.equal(dropped.pins.find((p) => p.id === pin.id).logs.length, 1, "only that one went");

  const undone = await call(`/api/pins/${id}/visited`, "DELETE");
  const now = undone.pins.find((p) => p.id === pin.id);
  assert.equal(now.visited, null);
  assert.equal(now.kind, "want", "it goes back to somewhere you want to go");
  assert.equal(now.logs.length, 1, "what you logged is not erased by unticking it");

  assert.equal(await status(`/api/pins/${id}/visited`, "DELETE"), 404);
});

await test("somewhere that is not on the map cannot be ticked off", async () => {
  assert.equal(await status("/api/pins/pin%3Anot-a-real-pin/visited", "POST", { on: "2024-01" }), 404);
});

await test("pasting something already on file asks before adding it", async () => {
  await call("/api/places/import", "POST", { text: "Tbilisi\nThe Westfjords", target: "want" });

  // Same places, written differently, plus one that is genuinely new.
  const again = await call("/api/places/import", "POST", {
    text: "tbilisi\nthe westfjords\nUshuaia, Argentina", target: "want",
  });
  assert.equal(again.needsConfirm, true, "it should stop and ask");
  assert.equal(again.clashes.length, 2);
  assert.deepEqual(again.fresh, ["Ushuaia, Argentina"]);
  assert.ok(again.clashes.every((c) => c.how === "identical"));

  // And nothing was written while it was asking.
  const map = await call("/api/map");
  const everywhere = [...map.pins, ...map.unplaced];
  assert.equal(everywhere.filter((p) => /ushuaia/i.test(p.name)).length, 0, "nothing added yet");
});

await test("saying yes to a clash adds it, saying nothing does not", async () => {
  const asked = await call("/api/places/import", "POST", { text: "tbilisi\nPapingo", target: "want" });
  assert.equal(asked.needsConfirm, true);

  // Add only the new one: the clash is left out of `allow`.
  const some = await call("/api/places/import", "POST", { text: "tbilisi\nPapingo", target: "want" });
  assert.equal(some.needsConfirm, true, "still asks until it is told");

  const done = await call("/api/places/import", "POST", {
    text: "tbilisi\nPapingo", target: "want", allow: ["tbilisi"], confirmed: true,
  });
  assert.equal(done.needsConfirm, undefined, "allowed, so it goes through");
  const names = [...done.pins, ...done.unplaced].map((p) => p.name.toLowerCase());
  assert.equal(names.filter((n) => n === "tbilisi").length, 2, "both spellings now on file, as asked");
  assert.ok(names.includes("papingo"));
});

await test("allowing one clash and skipping another does not ask again", async () => {
  // Ticking one and leaving the other used to come straight back as a fresh
  // question about the one left out, with no way through it.
  await call("/api/places/import", "POST", { text: "Trondheim\nAalesund", target: "want", confirmed: true });
  const asked = await call("/api/places/import", "POST", { text: "trondheim\naalesund\nNarvik", target: "want" });
  assert.equal(asked.clashes.length, 2);

  const done = await call("/api/places/import", "POST", {
    text: "trondheim\naalesund\nNarvik", target: "want",
    allow: ["trondheim"], confirmed: true,
  });
  assert.ok(!done.needsConfirm, "it went through rather than asking again");
  assert.equal(done.added, 2, "the allowed one and the new one, not the skipped one");
  const names = [...done.pins, ...done.unplaced].map((p) => p.name);
  assert.ok(names.includes("Narvik"));
  assert.equal(names.filter((n) => /^trondheim$/i.test(n)).length, 2, "allowed, so added again");
  assert.equal(names.filter((n) => /^aalesund$/i.test(n)).length, 1, "skipped, so left alone");
});

await test("a trip you have planned counts as already written down", async () => {
  // Only hand-dropped pins used to be compared, so pasting the name of a trip
  // went straight in and put a second marker on top of the first.
  const map = await call("/api/map");
  const trip = map.pins.find((p) => p.id.startsWith("trip:"));
  if (!trip) return;
  const res = await call("/api/places/import", "POST", { text: trip.name, target: "want" });
  assert.equal(res.needsConfirm, true);
  assert.equal(res.clashes[0].what, "a trip you have planned");
});

await test("the same line twice in one paste is caught too", async () => {
  const res = await call("/api/places/import", "POST", {
    text: "Ushuaia\nushuaia, argentina", target: "want",
  });
  assert.equal(res.needsConfirm, true);
  assert.equal(res.clashes[0].what, "listed twice in what you pasted");
});

await test("deleting a place takes its visit and its log with it", async () => {
  const made = await call("/api/pins", "POST", { name: "Mýrdalssandur", lat: 63.45, lng: -18.7 });
  const pin = made.pins.find((p) => p.name === "Mýrdalssandur");
  const id = encodeURIComponent(pin.id);
  await call(`/api/pins/${id}/visited`, "POST", { on: "2021-08", note: "black sand, no one" });
  await call(`/api/pins/${id}/logs`, "POST", { what: "Walked out to the wreck", on: "2021-08" });

  await call(`/api/pins/${id}`, "DELETE");

  // Re-adding the same place must not resurrect a visit you deleted. The pin
  // gets a fresh id, so the real check is that nothing is left behind at all.
  const again = await call("/api/pins", "POST", { name: "Mýrdalssandur", lat: 63.45, lng: -18.7 });
  const fresh = again.pins.find((p) => p.name === "Mýrdalssandur");
  assert.equal(fresh.visited, null, "the new pin has not been anywhere");
  assert.equal(fresh.logs.length, 0, "and nothing is logged against it");
  await call(`/api/pins/${encodeURIComponent(fresh.id)}`, "DELETE");
});

await test("pasting what you want to do somewhere keeps both halves", async () => {
  const out = await call("/api/places/import", "POST", {
    text: "scuba diving in Bonaire\nski touring in Lyngen\nTromsø — northern lights\nUlaanbaatar",
    confirmed: true,
  });
  assert.equal(out.added, 4);
  const all = [...out.pins, ...out.unplaced];
  const find = (n) => all.find((p) => p.name === n);

  assert.equal(find("Bonaire").experience, "scuba diving", "the place is the place");
  assert.equal(find("Lyngen").experience, "ski touring");
  assert.equal(find("Tromsø").experience, "northern lights", "either order works");
  assert.equal(find("Ulaanbaatar").experience, "", "a bare place has nothing to do");
  assert.ok(!find("scuba diving in Bonaire"), "the activity is not part of the name");
});

await test("a deleted trip can be put back, whole", async () => {
  const before = await call("/api/state");
  const victim = before.trips[0];
  if (!victim) return; // nothing planned in this run

  const out = await call(`/api/trips/${victim.id}`, "DELETE");
  assert.equal(out.undoable, true, "and it says so, so the offer can be made");
  assert.equal(out.name, victim.destination);
  assert.equal((await call("/api/state")).trips.length, before.trips.length - 1);

  const back = await call("/api/trips/undelete", "POST", {});
  assert.equal(back.restored, true);
  const after = await call("/api/state");
  assert.equal(after.trips.length, before.trips.length, "the count is back");
  assert.ok(after.trips.some((t) => t.id === victim.id), "and it is the same trip, not a new one");

  assert.equal(await status("/api/trips/undelete", "POST", {}), 404, "one step, not a history");
});

await test("a copy can be taken, and put back", async () => {
  const before = await call("/api/state");
  const archive = await call("/api/archive");

  assert.equal(archive.archivedBy, "path-finder", "it is stamped, so a stray JSON file is not mistaken for one");
  assert.equal(archive.settings.apiKey, null, "the key is not in the copy");
  assert.equal(archive.calendar?.url ?? null, null, "and neither is the calendar's secret address");
  assert.ok(archive.trips.length >= 0);

  await call("/api/reset", "POST", {});
  assert.equal((await call("/api/state")).trips.length, 0, "erased");

  const out = await call("/api/archive/restore", "POST", { store: archive });
  assert.equal(out.restored, true);
  assert.equal(typeof out.pins, "number", "counts, not the map");
  assert.equal((await call("/api/state")).trips.length, before.trips.length, "and everything is back");
});

await test("only a Path Finder backup is put back", async () => {
  assert.equal(await status("/api/archive/restore", "POST", { store: { anything: "else" } }), 400);
  assert.equal(await status("/api/archive/restore", "POST", { store: "not even an object" }), 400);
  assert.equal(await status("/api/archive/restore", "POST", {}), 400);
});

await test("a copy saved the other way is restored too, not read as empty", async () => {
  // "Export a copy" wrapped the store as { store, exportedAt }. Restoring that
  // read the wrapper as the store: no trips, and everything replaced by nothing.
  const before = await call("/api/state");
  const wrapped = await call("/api/store/export");
  assert.ok(wrapped.store && wrapped.exportedAt, "the wrapped kind");
  await call("/api/archive/restore", "POST", { store: wrapped });
  const after = await call("/api/state");
  assert.equal(after.trips.length, before.trips.length, "the trips are all still there");
  assert.equal(after.pastTrips.length, before.pastTrips.length);
});

await test("a backup with nothing in it does not replace one with something", async () => {
  const before = await call("/api/state");
  assert.ok(before.trips.length + before.pastTrips.length > 0, "there is something here to lose");
  const res = await fetch(`${APP}/api/archive/restore`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ store: { trips: [], pins: [], pastTrips: [] } }),
  });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, "EMPTY_BACKUP");
  assert.equal((await call("/api/state")).trips.length, before.trips.length, "and nothing was changed");
});

await test("restoring does not log you out of your own app", async () => {
  // The key was never in the archive, so a restore must leave the one on this
  // machine alone rather than blanking it.
  const archive = await call("/api/archive");
  const had = (await call("/api/state")).hasKey;
  await call("/api/archive/restore", "POST", { store: archive });
  assert.equal((await call("/api/state")).hasKey, had, "the key is untouched");
});

await test("a weekend needs somewhere to be measured from", async () => {
  await call("/api/home", "DELETE").catch(() => null);
  assert.equal(await status("/api/weekends", "POST", {}), 400, "no home, no weekend");
});

await test("the weekends come back dated, reachable and only when you are free", async () => {
  await call("/api/home", "POST", { name: "San Jose, CA", lat: 37.3382, lng: -121.8863 });
  const { weekends } = await call("/api/weekends", "POST", { weekends: 6 });

  assert.equal(weekends.from, "San Jose, CA");
  assert.equal(weekends.weekends.length, 2, "the one they are away for is dropped");
  assert.ok(!weekends.weekends.some((w) => w.friday === "1999-01-01"));

  const [first] = weekends.weekends;
  // Every Friday is a Friday, and its Saturday and Sunday come from the app.
  assert.equal(new Date(`${first.friday}T00:00:00Z`).getUTCDay(), 5);
  assert.equal(new Date(`${first.sunday}T00:00:00Z`).getUTCDay(), 0);
  assert.ok(first.directions.includes("San%20Jose"), "directions start from home");
  assert.ok(first.directions.includes("Carmel"), "and end where it said");
  assert.ok(first.stay, "somewhere to sleep, since this one needs a night");
});

await test("a weekend you can be home from does not offer you a hotel", async () => {
  const { weekends } = await call("/api/weekends", "POST", { weekends: 6 });
  const sameNight = weekends.weekends.find((w) => /back the same night/i.test(w.night));
  assert.ok(sameNight, "the mocked set has one");
  assert.equal(sameNight.stay, null, "and it is not sent looking for a room");
  assert.ok(sameNight.directions, "but still gets directions");
});

await test("the year ahead starts from this month and keeps itself inside the horizon", async () => {
  const out = await call("/api/year", "POST", { months: 12 });
  const year = out.year;

  const now = new Date();
  const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  assert.equal(year.from, thisMonth, "it rolls - it always begins now");

  assert.ok(!year.slots.some((s) => s.month === "1999-01"), "a month outside the horizon is dropped");
  assert.ok(!year.slots.some((s) => s.name === "last century"));
  assert.ok(!year.slots.some((s) => s.why === "No such place."), "so is a number nobody gave it");

  const first = year.slots[0];
  assert.equal(first.month, thisMonth);
  assert.ok(first.onYourList, "the name comes from their map, not from the model");
  assert.equal(first.weather, "Blue dusk all day");
  assert.ok(year.slots.every((s, i, all) => i === 0 || all[i - 1].month <= s.month), "in order");
});

await test("dates that land on something already booked are dropped, not shown", async () => {
  // A prompt asking for this is not a guarantee of it, and double-booking
  // someone over a trip they have paid for is worse than saying only "January".
  const { year } = await call("/api/year", "POST", { months: 12 });
  const before = year.slots[0].dates;
  assert.equal(before, "2099-01-01 to 2099-01-08", "with no calendar the dates stand");

  // The overlap rule itself is pinned down in test/calendar.test.mjs, where it
  // can be fed the awkward edges without a model in the way.
});

await test("a month can propose somewhere not on the map, and says that it did", async () => {
  const { year } = await call("/api/year", "POST", { months: 12 });
  const proposed = year.slots.find((s) => s.name === "Somewhere they have not listed");
  assert.ok(proposed, "it is kept");
  assert.equal(proposed.onYourList, false, "and flagged, so it is not mistaken for something you chose");
});

await test("a year hands over searches rather than inventing prices", async () => {
  await call("/api/home", "POST", { name: "Kendal", lat: 54.33, lng: -2.75 });
  const { year } = await call("/api/year", "POST", { months: 12 });
  const slot = year.slots[0];
  assert.ok(slot.flights.includes("Kendal"), "from home");
  assert.ok(slot.flights.includes("Troms"), "to a place you can actually fly to, not the pin's name");
  assert.ok(slot.flights.includes("google.com/travel/flights"));
  assert.ok(slot.stay.includes("booking.com"));
  assert.equal(year.needsHome, false);

  // Without a home there is nowhere to fly from, and it says so instead of guessing.
  await call("/api/home", "DELETE");
  const { year: homeless } = await call("/api/year", "POST", { months: 12 });
  assert.equal(homeless.needsHome, true);
  assert.equal(homeless.slots[0].flights, null, "no origin, no flight search");
  assert.ok(homeless.slots[0].stay, "but somewhere to stay still works");
});

await test("a pasted conversation sorts who meant it from who was being nice", async () => {
  const out = await call("/api/crew", "POST", {
    text: "Priya: I've put the leave in for the 7th-15th\nSam: I'm in but not till payday in March\nTom: we should do Japan at some point",
  });
  const crew = out.crew;
  assert.equal(crew.people.length, 3);

  const by = Object.fromEntries(crew.people.map((p) => [p.who, p]));
  assert.equal(by.Priya.firmness, "planning", "leave booked is not the same as keen");
  assert.equal(by.Sam.firmness, "keen");
  assert.equal(by.Sam.blockers, "money until March", "what they said stops them, not a guess");
  assert.equal(by.Tom.firmness, "mentioned", "being nice in a group chat is not coming");
  assert.ok(by.Priya.said, "and keeps the quote it read it from");
});

await test("the conversation itself is not kept, only what it said", async () => {
  const state = await call("/api/state");
  const asText = JSON.stringify(state.crew);
  assert.ok(!asText.includes("Priya: I've put"), "the pasted thread is not in the store");
  assert.ok(asText.includes("Priya"), "what it concluded is");

  await call("/api/crew", "DELETE");
  assert.equal((await call("/api/state")).crew, null, "and it can be forgotten");
});

await test("reading a conversation needs something to read", async () => {
  assert.equal(await status("/api/crew", "POST", { text: "  " }), 400);
});

await test("naming something to be at needs a key, and says so", async () => {
  // The dates are the whole point, and they cannot be guessed offline.
  const code = await status("/api/events", "POST", { text: "" });
  assert.equal(code, 400, "and it needs to be told what");
});

await test("something you want to be at lands on the map with its calendar", async () => {
  const out = await call("/api/events", "POST", { text: "carnival in salvador" });
  assert.equal(out.added, "Carnaval de Salvador");

  const pin = [...out.pins, ...out.unplaced].find((p) => p.kind === "event");
  assert.ok(pin, "it is a pin like any other, which is how it gets on the map");
  assert.equal(pin.lat, -12.97, "placed where it happens");
  assert.equal(pin.event.when, "February or early March, the five days before Ash Wednesday");
  assert.equal(pin.event.actBy, "October for a bloco, earlier for a bed");
  assert.ok(pin.event.unsure, "and says what it is not sure of");
});

await test("an event ticked off and unticked is still an event", async () => {
  const map = await call("/api/map");
  const pin = [...map.pins, ...map.unplaced].find((p) => p.kind === "event");
  const id = encodeURIComponent(pin.id);

  const been = await call(`/api/pins/${id}/visited`, "POST", { on: "2020-02" });
  const ticked = [...been.pins, ...been.unplaced].find((p) => p.id === pin.id);
  assert.equal(ticked.kind, "event", "going doesn't stop it being an event");
  assert.ok(ticked.visited, "the visit says you went");

  const unticked = await call(`/api/pins/${id}/visited`, "DELETE");
  const back = [...unticked.pins, ...unticked.unplaced].find((p) => p.id === pin.id);
  assert.equal(back.kind, "event", "and unticking doesn't make it a plain place you want");
  assert.ok(back.event, "with its calendar intact");
});

await test("an event is a pin, so delete and undo already work on it", async () => {
  const map = await call("/api/map");
  const pin = [...map.pins, ...map.unplaced].find((p) => p.kind === "event");
  const id = encodeURIComponent(pin.id);

  await call(`/api/pins/${id}`, "DELETE");
  const gone = await call("/api/map");
  assert.ok(![...gone.pins, ...gone.unplaced].some((p) => p.kind === "event"), "it goes");

  const back = await call("/api/pins/undelete", "POST", {});
  const again = [...back.pins, ...back.unplaced].find((p) => p.kind === "event");
  assert.ok(again, "and comes back");
  assert.equal(again.event.gettingIn, pin.event.gettingIn, "with its calendar, not just its name");
});

await test("what you came for can be said, changed and taken back off any pin", async () => {
  const made = await call("/api/pins", "POST", { name: "Silfra", lat: 64.26, lng: -21.12 });
  const id = made.pins.find((p) => p.name === "Silfra").id;

  const set = await call("/api/pins/experience", "POST", { id, experience: "drysuit diving" });
  assert.equal(set.pins.find((p) => p.id === id).experience, "drysuit diving");

  const changed = await call("/api/pins/experience", "POST", { id, experience: "snorkelling the rift" });
  assert.equal(changed.pins.find((p) => p.id === id).experience, "snorkelling the rift");

  // Emptying the box means there is nothing you came for, not an empty string.
  const cleared = await call("/api/pins/experience", "POST", { id, experience: "  " });
  assert.equal(cleared.pins.find((p) => p.id === id).experience, "");

  assert.equal(await status("/api/pins/experience", "POST", { id: "nonsense", experience: "x" }), 400);
});

await test("a trip's pin can say what you are going for, not just a pin you dropped", async () => {
  // Notes work on every kind of pin, and this sits beside them, so it must too.
  const map = await call("/api/map");
  const notMine = map.pins.find((p) => !p.id.startsWith("pin:"));
  if (!notMine) return; // nothing but hand pins in this run
  const out = await call("/api/pins/experience", "POST", { id: notMine.id, experience: "the ridge" });
  assert.equal(out.pins.find((p) => p.id === notMine.id).experience, "the ridge");
  await call("/api/pins/experience", "POST", { id: notMine.id, experience: "" });
});

await test("undo brings back what you came for along with the place", async () => {
  const made = await call("/api/pins", "POST", { name: "Jostedalsbreen", lat: 61.66, lng: 7.0 });
  const id = made.pins.find((p) => p.name === "Jostedalsbreen").id;
  await call("/api/pins/experience", "POST", { id, experience: "glacier walking" });

  await call(`/api/pins/${encodeURIComponent(id)}`, "DELETE");
  const back = await call("/api/pins/undelete", "POST", {});
  const again = back.pins.find((p) => p.name === "Jostedalsbreen");
  assert.equal(again.experience, "glacier walking", "it came back with the place");
});

await test("the same place is not a duplicate when you want something else there", async () => {
  await call("/api/places/import", "POST", { text: "diving in Dahab", confirmed: true });

  // A different thing in the same place is a second entry, not a clash.
  const other = await call("/api/places/import", "POST", { text: "climbing in Dahab" });
  assert.ok(!other.needsConfirm, "no question to ask");
  assert.equal(other.added, 1);

  // The same thing in the same place still is one.
  const again = await call("/api/places/import", "POST", { text: "diving in Dahab" });
  assert.equal(again.needsConfirm, true, "that one is already written down");
  assert.equal(again.clashes[0].match, "Dahab");
});

await test("a trip can be set aside and brought back whole", async () => {
  const map = await call("/api/map");
  const tripPin = map.pins.find((p) => p.kind === "trip");
  if (!tripPin) return; // no planned trips in this run
  const id = tripPin.tripId;

  const away = await call("/api/trips/archive", "POST", { id });
  const shelved = away.trips.find((t) => t.id === id);
  assert.ok(shelved.archivedAt, "it is set aside");
  assert.ok(shelved.itinerary !== undefined, "and kept whole, not emptied");
  assert.ok(!away.pins.some((p) => p.tripId === id), "it leaves the map");

  const back = await call("/api/trips/archive", "POST", { id, put: "back" });
  assert.equal(back.trips.find((t) => t.id === id).archivedAt, null);
  assert.ok(back.pins.some((p) => p.tripId === id), "and comes back to it");

  assert.equal(await status("/api/trips/archive", "POST", { id: "nope" }), 404);
});

await test("a trip set aside stops arguing for itself", async () => {
  // The point of setting one aside is that it stops taking part.
  const map = await call("/api/map");
  const tripPin = map.pins.find((p) => p.kind === "trip");
  if (!tripPin) return;
  const id = tripPin.tripId;
  const name = tripPin.name;

  await call("/api/trips/archive", "POST", { id });
  // With too few trips left to order there is no course at all, which is
  // the same answer: it is not a stop.
  const course = await call("/api/trips/course").catch((err) => {
    assert.match(err.message, /400/);
    return { course: { legs: [] } };
  });
  assert.ok(
    !course.course.legs.some((l) => l.from?.name === name || l.to?.name === name),
    "it is not a stop on the course any more"
  );
  await call("/api/trips/archive", "POST", { id, put: "back" });
});

await test("somewhere on the map can be made home, and unmade", async () => {
  const made = await call("/api/pins", "POST", { name: "Kendal", lat: 54.33, lng: -2.75 });
  const pin = made.pins.find((p) => p.name === "Kendal");

  const set = await call("/api/home", "POST", { pinId: pin.id });
  assert.equal(set.home.name, "Kendal");
  const home = set.pins.find((p) => p.kind === "home");
  assert.ok(home, "home is a pin on the map");
  assert.equal(home.id, "home");
  assert.equal(home.fromHome, null, "home is not a distance from itself");

  const gone = await call("/api/home", "DELETE");
  assert.equal(gone.home, null);
  assert.ok(!gone.pins.some((p) => p.kind === "home"));
  assert.equal(await status("/api/home", "DELETE"), 404, "nothing to unset twice");
});

await test("every placed pin learns how far it is from home", async () => {
  await call("/api/home", "POST", { name: "Kendal", lat: 54.33, lng: -2.75 });
  const map = await call("/api/map");
  const somewhere = map.pins.find((p) => p.kind !== "home" && Number.isFinite(p.lat));
  assert.ok(Number.isFinite(somewhere.fromHome), "a distance, not nothing");
  assert.ok(somewhere.fromHome >= 0);

  // Without a home there is no distance - which is different from zero.
  await call("/api/home", "DELETE");
  const after = await call("/api/map");
  assert.equal(after.pins.find((p) => p.id === somewhere.id).fromHome, null);
});

await test("home can be set by typing where you live", async () => {
  // The only way in used to be right-clicking a pin, and a first run has no
  // pins to right-click. A bare name is looked up instead.
  //
  // The built-in list is tried first, and a name in it never reaches the model:
  // these are the coordinates from offline.js, not the mock's.
  const asked = prompts.length;
  const known = await call("/api/home", "POST", { name: "Oaxaca" });
  assert.equal(known.home.name, "Oaxaca");
  assert.equal(known.home.lat, 17.061, "placed from the built-in list");
  assert.equal(prompts.length, asked, "and nothing was asked of the model");
  assert.ok(known.pins.some((p) => p.kind === "home"), "and is a pin like any other home");

  // A name the list has never heard of goes to the model.
  const set = await call("/api/home", "POST", { name: "Kendal, Cumbria" });
  assert.equal(set.home.lat, 17.06, "placed by the lookup");
  assert.ok(prompts.length > asked, "which did have to be asked");

  // The name is kept as typed, not replaced by whatever the lookup matched.
  await call("/api/home", "POST", { name: "the flat in Kendal", lat: 54.33, lng: -2.75 });
  assert.equal((await call("/api/map")).pins.find((p) => p.kind === "home").name, "the flat in Kendal");
  await call("/api/home", "DELETE");
});

await test("a name that cannot be placed is refused, and says what to try", async () => {
  const refused = await call("/api/home", "POST", { name: "Nowhere" }).catch((e) => e);
  assert.ok(refused instanceof Error, "refused rather than quietly placed");
  assert.match(refused.message, /-> 400/);
  assert.match(refused.message, /Nowhere/, "names the place that failed");
  assert.match(refused.message, /map/, "and offers the way that always works");

  assert.equal(await status("/api/home", "POST", { name: "" }), 400, "and a blank name is no name");
  assert.equal(await status("/api/home", "POST", { name: "", lat: 1, lng: 1 }), 400);
  assert.equal(await status("/api/home", "POST", { pinId: "pin:not-real" }), 404);

  // Coordinates still win outright: no lookup, no chance of being refused.
  const given = await call("/api/home", "POST", { name: "Nowhere", lat: 1, lng: 1 });
  assert.equal(given.home.lat, 1);
  await call("/api/home", "DELETE");
});

await test("the course leaves from home when it is not told otherwise", async () => {
  // The picker's first option says "Home", so it has to mean it.
  await call("/api/home", "POST", { name: "Kendal", lat: 54.33, lng: -2.75 });
  const order = await call("/api/trips/order", "POST", {}).catch(() => null);
  if (!order) { await call("/api/home", "DELETE"); return; } // too few planned trips in this run
  const course = await call("/api/trips/course");
  if (course.course.legs.length) {
    assert.equal(course.course.start?.name, "Kendal", "it set out from home");
  }
  await call("/api/home", "DELETE");
});

await test("a trip set aside leaves the saved order and the course", async () => {
  const made = await call("/api/trips/order", "POST", {}).catch(() => null);
  if (!made || made.order.ranked.length < 2) return; // too few planned trips in this run
  const shelved = made.order.ranked[0].id;
  await call("/api/trips/archive", "POST", { id: shelved, put: "away" });
  try {
    const { tripOrder } = await call("/api/state");
    assert.ok(!tripOrder.ranked.some((r) => r.id === shelved), "not in the order any more");
    const course = await call("/api/trips/course").catch(() => null);
    if (course) assert.ok(!JSON.stringify(course).includes(shelved), "and not on the course");
  } finally {
    await call("/api/trips/archive", "POST", { id: shelved, put: "back" });
  }
  const { tripOrder } = await call("/api/state");
  assert.ok(tripOrder.ranked.some((r) => r.id === shelved), "put back, it takes its place again");
});

await test("a deleted place can be put back, with its visit and its log", async () => {
  const made = await call("/api/pins", "POST", { name: "Jökulsárlón", lat: 64.05, lng: -16.18 });
  const pin = made.pins.find((p) => p.name === "Jökulsárlón");
  const id = encodeURIComponent(pin.id);
  await call(`/api/pins/${id}/visited`, "POST", { on: "2021-08", note: "bergs out to sea" });
  await call(`/api/pins/${id}/logs`, "POST", { what: "Watched the outflow on the ebb", on: "2021-08" });
  await call(`/api/pins/${id}/note`, "POST", { note: "go at slack" }).catch(() => {});

  await call(`/api/pins/${id}`, "DELETE");
  const gone = await call("/api/map");
  assert.ok(![...gone.pins, ...gone.unplaced].some((p) => p.name === "Jökulsárlón"));

  const back = await call("/api/pins/undelete", "POST", {});
  assert.equal(back.restored, true);
  const again = [...back.pins, ...back.unplaced].find((p) => p.name === "Jökulsárlón");
  assert.ok(again, "the place is back");
  assert.equal(again.id, pin.id, "with the same id, so everything keyed to it still finds it");
  assert.equal(again.visited.on, "2021-08", "and the visit came back");
  assert.equal(again.logs.length, 1, "and what was logged there");
});

await test("undo is one step, not a history", async () => {
  // Otherwise it quietly becomes a second store nobody is maintaining.
  const made = await call("/api/pins", "POST", { name: "Hornstrandir", lat: 66.4, lng: -22.5 });
  const pin = made.pins.find((p) => p.name === "Hornstrandir");
  await call(`/api/pins/${encodeURIComponent(pin.id)}`, "DELETE");
  await call("/api/pins/undelete", "POST", {});
  assert.equal(await status("/api/pins/undelete", "POST", {}), 404, "nothing further to put back");
});

await test("a trip's pin is not yours to delete from the map", async () => {
  const map = await call("/api/map");
  const trip = map.pins.find((p) => p.id.startsWith("trip:"));
  if (!trip) return; // no planned trip in this run
  assert.equal(await status(`/api/pins/${encodeURIComponent(trip.id)}`, "DELETE"), 400);
});

await test("ticking a place off survives being loaded again", async () => {
  // Every request in account mode runs the store back through migrate(), and a
  // migrate that does not know about a key silently drops it. That would lose
  // visits and logs on the very next request rather than loudly, so it is
  // checked directly rather than inferred from the API still working.
  const { migrateStore } = await import("../server/store.js");
  const before = {
    version: 1,
    pins: [{ id: "abc", name: "Milos", kind: "been" }],
    visits: { "pin:abc": { on: "2022-09", note: "Sarakiniko at dusk", at: "2022-10-01T00:00:00Z" } },
    logs: { "pin:abc": [{ id: "l1", what: "Kayaked the caves", on: "2022-09", note: "" }] },
  };
  const after = migrateStore(before);
  assert.deepEqual(after.visits, before.visits, "visits survive a load");
  assert.deepEqual(after.logs, before.logs, "and so does what you did there");
});

await test("places pasted as somewhere you'd been are counted as visited", async () => {
  // "Been" pins predate visits entirely and carry no date. They are still
  // places you have been, and dropping them out of the count on upgrade would
  // be the upgrade quietly losing your history.
  const { migrateStore } = await import("../server/store.js");
  const old = { version: 1, pins: [{ id: "xyz", name: "Porto", kind: "been" }] };
  const now = migrateStore(old);
  assert.ok(now.visits["pin:xyz"], "an old been pin is a visit now");
  assert.equal(now.visits["pin:xyz"].on, null, "with the date honestly unknown");
});

await test("erasing keeps the API key but drops the history", async () => {
  await call("/api/settings/key", "POST", { apiKey: "sk-ant-saved" });
  await call("/api/reset", "POST");
  const state = await call("/api/state");
  assert.equal(state.trips.length, 0);
  assert.equal(state.pastTrips.length, 0, "the trip log is erased too");
  assert.equal(state.resume, null, "and the résumé");
  assert.equal(state.cache.learnings.length, 0);
  assert.equal(state.hasKey, true, "key survives a reset");
  assert.equal((await call("/api/map")).pins.length, 0, "the map is cleared too");
});

await test("the server answers as of the day it is where the request came from", async () => {
  // 25 hours apart, so always on different days: whatever the server's own
  // clock says, these two must be told different dates.
  const dayFor = async (zone) => {
    const res = await fetch(`${APP}/api/archive`, { headers: { "x-time-zone": zone } });
    return /path-finder-(\d{4}-\d{2}-\d{2})\.json/.exec(res.headers.get("content-disposition") || "")?.[1];
  };
  const east = await dayFor("Pacific/Kiritimati");
  const west = await dayFor("Pacific/Pago_Pago");
  assert.ok(east && west, `both dated (${east}, ${west})`);
  assert.equal((Date.parse(east) - Date.parse(west)) / 86400000, 1, `${east} is the day after ${west}`);
  assert.ok(await dayFor("Not/AZone"), "a zone that is not one is answered in the server's own");
});

await test("an address with a broken escape is a 400, and the server is still there", async () => {
  const bad = await fetch(`${APP}/api/trips/%E0`);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, "BAD_PATH");
  const after = await fetch(`${APP}/api/state`);
  assert.equal(after.status, 200, "one bad request must not take the process down");
});

await test("a character split across two chunks of a body arrives whole", async () => {
  // Big enough to arrive in several chunks, with a two-byte character placed
  // squarely across the boundary the first time it is read.
  const name = "Tromsø";
  const res = await new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify({ name, lat: 69.65, lng: 18.96, kind: "want", note: "x".repeat(70000) }));
    const at = payload.indexOf(Buffer.from("ø"));
    const req = http.request(`${APP}/api/pins`, { method: "POST", headers: { "content-type": "application/json", "content-length": payload.length } }, (r) => {
      let out = ""; r.setEncoding("utf8"); r.on("data", (c) => (out += c)); r.on("end", () => resolve({ status: r.statusCode, out }));
    });
    req.on("error", reject);
    req.write(payload.subarray(0, at + 1));
    setTimeout(() => req.end(payload.subarray(at + 1)), 30);
  });
  assert.equal(res.status, 200, res.out);
  const map = await call("/api/map");
  assert.ok(map.pins.some((p) => p.name === name), "the name came through intact");
  assert.ok(!map.pins.some((p) => p.name.includes("\uFFFD")), "no replacement characters");
});

await test("a copy of the store carries neither the key nor the calendar address", async () => {
  // The same key the run already uses, now kept in the store itself.
  assert.equal((await call("/api/settings/key", "POST", { apiKey: "sk-ant-test-key" })).keptIn, "store");
  const { store } = await call("/api/store/export");
  assert.equal(store.settings.apiKey, null);
  assert.ok(!store.calendar || store.calendar.url === null);
});

await test("one day changes and the rest of the plan does not, and it can be put back", async () => {
  const { trip } = await call("/api/trips/describe", "POST", { description: "Somewhere quiet to walk." });
  try {
    const { trip: built } = await call(`/api/trips/${trip.id}/itinerary`, "POST");
    assert.ok(built.itinerary.days.length >= 2, "a plan with a day either side to leave alone");
    const before = built.itinerary;
    const askedBefore = prompts.length;

    await assert.rejects(call(`/api/trips/${trip.id}/day`, "POST", { day: 1 }), /400/);
    await assert.rejects(call(`/api/trips/${trip.id}/day`, "POST", { day: 99, note: "Slower." }), /400/);
    assert.equal(prompts.length, askedBefore, "neither reached the model");

    // A question asked of the plan goes into what the model is told next.
    await call(`/api/trips/${trip.id}/ask`, "POST", { question: "Can a hire car go on the ferry?" });
    const { trip: changed } = await call(`/api/trips/${trip.id}/day`, "POST", { day: 2, note: "A slower day by the harbour." });
    assert.match(prompts.at(-1).user, /\(they asked: Can a hire car go on the ferry\?\)/, "the answer is among the facts it is given");
    assert.equal(prompts.length, askedBefore + 2, "the question, then one call: no rebuild and no second web check");
    const asked = prompts.at(-1).user;
    assert.match(asked, /A slower day by the harbour\./);
    assert.match(asked, /Change day 2 of their trip/);

    const after = changed.itinerary;
    assert.equal(after.days[1].day, 2, "the day keeps its number whatever came back");
    assert.equal(after.days[1].theme, "Harbour, slowly");
    assert.deepEqual(after.days.filter((d) => d.day !== 2), before.days.filter((d) => d.day !== 2), "the other days are untouched");
    assert.deepEqual({ ...after, days: 0, bookNow: 0 }, { ...before, days: 0, bookNow: 0 }, "and so is everything else");
    assert.equal(changed.itineraryBuiltAt, built.itineraryBuiltAt, "it is the same plan, not a new one");
    assert.deepEqual(after.bookNow.map((b) => b.item), [...before.bookNow.map((b) => b.item), "Harbour boat"], "a new booking joins once");
    assert.deepEqual(changed.dayChange, { day: 2, knockOn: "The car is no longer needed on this day." });
    assert.ok(changed.qa.some((q) => q.answer === "A slower day by the harbour."), "on the record for a later rebuild");

    const { trip: back } = await call(`/api/trips/${trip.id}/day/undo`, "POST");
    assert.deepEqual(back.itinerary, before, "put back exactly");
    assert.equal(back.dayChange, null);
    assert.ok(!back.qa.some((q) => q.answer === "A slower day by the harbour."), "and off the record");
    await assert.rejects(call(`/api/trips/${trip.id}/day/undo`, "POST"), /409/);

    // A rebuild replaces the plan, so what could be put back goes with it.
    await call(`/api/trips/${trip.id}/day`, "POST", { day: 2, note: "Slower again." });
    const { trip: rebuilt } = await call(`/api/trips/${trip.id}/itinerary`, "POST");
    assert.equal(rebuilt.dayChange, null);
    assert.match(prompts.at(-1).user, /Slower again\./, "and the rebuild was told about the change");
  } finally {
    await call(`/api/trips/${trip.id}`, "DELETE").catch(() => null);
  }
});

await test("the Dock is told what is due this week, and the store keeps Not now", async () => {
  const dock = await call("/api/reminders/dock");
  assert.equal(typeof dock.count, "number");
  assert.equal(dock.count, dock.trips.reduce((n, t) => n + t.count, 0));
  const { untouchedNotNow } = await call("/api/trips/untouched/not-now", "POST");
  assert.equal((await call("/api/state")).untouchedNotNow, untouchedNotNow);
  assert.deepEqual(await call("/api/later/collect", "POST"), { landed: [] }, "nothing out, nothing landed");
});

await test("the key is tried when the page asks, and said in the state", async () => {
  const { keyState } = await call("/api/settings/key/check", "POST");
  assert.equal(keyState, "ok");
  assert.equal((await call("/api/state")).keyState, "ok");
  assert.equal((await call("/api/settings/key/check", "POST", { again: true })).keyState, "ok", "and can be tried again");
});

await test("the page runs only its own scripts and can't be framed", async () => {
  const res = await fetch(APP + "/");
  const csp = res.headers.get("content-security-policy") || "";
  assert.match(csp, /script-src 'self'(;|$)/, "no inline or outside scripts");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  const html = await res.text();
  assert.doesNotMatch(html, /<script>(?!<\/script>)/, "the page has no inline script for the policy to block");

  const state = await fetch(APP + "/api/state");
  assert.equal(state.headers.get("x-content-type-options"), "nosniff", "the API carries the same basics");
});

api.close();
appModule.server.close();
// After the store's own last write on exit, which was registered first:
// opening a plan now notes when, and that write can still be pending here.
process.on("exit", () => fs.rmSync(dataDir, { recursive: true, force: true }));
console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
