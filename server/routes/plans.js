// Routes that plan across trips rather than within one: the weekends, the
// year ahead, who is up for what, which trips to book first and where next.
import { load, save } from "../store.js";
import { structured, hasKey } from "../claude.js";
import { ORDER_SCHEMA, NUDGE_SCHEMA, NEXT_SCHEMA, CREW_SCHEMA, YEAR_SCHEMA, WEEKEND_SCHEMA } from "../schemas.js";
import * as P from "../prompts.js";
import { overlapMonths, bestMonth, describeMonth } from "../overlap.js";
import { flightSearch, staySearch, drivingDirections, monthName as monthLabel } from "../booking.js";
import { today, clashesWithAway, weekendsAhead } from "../calendar.js";
import { todayDate } from "../days.js";
import { parseLead, leadDays } from "../bookings.js";
import { monthsIn, nextFeasible, daysUntil } from "../season.js";

import { HttpError, clean, validCoords, sortedPastTrips, pick, unreadNudges } from "../kernel.js";
import { liveTrips, bookingsFor, tripTitle } from "../trips.js";
import { buildMap } from "../map.js";

const routes = {

  // --- the weekends -----------------------------------------------------------
  //
  // The year ahead is the long view: leave, flights, seasons a year out. This
  // is the other end of the same question, and the one that actually comes up
  // most often - it is Thursday, you are not going anywhere, and there are two
  // days coming that could be something.
  //
  // Which makes it the one feature here that depends on knowing where someone
  // lives. A weekend is defined by travel time from home and nothing else.

  "POST /api/weekends": async (body) => {
    const s = load();
    if (!s.home)
      throw new HttpError(400, "Set a home on the map first - a weekend is measured from somewhere.", "NO_HOME");
    if (!hasKey()) throw new HttpError(400, "Add an API key in Settings and this can work them out.", "NO_KEY");

    const wanted = Math.min(12, Math.max(2, Number(body.weekends) || 6));
    const all = weekendsAhead({ count: wanted, away: s.calendar?.away || [] });
    const free = all.filter((w) => w.free);
    if (!free.length)
      throw new HttpError(400, "Every weekend in range is already spoken for.", "NONE_FREE");

    // Places they have already said they want, close enough to be a weekend.
    const map = buildMap();
    const nearbyPins = map.pins
      .filter((p) => (p.kind === "want" || p.kind === "event") && Number.isFinite(p.fromHome) && p.fromHome < 500)
      .sort((a, b) => a.fromHome - b.fromHome)
      .slice(0, 12)
      .map((p) => ({ name: p.name, km: Math.round(p.fromHome), experience: p.experience }));

    const out = await structured({
      what: "weekends",
      effort: "medium",
      system: P.WEEKEND_SYSTEM,
      user: P.weekendPrompt({
        home: s.home,
        weekends: free,
        nearbyPins,
        taste: s.profile.taste,
        derived: s.profile.derived,
        life: s.life,
        today: today(),
      }),
      schema: WEEKEND_SCHEMA,
      maxTokens: 6000,
    });

    const allowed = new Set(free.map((w) => w.friday));
    const byFriday = new Map(all.map((w) => [w.friday, w]));
    const STRETCH = new Set(["easy", "full", "big"]);

    const weekends = [];
    for (const pick of out.weekends || []) {
      if (!allowed.has(pick.friday)) continue; // never a weekend they are away for
      const name = clean(pick.name, 160);
      if (!name) continue;
      const goingTo = clean(pick.goingTo, 120) || name;
      const when = byFriday.get(pick.friday);
      weekends.push({
        friday: pick.friday,
        saturday: when.saturday,
        sunday: when.sunday,
        name,
        goingTo,
        hours: clean(pick.hours, 120),
        why: clean(pick.why, 400),
        doing: clean(pick.doing, 400),
        night: clean(pick.night, 160),
        stretch: STRETCH.has(pick.stretch) ? pick.stretch : "full",
        // The app cannot know the traffic either, so it hands over the map.
        directions: drivingDirections({ from: s.home.name, to: goingTo }),
        stay: /back the same night/i.test(pick.night || "") ? null : staySearch({ place: goingTo, checkin: when.friday || pick.friday, checkout: when.sunday }),
      });
    }
    weekends.sort((a, b) => a.friday.localeCompare(b.friday));

    if (!weekends.length)
      throw new HttpError(502, "That came back without a single weekend in it. Try again.", "NO_WEEKENDS");

    s.weekends = {
      from: s.home.name,
      reading: clean(out.reading, 400),
      nearby: clean(out.nearby, 300),
      // What was looked at, so the panel can say "three of the next six".
      looked: all.length,
      wereFree: free.length,
      at: new Date().toISOString(),
      weekends,
    };
    save();
    return { weekends: s.weekends };
  },

  // --- the year ahead ---------------------------------------------------------
  //
  // A wish list is silently seasonal and says nothing about it. Lofoten in
  // December is four hours of blue light; in June it never gets dark. Same
  // islands, different trip, and a list cannot tell you which one you meant.
  //
  // This lays the next stretch of months out and puts something in the ones
  // worth going somewhere - around the trips already booked, around dates that
  // do not move, and around the holidays that double the price at both ends.
  //
  // It rolls: it always starts from this month, so it is never a plan for a
  // year that has already begun without you.

  "POST /api/year": async (body) => {
    const s = load();
    const map = buildMap();
    const horizon = Math.min(18, Math.max(3, Number(body.months) || 12));

    const now = todayDate();
    const months = [];
    for (let i = 0; i < horizon; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
      months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    }

    const wanted = [...map.pins, ...map.unplaced]
      .filter((p) => (p.kind === "want" || p.kind === "event") && !p.visited);
    if (!wanted.length)
      throw new HttpError(400, "Put some places on the map and there'll be a year to plan.", "NOTHING_WANTED");

    const planned = liveTrips(s).filter((t) => t.itinerary).map((t) => ({
      destination: t.destination, season: t.itinerary.season,
    }));

    const laid = hasKey()
      ? await structured({
      what: "year",
          effort: "medium",
          system: P.YEAR_SYSTEM,
          user: P.yearPrompt({
            places: wanted.map((p) => ({
              name: p.name, kind: p.kind, region: p.region,
              experience: p.experience, note: p.yourNote,
              happens: p.event ? [p.event.when, p.event.actBy && `act by ${p.event.actBy}`].filter(Boolean).join("; ") : "",
            })),
            trips: planned,
            months,
            home: s.home,
            life: s.life,
            calendar: s.calendar,
            taste: s.profile.taste,
            derived: s.profile.derived,
            today: today(),
          }),
          schema: YEAR_SCHEMA,
          // Twelve months of ten fields each is a long answer, and being cut
          // off halfway through the array loses every month after the cut.
          maxTokens: 16000,
        })
      : offlineYear(wanted, months);

    // The places stay ours; the model only says which month each belongs in.
    const at = (n) => (Number.isInteger(n) && n >= 1 && n <= wanted.length ? wanted[n - 1] : null);
    const allowed = new Set(months);
    const slots = [];
    for (const slot of laid.slots || []) {
      if (!allowed.has(slot.month)) continue; // never a month outside the horizon
      const place = at(slot.n);
      const name = place?.name || clean(slot.what, 160);
      if (!name) continue;

      // Searchable place names, which are not the same thing as the pin's name:
      // an event is called "Aurora season in Tromsø" and you cannot fly to that.
      const stayIn = clean(slot.stayIn, 80) || place?.event?.place || place?.name || "";
      const flyTo = clean(slot.flyTo, 80) || place?.event?.place || stayIn || name;
      // Dates are a hard constraint and a prompt is not a guarantee. Anything
      // landing on a day they are already away for loses its dates and keeps
      // its month, because a plan that double-books you over a trip you have
      // already paid for is worse than one that only says "February".
      let dates = clean(slot.dates, 60);
      if (dates && clashesWithAway(dates, s.calendar?.away)) dates = "";

      slots.push({
        month: slot.month,
        monthName: monthLabel(slot.month),
        name,
        onYourList: Boolean(place),
        isEvent: place?.kind === "event",
        span: clean(slot.span, 80),
        dates,
        why: clean(slot.why, 400),
        weather: clean(slot.weather, 300),
        holidays: clean(slot.holidays, 300),
        doing: clean(slot.doing, 400),
        book: clean(slot.book, 300),
        stayIn,
        // The app cannot know a price, so it hands over the search instead.
        flyTo,
        flights: s.home ? flightSearch({ from: s.home.name, to: flyTo, month: slot.month }) : null,
        stay: staySearch({ place: stayIn }),
      });
    }
    slots.sort((a, b) => a.month.localeCompare(b.month));

    // A year with no months in it is a failure, not a result, and storing one
    // would leave the tab looking like it had been asked and had nothing to
    // say. This is what a truncated answer looked like before it was caught.
    if (!slots.length)
      throw new HttpError(502, "That came back without any months in it. Try again.", "NO_SLOTS");

    s.year = {
      reading: clean(laid.reading, 700),
      leftOut: clean(laid.leftOut, 600),
      offline: Boolean(laid.offline),
      from: months[0],
      through: months[months.length - 1],
      needsHome: !s.home, // the flight links are the thing it costs
      at: new Date().toISOString(),
      slots,
    };
    save();
    return { year: s.year };
  },

  // --- who is actually up for it ---------------------------------------------
  //
  // The hard part of a trip with other people is not where. It is which of
  // them meant it. "We should go to Japan" has been said in every group chat
  // on earth; the useful question is who went past saying it.
  //
  // This reads a conversation you paste in. It does not go and find one: the
  // app never touches a message store, and what gets read is what you chose
  // to put in the box. That is deliberate - see the note in the panel.

  "POST /api/crew": async (body) => {
    const s = load();
    const text = clean(body.text, 24000);
    if (!text) throw new HttpError(400, "Paste a conversation and this can read who is up for what.", "NO_TEXT");
    if (!hasKey()) throw new HttpError(400, "Add an API key in Settings and this can read it.", "NO_KEY");

    const read = await structured({
      what: "crew",
      effort: "medium",
      system: P.CREW_SYSTEM,
      user: P.crewPrompt({ text, today: today() }),
      schema: CREW_SCHEMA,
      maxTokens: 3000,
    });

    const FIRMNESS = new Set(["mentioned", "keen", "planning"]);
    s.crew = {
      reading: clean(read.reading, 400),
      together: clean(read.together, 300),
      people: (read.people || []).slice(0, 40).map((p) => ({
        who: clean(p.who, 80),
        upFor: clean(p.upFor, 160),
        firmness: FIRMNESS.has(p.firmness) ? p.firmness : "mentioned",
        when: clean(p.when, 120),
        blockers: clean(p.blockers, 200),
        said: clean(p.said, 300),
      })).filter((p) => p.who),
      at: new Date().toISOString(),
    };
    save();
    return { crew: s.crew };
  },

  /**
   * One thing worth saying about each person you travel with.
   *
   * The crew read tells you who said what. This turns that into something
   * actionable per person, by holding what each of them said against what you
   * actually have - trips, weekends, the map, and the months your calendar has
   * room in.
   *
   * The model supplies the reading and the months they named. It does not
   * supply the arithmetic: whether those months are months you can travel in
   * is worked out here, against real dates, because that is the half that can
   * be checked and the half a plausible sentence can quietly get wrong.
   */
  "POST /api/crew/nudges": async () => {
    const s = load();
    const people = s.crew?.people || [];
    if (!people.length)
      throw new HttpError(400, "Read a conversation first — there's nobody to say anything about.", "NO_CREW");
    if (!hasKey()) throw new HttpError(400, "Working out what to say about each person needs an API key.", "NO_KEY");

    const map = buildMap();
    const live = liveTrips(s);
    const from = today().slice(0, 7);

    const read = await structured({
      what: "nudges",
      system: P.NUDGE_SYSTEM,
      user: P.nudgePrompt({
        today: today(),
        home: s.home?.name || "",
        crew: people,
        trips: live.map((t) => `${t.destination}${t.itinerary?.tripLength ? ` (${t.itinerary.tripLength})` : ""}`),
        weekends: (s.weekends?.weekends || []).slice(0, 6).map((w) => `${w.name}, ${w.friday}`),
        places: map.pins.filter((p) => p.kind !== "stay" && p.kind !== "home").slice(0, 40).map((p) => p.name),
        months: (s.calendar?.windows || [])
          .slice(0, 12)
          .map((w) => `${w.from} to ${w.to} (${w.days} days)`),
      }),
      schema: NUDGE_SCHEMA,
      maxTokens: 4000,
      effort: "medium",
    });

    // A nudge about somebody who is not in the crew is dropped rather than
    // shown: the whole thing rests on these being people who said something.
    const byName = new Map(people.map((p) => [p.who.toLowerCase(), p]));
    const KINDS = new Set(["trip", "weekend", "place", "nothing"]);
    const URGENCY = new Set(["now", "soon", "someday"]);
    const seen = new Set();

    const nudges = (read.nudges || [])
      .map((n) => {
        const person = byName.get(clean(n.who, 80).toLowerCase());
        if (!person || seen.has(person.who)) return null;
        seen.add(person.who);

        const theirs = monthList(n.months);
        const avoid = monthList(n.avoid);
        const months = overlapMonths({ from, count: 12, calendar: s.calendar, theirs, avoid });
        const best = bestMonth(months);
        const kind = KINDS.has(n.fitsKind) ? n.fitsKind : "nothing";

        return {
          who: person.who,
          headline: clean(n.headline, 220),
          because: clean(n.because, 400),
          fits: { kind: kind === "nothing" ? "nothing" : kind, name: kind === "nothing" ? "" : clean(n.fitsName, 160) },
          urgency: URGENCY.has(n.urgency) ? n.urgency : "someday",
          firmness: person.firmness,
          // Their side, as read, kept separate from what was made of it.
          theirs,
          avoid,
          months,
          best: best ? { month: best.month, said: best.said, freeDays: best.freeDays, why: best.why, reads: describeMonth(best) } : null,
        };
      })
      .filter(Boolean)
      .filter((n) => n.headline)
      .sort((a, b) => RANK[a.urgency] - RANK[b.urgency]);

    // What was already seen and pencilled survives a re-read: those are yours,
    // not the model's.
    const before = s.nudges || {};
    s.nudges = {
      people: nudges,
      seen: pick(before.seen || {}, nudges.map((n) => n.who)),
      pencilled: pick(before.pencilled || {}, nudges.map((n) => n.who)),
      at: new Date().toISOString(),
    };
    save();
    return { nudges: s.nudges, unread: unreadNudges(s.nudges) };
  },

  /** Read. One person, or all of them. */
  "POST /api/crew/nudges/seen": (body) => {
    const s = load();
    if (!s.nudges) throw new HttpError(404, "There is nothing to mark.", "NO_NUDGES");
    const now = new Date().toISOString();
    const who = clean(body.who, 80);
    if (who) {
      if (!s.nudges.people.some((n) => n.who === who)) throw new HttpError(404, "No such person.", "NO_PERSON");
      s.nudges.seen[who] = now;
    } else {
      for (const n of s.nudges.people) s.nudges.seen[n.who] = now;
    }
    save();
    return { nudges: s.nudges, unread: unreadNudges(s.nudges) };
  },

  /**
   * The month you are actually aiming for with one person.
   *
   * This is the interaction the picture answers to: picking a month is a
   * decision about a person, so it is kept against that person and the bands
   * redraw around it.
   */
  "POST /api/crew/nudges/pencil": (body) => {
    const s = load();
    if (!s.nudges) throw new HttpError(404, "There is nothing to pencil in.", "NO_NUDGES");
    const who = clean(body.who, 80);
    const nudge = s.nudges.people.find((n) => n.who === who);
    if (!nudge) throw new HttpError(404, "No such person.", "NO_PERSON");

    const month = clean(body.month, 7);
    if (month) {
      if (!nudge.months.some((m) => m.month === month))
        throw new HttpError(400, "That month isn't in the year being looked at.", "BAD_MONTH");
      s.nudges.pencilled[who] = month;
    } else {
      delete s.nudges.pencilled[who]; // taking it back is a decision too
    }
    save();
    return { nudges: s.nudges, unread: unreadNudges(s.nudges) };
  },

  "DELETE /api/crew/nudges": () => {
    const s = load();
    s.nudges = null;
    save();
    return { nudges: null, unread: 0 };
  },

  // Read once, kept until you replace it. Nothing of the conversation itself
  // is stored - only what it said about who is going.
  "DELETE /api/crew": () => {
    const s = load();
    s.crew = null;
    save();
    return { crew: null };
  },

  // A reading of the map as a whole: what the pins add up to, rather than what any one says.
  // The order to actually do these in. The calendar half is arithmetic - season
  // months plus the longest booking lead decide the earliest date each trip can
  // still run - and the model orders and explains within that.
  "POST /api/trips/order": async () => {
    const s = load();
    const planned = liveTrips(s).filter((t) => t.itinerary);
    if (planned.length < 2)
      throw new HttpError(400, "Plan at least two trips and there'll be an order to find.", "TOO_FEW");

    const today = todayDate();
    const rows = planned.map((t) => {
      const bookings = bookingsFor(t);
      const lead = Math.max(0, ...bookings.map((b) => leadDays(parseLead(b.whenToBook))));
      const months = monthsIn(t.itinerary.season);
      const base = (t.itinerary.basecamps || []).find((b) => validCoords(b.lat, b.lng));
      return {
        id: t.id,
        title: tripTitle(t),
        destination: t.destination,
        headline: t.itinerary.headline,
        season: t.itinerary.season,
        tripLength: t.itinerary.tripLength,
        lat: base?.lat, lng: base?.lng,
        months,
        leadDays: lead,
        nextFeasible: nextFeasible(months, lead, today),
        permits: bookings.filter((b) => b.kind === "permit" && !b.bookedAt).map((b) => b.item),
        overdue: bookings.filter((b) => !b.bookedAt && b.deadline && daysUntil(b.deadline, today) < 0).length,
      };
    });

    const order = hasKey()
      ? await structured({
      what: "order",
          effort: "medium",
          system: P.ORDER_SYSTEM,
          user: P.orderPrompt({
            trips: rows,
            taste: s.profile.taste,
            derived: s.profile.derived,
            cache: s.cache,
            today: today.toISOString().slice(0, 10),
          }),
          schema: ORDER_SCHEMA,
          maxTokens: 8000,
        })
      : offlineOrder(rows);

    // The model returns positions and reasons; the facts stay ours.
    //
    // It is handed a numbered list and answers with numbers, so the ids never
    // make the round trip. An id that came back wrong used to cost a trip its
    // place and its reason silently - it just appeared at the bottom with
    // nothing said about it, which reads as a judgement rather than a slip.
    const at = (n) => rows[Number(n) - 1] || null;
    const seen = new Set();
    const ranked = [];
    for (const item of order.order || []) {
      const row = at(item.trip);
      if (!row || seen.has(row.id)) continue;
      seen.add(row.id);
      const pair = at(item.pairWith);
      ranked.push({ ...row, why: item.why, pairWith: pair && pair.id !== row.id ? pair.id : null });
    }
    // Anything the model dropped still belongs to them, so it goes on the end.
    for (const row of rows) if (!seen.has(row.id)) ranked.push({ ...row, why: "", pairWith: null });

    s.tripOrder = {
      headline: order.headline,
      reading: order.reading,
      waiting: order.waiting,
      offline: Boolean(order.offline),
      at: new Date().toISOString(),
      ranked,
    };
    save();
    return { order: s.tripOrder };
  },

  // --- which three to actually book ---------------------------------------
  //
  // The ordering puts planned trips in sequence. Nothing helped with the step
  // before that: thirty-odd places typed into a list in a burst, and no sense
  // of which is worth turning into a trip. This picks three.

  "POST /api/places/next": async () => {
    const s = load();
    const map = buildMap();
    // Events count here too, and count for more: a place waits, a date does not.
    const wanted = [...map.pins, ...map.unplaced]
      .filter((p) => (p.kind === "want" || p.kind === "event") && !p.visited);
    if (wanted.length < 3)
      throw new HttpError(400, "Add a few more places you want to go and there'll be a choice to make.", "TOO_FEW");

    const tripRegion = new Map(
      map.pins.filter((p) => p.kind === "trip").map((p) => [p.tripId, p.region])
    );
    const planned = liveTrips(s).filter((t) => t.itinerary).map((t) => ({
      id: t.id, destination: t.destination, season: t.itinerary.season,
      region: tripRegion.get(t.id) || null,
    }));

    const picked = hasKey()
      ? await structured({
      what: "next",
          effort: "medium",
          system: P.NEXT_SYSTEM,
          user: P.nextPrompt({
            places: wanted.map((p) => ({
              name: p.name, region: p.region, note: p.yourNote, fromHome: p.fromHome,
              experience: p.experience,
              // An event brings its own calendar, which is the thing the pick
              // is mostly about.
              happens: p.event ? [p.event.when, p.event.actBy && `act by ${p.event.actBy}`].filter(Boolean).join("; ") : "",
            })),
            home: s.home,
            trips: planned,
            taste: s.profile.taste,
            derived: s.profile.derived,
            pastTrips: sortedPastTrips(s),
            today: today(),
          }),
          schema: NEXT_SCHEMA,
          maxTokens: 4000,
        })
      : offlineNext(wanted, planned);

    // The model returns line numbers and reasons; the places stay ours.
    const at = (n) => (Number.isInteger(n) && n >= 1 && n <= wanted.length ? wanted[n - 1] : null);
    const seen = new Set();
    const picks = [];
    for (const pick of picked.picks || []) {
      const place = at(pick.n);
      if (!place || seen.has(place.id)) continue;
      seen.add(place.id);
      picks.push({
        id: place.id, name: place.name, region: place.region,
        why: pick.why || "", when: pick.when || "",
        pairsWith: at(pick.pairsWith)?.name || null,
      });
      if (picks.length === 3) break;
    }
    // A model that returned fewer than three ids anyone recognises still owes
    // an answer. It happened once in testing - three real places came back
    // with ids that matched nothing - and padding with bare names produced
    // three picks carrying no reason at all, which reads as broken rather
    // than as degraded. The offline picker at least says why.
    if (picks.length < 3) {
      const spare = offlineNext(wanted, planned);
      for (const pick of spare.picks) {
        if (picks.length === 3) break;
        const place = at(pick.n);
        if (!place || seen.has(place.id)) continue;
        seen.add(place.id);
        picks.push({
          id: place.id, name: place.name, region: place.region,
          why: pick.why, when: "", pairsWith: null,
        });
      }
    }

    s.nextUp = {
      reading: picked.reading || "",
      holdOff: picked.holdOff || "",
      offline: Boolean(picked.offline),
      at: new Date().toISOString(),
      picks,
    };
    save();
    return { nextUp: s.nextUp };
  },
};

export default routes;

// --- what to say about each person ------------------------------------------

const RANK = { now: 0, soon: 1, someday: 2 };

/** Only real months, and only ones worth carrying. */
const monthList = (v) =>
  (Array.isArray(v) ? v : [])
    .map((m) => clean(m, 7))
    .filter((m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m))
    .slice(0, 18);

function offlineYear(wanted, months) {
  const slots = [];
  for (let i = 0; i < months.length && i < wanted.length; i++) {
    const place = wanted[i];
    const month = months[i];
    const m = Number(month.slice(5, 7));
    const south = Number.isFinite(place.lat) && place.lat < 0;
    const summerUp = m >= 5 && m <= 9;
    const warm = south ? !summerUp : summerUp;
    slots.push({
      month,
      n: i + 1,
      what: place.name,
      span: "a week",
      why: "Spread out one per month, in the order they are on your map.",
      weather: warm ? "The warmer half of its year" : "The colder half of its year",
      holidays: "",
      doing: "",
      book: "",
      stayIn: place.name,
    });
  }
  return {
    offline: true,
    reading: "One a month, in list order, with nothing behind it but which hemisphere each one is in. Add an API key and this gets thought about properly.",
    leftOut: "",
    slots,
  };
}

function offlineNext(wanted, planned) {
  const plannedRegions = new Set(planned.map((t) => t.region).filter(Boolean));
  const score = (p) => (plannedRegions.has(p.region) ? 2 : 0) + (p.yourNote ? 1 : 0);
  const ranked = [...wanted].sort(
    (a, b) => score(b) - score(a) || String(a.id).localeCompare(String(b.id))
  );
  return {
    offline: true,
    reading: "Nearest to what you are already planning first, then the ones you bothered to write something about. Add an API key and this gets thought about properly.",
    holdOff: "",
    picks: ranked.slice(0, 3).map((p) => ({
      n: wanted.indexOf(p) + 1,
      why: plannedRegions.has(p.region)
        ? `Same part of the world as a trip you are already planning.`
        : p.yourNote ? "You wrote a note against this one." : "Longest on the list without being looked at.",
      when: "",
      pairsWith: 0,
    })),
  };
}

function offlineOrder(rows) {
  const sorted = [...rows].sort((a, b) => {
    if (!a.nextFeasible) return 1;
    if (!b.nextFeasible) return -1;
    return a.nextFeasible.start.localeCompare(b.nextFeasible.start);
  });
  const slipped = sorted.filter((r) => r.nextFeasible?.missedThisYear).length;
  return {
    offline: true,
    headline: "In date order",
    reading: "Soonest first, by season and how far ahead each one has to be booked. Add an API key and this gets read properly.",
    waiting: slipped ? `${slipped} ${slipped === 1 ? "trip has" : "trips have"} already missed this year's window.` : "",
    // Positions in the list handed to the model, the same as the online path
    // reads, so both answers are unpacked by one piece of code.
    order: sorted.map((r) => ({ trip: rows.indexOf(r) + 1, why: "", pairWith: 0 })),
  };
}
