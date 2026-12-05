// A trip as the rest of the server talks about it: the ones still in play,
// what it is called, what is booked and what is due, and the copy of it the
// screen is sent.
import { load, save } from "./store.js";
import { structured, research, hasKey } from "./claude.js";
import { INTERVIEW_SCHEMA } from "./schemas.js";
import * as P from "./prompts.js";
import { today } from "./calendar.js";
import { addDays, daysBetween, isPast, blocksOverlap } from "./days.js";
import { bookingKey, parseLead, deadlineFor, leadDays, classifyBooking } from "./bookings.js";
import { bookingsDue } from "./reminders.js";
import { suggestDeparture, fitDeparture, departureChoices } from "./season.js";
import { offlineInterview } from "./offline.js";
import { departureMonth, factsRecheck } from "../public/lib.js";

import { clean, sortedPastTrips, originOf } from "./kernel.js";

/**
 * The web-checked facts for a trip, or null if the search failed.
 *
 * They carry the month they were looked up for as well as the day, because
 * what is true of a place depends on when you are there: a check made for
 * June is out of date the moment the trip moves to October, however recent.
 */
export const factsWhen = (trip) => (trip.departure ? departureMonth(trip.departure) : (trip.card?.bestMonths || []).join(", "));

/** What a web check of a trip's facts asks, for a live call or a batch. */
export function factsAsk(trip, s) {
  const when = factsWhen(trip);
  return {
    when,
    ask: {
      what: "research",
      system: P.RESEARCH_SYSTEM,
      user: P.researchPrompt({ destination: trip.destination, when, from: s.life?.livesIn || s.home?.name || null, passport: s.life?.passport || null }),
    },
  };
}

export async function checkFacts(trip, s) {
  const { when, ask } = factsAsk(trip, s);
  try {
    const items = await research(ask);
    // `about` is the place, so facts for one place are never taken for another
    // when a described trip's plan chooses somewhere new; `passport` is whose
    // entry rules they are, so naming a passport later checks them again.
    return { checkedOn: new Date().toISOString().slice(0, 10), forWhen: when, about: trip.destination, passport: s.life?.passport || null, items };
  } catch (err) {
    if (err.code === "CANCELLED" || err.code === "SPEND_LIMIT") throw err;
    console.warn(`[research] ${trip.destination}: ${err.message}`);
    return null;
  }
}

/**
 * The trip's facts, if they can stand for a fresh search: something was
 * found, for this place, for the month it is now asked about, and recently
 * enough that the screen would not tell them to check again.
 *
 * A rebuild used to search the web every time, on a plan whose facts were a
 * day old, and pay for it. Facts from before `about` was recorded are taken
 * as being for the place they are on, as the screen has always taken them.
 */
export function reusableFacts(trip, today = new Date().toISOString().slice(0, 10), passport = null) {
  const f = trip?.facts;
  if (!f?.items?.length) return null;
  // Rules looked up for a guessed passport, or another one, are not theirs.
  if ((f.passport || null) !== (passport || null)) return null;
  if (f.about !== undefined && f.about !== trip.destination) return null;
  if (f.forWhen !== factsWhen(trip)) return null;
  return factsRecheck(f, trip.departure, today, passport || null) ? null : f;
}

/**
 * The trips that still count: everything not set aside.
 *
 * Archiving is not deleting. The trip keeps its interview, its itinerary and
 * its bookings, and can come back whole. What it stops doing is taking part -
 * it leaves the map, the ordering, the course and the picks, because a trip
 * you have shelved should not be arguing for a flight.
 */
export function liveTrips(s) {
  return s.trips.filter((t) => !t.archivedAt);
}

/**
 * The saved order, without the trips that have since been set aside or deleted.
 * The order is only worked out on request, so it outlives the trips in it.
 */
export function liveOrder(s) {
  if (!s.tripOrder) return null;
  const live = new Set(liveTrips(s).map((t) => t.id));
  return { ...s.tripOrder, ranked: (s.tripOrder.ranked || []).filter((r) => live.has(r.id)) };
}

// The booking list with its dates worked out: what it is, when it has to be
// done by, and whether it already is. Earliest deadline first, because the one
// that shuts first is the one that decides whether the trip happens.
export function bookingsFor(trip) {
  const items = trip.itinerary?.bookNow || [];
  const done = trip.booked || {};
  return items
    .map((b) => {
      const lead = parseLead(b.whenToBook);
      const kind = classifyBooking(b);
      return {
        key: bookingKey(b.item),
        item: b.item,
        whenToBook: b.whenToBook,
        note: b.note,
        kind,
        lead: lead ? `${lead.n} ${lead.unit}${lead.n === 1 ? "" : "s"}` : null,
        deadline: deadlineFor(trip.departure, lead),
        bookedAt: done[bookingKey(b.item)] || null,
        // From a pasted confirmation: its reference, when, and what to have to hand.
        confirmation: trip.confirmations?.[bookingKey(b.item)] || null,
        sort: leadDays(lead),
      };
    })
    // Permits first whatever their lead: a sold-out room has a substitute, a
    // closed permit window does not. Then longest lead, because that shuts first.
    .sort((a, b) => Number(b.kind === "permit") - Number(a.kind === "permit") || b.sort - a.sort)
    .map(({ sort, ...rest }) => rest);
}

// True when the departure was set against a plan that has since been rebuilt.
// Older trips carry neither stamp, so they are never called stale on a guess.
function isDepartureStale(trip) {
  if (!trip.departure || !trip.departureSetAt || !trip.itineraryBuiltAt) return false;
  return trip.departureSetAt < trip.itineraryBuiltAt;
}

/**
 * Everything wrong with a trip's date, said rather than left to be noticed.
 *
 * Three separate things, and the app used to spot only the first:
 *
 * - the date was set against an earlier version of the plan
 * - the date has simply gone by, and the trip has been sitting in "planned"
 *   ever since, quietly counting booking deadlines back from a day in the past
 * - the date runs over something already in the calendar, which the app has
 *   been able to check since the weekends feature and never did here
 */
export function departureTrouble(trip, s) {
  const out = [];
  if (!trip.departure) return out;

  if (isDepartureStale(trip)) {
    out.push({ kind: "stale", says: "Set before this plan was rebuilt — check it still fits." });
  }

  if (isPast(trip.departure)) {
    const ago = Math.abs(daysBetween(trip.departure, today()));
    out.push({
      kind: "past",
      says: ago === 0
        ? "That is today."
        : `That was ${plainDays(ago)} ago. Log it as taken, or move the date.`,
    });
  }

  // A permit whose window has shut on a trip still ahead. "was 10 Sept 2026"
  // in red was all it said, against a trip leaving in March: the plain
  // version is that without it the trip can't run then, and here is the next
  // time it can. Ticked off as booked, it says nothing.
  if (!isPast(trip.departure) && trip.itinerary && !trip.itinerary.offline) {
    const gone = bookingsFor(trip).filter((b) => b.kind === "permit" && !b.bookedAt && b.deadline && b.deadline < today());
    if (gone.length) {
      const leads = leadsFor(trip);
      const next = fitDeparture(suggestDeparture(trip.itinerary.season, leads, today()), {
        nights: trip.itinerary.days?.length || trip.itinerary.tripLength || 1,
        busy: (s.calendar?.away || []).map((b) => ({ from: b.from, to: b.to, what: b.what })),
        leads, today: today(),
      });
      // The item in its own words, cut short: a booking line can run to a
      // sentence ("All nine campsite reservations for the O Circuit (…)").
      const bare = gone[0].item.split(/\s+\(/)[0]; // what is in brackets is the detail
      const name = bare.length > 60 ? `${bare.slice(0, 60).replace(/[\s,]+\S*$/, "")}…` : bare;
      const what = gone.length === 1 ? `“${name}”` : `${gone.length} permits`;
      out.push({
        kind: "window-gone",
        says: `The window for ${what} shut on ${longDate(gone[0].deadline)}. Unless you already have ${gone.length === 1 ? "it" : "them"} (tick ${gone.length === 1 ? "it" : "them"} off below), this trip can't run on ${longDate(trip.departure)}.`
          + (next && next.date !== trip.departure ? ` The next time it can is ${longDate(next.date)}.` : ""),
        moveTo: next && next.date !== trip.departure ? next.date : null,
      });
    }
  }

  // Against the calendar they actually keep.
  const nights = trip.itinerary?.days?.length || trip.itinerary?.tripLength || 1;
  const last = addDays(trip.departure, Math.max(0, nights - 1));
  const clashes = (s.calendar?.away || []).filter((b) => blocksOverlap({ from: trip.departure, to: last }, b));
  for (const b of clashes.slice(0, 3)) {
    out.push({
      kind: "clash",
      says: `Runs over ${b.what || "something already in your calendar"} (${b.from} to ${b.to}).`,
    });
  }

  return out;
}

const plainDays = (n) =>
  n >= 365 ? `${Math.round(n / 365)} year${Math.round(n / 365) === 1 ? "" : "s"}`
  : n >= 60 ? `${Math.round(n / 30)} months`
  : `${n} day${n === 1 ? "" : "s"}`;

// A plan written offline says it is not a plan, so its dates are not deadlines.
//
const longDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// A plan with no date has no deadlines, so it was left out of what is due -
// and its offered date's first booking, the one that decides whether it can
// happen this season at all, passed without a word. It is in now, as a line
// of its own: choose a date by then, or the season moves a year.
export const tripsDue = (s) => {
  const offers = departureOffers(s);
  return bookingsDue(
    liveTrips(s).filter((t) => t.itinerary && !t.itinerary.offline)
      .map((t) => {
        const offer = !t.departure ? offers.get(t.id) : null;
        if (offer?.bookBy) {
          return { id: t.id, title: tripTitle(t), departure: offer.date, bookings: [{
            key: `offer:${offer.date}`, kind: "date", bookedAt: null, deadline: offer.bookBy,
            item: `Choose a date: leaving ${longDate(offer.date)} needs its first booking by then, or this season is gone`,
          }] };
        }
        return { id: t.id, title: tripTitle(t), departure: t.departure || null, bookings: bookingsFor(t) };
      }),
    today()
  );
};

export function bookingSummary(trip) {
  const rows = bookingsFor(trip);
  if (!rows.length) return { bookings: 0, booked: 0, overdue: 0, permits: 0 };
  const now = today();
  const open = rows.filter((b) => !b.bookedAt);
  return {
    bookings: rows.length,
    booked: rows.length - open.length,
    overdue: open.filter((b) => b.deadline && b.deadline < now).length,
    permits: open.filter((b) => b.kind === "permit").length,
  };
}

/**
 * What a trip is called.
 *
 * Trips were listed by destination, which is a place and not a trip: two to
 * Lofoten read the same, "La Palma, Canary Islands — based in San Andrés y
 * Sauces, north-east coast" is an address, and a trip described without a
 * place had no name at all. Every itinerary has always come with a title -
 * "Nine Nights, One Cliff" - that nothing showed.
 *
 * In order: what they called it themselves, the itinerary's title, the
 * interview's working title, and only then something made from the place or
 * from their own words.
 */
export function tripTitle(t) {
  return t.title || t.itinerary?.title || t.workingTitle || fallbackTitle(t);
}

function fallbackTitle(t) {
  if (t.destination) {
    // The place, without its directions: "La Palma, Canary Islands — based in
    // ..." is "La Palma, Canary Islands".
    return t.destination.replace(/\s*\([^)]*\)/g, "").split(/\s+[—–]\s+/)[0].trim() || t.destination;
  }
  if (t.description) {
    // Their own words, cut at a word near sixty characters.
    const words = t.description.trim().replace(/\s+/g, " ");
    const cut = words.length <= 60 ? words : `${words.slice(0, 60).replace(/\s+\S*$/, "")}…`;
    return cut.charAt(0).toUpperCase() + cut.slice(1);
  }
  return "A trip still being described";
}

// What can't be had elsewhere decides the date. Gear and cash never move a trip by a year.
const leadsFor = (t) => bookingsFor(t)
  .filter((b) => (b.kind === "permit" || b.kind === "booking") && !b.bookedAt)
  .map((b) => parseLead(b.whenToBook))
  .filter(Boolean);

const nightsOf = (t) => t.itinerary?.days?.length || t.itinerary?.tripLength || 1;

/**
 * A date to offer each undated plan, fitted around the calendar, the trips
 * that already have dates, and each other.
 *
 * Worked out for all of them at once because they compete: the soonest
 * season is offered first, and its week is then in the way of the next. A
 * map from trip id to offer; trips with a date or no plan are not in it.
 */
export function departureOffers(s) {
  const t0 = today();
  const live = liveTrips(s).filter((t) => t.status === "planned" || t.departure);
  const busy = [
    ...(s.calendar?.away || []).map((b) => ({ from: b.from, to: b.to, what: b.what || "something in your calendar" })),
    ...live.filter((t) => t.departure).map((t) => ({ from: t.departure, to: addDays(t.departure, nightsOf(t) - 1), what: tripTitle(t) })),
  ];
  const wanting = live
    .filter((t) => !t.departure && t.itinerary && !t.itinerary.offline && t.status === "planned")
    .map((t) => ({ t, leads: leadsFor(t), raw: suggestDeparture(t.itinerary.season, leadsFor(t), t0) }))
    .filter((x) => x.raw)
    .sort((a, b) => a.raw.date.localeCompare(b.raw.date) || String(a.t.createdAt).localeCompare(String(b.t.createdAt)));
  const out = new Map();
  for (const { t, leads, raw } of wanting) {
    const fitted = fitDeparture(raw, { nights: nightsOf(t), busy, leads, today: t0 });
    if (!fitted) continue;
    // With the other ways its season allows, for when that week doesn't suit.
    const offer = { ...fitted, calendarChecked: Boolean(s.calendar?.away),
      choices: departureChoices(t.itinerary.season, fitted, { nights: nightsOf(t), busy, leads, today: t0 }) };
    out.set(t.id, offer);
    busy.push({ from: offer.date, to: offer.until, what: `the week offered to ${tripTitle(t)}`, title: tripTitle(t), soft: true });
  }
  return out;
}

export function departureToOffer(t, s = load()) {
  if (t.departure || !t.itinerary || t.itinerary.offline) return null;
  return departureOffers(s).get(t.id) || null;
}

export function publicTrip(t) {
  return {
    id: t.id, title: tripTitle(t), destination: t.destination, status: t.status, round: t.round,
    qa: t.qa, readSoFar: t.readSoFar, card: t.card,
    itinerary: t.itinerary, createdAt: t.createdAt,
    source: t.source || "feed", description: t.description || null, photos: t.photos || [],
    departure: t.departure || null, bookings: bookingsFor(t), coverSkip: t.coverSkip || 0,
    departureStale: isDepartureStale(t), itineraryBuiltAt: t.itineraryBuiltAt || null,
    departureTrouble: departureTrouble(t, load()),
    suggestedDeparture: departureToOffer(t),
    schedule: t.schedule || null,
    facts: t.facts || null,
    factsNews: t.factsNews || null, // what a check made unasked found that the last one hadn't
    packed: t.packed || {}, // what to bring, ticked off: item text -> true
    myNotes: t.myNotes || null, // their own words on the plan and its days; never shared
    asked: t.asked || [], // questions asked of the plan, answered from the web
    copyOf: t.copyOf || null,
    combinedFrom: t.combinedFrom || null,
    // Its facts sent to be checked again at half price, and not back yet.
    factsChecking: (load().later || []).some((l) => l.kind === "recheck" && l.tripId === t.id),
    dayChange: t.dayChange ? { day: t.dayChange.day, knockOn: t.dayChange.knockOn } : null,
    share: t.share?.token ? { token: t.share.token, createdAt: t.share.createdAt } : null,
    // Being written right now, so the page shows that rather than offering to start it again.
    building: t.building ? { since: t.building.since } : null,
  };
}

/** A trip's live link, as the person who made it sees it. */
export const shareOut = (t, req) => ({
  token: t.share.token,
  url: `${originOf(req)}/s/${t.share.token}`,
  createdAt: t.share.createdAt,
});

// One round of the interview. Returns either the next questions or a ready flag.
export async function askRound(trip) {
  const s = load();
  if (trip.round > 2) { // four questions total; the rest becomes assumptions you can correct
    trip.status = "ready";
    delete trip.pendingQuestions;
    save();
    return { ready: true, questions: [] };
  }

  const result = hasKey()
    ? await structured({
      what: "interview",
        // Two questions do not need the deliberation the itinerary gets. At high
        // effort this spends ~1,700 output tokens to show about sixty words, and
        // the traveller waits half a minute staring at a spinner for it; medium
        // asks questions just as good in two thirds of the time.
        effort: "medium",
        system: P.INTERVIEW_SYSTEM,
        user: P.interviewPrompt({
          destination: trip.destination,
          card: trip.card,
          taste: s.profile.taste,
          derived: s.profile.derived,
          cache: s.cache,
          taken: sortedPastTrips(s),
          trips: s.trips.filter((t) => t.id !== trip.id),
          qa: trip.qa,
          round: trip.round,
        }),
        schema: INTERVIEW_SCHEMA,
        maxTokens: 8000,
      })
    : offlineInterview({ round: trip.round });

  trip.readSoFar = result.readSoFar || trip.readSoFar;
  if (result.title) trip.workingTitle = clean(result.title, 80);
  const ready = result.ready || !(result.questions || []).length;
  if (ready) trip.status = "ready";
  // Kept until answered, so coming back shows the same questions for free.
  if (ready) delete trip.pendingQuestions;
  else trip.pendingQuestions = result.questions || [];
  save();
  return { ready, questions: result.questions || [], readSoFar: trip.readSoFar, offline: Boolean(result.offline) };
}
