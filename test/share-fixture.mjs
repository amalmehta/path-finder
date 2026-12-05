// A store for the shared-link tests, with something that must never leave it
// planted in every private corner. Each secret carries the word SECRET, so one
// check of a page's text says whether any of them got out.

export const SECRET = /SECRET/;

export const SHARED_ID = "path-finder-shared-0001";
export const OTHER_ID = "trip-other-0002";

const block = (title, detail) => ({ title, detail });

export function shareStore() {
  return {
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    settings: { apiKey: null },
    profile: {
      taste: { music: ["SECRET-taste-music"], film: ["SECRET-taste-film"], books: [], activities: [], places: [], notes: "SECRET-taste-notes" },
      derived: { travelerType: "SECRET-profile-type", summary: "SECRET-profile-summary", axes: [] },
      derivedAt: "2026-01-01T00:00:00.000Z",
    },
    cache: {
      learnings: [{ text: "SECRET-learning: hates early starts", source: "Faroe Islands", at: "2026-01-02T00:00:00.000Z" }],
      constraints: { budget: "SECRET-constraint-budget" },
      destinationsSeen: [],
    },
    home: { name: "SECRET-home-town", lat: 51.5, lng: -0.1, at: "2026-01-01T00:00:00.000Z" },
    life: { work: "SECRET-life-work" },
    trips: [
      {
        id: SHARED_ID,
        destination: "Faroe Islands",
        title: "Fog and ferries",
        slug: "faroes",
        status: "planned",
        round: 3,
        qa: [{ q: "Why go?", a: "SECRET-interview-answer" }],
        readSoFar: "SECRET-read-so-far",
        card: { whyYou: "SECRET-card-why-you" },
        description: "SECRET-description",
        departure: "2026-06-10",
        // Checked on the web: one claim with a page a stranger may follow, and
        // sources that must not reach the page - a plain http one, a script
        // address, and a claim left with nothing once those are gone.
        facts: {
          checkedOn: "2026-05-01",
          forWhen: "SECRET-for-when",
          items: [
            { claim: "The Smyril ferry to Suðuroy sails twice daily in summer.", sources: [
              { url: "https://www.ssl.fo/en/timetable", title: "Ferry timetable" },
              { url: "http://SECRET-plain-http.example/visa", title: "Plain" },
              { url: "javascript:alert('SECRET-script-url')", title: "Script" },
            ] },
            { claim: "SECRET-claim with no source left to check it by", sources: [{ url: "http://example.com/x", title: "x" }] },
            // Entry rules are written for the owner's passport, so they name it.
            { claim: "SECRET Indian passport holders need a visa for the Faroe Islands.", sources: [{ url: "https://www.government.fo/en/visas", title: "Visas" }] },
          ],
        },
        createdAt: "2026-01-03T00:00:00.000Z",
        bookings: { "ferry": { done: true, note: "SECRET-booking-note" } },
        itinerary: {
          title: "Fog and ferries",
          destination: "Faroe Islands",
          headline: "Five days of weather",
          premise: "SECRET-premise from the interview",
          tripLength: 2,
          season: "June",
          assumptions: ["SECRET-assumption"],
          basecamps: [
            { name: "Tórshavn", lat: 62.01, lng: -6.77, nights: 1, whyHere: "SECRET-why-here", lodgingStyle: "SECRET-lodging" },
            { name: "Gjógv", lat: 62.32, lng: -6.94, nights: 1, whyHere: "SECRET-why-here-2", lodgingStyle: "SECRET-lodging-2" },
          ],
          days: [
            { day: 1, theme: "Harbour and hills", morning: block("Walk the old town", "Tinganes at low light."), afternoon: block("Ferry to Nólsoy", "Forty minutes across."), evening: block("Harbour", "Watch the boats."), meal: block("Ræst", "Fermented lamb."), backup: "The museum if it pours.", budgetNote: "SECRET-budget-note" },
            { day: 2, theme: "North to Gjógv", morning: block("Drive north", "Over the pass."), afternoon: block("The gorge", "A natural harbour."), evening: block("Guesthouse", "Early night."), meal: block("Soup", "Whatever is on."), backup: "Stay in Eiði.", budgetNote: "SECRET-budget-note-2" },
          ],
          bookNow: [{ item: "SECRET-book-now", whenToBook: "two months ahead", note: "SECRET-book-note", kind: "booking" }],
          budget: { band: "moderate", perDay: "SECRET-per-day", total: "SECRET-total", breakdown: ["SECRET-breakdown"] },
          packing: ["SECRET-packing"],
          pacingNote: "SECRET-pacing",
          oneStretch: "SECRET-one-stretch",
          tasteCallbacks: ["SECRET-taste-callback"],
          learnings: ["SECRET-itinerary-learning"],
          constraints: { pace: "SECRET-itinerary-constraint" },
        },
      },
      {
        id: OTHER_ID,
        destination: "SECRET-other-trip Lofoten",
        status: "planned",
        round: 3,
        qa: [],
        createdAt: "2026-01-04T00:00:00.000Z",
        itinerary: { title: "SECRET-other-trip-title", destination: "Lofoten", tripLength: 1, basecamps: [], days: [] },
      },
    ],
    pastTrips: [{ id: "past-1", destination: "SECRET-past-trip", rating: 5 }],
    notes: {
      [`trip:${SHARED_ID}`]: "Meet at the ferry terminal",
      [`stay:${SHARED_ID}:0`]: "SECRET-private-stay-note",
      [`stay:${SHARED_ID}:1`]: "Ask for the room over the harbour",
      [`trip:${OTHER_ID}`]: "SECRET-other-trip-note",
      "pin:abc": "SECRET-pin-note",
    },
    privateNotes: { [`stay:${SHARED_ID}:0`]: true },
  };
}
