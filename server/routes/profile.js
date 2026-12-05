// Routes for who you are as a traveller: taste and the profile drawn from it,
// the feed, what the planner has learned, the trips you have taken, the
// résumé, and the plain facts of your life that bound a trip.
import { randomUUID } from "node:crypto";
import { load, save } from "../store.js";
import { structured, hasKey } from "../claude.js";
import { PROFILE_SCHEMA, FEED_SCHEMA, ACTIVITIES_SCHEMA, RESUME_SCHEMA, PLACE_BRIEF_SCHEMA } from "../schemas.js";
import * as P from "../prompts.js";
import { fetchPhoto, fetchPlacePhotos, photoEmbed } from "../photos.js";
import { routeSvg } from "../mapsvg.js";
import { exportSlug, resumeDocument, resumeMarkdown, placeBriefDocument } from "../export.js";
import { resumeStats, offlineResume } from "../resume.js";
import { tidyNow } from "../tidy.js";
import { today } from "../calendar.js";
import { daysBetween, isDate } from "../days.js";
import { offlineProfile, offlineFeed } from "../offline.js";

import { Raw, HttpError, clean, cleanList, clamp, validCoords, stripBadCoords, MONTH, thisMonth, sortedPastTrips, publicCache, undoSlot } from "../kernel.js";
import { checkFacts } from "../trips.js";
import { buildMap, mapForReading } from "../map.js";
import { kmBetween } from "../course.js";
import { kitFromPlans } from "../../public/lib.js";

const COMPANY = ["solo", "partner", "friends", "family", "work"];
const RETURN = ["yes", "maybe", "no"];

// A logged trip from the form. The form always sends every field, so this
// builds the whole record rather than merging into the old one.
function readPastTrip(body, s) {
  const destination = clean(body.destination, 160);
  if (!destination) throw new HttpError(400, "Where did you go?", "NO_DESTINATION");

  const when = String(body.when ?? "").trim();
  if (when && !MONTH.test(when)) throw new HttpError(400, "When should be a month, like 2024-05", "BAD_WHEN");
  if (when && when > thisMonth()) throw new HttpError(400, "That month hasn't happened yet. Log it once you've been.", "BAD_WHEN");

  const optionalInt = (value, lo, hi, message, code) => {
    if (value === "" || value == null) return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new HttpError(400, message, code);
    return n;
  };

  return {
    destination,
    when: when || null,
    days: optionalInt(body.days, 1, 365, "Days should be a whole number from 1 to 365", "BAD_DAYS"),
    rating: optionalInt(body.rating, 1, 5, "Rating should be from 1 to 5", "BAD_RATING"),
    with: COMPANY.includes(body.with) ? body.with : null,
    wouldReturn: RETURN.includes(body.wouldReturn) ? body.wouldReturn : null,
    loved: clean(body.loved, 1000),
    didntWork: clean(body.didntWork, 1000),
    notes: clean(body.notes, 2000),
    plannedTripId: s.trips.some((t) => t.id === body.plannedTripId) ? body.plannedTripId : null,
  };
}

const routes = {

  "POST /api/taste": async (body) => {
    const s = load();
    s.profile.taste = {
      music: cleanList(body.music),
      film: cleanList(body.film),
      books: cleanList(body.books),
      activities: cleanList(body.activities),
      places: cleanList(body.places),
      notes: clean(body.notes, 4000),
    };
    save();
    return await routes["POST /api/profile/derive"]();
  },

  "POST /api/profile/derive": async () => {
    const s = load();
    const taste = s.profile.taste;
    const any =
      taste.music.length + taste.film.length + taste.books.length +
      (taste.activities || []).length + taste.places.length + (taste.notes ? 1 : 0);
    if (!any) throw new HttpError(400, "Add at least a few things you love first.", "NO_TASTE");

    const derived = hasKey()
      ? await structured({
      what: "profile",
          system: P.PROFILE_SYSTEM,
          user: P.profilePrompt(taste),
          schema: PROFILE_SCHEMA,
          maxTokens: 8000,
        })
      : offlineProfile(taste);

    // Structured outputs can't enforce numeric bounds, so enforce them here.
    for (const a of derived.axes || []) a.score = clamp(Math.round(Number(a.score) || 0), 0, 100);
    s.profile.derived = derived;
    s.profile.derivedAt = new Date().toISOString();
    // A new reading of their taste invalidates the old feed - but not what was
    // kept from it. Emptying it took the cards they had saved with it, which
    // are the places on their map and bucket list, and forgot every place
    // already shown, so ones they had turned down could come round again.
    const saved = new Set(s.signals.filter((x) => x.action === "saved").map((x) => x.slug));
    s.feed.cards = s.feed.cards.filter((c) => saved.has(c.slug));
    s.feed.daily = null;
    save();
    return { profile: s.profile };
  },

  "POST /api/feed": async (body) => {
    const s = load();
    if (!s.profile.derived) throw new HttpError(400, "Build your taste profile first.", "NO_PROFILE");
    const count = Math.min(Math.max(Number(body.count) || 6, 1), 10);
    const { cards, offline } = await drawCards(s, { count, lens: clean(body.lens, 300) });
    return { cards, offline, exhausted: cards.length === 0 };
  },

  // Today's picks: a few cards drawn once a day, on top of the feed that keeps
  // going. Asked for again the same day, it answers from what it already drew.
  // The day is the caller's, since "today" is wherever they are - but only
  // within a day of the server's, so a made-up date can't buy another batch.
  "POST /api/feed/daily": async (body) => {
    const s = load();
    if (!s.profile.derived) throw new HttpError(400, "Build your taste profile first.", "NO_PROFILE");
    const here = today();
    const asked = clean(body.date, 10);
    const date = isDate(asked) && Math.abs(daysBetween(here, asked)) <= 1 ? asked : here;
    const picks = () => s.feed.cards.filter((c) => c.dailyOn === date);

    if (s.feed.daily?.date === date) return { date, cards: picks(), fresh: false };
    // Two windows opening at once must not each pay for a batch.
    if (!dailyRuns.has(s)) {
      dailyRuns.set(s, (async () => {
        const { cards } = await drawCards(s, { count: 3, daily: date });
        for (const c of cards) c.dailyOn = date;
        s.feed.daily = { date, at: new Date().toISOString() };
        save();
      })().finally(() => dailyRuns.delete(s)));
    }
    await dailyRuns.get(s);
    return { date, cards: picks(), fresh: true };
  },

  /**
   * What you'd do there, for cards drawn before cards said.
   *
   * Cards were asked for activities once the feed card showed them; the ones
   * already in a feed had none, and showed their best day in that place
   * instead. One call fills in up to forty at a time, from what each card
   * already says. A card the answer missed is simply left as it was.
   */
  "POST /api/feed/activities": async () => {
    const s = load();
    // Two asking at once - the Feed opening in two windows - share one run
    // and one bill, the way today's picks do.
    if (!activitiesRuns.has(s)) {
      activitiesRuns.set(s, fillActivities(s).finally(() => activitiesRuns.delete(s)));
    }
    return activitiesRuns.get(s);
  },

  // A picture of a feed card's place, looked for once. A place Wikipedia has
  // no usable photograph of is remembered as null, so it isn't asked again;
  // one it couldn't be reached for is not, so it is.
  "POST /api/feed/:slug/photo": async (_body, { slug }) => {
    const s = load();
    const card = s.feed.cards.find((c) => c.slug === slug);
    if (!card) throw new HttpError(404, "No such card", "NO_CARD");
    if (card.photo !== undefined) return { photo: card.photo, cached: true };

    let photo;
    try {
      photo = await fetchPhoto([card.name, card.country].filter(Boolean).join(", "));
    } catch (err) {
      throw new HttpError(502, `Couldn't reach Wikipedia for a picture: ${err.message}`, "NO_PHOTOS");
    }
    card.photo = photo ? { ...photo, subject: card.name } : null;
    save();
    return { photo: card.photo, cached: false };
  },

  /**
   * The brief on a kept card: a short, photographed piece on what going would
   * be like, to decide from. The page asks for one when a card is put on the
   * bucket list, as a job, so it is waiting by the time anyone opens it.
   * Asked for again, it is written again.
   */
  "POST /api/feed/:slug/brief": async (_body, { slug }) => {
    const s = load();
    const card = s.feed.cards.find((c) => c.slug === slug);
    if (!card) throw new HttpError(404, "No such card", "NO_CARD");
    // Two clicks, or two windows, share one run and one bill.
    const runs = briefRuns.get(s) || new Map();
    briefRuns.set(s, runs);
    if (!runs.has(slug)) runs.set(slug, writePlaceBrief(s, card).finally(() => runs.delete(slug)));
    await runs.get(slug);
    return { card };
  },

  // The brief as a page: in the app for reading and printing, and as one
  // self-contained file, pictures inside it, to keep or send.
  "GET /api/feed/:slug/preview.html": (_body, { slug }) => placeBriefFile(slug, { standalone: false }),
  "GET /api/feed/:slug/export.html": (_body, { slug }) => placeBriefFile(slug, { standalone: true }),

  "POST /api/feed/signal": (body) => {
    const s = load();
    const slug = clean(body.slug, 120);
    // "later" is for undecided: kept aside without going on the bucket list.
    const action = ["saved", "later", "dismissed", "cleared"].includes(body.action) ? body.action : null;
    if (!slug || !action) throw new HttpError(400, "Need a slug and an action");
    s.signals = s.signals.filter((x) => x.slug !== slug);
    if (action !== "cleared") s.signals.push({ slug, action, at: new Date().toISOString() });
    save();
    return { signals: s.signals };
  },

  /**
   * Merge what it remembers: repeats folded into one line, lines a newer one
   * contradicts dropped with a reason. The list before is kept for one undo.
   */
  "POST /api/cache/tidy": async () => {
    const s = load();
    if ((s.cache.learnings || []).length < 2) throw new HttpError(400, "There's nothing to tidy yet.", "TOO_FEW");
    const out = await tidyNow();
    if (!out) throw new HttpError(409, "What it remembers changed while it was tidying. Try again.", "TIDY_STALE");
    return {
      cache: publicCache(s.cache), before: out.before, after: out.after, merged: out.merged,
      dropped: out.dropped.map((d) => ({ text: d.text, why: d.why })), offline: !hasKey(),
    };
  },

  "POST /api/cache/tidy/undo": () => {
    const s = load();
    const was = s.cache.learningsBefore;
    if (!was?.learnings) throw new HttpError(404, "There's no tidy to undo.", "NO_TIDY");
    s.cache.learnings = was.learnings;
    delete s.cache.learningsBefore;
    // Counted from the list put back, so a tidy undone is not redone on its
    // own after the very next plan.
    if (s.cache.lastTidy) s.cache.lastTidy = { ...s.cache.lastTidy, after: was.learnings.length, undone: true };
    save();
    return { cache: publicCache(s.cache) };
  },

  "POST /api/cache/forget": (body) => {
    const s = load();
    const text = clean(body.text, 400);
    const gone = s.cache.learnings.find((l) => l.text === text) || null;
    s.cache.learnings = s.cache.learnings.filter((l) => l.text !== text);
    save();
    return { cache: publicCache(s.cache), forgotten: gone };
  },

  /**
   * Drop a constraint it settled on. These go into every plan as fact -
   * "travels without a car", "can't take more than nine days" - and one that
   * stopped being true had no way out but erasing everything.
   */
  "POST /api/cache/constraint/forget": (body) => {
    const s = load();
    const key = clean(body?.key, 120);
    if (!key || !(key in (s.cache.constraints || {}))) throw new HttpError(404, "That isn't one of its constraints.", "NO_CONSTRAINT");
    const was = s.cache.constraints[key];
    delete s.cache.constraints[key];
    save();
    return { cache: publicCache(s.cache), forgotten: { key, value: was } };
  },

  /** Put back a constraint just dropped. */
  "POST /api/cache/constraint/remember": (body) => {
    const s = load();
    const key = clean(body?.key, 120);
    const value = clean(body?.value, 400);
    if (!key || !value) throw new HttpError(400, "Nothing to put back.", "NO_CONSTRAINT");
    s.cache.constraints = { ...(s.cache.constraints || {}), [key]: value };
    save();
    return { cache: publicCache(s.cache) };
  },

  /** Put back a learning just forgotten - the undo for a one-click Forget. */
  "POST /api/cache/remember": (body) => {
    const s = load();
    const text = clean(body?.learning?.text, 400);
    if (!text) throw new HttpError(400, "Nothing to put back.", "NO_TEXT");
    if (!s.cache.learnings.some((l) => l.text === text)) {
      // Only the fields a learning has: this is put into every prompt, so
      // whatever else the client sends is not kept.
      const at = Number.isFinite(Date.parse(body.learning.at)) ? new Date(body.learning.at).toISOString() : new Date().toISOString();
      const back = { text, source: clean(body.learning.source, 200), at };
      if (body.learning.pinned === true) back.pinned = true;
      s.cache.learnings.push(back);
    }
    save();
    return { cache: publicCache(s.cache) };
  },

  /** Keep a learning in every plan, whatever else is newer - or stop. */
  "POST /api/cache/pin": (body) => {
    const s = load();
    const text = clean(body?.text, 400);
    const l = s.cache.learnings.find((x) => x.text === text);
    if (!l) throw new HttpError(404, "That isn't something it remembers.", "NO_LEARNING");
    if (body.pinned) l.pinned = true;
    else delete l.pinned;
    save();
    return { cache: publicCache(s.cache) };
  },

  /**
   * Trips found in a Google Maps Timeline export (read in the page, by
   * public/timeline.js), named and checked before any is logged: each gets
   * the name of the nearest place already known - a pin, a plan's base, a
   * card - or the names the file carried, and is marked if a trip that month,
   * near there, is already logged.
   */
  "POST /api/past-trips/timeline": (body) => {
    const s = load();
    const found = (Array.isArray(body?.trips) ? body.trips : []).slice(0, 200)
      .filter((t) => validCoords(t?.lat, t?.lng) && /^\d{4}-\d{2}-\d{2}$/.test(String(t?.start)));
    const known = mapForReading().pins.filter((p) => validCoords(p.lat, p.lng) && p.name && p.kind !== "home");
    const logged = s.pastTrips.map((p) => ({ when: p.when, at: s.geo[`past:${p.id}`] || null, destination: p.destination }));
    return {
      trips: found.map((t) => {
        let near = null;
        for (const p of known) {
          const km = kmBetween(t, p);
          if (km <= 120 && (!near || km < near.km)) near = { km, name: p.name };
        }
        const filed = cleanList(t.names, 4);
        const when = String(t.start).slice(0, 7);
        const already = logged.find((p) => p.when === when && (!p.at || kmBetween(p.at, t) <= 150));
        return {
          start: t.start, end: clean(t.end, 10), days: Number(t.days) || null, lat: Number(t.lat), lng: Number(t.lng), km: Number(t.km) || null,
          name: near?.name || filed[0] || `Near ${Math.abs(t.lat).toFixed(1)}°${t.lat >= 0 ? "N" : "S"} ${Math.abs(t.lng).toFixed(1)}°${t.lng >= 0 ? "E" : "W"}`,
          named: near ? "map" : filed.length ? "file" : "none",
          already: already ? already.destination : null,
        };
      }),
    };
  },

  /** The trips chosen from a Timeline export, logged together, each where it was on the map. */
  "POST /api/past-trips/bulk": (body) => {
    const s = load();
    const now = new Date().toISOString();
    let added = 0;
    for (const t of (Array.isArray(body?.trips) ? body.trips : []).slice(0, 200)) {
      const fields = readPastTrip({ destination: t.destination, when: t.when, days: t.days }, s);
      const id = randomUUID();
      s.pastTrips.push({ id, ...fields, source: "timeline", createdAt: now });
      if (validCoords(t.lat, t.lng)) s.geo[`past:${id}`] = { lat: Number(t.lat), lng: Number(t.lng), source: "timeline" };
      added++;
    }
    save();
    return { added, pastTrips: sortedPastTrips(s) };
  },

  // Create or update a trip actually taken. With an id it replaces that entry's fields.
  "POST /api/past-trips": (body) => {
    const s = load();
    const id = clean(body.id, 80);
    const existing = id ? s.pastTrips.find((p) => p.id === id) : null;
    if (id && !existing) throw new HttpError(404, "No such logged trip", "NO_PAST_TRIP");
    const fields = readPastTrip(body, s);
    const now = new Date().toISOString();
    if (existing) {
      // A different place makes any placed or dragged map position meaningless.
      if (fields.destination !== existing.destination) delete s.geo[`past:${existing.id}`];
      Object.assign(existing, fields, { updatedAt: now });
    } else {
      s.pastTrips.push({ id: randomUUID(), ...fields, createdAt: now });
    }
    save();
    return { pastTrips: sortedPastTrips(s) };
  },

  "DELETE /api/past-trips/:id": (_body, { id }) => {
    const s = load();
    const gone = s.pastTrips.find((p) => p.id === id);
    if (!gone) throw new HttpError(404, "No such logged trip", "NO_PAST_TRIP");
    s.pastTrips = s.pastTrips.filter((p) => p.id !== id);
    // Kept, with where it sat on the map and what was written about it, so
    // deleting a log is a click you can take back rather than one you're asked about.
    undoSlot().past = { entry: gone, geo: s.geo[`past:${id}`], note: s.notes[`past:${id}`], at: Date.now() };
    delete s.geo[`past:${id}`];
    delete s.notes[`past:${id}`];
    save();
    return { pastTrips: sortedPastTrips(s), undoable: true, name: gone.destination || "that log" };
  },

  "POST /api/past-trips/undelete": () => {
    const s = load();
    const slot = undoSlot();
    const last = slot.past;
    if (!last) throw new HttpError(404, "There is no log to put back.", "NOTHING_TO_UNDO");
    s.pastTrips.push(last.entry);
    if (last.geo !== undefined) s.geo[`past:${last.entry.id}`] = last.geo;
    if (last.note !== undefined) s.notes[`past:${last.entry.id}`] = last.note;
    slot.past = null;
    save();
    return { restored: true, name: last.entry.destination || "that log", pastTrips: sortedPastTrips(s) };
  },

  // The travel résumé: counted from the record, written around those numbers.
  "POST /api/resume": async () => {
    const s = load();
    if (!(s.pastTrips || []).length)
      throw new HttpError(400, "Log a trip you've taken first - the résumé is built from your record.", "NO_TRIPS");

    const stats = resumeStats(s);
    const resume = hasKey()
      ? {
          ...(await structured({
      what: "resume",
            system: P.RESUME_SYSTEM,
            user: P.resumePrompt({
              stats,
              taken: sortedPastTrips(s),
              taste: s.profile.taste,
              derived: s.profile.derived,
              cache: s.cache,
            }),
            schema: RESUME_SCHEMA,
            maxTokens: 16000,
          })),
          stats,
        }
      : offlineResume(stats);

    // Photographs of the places they rated highest. Wikipedia needs no API key,
    // so the résumé gets pictures even in offline mode.
    const photos = [];
    for (const top of stats.topRated.slice(0, 3)) {
      try {
        const photo = await fetchPhoto(top.destination);
        if (photo && !photos.some((p) => p.sourceUrl && p.sourceUrl === photo.sourceUrl)) {
          photos.push({ ...photo, subject: top.destination, role: photos.length ? "place" : "hero" });
        }
      } catch (err) {
        console.warn(`[resume photos] ${top.destination}: ${err.message}`);
      }
    }

    s.resume = { ...resume, photos, offline: Boolean(resume.offline), at: new Date().toISOString() };
    save();
    return { resume: s.resume };
  },

  "GET /api/resume/export.html": () => resumeFile({ standalone: true }),
  "GET /api/resume/preview.html": () => resumeFile({ standalone: false }),
  "GET /api/resume/export.md": () => {
    const s = load();
    if (!s.resume) throw new HttpError(400, "Build the résumé first", "NO_RESUME");
    return new Raw(resumeMarkdown(s.resume), { contentType: "text/markdown; charset=utf-8", filename: "travel-resume.md" });
  },

  // --- the things that bound a trip -------------------------------------------
  //
  // Taste says where you would like to go. None of it says whether you can.
  // Where you live decides what a cheap flight is, how much leave you have
  // decides how long anything can be, and what you do decides when - a teacher
  // and a contractor between jobs have opposite years.
  //
  // Plain answers, kept as given. Nothing here is inferred from anything else.

  /**
   * Their usual kit: what they bring on every trip, one thing a line. Added
   * to every plan's list of what to bring, and ticked off per plan.
   */
  /** Kinds of kit three or more plans ask for, to start a usual kit from. */
  "GET /api/kit/suggest": () => {
    const s = load();
    const plans = s.trips.filter((t) => !t.archivedAt && t.itinerary && !t.itinerary.offline).map((t) => t.itinerary);
    return { suggest: kitFromPlans(plans, s.kit || []), of: plans.length };
  },

  "POST /api/kit": (body) => {
    const s = load();
    const items = (Array.isArray(body?.items) ? body.items : String(body?.text || "").split("\n"))
      .map((x) => clean(String(x).replace(/^\s*[-*•]\s*/, ""), 120)).filter(Boolean);
    s.kit = [...new Set(items)].slice(0, 40);
    save();
    return { kit: s.kit };
  },

  "POST /api/life": (body) => {
    const s = load();
    const text = (v, n) => clean(v, n);
    const life = {
      livesIn: text(body.livesIn, 160),
      passport: text(body.passport, 120),
      work: text(body.work, 300),
      leave: text(body.leave, 200),
      withWhom: text(body.withWhom, 200),
      constraints: text(body.constraints, 400),
      at: new Date().toISOString(),
    };
    if (!Object.values(life).some((v) => v && v !== life.at))
      throw new HttpError(400, "Answer at least one of them.", "EMPTY");
    s.life = life;

    // Where you live is where you leave from, unless you have already said
    // otherwise by picking a pin. Saying it twice is how the two drift apart.
    if (life.livesIn && !s.home && validCoords(body.lat, body.lng)) {
      s.home = { name: life.livesIn, lat: Number(body.lat), lng: Number(body.lng), at: new Date().toISOString() };
    }
    save();
    return { life: s.life, home: s.home, ...buildMap() };
  },

  "DELETE /api/life": () => {
    const s = load();
    s.life = null;
    save();
    return { life: null };
  },
};

export default routes;

/** An HH:MM the model offered, or nothing. Never a time that is not one. */
const clockOrNothing = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || "").trim()) ? String(v).trim() : "");

/**
 * Ask for `count` more destinations and add the new ones to the feed.
 *
 * Deduped against everything the feed has ever shown, not just this batch, so
 * the infinite scroll and today's picks never offer the same place twice.
 */
async function drawCards(s, { count, lens = "", daily = null }) {
  // Pinned places are already decided, so they are not offered back as cards.
  const pinned = (s.pins || []).filter((p) => p.kind === "want" && p.name).map((p) => p.name);
  const exclude = [...s.feed.seen.slice(-120), ...pinned.slice(-40)];
  const result = hasKey()
    ? await structured({
        what: daily ? "daily picks" : "feed",
        system: P.FEED_SYSTEM,
        user: P.feedPrompt({
          taste: s.profile.taste,
          derived: s.profile.derived,
          cache: s.cache,
          taken: sortedPastTrips(s),
          trips: s.trips,
          signals: s.signals,
          cards: s.feed.cards,
          pins: s.pins,
          notes: s.notes,
          exclude,
          count,
          lens,
          daily,
        }),
        schema: FEED_SCHEMA,
        maxTokens: 16000,
      })
    : offlineFeed({ taste: s.profile.taste, exclude, count });

  const known = new Set(s.feed.cards.map((c) => c.slug));
  const fresh = (result.cards || []).filter((c) => c.slug && !known.has(c.slug));
  for (const c of fresh) {
    stripBadCoords(c);
    c.offline = Boolean(result.offline);
    c.at = new Date().toISOString();
    s.feed.cards.push(c);
    s.feed.seen.push(c.slug);
    if (!s.cache.destinationsSeen.includes(c.name)) s.cache.destinationsSeen.push(c.name);
  }
  save();
  return { cards: fresh, offline: Boolean(result.offline) };
}

// Fills in what you'd do at cards that don't say, one run per store at a time.
const activitiesRuns = new WeakMap();
async function fillActivities(s) {
  const missing = s.feed.cards.filter((c) => !(c.activities || []).length).slice(0, 40);
  if (!missing.length) return { filled: 0, left: 0, cards: [] };
  if (!hasKey()) throw new HttpError(400, "Filling in what you'd do needs an API key.", "NO_KEY");

  const result = await structured({
    what: "activities",
    effort: "medium", // reading a card back, not deciding a trip
    system: P.ACTIVITIES_SYSTEM,
    user: P.activitiesPrompt(missing),
    schema: ACTIVITIES_SCHEMA,
    maxTokens: 8000,
  });

  const bySlug = new Map((result.cards || []).map((c) => [c.slug, c.activities]));
  const filled = [];
  for (const card of missing) {
    const doing = [...new Set((bySlug.get(card.slug) || []).map((a) => clean(a, 48)).filter(Boolean))].slice(0, 5);
    if (!doing.length) continue;
    card.activities = doing;
    filled.push({ slug: card.slug, activities: doing });
  }
  if (filled.length) save();
  const left = s.feed.cards.filter((c) => !(c.activities || []).length).length;
  return { filled: filled.length, left, cards: filled };
}

// Today's picks being drawn, per store, so a second request waits on the first.
// Keyed by the state object, which overlapping requests for one account share.
const dailyRuns = new WeakMap();

async function resumeFile({ standalone }) {
  const s = load();
  if (!s.resume) throw new HttpError(400, "Build the résumé first", "NO_RESUME");
  const sized = (s.resume.photos || [])
    .map(async (p) => ({ ...p, src: standalone ? await photoEmbed(p.id) : `/api/photos/${p.id}?w=1600` }));
  const photos = (await Promise.all(sized)).filter((p) => p.src);
  return new Raw(resumeDocument(s.resume, { photos, taken: sortedPastTrips(s), profile: s.profile.derived }), {
    contentType: "text/html; charset=utf-8",
    filename: standalone ? "travel-resume.html" : null,
  });
}

// --- briefs on kept cards -------------------------------------------------

const briefRuns = new WeakMap();

/**
 * Write the brief for one card and keep it on the card.
 *
 * With a key: the practical facts checked on the web (the same search a plan
 * makes), then the brief written against them, the taste and the record.
 * Without one: what the card already says, labelled as that. Either way the
 * pictures come from Wikipedia, which needs no key: the place's own article
 * for the cover and the spread, and one per moment the brief names.
 */
async function writePlaceBrief(s, card) {
  const place = [card.name, card.country].filter(Boolean).join(", ");
  const from = s.life?.livesIn || s.home?.name || null;
  let brief;
  if (hasKey()) {
    const facts = await checkFacts({ destination: place, card }, s);
    const out = await structured({
      what: "place brief",
      system: P.PLACE_BRIEF_SYSTEM,
      user: P.placeBriefPrompt({
        card, from,
        taste: s.profile.taste,
        derived: s.profile.derived,
        cache: s.cache,
        trips: s.trips,
        taken: sortedPastTrips(s),
        facts: facts?.items,
      }),
      schema: PLACE_BRIEF_SCHEMA,
      maxTokens: 8000,
    });
    out.moments = (out.moments || []).slice(0, 4);
    out.knowBefore = (out.knowBefore || []).slice(0, 5);
    brief = { ...out, facts, offline: false };
  } else {
    brief = offlinePlaceBrief(card);
  }
  brief.photos = await briefPhotos(card, brief);
  brief.at = new Date().toISOString();
  card.placeBrief = brief;
  save();
  return brief;
}

/** A brief from the card alone, for when there is no key. Says so on the page. */
function offlinePlaceBrief(card) {
  return {
    title: card.name,
    dek: card.oneLiner || "",
    pullQuote: "",
    whyYou: card.whyYou || "",
    wrongIf: "",
    moments: card.signatureDay ? [{ title: "A day there", text: card.signatureDay, photoOf: "" }] : [],
    when: (card.bestMonths || []).length ? `Best in ${card.bestMonths.join(", ")}.` : "",
    howLong: card.idealLength || "",
    cost: "",
    gettingThere: "",
    knowBefore: [],
    theCatch: "",
    facts: null,
    offline: true,
  };
}

/**
 * The pictures for a brief, each with the part of the page it belongs to.
 *
 * The cover is the lead picture of the place's article, which is usually the
 * view people know it by; the card's own photo only stands in when that
 * fails, since it is chosen to be recognisable at thumbnail size, not large.
 * Nothing is used twice. A lookup that fails costs a picture, never the brief.
 */
async function briefPhotos(card, brief) {
  const used = new Set();
  const take = (p, extra) => {
    if (!p?.id || used.has(p.id)) return null;
    used.add(p.id);
    return { ...p, subject: p.subject || p.place, ...extra };
  };
  const quietly = async (fn) => { try { return await fn(); } catch (err) { console.warn(`[brief photos] ${card.name}: ${err.message}`); return []; } };

  const out = [];
  const ofPlace = await quietly(() => fetchPlacePhotos(card.name, 5));
  const cover = take(ofPlace[0], { role: "cover" }) || take(card.photo, { role: "cover", caption: card.name });
  if (cover) out.push(cover);
  for (const p of ofPlace.slice(1)) {
    if (out.filter((x) => x.role === "spread").length >= 3) break;
    const spread = take(p, { role: "spread" });
    if (spread) out.push(spread);
  }
  for (const [i, m] of (brief.moments || []).entries()) {
    const subject = String(m.photoOf || "").trim();
    if (!subject) continue;
    const found = await quietly(() => fetchPlacePhotos(subject, 2));
    const p = found.map((x) => take(x, { role: "moment", moment: i, caption: subject })).find(Boolean);
    if (p) out.push(p);
  }
  return out;
}

async function placeBriefFile(slug, { standalone }) {
  const s = load();
  const card = s.feed.cards.find((c) => c.slug === slug);
  if (!card) throw new HttpError(404, "No such card", "NO_CARD");
  if (!card.placeBrief) throw new HttpError(400, "That brief hasn't been written yet", "NO_BRIEF");

  const sized = (card.placeBrief.photos || [])
    .map(async (p) => ({ ...p, src: standalone ? await photoEmbed(p.id) : `/api/photos/${p.id}?w=1600` }));
  const photos = (await Promise.all(sized)).filter((p) => p.src);
  // Where it is, from where you start: the distance is half of deciding. With
  // no home set there is no distance to show, and a lone dot in the sea says
  // nothing the page's first line doesn't, so there is no map.
  const here = validCoords(card.lat, card.lng) ? { lat: card.lat, lng: card.lng, label: card.name } : null;
  const home = s.home && validCoords(s.home.lat, s.home.lng) ? { lat: s.home.lat, lng: s.home.lng, label: s.home.name || "Home" } : null;
  const map = here && home ? routeSvg([home, here], { height: 420, numbered: false }) : "";

  return new Raw(placeBriefDocument(card, { photos, map }), {
    contentType: "text/html; charset=utf-8",
    filename: standalone ? `${exportSlug({ title: card.placeBrief.title || card.name })}-brief.html` : null,
  });
}
