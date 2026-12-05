// Routes for a single trip, from the first sentence to the day it leaves:
// the interview, the itinerary and its days, the facts, the schedule, the
// departure and bookings, exports, sharing, and putting one aside.
import { randomUUID } from "node:crypto";
import { load, save, flush } from "../store.js";
import { structured, hasKey, research } from "../claude.js";
import { ITINERARY_SCHEMA, CRITIQUE_SCHEMA, DAY_CHANGE_SCHEMA, SCHEDULE_SCHEMA, CONFIRMATION_SCHEMA, ACROSS_SCHEMA } from "../schemas.js";
import * as P from "../prompts.js";
import { fetchPhoto, photoEmbed } from "../photos.js";
import { conditionsFor, datesOf, summariseClimate } from "../weather.js";
import { tripToIcs, tripsToIcs } from "../ics.js";
import { placeDays } from "../schedule.js";
import { daylight, daylightOver, goldenHours, offsetOn } from "../daylight.js";
import { routeSvg, THEMES } from "../mapsvg.js";
import { itineraryDocument, itineraryMarkdown, itinerarySpoken, exportSlug } from "../export.js";
import { applyCritique, forgetDay, foldBrief } from "../critique.js";
import { addDays, todayDate } from "../days.js";
import { placeMatch } from "../similar.js";
import { bookingKey } from "../bookings.js";
import { baseNights, flightSearch, staySearch } from "../booking.js";
import { explainCourse } from "../course.js";
import { newShareToken } from "../share.js";
import { currentZone } from "../context.js";
import { offlineItinerary, offlineDestinationFor } from "../offline.js";

import { Raw, HttpError, clean, cleanList, validCoords, stripBadCoords, sortedPastTrips, undoSlot } from "../kernel.js";
import { tidyIfDue } from "../tidy.js";
import { searchPlans } from "../search.js";
import { bookingsFor, checkFacts, departureToOffer, factsWhen, reusableFacts, liveTrips, liveOrder, tripTitle, publicTrip, shareOut, askRound } from "../trips.js";
import { buildMap, mapForReading } from "../map.js";
import { directionsUrl, nearPins, overlaps, planKml } from "../nearby.js";

/**
 * Their pins near a plan's bases, the other plans on the same ground, and the
 * route as Google Maps directions. Worked out when a plan is opened, from the
 * map as it is now.
 */
function surroundings(trip, { withCoords = false } = {}) {
  const s = load();
  const mine = mapForReading().pins.filter((p) => String(p.id).startsWith("pin:"));
  const near = nearPins(trip, mine);
  const byId = new Map(mine.map((p) => [p.id, p]));
  const pins = withCoords ? near.map((p) => ({ ...p, lat: byId.get(p.id)?.lat, lng: byId.get(p.id)?.lng })) : near;
  const others = new Map(s.trips.map((t) => [t.id, t]));
  return {
    light: lightFor(trip, s),
    searches: searchesFor(trip, s),
    timeDifference: timeFromHome(trip),
    nearPins: pins,
    overlaps: overlaps(trip, liveTrips(s)).map((o) => ({ ...o, title: tripTitle(others.get(o.id)) })),
    mapsUrl: directionsUrl(trip),
  };
}

/**
 * The checked facts, and the answers to questions they asked of the plan.
 * Asking "can a hire car go on the ferry?" and then rebuilding used to write
 * the plan as if nobody had asked; the answer goes in now, with what was
 * asked, among what the web said.
 */
function withAnswers(items, trip) {
  const asked = (trip.asked || []).flatMap((q) => (q.answer || []).map((f) => ({ ...f, claim: `${f.claim} (they asked: ${q.question})` })));
  return items || asked.length ? [...(items || []), ...asked] : items;
}

/**
 * Each day's light where it is spent - sunrise, sunset and the golden hours
 * either end - on the trip's date or the one it is offered, keyed by day.
 * These are photography trips, and the light was worked out only for a
 * schedule laid on dates, which one plan of eleven had.
 */
function lightFor(trip, s) {
  const it = trip.itinerary;
  const leave = trip.departure || departureToOffer(trip, s)?.date || null;
  if (!it || !leave) return null;
  const stays = (it.basecamps || []).filter((b) => validCoords(b.lat, b.lng));
  if (!stays.length) return null;
  const zone = trip.schedule?.timezone || trip.climate?.timezone || null;
  const out = {};
  let at = 0;
  const baseOn = [];
  for (const b of stays) for (let i = 0; i < Math.max(1, Number(b.nights) || 1); i++) baseOn[at++] = b;
  for (const d of it.days || []) {
    const b = baseOn[d.day - 1] || stays.at(-1);
    const date = addDays(leave, d.day - 1);
    const g = goldenHours({ lat: b.lat, lng: b.lng, date, offsetMinutes: offsetOn({ timezone: zone, lng: b.lng, date }) });
    if (g) out[d.day] = { date, ...g, about: !zone };
  }
  return { from: trip.departure ? "date" : "offered", days: out };
}

/**
 * Where to look for rooms and flights, on the plan's own nights: each base
 * from its first night to its last, and flights out and back, from the
 * trip's date or the date it is offered. Without either, rooms by place only.
 */
function searchesFor(trip, s) {
  const it = trip.itinerary;
  if (!it) return null;
  const offered = !trip.departure ? departureToOffer(trip, s)?.date || null : null;
  const leave = trip.departure || offered;
  const nights = baseNights(it.basecamps, leave, addDays);
  const stays = nights.length
    ? nights.map((n) => ({ base: n.name, checkin: n.checkin, checkout: n.checkout, url: staySearch({ place: n.name, checkin: n.checkin, checkout: n.checkout }) }))
    : (it.basecamps || []).map((b) => ({ base: b.name, checkin: null, checkout: null, url: staySearch({ place: b.name }) }));
  const back = nights.at(-1)?.checkout || (leave ? addDays(leave, Number(it.tripLength) || 7) : null);
  const firstBase = it.basecamps?.[0]?.name || it.destination || trip.destination;
  return {
    from: leave ? (trip.departure ? "date" : "offered") : null,
    flights: s.home?.name ? flightSearch({ from: s.home.name, to: firstBase, out: leave, back }) : null,
    stays,
  };
}

/**
 * How far the first base's clocks are from this machine's, on the day it
 * would be left: the zone from the schedule or the weather lookup where there
 * is one, the longitude where not (and then said to be about). Null with
 * nothing placed.
 */
function timeFromHome(trip) {
  const base = (trip.itinerary?.basecamps || []).find((b) => validCoords(b.lat, b.lng));
  if (!base) return null;
  const date = trip.departure || departureToOffer(trip)?.date || new Date().toISOString().slice(0, 10);
  const zone = trip.schedule?.timezone || trip.climate?.timezone || null;
  const there = offsetOn({ timezone: zone, lng: base.lng, date });
  const here = offsetOn({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, lng: NaN, date });
  return { hours: (there - here) / 60, about: !zone };
}

function tripOrDie(id) {
  const trip = load().trips.find((t) => t.id === id);
  if (!trip) throw new HttpError(404, "No such trip", "NO_TRIP");
  return trip;
}

const routes = {

  "POST /api/trips": async (body) => {
    const s = load();
    if (!s.profile.derived) throw new HttpError(400, "Build your taste profile first.", "NO_PROFILE");
    const slug = clean(body.slug, 120);
    const card = s.feed.cards.find((c) => c.slug === slug) || null;
    const destination = clean(body.destination, 160) || card?.name;
    if (!destination) throw new HttpError(400, "Need a destination");

    // Already planning this one? Then that is the trip, not a second interview
    // paid for and a duplicate in the list. Asked for again on purpose, it is.
    if (body.again !== true) {
      const existing = liveTrips(s).find((t) => (slug && t.slug === slug) || placeMatch(t.destination, destination));
      if (existing) {
        return {
          trip: publicTrip(existing), existing: true,
          ready: existing.status !== "interviewing",
          questions: existing.status === "interviewing" ? existing.pendingQuestions || [] : [],
          readSoFar: existing.readSoFar || "",
        };
      }
    }

    const trip = {
      id: randomUUID(),
      destination,
      slug: slug || null,
      card,
      status: "interviewing",
      round: 1,
      qa: [],
      readSoFar: "",
      itinerary: null,
      createdAt: new Date().toISOString(),
    };
    s.trips.push(trip);
    save();

    const next = await askRound(trip);
    return { trip: publicTrip(trip), ...next };
  },

  // Plan from free text instead of a feed card. The description is stored as
  // the first answer, so the interview and itinerary prompts treat it as the
  // traveller's own words - which outrank the profile. With no destination
  // named, the itinerary call chooses one.
  "POST /api/trips/describe": async (body) => {
    const s = load();
    const description = clean(body.description, 4000);
    if (description.length < 10) throw new HttpError(400, "Describe the trip in at least a sentence.", "NO_DESCRIPTION");
    const askFirst = Boolean(body.askFirst);

    const trip = {
      id: randomUUID(),
      destination: "",
      slug: null,
      card: null,
      source: "description",
      description,
      // Saved as ready before anything is generated, so a failed build can be retried from the trip.
      status: askFirst ? "interviewing" : "ready",
      round: 1,
      qa: [{ id: "description", prompt: "What do you want to do?", answer: description }],
      readSoFar: "",
      itinerary: null,
      createdAt: new Date().toISOString(),
    };
    s.trips.push(trip);
    save();

    if (!askFirst) return { trip: publicTrip(trip), ready: true, questions: [] };
    const next = await askRound(trip);
    return { trip: publicTrip(trip), ...next };
  },

  // Every dated trip, and what is still to book on the day it has to be
  // booked by, as one calendar file. (From amal/next-fifteen, never merged.)
  "GET /api/calendar.ics": () => {
    const s = load();
    const entries = liveTrips(s).filter((t) => t.departure || t.schedule?.days?.length)
      .map((t) => ({ trip: t, note: "", bookings: bookingsFor(t) }));
    const text = tripsToIcs(entries, { timeZone: currentZone() });
    if (!text) throw new HttpError(400, "No trip has a date yet, so there is nothing to put in a calendar.", "NO_DATES");
    return new Raw(text, { contentType: "text/calendar; charset=utf-8", filename: "path-finder-trips.ics" });
  },

  /**
   * A plan they already have, brought in as it is: pasted, put into the
   * app's form with their places, days and words kept, so the packing, the
   * notes, the maps file, Side by side and the rest work on it. Describe only
   * ever wrote a new plan from nothing.
   */
  "POST /api/trips/import": async (body) => {
    const text = clean(body?.text, 20000);
    if (text.length < 80) throw new HttpError(400, "Paste the whole plan: a few lines at least.", "NO_TEXT");
    if (!hasKey()) throw new HttpError(400, "Bringing a plan in needs an API key.", "NO_KEY");
    const itinerary = await structured({
      what: "import",
      effort: "medium",
      system: P.IMPORT_SYSTEM,
      user: P.importPrompt({ text, today: new Date().toISOString().slice(0, 10) }),
      schema: ITINERARY_SCHEMA,
      maxTokens: 48000,
      stream: true,
    });
    for (const b of itinerary.basecamps || []) stripBadCoords(b);
    if (!Number.isInteger(itinerary.tripLength) || itinerary.tripLength < 1) itinerary.tripLength = (itinerary.days || []).length || 1;
    itinerary.learnings = []; // nothing was learned about them; it is their plan, not a reading of them
    const s = load();
    const now = new Date().toISOString();
    const trip = {
      id: randomUUID(),
      destination: clean(itinerary.destination, 160) || "Their own plan",
      slug: null,
      card: null,
      source: "imported",
      description: text.slice(0, 600),
      status: "planned",
      round: 3,
      qa: [{ id: "imported", prompt: "Their own plan, brought in as they wrote it", answer: text.slice(0, 4000) }],
      readSoFar: "",
      itinerary,
      createdAt: now,
      plannedAt: now,
      itineraryBuiltAt: now,
    };
    s.trips.push(trip);
    save();
    return { trip: publicTrip(trip) };
  },

  /**
   * Two plans on the same ground made into one new plan, ready to build.
   *
   * The two Lofoten plans both stay in Bodø and were each written from
   * nothing. This starts a third from both interviews, with one line on the
   * record saying what to do with them: one trip, not two back to back. The
   * two stay as they were; the person sets either aside once the new one
   * reads right.
   */
  "POST /api/trips/combine": (body) => {
    const s = load();
    const ids = (Array.isArray(body?.ids) ? body.ids : []).map((x) => clean(x, 100)).filter(Boolean);
    const [a, b] = ids.map((id) => s.trips.find((t) => t.id === id));
    if (ids.length !== 2 || !a || !b || a.id === b.id) throw new HttpError(400, "Pick two plans to combine.", "NEED_TWO");
    const said = (t) => {
      const it = t.itinerary;
      return `"${tripTitle(t)}"${it ? ` (${it.tripLength} days; bases: ${(it.basecamps || []).map((x) => x.name).join(", ") || "none"})` : ""}`;
    };
    const tag = (t, prefix) => (t.qa || []).map((q) => ({ ...q, id: `${prefix}-${q.id}`, prompt: `For ${tripTitle(t)}: ${q.prompt}` }));
    const ask = `Make one trip out of two plans I had for the same ground, ${said(a)} and ${said(b)}. Keep what each was for, don't run them back to back, and don't make it longer than the longer of the two unless it has to be.`;
    const trip = {
      id: randomUUID(),
      destination: clean(`${a.destination} and ${b.destination}`, 160),
      slug: null,
      card: null,
      source: "description",
      description: ask,
      status: "ready",
      round: 3,
      qa: [{ id: "description", prompt: "What do you want to do?", answer: ask }, ...tag(a, "a"), ...tag(b, "b")],
      readSoFar: "",
      itinerary: null,
      combinedFrom: [a.id, b.id],
      createdAt: new Date().toISOString(),
    };
    s.trips.push(trip);
    save();
    return { trip: publicTrip(trip), ready: true, questions: [] };
  },

  "POST /api/trips/:id/answers": async (body, { id }) => {
    const s = load();
    const trip = tripOrDie(id);
    if (trip.status !== "interviewing") throw new HttpError(400, "This interview is already done", "DONE");

    const answers = (Array.isArray(body.answers) ? body.answers : [])
      .map((a) => ({ id: clean(a.id, 80), prompt: clean(a.prompt, 400), answer: clean(a.answer, 2000) }))
      .filter((a) => a.answer);
    if (!answers.length) throw new HttpError(400, "Answer at least one question", "NO_ANSWERS");

    // Taken back if the next round cannot be asked. Kept, a failed call left
    // the answers recorded and the round moved on, so trying again sent the
    // same answers a second time and skipped the second round of questions.
    const had = trip.qa.length;
    trip.qa.push(...answers);
    trip.round += 1;
    save();

    try {
      const next = await askRound(trip);
      return { trip: publicTrip(trip), ...next };
    } catch (err) {
      trip.qa.splice(had);
      trip.round -= 1;
      save();
      throw err;
    }
  },

  // Marked while it is being written, and the mark written to disk at once, so
  // a plan cut off by the app quitting is known about when it next opens
  // rather than leaving a trip that looks as if nothing was ever asked of it.
  "POST /api/trips/:id/itinerary": async (body, params) => {
    const trip = tripOrDie(params.id);
    trip.building = { since: new Date().toISOString() };
    save();
    flush();
    try {
      const out = await buildItinerary(body, params);
      delete trip.buildCutOff;
      return out;
    } finally {
      delete trip.building;
      save();
    }
  },

  // One day rewritten, the rest of the plan untouched. Rebuilding for a change
  // to a Tuesday cost minutes and a fresh web check, and could rewrite the days
  // they liked. The facts already checked go in as they are.
  "POST /api/trips/:id/day": async (body, { id }) => {
    const s = load();
    const trip = tripOrDie(id);
    if (!hasKey()) throw new HttpError(400, "Changing a day needs an API key. Add one in Settings.", "NO_KEY");
    if (!trip.itinerary || trip.itinerary.offline) throw new HttpError(400, "There is no written plan to change yet.", "NO_PLAN");
    const note = clean(body?.note, 600);
    if (!note) throw new HttpError(400, "Say what to change first.", "NO_NOTE");
    const n = Number(body?.day);
    const old = trip.itinerary.days?.find((d) => d.day === n);
    if (!old) throw new HttpError(400, "That day isn't in this plan.", "NO_SUCH_DAY");
    const builtAt = trip.itineraryBuiltAt;

    const out = await structured({
      what: "day",
      system: P.DAY_CHANGE_SYSTEM,
      user: P.dayChangePrompt({
        plan: trip.itinerary,
        day: old,
        note,
        taste: s.profile.taste,
        derived: s.profile.derived,
        qa: trip.qa,
        facts: withAnswers(trip.facts?.items, trip),
      }),
      schema: DAY_CHANGE_SCHEMA,
    });

    // The call takes a while. A rebuild or a delete may have landed in that
    // time, and this day was written against the plan as it was.
    const now = tripOrDie(id);
    const plan = now.itinerary;
    const at = plan?.days?.findIndex((d) => d.day === n) ?? -1;
    if (at < 0 || now.itineraryBuiltAt !== builtAt) {
      throw new HttpError(409, "The plan changed while this day was being rewritten, so it was left alone.", "PLAN_CHANGED");
    }

    // A schedule's row for this day stays on its date, but what it said about
    // the weather and the hour was about the old day. Its other days still hold,
    // so the schedule as a whole doesn't go stale over one row.
    const row = now.schedule?.days?.find((r) => r.planDay === n);
    const correction = {
      id: `correction-${now.qa.filter((x) => x.id.startsWith("correction-")).length + 1}`,
      prompt: `A change they asked for to day ${n} ("${old.theme}") after reading the plan you wrote`,
      answer: note,
    };
    now.dayChange = {
      day: n,
      knockOn: clean(out.knockOn, 400),
      was: plan.days[at],
      bookNow: plan.bookNow,
      row: row ? { why: row.why, start: row.start, useBackup: row.useBackup, slots: row.slots } : null,
      correctionId: correction.id,
    };
    if (row) Object.assign(row, { why: "", start: "", useBackup: false, slots: [] });
    plan.days[at] = { ...out.day, day: n };
    if (plan.review) plan.review = forgetDay(plan.review, n);
    const listed = new Set((plan.bookNow || []).map((b) => bookingKey(b.item)));
    const added = (out.newBookings || []).filter((b) => !listed.has(bookingKey(b.item)));
    if (added.length) plan.bookNow = [...(plan.bookNow || []), ...added];
    // On the record, so rebuilding the whole plan later keeps it.
    now.qa.push(correction);
    save();
    return { trip: publicTrip(now) };
  },

  // The last day changed, as it was. Only ever the last one: it is there for
  // "no, not like that", not as a history of the plan.
  "POST /api/trips/:id/day/undo": (_body, { id }) => {
    const trip = tripOrDie(id);
    const change = trip.dayChange;
    const at = change ? trip.itinerary?.days?.findIndex((d) => d.day === change.day) ?? -1 : -1;
    if (at < 0) throw new HttpError(409, "There's no change to put back.", "NOTHING_TO_UNDO");
    trip.itinerary.days[at] = change.was;
    trip.itinerary.bookNow = change.bookNow;
    const row = trip.schedule?.days?.find((r) => r.planDay === change.day);
    // Worked out afresh since the change, its row is about the new day, so the
    // old day gets a blank one rather than notes on something else.
    if (row) Object.assign(row, change.row || { why: "", start: "", useBackup: false, slots: [] });
    trip.qa = trip.qa.filter((x) => x.id !== change.correctionId);
    delete trip.dayChange;
    save();
    return { trip: publicTrip(trip) };
  },

  // The web check again, on its own, for a plan written without one or whose
  // facts have aged or were looked up for another month. Rebuilding the whole
  // plan to get them would cost minutes and rewrite what they liked. A search
  // that fails leaves what was there, as it does when a plan is built.
  "POST /api/trips/:id/facts": async (body, { id }) => {
    const s = load();
    const trip = tripOrDie(id);
    if (!hasKey()) throw new HttpError(400, "Checking on the web needs an API key. Add one in Settings.", "NO_KEY");
    if (!trip.destination) throw new HttpError(400, "There is no destination to check yet.", "NO_DESTINATION");
    const facts = await checkFacts(trip, s);
    if (facts) {
      trip.facts = facts;
      delete trip.factsNews; // checked by hand, and read on the spot
      save();
    }
    return { trip: publicTrip(trip) };
  },

  // Lead photos for the destination and each place they sleep, from Wikipedia.
  "POST /api/trips/:id/photos": async (body, { id }) => {
    const trip = tripOrDie(id);
    if (!trip.itinerary) throw new HttpError(400, "Build the itinerary first", "NO_ITINERARY");

    // The trips list only wants a cover, and wants it quickly - one request
    // rather than the five a full set costs.
    const coverOnly = body?.only === "cover";
    // Stepping past a cover that is technically of the right place and wrong
    // about it anyway. Kept on the trip so it survives a refresh of the rest.
    if (body?.nextCover) trip.coverSkip = (trip.coverSkip || 0) + 1;
    /** @type {{ role: string, subject: string, query: string, skip?: number }[]} */
    const wanted = [{ role: "hero", subject: trip.destination, query: trip.destination, skip: trip.coverSkip || 0 }];
    for (const camp of coverOnly ? [] : (trip.itinerary.basecamps || []).slice(0, 4)) {
      // A base named after the trip itself is already the cover photo.
      if (camp.name.toLowerCase() === trip.destination.toLowerCase()) continue;
      // The trip's name disambiguates a neighbourhood or village that shares its name with somewhere else.
      wanted.push({ role: "stay", subject: camp.name, query: `${camp.name} ${trip.destination}` });
    }

    // A place with no article photo was asked again on every launch, four
    // seconds of Wikipedia each time, for the same answer. The miss is kept for
    // a week against the place asked about, so a rebuilt trip somewhere else,
    // or "another picture", still asks.
    const WEEK = 7 * 86400000;
    const missKey = `${trip.destination}|${trip.coverSkip || 0}`;
    if (coverOnly && !body?.nextCover && trip.coverMiss?.key === missKey && Date.now() - Date.parse(trip.coverMiss.at) < WEEK) {
      throw new HttpError(404, "No photos found for this trip.", "NO_PHOTOS");
    }

    const photos = [];
    let failed = false;
    for (const want of wanted) {
      try {
        const photo = await fetchPhoto(want.query, { skip: want.skip || 0 });
        // Two places often share an article photo; show each picture only once.
        const seen = (p) => p.id === photo.id || (p.sourceUrl && p.sourceUrl === photo.sourceUrl);
        if (photo && !photos.some(seen)) photos.push({ ...photo, role: want.role, subject: want.subject });
      } catch (err) {
        failed = true;
        console.warn(`[photos] ${want.query}: ${err.message}`);
      }
    }
    // 404 rather than 502: for a cover run the difference between "this place
    // has no article photo" and "the connection is in trouble" decides whether
    // to carry on down the list or back off.
    if (!photos.length) {
      // Only a real "nothing there" is remembered; a dropped connection isn't an answer.
      if (coverOnly && !failed) { trip.coverMiss = { key: missKey, at: new Date().toISOString() }; save(); }
      throw new HttpError(404, "No photos found for this trip.", "NO_PHOTOS");
    }

    delete trip.coverMiss;
    trip.photos = photos;
    save();
    return { trip: publicTrip(trip) };
  },

  // The route drawn as a picture: where the trip actually goes, in order. Served
  // as an image rather than inlined, so nothing from a model's basecamp labels
  // is ever parsed as markup by the page.
  "GET /api/trips/:id/route.svg": (_body, { id }, query) => {
    const trip = tripOrDie(id);
    const stops = (trip.itinerary?.basecamps || [])
      .filter((b) => validCoords(b.lat, b.lng))
      .map((b) => ({ lat: b.lat, lng: b.lng, label: b.name }));
    if (!stops.length) throw new HttpError(404, "Nothing placed to draw", "NO_ROUTE");
    const theme = THEMES[query?.theme === "dark" ? "dark" : "light"];
    return new Raw(routeSvg(stops, { width: 1100, height: 640, theme }), {
      contentType: "image/svg+xml; charset=utf-8",
      cacheControl: "private, max-age=600",
    });
  },

  // The download carries its pictures inside it; the preview is for printing to PDF.
  /**
   * Every live plan in one page, for reading through or printing at once:
   * a list of them first, then each plan as its own saved page draws it, a
   * page break between. Without photos, which would make it tens of
   * megabytes; each plan's own page has them.
   */
  "GET /api/trips/all.html": () => {
    const s = load();
    const plans = liveTrips(s).filter((t) => t.itinerary && t.status === "planned");
    if (!plans.length) throw new HttpError(400, "No plans written yet.", "NO_PLANS");
    const docs = plans.map((t) => {
      const stops = (t.itinerary.basecamps || []).filter((b) => validCoords(b.lat, b.lng)).map((b) => ({ lat: b.lat, lng: b.lng, label: b.name }));
      return itineraryDocument(t, { photos: [], map: stops.length ? routeSvg(stops) : "" });
    });
    const body = (doc) => doc.slice(doc.indexOf("<body>") + 6, doc.lastIndexOf("</body>"));
    const head = docs[0].slice(0, docs[0].indexOf("<body>"));
    const esc = (v) => String(v).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
    const contents = `<h1>Every plan</h1><ol class="plain">${plans.map((t, i) => `<li><a href="#plan-${i + 1}">${esc(tripTitle(t))}</a> — ${esc(t.itinerary.destination || t.destination)}, ${esc(t.itinerary.tripLength)} days</li>`).join("")}</ol>`;
    const page = `${head.replace(/<title>[^<]*<\/title>/, "<title>Every plan</title>")}<body>${contents}${docs.map((d, i) => `<section id="plan-${i + 1}" style="break-before:page">${body(d)}</section>`).join("")}</body></html>`;
    return new Raw(page, { contentType: "text/html; charset=utf-8", filename: "every-plan.html" });
  },

  // ?notes=1 puts their own notes in: for a copy of their own, never a shared link.
  "GET /api/trips/:id/export.html": (_body, { id }, query) => itineraryFile(id, { standalone: true, notes: query?.notes === "1" }),
  "GET /api/trips/:id/preview.html": (_body, { id }, query) => itineraryFile(id, { standalone: false, notes: query?.notes === "1" }),

  // The plan as it would be read aloud, for the Mac app's "Listen".
  "GET /api/trips/:id/spoken.txt": (_body, { id }) => {
    const trip = tripOrDie(id);
    if (!trip.itinerary) throw new HttpError(400, "Build the itinerary first", "NO_ITINERARY");
    return new Raw(itinerarySpoken(trip), { contentType: "text/plain; charset=utf-8" });
  },

  "GET /api/trips/:id/export.md": (_body, { id }, query) => {
    const trip = tripOrDie(id);
    if (!trip.itinerary) throw new HttpError(400, "Build the itinerary first", "NO_ITINERARY");
    return new Raw(itineraryMarkdown(trip, { notes: query?.notes === "1" }), {
      contentType: "text/markdown; charset=utf-8",
      filename: `${exportSlug(trip)}.md`,
    });
  },

  // The course is searched, not stored: it depends on where you say you are
  // leaving from and how many stops you want, and both of those are a control
  // the user is dragging. Cheap enough to redo on every change.
  "GET /api/trips/course": (_body, _params, query) => {
    const s = load();
    const rows = (liveOrder(s)?.ranked || []).filter(
      (r) => validCoords(r.lat, r.lng) && r.months?.length
    );
    if (rows.length < 2)
      throw new HttpError(400, "Put your trips in order first and the course follows from it.", "NO_ORDER");

    const pins = buildMap().pins;
    // No explicit start means home, when there is one. The picker's first
    // option says "Home", and it has to mean it.
    const pin = query.from
      ? pins.find((p) => p.id === query.from && validCoords(p.lat, p.lng))
      : pins.find((p) => p.kind === "home") || null;
    const asked = Number(query.stops);
    const length = Number.isFinite(asked) ? Math.max(2, Math.min(asked, rows.length)) : rows.length;

    const course = explainCourse(rows, {
      start: pin ? { id: pin.id, name: pin.name, lat: pin.lat, lng: pin.lng } : null,
      length,
      today: todayDate(),
    });

    return {
      course: {
        ...course,
        maxStops: rows.length,
        start: pin ? { id: pin.id, name: pin.name, lat: pin.lat, lng: pin.lng } : null,
      },
      // Anywhere you could leave from: every placed pin that is not a basecamp
      // inside a plan, since those are stops rather than starts.
      starts: pins
        .filter((p) => p.kind !== "stay" && validCoords(p.lat, p.lng))
        .map((p) => ({ id: p.id, name: p.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },

  // Inside the plans: the page holds only a summary of each, so it asks here.
  "GET /api/search": (_body, _params, query) => {
    const s = load();
    const found = searchPlans(s.trips, clean(query?.q, 80));
    return { found: found.map((f) => ({ ...f, title: tripTitle(s.trips.find((t) => t.id === f.tripId)) })) };
  },

  // Opened on its own, a plan also says what it sits near: their pins in
  // reach of a base, and the other plans on the same ground.
  "GET /api/trips/:id": (_body, { id }) => {
    const trip = tripOrDie(id);
    // When it was last opened, at most once a day: what tells a plan still
    // being thought about from one nobody has looked at since September.
    // Worked out before the opening is noted: noting it is a save, and a
    // save sets the kept map aside for nothing a map shows.
    const out = { trip: { ...publicTrip(trip), ...surroundings(trip) } };
    const today = new Date().toISOString().slice(0, 10);
    if (trip.openedAt?.slice(0, 10) !== today) { trip.openedAt = new Date().toISOString(); save(); }
    return out;
  },

  /**
   * What the weather usually is at the first base over the plan's days - its
   * date, or the date it is offered - for laying plans side by side. Kept on
   * the trip for those dates, so the table asks the weather service once.
   */
  "GET /api/trips/:id/climate": async (_body, { id }) => {
    const trip = tripOrDie(id);
    const base = (trip.itinerary?.basecamps || []).find((b) => validCoords(b.lat, b.lng));
    const start = trip.departure || departureToOffer(trip)?.date || null;
    if (!base || !start) return { climate: null };
    const days = Number(trip.itinerary.tripLength) || 7;
    const key = `${start}:${days}:${base.lat},${base.lng}`;
    if (trip.climate?.key === key) return { climate: trip.climate };
    const got = await conditionsFor({ lat: base.lat, lng: base.lng, dates: datesOf(start, days) });
    // Nothing back means the weather service failed or was busy, not that
    // there is no weather: said, so the page can ask again in a while.
    if (!got) return { climate: null, busy: true };
    const climate = summariseClimate(got, { key, at: base.name, from: start, timezone: got?.timezone || null });
    if (climate) { tripOrDie(id).climate = climate; save(); }
    return { climate };
  },

  "GET /api/trips/:id/plan.kml": (_body, { id }) => {
    const trip = tripOrDie(id);
    if (!trip.itinerary) throw new HttpError(400, "Build the itinerary first", "NO_ITINERARY");
    const { pins } = surroundings(trip, { withCoords: true });
    return new Raw(planKml(trip, pins), {
      contentType: "application/vnd.google-earth.kml+xml; charset=utf-8",
      filename: `${exportSlug(trip)}.kml`,
    });
  },

  // A real departure date turns the planner's "six to nine months ahead" into a
  // date you can miss. Empty clears it and the deadlines go back to being prose.
  /**
   * The planned trip, laid onto real dates.
   *
   * The itinerary already exists and this does not touch it. What it adds is
   * the half a plan on paper never has: which date each day falls on, what
   * time to start given when it actually gets light there, and where the
   * weather makes the day's backup the better plan.
   *
   * Weather is a forecast when the trip is close enough to have one and ten
   * years of what the place is usually like when it is not, and which of the
   * two it is travels all the way to the screen - because planning around a
   * forecast and planning around a climate are different activities and only
   * one of them is about a particular Thursday.
   */
  "POST /api/trips/:id/schedule": async (body, { id }) => {
    const trip = tripOrDie(id);
    const plan = trip.itinerary;
    if (!plan?.days?.length)
      throw new HttpError(400, "Build the itinerary first — there's nothing to schedule yet.", "NO_ITINERARY");

    // A date to start from: the one already set on the trip, or one given here.
    const departure = clean(body.departure, 10) || trip.departure;
    if (!departure) throw new HttpError(400, "Set a departure date first.", "NO_DEPARTURE");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(departure)) throw new HttpError(400, "Dates are YYYY-MM-DD.", "BAD_DATE");
    // Shaped right is not enough: "2027-02-31" would roll over to 3 March.
    if (addDays(departure, 0) !== departure) throw new HttpError(400, "That date doesn't exist.", "BAD_DATE");

    // Checked before the weather is fetched, so a request that can't finish doesn't go out for it.
    if (!hasKey())
      throw new HttpError(400, "Scheduling the days against the weather needs an API key.", "NO_KEY");

    const where = (plan.basecamps || []).find((b) => validCoords(b.lat, b.lng));
    const dates = datesOf(departure, plan.days.length);

    // Real weather if it can be had; the schedule still works without it.
    const conditions = where
      ? await conditionsFor({ lat: where.lat, lng: where.lng, dates })
      : null;

    // The light has to be computed rather than fetched: forecasts reach a
    // fortnight and trips are planned months out. Shifted into the place's own
    // clock, so "start at 06:40" is the time somebody there would read.
    const light = where
      ? daylightOver(dates, { lat: where.lat, lng: where.lng }).map((d) =>
          daylight({
            lat: where.lat,
            lng: where.lng,
            date: d.date,
            offsetMinutes: offsetOn({ timezone: conditions?.timezone, lng: where.lng, date: d.date }),
          })
        )
      : [];

    const made = await structured({
      what: "schedule",
      system: P.SCHEDULE_SYSTEM,
      user: P.schedulePrompt({
        destination: trip.destination,
        season: plan.season,
        departure,
        days: plan.days.map((d) => ({
          day: d.day,
          theme: d.theme,
          morning: d.morning?.title,
          afternoon: d.afternoon?.title,
          evening: d.evening?.title,
          meal: d.meal?.title,
          backup: d.backup,
        })),
        dates,
        conditions,
        light,
      }),
      schema: SCHEDULE_SCHEMA,
      maxTokens: 8000,
      effort: "high", // the whole job is the judgement
    });

    // The dates and the light are ours; the model only chooses the order.
    const byDate = placeDays({ dates, planDays: plan.days, rows: made.days });

    if (trip.dayChange) trip.dayChange.row = null; // the rows it kept were for the schedule this replaces
    trip.schedule = {
      headline: clean(made.headline, 120),
      reading: clean(made.reading, 600),
      departure,
      moved: cleanList(made.moved, 12),
      watch: clean(made.watch, 400),
      // Said plainly all the way to the screen: this is the difference between
      // "Thursday is the clear one" and "the mornings here are usually drier".
      basis: conditions?.kind || "none",
      years: conditions?.years || null,
      timezone: conditions?.timezone || null,
      stale: false,
      days: dates.map((date) => ({
        date,
        ...byDate.get(date),
        weather: conditions?.days?.find((w) => w.date === date) || null,
        light: light.find((l) => l.date === date) || null,
      })),
      at: new Date().toISOString(),
    };
    save();
    return { schedule: trip.schedule };
  },

  "DELETE /api/trips/:id/schedule": (_body, { id }) => {
    const trip = tripOrDie(id);
    trip.schedule = null;
    save();
    return { schedule: null };
  },

  /**
   * The scheduled trip, as a file the calendar they already keep will open.
   *
   * The app has read their calendar from the beginning and never written to
   * it. A file rather than an integration: no account to connect, nothing of
   * theirs sent anywhere, and it opens in whatever they use.
   */
  "GET /api/trips/:id/calendar.ics": (_body, { id }) => {
    const trip = tripOrDie(id);
    // The schedule when there is one; otherwise the plan, laid from the departure.
    // Timed events in the zone the person is in, which a download link says
    // as ?tz= because it cannot send the header every other request does.
    const text = tripToIcs(trip, { timeZone: currentZone(), note: load().notes?.[`trip:${id}`] || "" });
    if (!text) throw new HttpError(400, "Set when you're going first.", "NO_DATES");
    return new Raw(text, {
      contentType: "text/calendar; charset=utf-8",
      filename: `${(trip.destination || "trip").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}.ics`,
    });
  },

  "POST /api/trips/:id/departure": (body, { id }) => {
    const trip = tripOrDie(id);
    const date = clean(body.date, 10);
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
    if (date && !parts) throw new HttpError(400, "Dates are YYYY-MM-DD.", "BAD_DATE");
    if (parts) {
      // Date.parse rolls an impossible date over rather than refusing it -
      // "2027-02-31" comes back as 3 March - so check the parts survive the trip.
      const [y, m, d] = parts.slice(1).map(Number);
      const probe = new Date(Date.UTC(y, m - 1, d));
      if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d)
        throw new HttpError(400, "That date doesn't exist.", "BAD_DATE");
    }
    trip.departure = date || null;
    trip.departureSetAt = date ? new Date().toISOString() : null;
    // The schedule is pinned to the departure it was worked out from. Moving the
    // date left it in charge anyway, so the calendar file and the shared page
    // went on giving the old dates. Moving back to that date makes it good
    // again - unless the plan was rebuilt meanwhile, which no date undoes.
    const s = trip.schedule;
    // A schedule from before it recorded its departure can't be compared, so it is left alone.
    if (s?.departure && s.staleBecause !== "plan") {
      const moved = s.departure !== trip.departure;
      s.stale = moved;
      s.staleBecause = moved ? "departure" : undefined;
    }
    save();
    return { trip: publicTrip(trip) };
  },

  // Ticking a booking off. Keyed by the item's text rather than its position, so
  // rebuilding the itinerary doesn't shuffle which things you've already done.
  "POST /api/trips/:id/booked": (body, { id }) => {
    const trip = tripOrDie(id);
    const key = bookingKey(clean(body.item, 200));
    if (!key) throw new HttpError(400, "Which item?", "NO_ITEM");
    trip.booked = trip.booked || {};
    if (body.done) trip.booked[key] = new Date().toISOString();
    else {
      delete trip.booked[key];
      if (trip.confirmations) delete trip.confirmations[key]; // unbooked, its reference is not one
    }
    save();
    return { trip: publicTrip(trip) };
  },

  /**
   * A pasted booking confirmation: which lines of the booking list it covers,
   * marked booked, with its reference, time and anything worth having to hand
   * kept beside them. Ticking a box said it was booked; where the reference
   * was, was the inbox.
   */
  "POST /api/trips/:id/confirmation": async (body, { id }) => {
    const trip = tripOrDie(id);
    const text = clean(body?.text, 6000);
    if (text.length < 20) throw new HttpError(400, "Paste the confirmation itself.", "NO_TEXT");
    if (!hasKey()) throw new HttpError(400, "Reading a confirmation needs an API key; tick the booking off by hand.", "NO_KEY");
    const list = bookingsFor(trip);
    if (!list.length) throw new HttpError(400, "This plan has nothing to book.", "NO_BOOKINGS");
    const out = await structured({
      what: "confirmation",
      effort: "low",
      system: P.CONFIRMATION_SYSTEM,
      user: P.confirmationPrompt({ destination: trip.destination, bookings: list, text }),
      schema: CONFIRMATION_SCHEMA,
      maxTokens: 2000,
    });
    const now = tripOrDie(id);
    now.booked = { ...(now.booked || {}) };
    now.confirmations = { ...(now.confirmations || {}) };
    const matched = [];
    for (const m of out.matches || []) {
      const b = list[Number(m.n) - 1];
      if (!b || matched.includes(b.item)) continue;
      now.booked[b.key] = now.booked[b.key] || new Date().toISOString();
      now.confirmations[b.key] = { reference: clean(m.reference, 80), when: clean(m.when, 80), note: clean(m.note, 200), at: new Date().toISOString() };
      matched.push(b.item);
    }
    now.touchedAt = new Date().toISOString();
    save();
    return { trip: publicTrip(now), matched, unmatched: clean(out.unmatched, 120) };
  },

  /**
   * One question across every plan - "which works in March with no
   * permits?" - answered from the plans themselves, with the plans it rests
   * on. Thirteen plans could only be compared by opening each.
   */
  "POST /api/trips/ask-across": async (body) => {
    const question = clean(body?.question, 400);
    if (!question) throw new HttpError(400, "Ask something first.", "NO_QUESTION");
    if (!hasKey()) throw new HttpError(400, "Answering across your plans needs an API key.", "NO_KEY");
    const s = load();
    const plans = liveTrips(s).filter((t) => t.itinerary && t.status === "planned" && !t.itinerary.offline);
    if (plans.length < 2) throw new HttpError(400, "That needs two plans or more.", "NEED_PLANS");
    const today = new Date().toISOString().slice(0, 10);
    const said = plans.map((t) => {
      const it = t.itinerary;
      const when = t.departure ? `leaving ${t.departure}` : departureToOffer(t)?.date ? `could leave ${departureToOffer(t).date}` : "no date";
      const books = bookingsFor(t);
      return [
        `${tripTitle(t)} — ${it.destination || t.destination}`,
        `${it.tripLength} days; ${when}; season: ${it.season || "?"}`,
        `cost: ${it.budget?.total || it.budget?.band || "?"}`,
        `bases: ${(it.basecamps || []).map((b) => b.name).join(", ") || "none"}`,
        `permits: ${books.filter((b) => b.kind === "permit").map((b) => b.item).join("; ") || "none"}; to book: ${books.filter((b) => !b.bookedAt).length}`,
        `days: ${(it.days || []).map((d) => d.theme).join(" / ")}`,
      ].join(" | ");
    });
    const out = await structured({
      what: "across",
      effort: "medium",
      system: P.ACROSS_SYSTEM,
      user: P.acrossPrompt({ plans: said, question, today }),
      schema: ACROSS_SCHEMA,
      maxTokens: 3000,
    });
    return {
      answer: clean(out.answer, 1200),
      plans: (out.plans || []).map((p) => plans[Number(p.n) - 1] && { id: plans[Number(p.n) - 1].id, title: tripTitle(plans[Number(p.n) - 1]), why: clean(p.why, 200) }).filter(Boolean).slice(0, 5),
    };
  },

  // Reopening a half-finished interview: regenerate the current round's
  // questions without recording another answer or advancing the round.
  "POST /api/trips/:id/resume": async (_body, { id }) => {
    const trip = tripOrDie(id);
    if (trip.status !== "interviewing") return { trip: publicTrip(trip), ready: true, questions: [] };
    // The questions already asked, if they were kept. Coming back to a
    // half-finished interview used to ask the model again: twenty seconds of
    // spinner, a call paid for, and possibly different questions from the ones
    // somebody had started answering.
    if (trip.pendingQuestions?.length) {
      return { trip: publicTrip(trip), ready: false, questions: trip.pendingQuestions, readSoFar: trip.readSoFar, offline: false };
    }
    const next = await askRound(trip);
    return { trip: publicTrip(trip), ...next };
  },

  /**
   * Stop the interview and build from what has been said.
   *
   * The interview had one way forward - answer at least one more question -
   * and no word of how long it went on, so a trip could sit half-interviewed.
   * Anything unsaid becomes an assumption the plan states, as it already does
   * after the second round.
   */
  "POST /api/trips/:id/ready": (_body, { id }) => {
    const trip = tripOrDie(id);
    if (trip.status !== "interviewing") return { trip: publicTrip(trip) };
    if (!trip.qa.length) throw new HttpError(400, "Answer one question first, so there is something to build from.", "NO_ANSWERS");
    trip.status = "ready";
    delete trip.pendingQuestions;
    save();
    return { trip: publicTrip(trip) };
  },

  /**
   * Tick something off what to bring, or untick it. Kept by the item's words,
   * so a rebuilt plan keeps the ticks on what it still says to bring.
   */
  "POST /api/trips/:id/packed": (body, { id }) => {
    const trip = tripOrDie(id);
    const item = clean(body?.item, 300);
    if (!item) throw new HttpError(400, "Which item?", "NO_ITEM");
    trip.packed = { ...(trip.packed || {}) };
    if (body.done) trip.packed[item] = true;
    else delete trip.packed[item];
    trip.touchedAt = new Date().toISOString(); // a plan being packed for is not untouched
    save();
    return { trip: publicTrip(trip) };
  },

  /**
   * Their own note on the plan, or on one day of it. Pins had a place for
   * this and plans did not. Never in a shared link or a saved copy: a note
   * is for the person who wrote it.
   */
  "POST /api/trips/:id/notes": (body, { id }) => {
    const trip = tripOrDie(id);
    const text = clean(body?.text, 2000);
    const day = body?.day == null ? null : Number(body.day);
    if (day !== null && !(trip.itinerary?.days || []).some((d) => d.day === day)) throw new HttpError(400, "No such day", "NO_DAY");
    const notes = { plan: trip.myNotes?.plan || "", days: { ...(trip.myNotes?.days || {}) } };
    // A day's note keeps that day's theme, so a rebuild that moves the days
    // does not leave it under a different day (dayNotes in public/lib.js).
    if (day === null) notes.plan = text;
    else if (text) notes.days[day] = { text, theme: trip.itinerary.days.find((d) => d.day === day)?.theme || "" };
    else delete notes.days[day];
    trip.myNotes = notes.plan || Object.keys(notes.days).length ? notes : null;
    trip.touchedAt = new Date().toISOString();
    save();
    return { trip: publicTrip(trip) };
  },

  /**
   * A copy of the plan to try another month, length or company on.
   *
   * "Rebuild with this change" replaces the only copy, so trying a different
   * shape meant planning from nothing: the two Lofoten plans were each written
   * from scratch. The copy keeps the interview and the plan, and nothing that
   * belongs to the original going ahead - not its date, bookings, ticks,
   * notes, link or schedule.
   */
  "POST /api/trips/:id/copy": (_body, { id }) => {
    const s = load();
    const from = s.trips.find((t) => t.id === id);
    if (!from) throw new HttpError(404, "No such trip", "NO_TRIP");
    const keep = ["destination", "slug", "card", "status", "round", "qa", "readSoFar", "itinerary", "source", "description", "photos", "facts", "workingTitle", "itineraryBuiltAt"];
    const copy = { id: randomUUID(), createdAt: new Date().toISOString(), copyOf: from.id };
    for (const k of keep) if (from[k] !== undefined) copy[k] = structuredClone(from[k]);
    copy.title = `${tripTitle(from)} (copy)`.slice(0, 80);
    if (copy.status === "interviewing") copy.pendingQuestions = structuredClone(from.pendingQuestions || []);
    from.touchedAt = copy.createdAt; // copying a plan to try a change is working on it
    s.trips.push(copy);
    save();
    return { trip: publicTrip(copy) };
  },

  /**
   * One question about the plan, answered from the web with its sources.
   *
   * The plan could be rebuilt, a day changed, its facts checked again - but a
   * question of their own ("can a hire car go on the Værøy ferry?") had nowhere
   * to go. Kept on the plan, newest first, the last twenty.
   */
  "POST /api/trips/:id/ask": async (body, { id }) => {
    const trip = tripOrDie(id);
    const question = clean(body?.question, 400);
    if (!question) throw new HttpError(400, "Ask something first.", "NO_QUESTION");
    if (!hasKey()) throw new HttpError(400, "Answering from the web needs an API key.", "NO_KEY");
    const s = load();
    const it = trip.itinerary;
    const plan = it
      ? [it.title, (it.basecamps || []).map((b) => b.name).join(", "), (it.days || []).map((d) => `day ${d.day}: ${d.theme}`).join("; ")].filter(Boolean).join(" — ")
      : null;
    const answer = await research({
      what: "ask",
      system: P.ASK_SYSTEM,
      user: P.askPrompt({ destination: trip.destination, when: factsWhen(trip), question, plan, passport: s.life?.passport || null }),
      maxSearches: 3,
    });
    const now = tripOrDie(id);
    const entry = { id: randomUUID(), question, at: new Date().toISOString(), answer };
    now.asked = [entry, ...(now.asked || [])].slice(0, 20);
    now.touchedAt = entry.at;
    save();
    return { trip: publicTrip(now), entry };
  },

  "DELETE /api/trips/:id/ask/:qid": (_body, { id, qid }) => {
    const trip = tripOrDie(id);
    trip.asked = (trip.asked || []).filter((q) => q.id !== qid);
    save();
    return { trip: publicTrip(trip) };
  },

  /** Call a trip something of their own. An empty name gives it back its own. */
  "POST /api/trips/:id/title": (body, { id }) => {
    const trip = tripOrDie(id);
    const title = clean(body?.title, 80);
    if (title) trip.title = title;
    else delete trip.title;
    save();
    return { trip: publicTrip(trip) };
  },

  /**
   * A read-only link to the plan, for somebody without an account.
   *
   * Asking again hands back the link that already exists rather than making a
   * second one: two live links to one trip is one more to remember to revoke.
   */
  "POST /api/trips/:id/share": async (_body, { id }, _query, req) => {
    const trip = tripOrDie(id);
    if (!trip.itinerary) throw new HttpError(400, "Build the plan first - there is nothing to show yet.", "NOT_PLANNED");
    if (!trip.share?.token) {
      const token = newShareToken();
      // The lookup goes in first: a link the store knows about but the table
      // does not would be listed as live and open nothing.
      trip.share = { token, createdAt: new Date().toISOString() };
      save();
    }
    return { share: shareOut(trip, req) };
  },

  /** Turn the link off. From this moment it is a 404 like any other. */
  "DELETE /api/trips/:id/share": async (_body, { id }) => {
    const trip = tripOrDie(id);
    if (trip.share?.token) {
      // The table first, and awaited: the store is written when this request
      // ends, but the link has to stop working before the answer goes back.
      trip.share = null;
      save();
    }
    return { share: null };
  },

  /** Every link that works right now, for Settings. */
  "GET /api/shares": (_body, _params, _query, req) => ({
    shares: load().trips
      .filter((t) => t.share?.token)
      .map((t) => ({ tripId: t.id, title: tripTitle(t), archived: Boolean(t.archivedAt), ...shareOut(t, req) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }),

  "DELETE /api/trips/:id": (_body, { id }) => {
    const s = load();
    const gone = s.trips.find((t) => t.id === id);
    if (!gone) throw new HttpError(404, "No such trip", "NO_TRIP");
    s.trips = s.trips.filter((t) => t.id !== id);
    // A trip is an interview, an itinerary and a set of bookings - more work
    // than anything else in here, and the only thing left without a way back.
    // Setting one aside covers changing your mind; this covers the slip.
    undoSlot().trip = { trip: gone, at: Date.now() };
    save();
    return { ok: true, undoable: true, name: gone.destination || "that trip" };
  },

  "POST /api/trips/undelete": () => {
    const s = load();
    const slot = undoSlot();
    const lastDeletedTrip = slot.trip;
    if (!lastDeletedTrip) throw new HttpError(404, "There is no trip to put back.", "NOTHING_TO_UNDO");
    // Back where it was in the list, not at the end, so the order you had is
    // the order you get.
    s.trips.push(lastDeletedTrip.trip);
    s.trips.sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    const name = lastDeletedTrip.trip.destination || "that trip";
    slot.trip = null; // one step back, same as everywhere else
    save();
    return { restored: true, name, trips: s.trips.length };
  },

  // --- setting a trip aside -------------------------------------------------
  //
  // Delete was the only thing on offer, and most trips you stop wanting are
  // not mistakes - they are next year's, or the one you talked yourself out
  // of. Throwing away the interview and the itinerary to tidy a list is a bad
  // trade.

  /**
   * "Not now" on the offer to set aside untouched plans, kept in the store so
   * the Mac app and a browser on the same store agree; it was per browser.
   */
  "POST /api/trips/untouched/not-now": () => {
    const s = load();
    s.untouchedNotNow = new Date().toISOString();
    save();
    return { untouchedNotNow: s.untouchedNotNow };
  },

  /**
   * The undated plans in your own order, from "This or that": the first is
   * your pick. Only ids of live plans are kept; an empty list clears it.
   */
  "POST /api/trips/my-order": (body) => {
    const s = load();
    const live = new Set(liveTrips(s).map((t) => t.id));
    const ids = [...new Set((Array.isArray(body?.ids) ? body.ids : []).map((id) => clean(id, 100)))].filter((id) => live.has(id));
    s.myOrder = ids.length ? { ids, at: new Date().toISOString(), picks: Math.max(0, Math.min(500, Number(body?.picks) || 0)) } : null;
    save();
    return { myOrder: s.myOrder };
  },

  "POST /api/trips/archive": (body) => {
    const s = load();
    const trip = s.trips.find((t) => t.id === clean(body.id, 100));
    if (!trip) throw new HttpError(404, "No such trip", "NO_TRIP");
    trip.archivedAt = body.put === "back" ? null : new Date().toISOString();
    // Set aside until a day, it comes back on its own then (GET /api/state).
    const until = /^\d{4}-\d{2}-\d{2}$/.test(String(body.until || "")) ? body.until : null;
    if (body.put === "back" || !until) delete trip.backOn;
    else trip.backOn = until;
    save();
    return { trips: s.trips, ...buildMap() };
  },
};

export default routes;

/** The plan itself: the facts, the first pass, the second read, and what it teaches. */
async function buildItinerary(body, { id }) {
  const s = load();
  const trip = tripOrDie(id);
  if (!trip.qa.length) throw new HttpError(400, "Answer the interview first", "NO_ANSWERS");

  // A correction after seeing the plan joins the record, so rebuilding later keeps it.
  const note = clean(body?.note, 600);
  if (note) {
    trip.qa.push({
      id: `correction-${trip.qa.filter((x) => x.id.startsWith("correction-")).length + 1}`,
      prompt: "A change they asked for after reading the plan you wrote",
      answer: note,
    });
    save();
  }

  // Checked first, where there is a destination to check: entry rules,
  // permits, closures and prices from the web, with the pages they came from.
  // A search that fails doesn't stop the plan; it goes ahead from what the
  // model knows, as it always did. Facts still good for this place and month
  // are used as they are rather than paid for again.
  const placeBefore = trip.destination;
  const facts = (placeBefore && reusableFacts(trip, undefined, s.life?.passport)) || (hasKey() && placeBefore ? await checkFacts(trip, s) : null);

  const itinerary = hasKey()
    ? await structured({
    what: "itinerary",
        system: P.ITINERARY_SYSTEM,
        user: P.itineraryPrompt({
          destination: trip.destination,
          card: trip.card,
          taste: s.profile.taste,
          derived: s.profile.derived,
          cache: s.cache,
          taken: sortedPastTrips(s),
          trips: s.trips.filter((t) => t.id !== trip.id),
          qa: trip.qa,
          facts: withAnswers(facts?.items, trip),
        }),
        schema: ITINERARY_SCHEMA,
        maxTokens: 64000,
        stream: true, // long output - streaming avoids an HTTP timeout
      })
    : offlineItineraryFor(trip, s.profile.taste);

  // A second reader goes over the plan against its own brief and rewrites
  // the blocks that could be in anyone's trip. Worth it only on a written
  // plan; one that fails leaves the plan as the first pass wrote it.
  foldBrief(itinerary);
  if (hasKey() && !itinerary.offline) {
    try {
      const out = await structured({
        what: "critique",
        system: P.CRITIQUE_SYSTEM,
        user: P.critiquePrompt({ plan: itinerary, qa: trip.qa }),
        schema: CRITIQUE_SCHEMA,
        maxTokens: 8000,
        effort: "medium",
      });
      itinerary.review = applyCritique(itinerary, out);
    } catch (err) {
      if (err.code === "CANCELLED" || err.code === "SPEND_LIMIT") throw err;
      console.warn(`[critique] ${trip.destination || trip.id}: ${err.message}`);
    }
  }

  itinerary.offline = Boolean(itinerary.offline);
  if (!Array.isArray(itinerary.assumptions)) itinerary.assumptions = [];
  // A described trip takes its destination from the plan, which may have chosen it.
  if (trip.source === "description" || !trip.destination) trip.destination = itinerary.destination || trip.destination;
  for (const b of itinerary.basecamps || []) stripBadCoords(b);
  if (!Number.isInteger(itinerary.tripLength) || itinerary.tripLength < 1)
    itinerary.tripLength = (itinerary.days || []).length || 1;
  trip.itinerary = itinerary;
  delete trip.dayChange; // whatever it could have put back belonged to the old plan
  // A plan that chose its own destination is checked once it has one, and
  // only then: a search that failed for the same place is not run a second
  // time after the plan is written. What was there before stays, and the
  // screen says how old it is.
  const forThisPlace = (f) => f && (f.about === undefined ? trip.destination === placeBefore : f.about === trip.destination);
  delete trip.factsNews;
  if (forThisPlace(facts)) trip.facts = facts;
  else if (trip.destination && trip.destination !== placeBefore) trip.facts = hasKey() ? await checkFacts(trip, s) : null;
  else if (!forThisPlace(trip.facts)) trip.facts = null;
  // Stamped so a departure date set against an earlier version of the plan can
  // be spotted: rebuilding into a different season leaves the old date sitting
  // there quietly producing deadlines for a trip that no longer exists.
  trip.itineraryBuiltAt = new Date().toISOString();

  // A schedule belongs to the plan it was built from. It refers to days by
  // number, so a rebuilt plan leaves it pointing at days that may mean
  // something else now, or may not be there at all. Marked rather than
  // thrown away - it cost a call to make and the dates in it are still the
  // dates - and the screen says so instead of quietly showing the old one
  // as though it still described this trip.
  if (trip.schedule) Object.assign(trip.schedule, { stale: true, staleBecause: "plan" });
  trip.status = "planned";
  trip.plannedAt = new Date().toISOString();

  // This is the cache that makes the next trip better than this one.
  for (const text of itinerary.learnings || []) {
    if (text && !s.cache.learnings.some((l) => l.text === text)) {
      s.cache.learnings.push({ text, source: trip.destination, at: new Date().toISOString() });
    }
  }
  for (const [k, v] of Object.entries(itinerary.constraints || {})) {
    if (v && String(v).trim()) s.cache.constraints[k] = v;
  }
  save();
  // Enough remembered that much of it is being left out of every prompt:
  // merged on its own, after the plan is saved, without holding it up.
  tidyIfDue();
  return { trip: publicTrip(trip) };
}

async function itineraryFile(id, { standalone, notes = false }) {
  const trip = tripOrDie(id);
  if (!trip.itinerary) throw new HttpError(400, "Build the itinerary first", "NO_ITINERARY");

  const sized = (trip.photos || [])
    .map(async (p) => ({ ...p, src: standalone ? await photoEmbed(p.id) : `/api/photos/${p.id}?w=1600` }));
  const photos = (await Promise.all(sized)).filter((p) => p.src);
  const stops = (trip.itinerary.basecamps || [])
    .filter((b) => validCoords(b.lat, b.lng))
    .map((b) => ({ lat: b.lat, lng: b.lng, label: b.name }));

  return new Raw(itineraryDocument(trip, { photos, map: stops.length ? routeSvg(stops) : "", notes }), {
    contentType: "text/html; charset=utf-8",
    filename: standalone ? `${exportSlug(trip)}${notes ? "-with-notes" : ""}.html` : null,
  });
}

function offlineItineraryFor(trip, taste) {
  if (trip.destination) return offlineItinerary({ destination: trip.destination, qa: trip.qa });
  const pick = offlineDestinationFor({ text: trip.description || "", taste });
  return offlineItinerary({ destination: pick.destination, qa: trip.qa, assumptions: [pick.how] });
}
