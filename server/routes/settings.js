// Routes for settings and everything kept: the key, the store and its
// backups, background jobs, spend, the calendar, reminders, and the state the
// app opens with.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { copyToFolder, storeGeneration, withoutSecrets, load, save, flush, reset, replaceStore, DATA_DIR, migrateStore, storeTrouble, forgetStoreTrouble, saveTrouble, retrySave, BACKUP_DIR, dailyCopies, readDailyCopy, keepBeforeRestore } from "../store.js";
import { checkKey, hasKey, keyStatus, keyUsable, MODEL } from "../claude.js";
import { currentRates } from "../rates.js";
import { overlaps } from "../nearby.js";
import { buildInfo, forReader, newsSince } from "../build.js";
import { collectLater } from "../later.js";
import * as keychain from "../keychain.js";
import { sweepPhotos } from "../photos.js";
import { monthSpend, readSpend } from "../spend.js";
import { fetchCalendar } from "../fetchcal.js";
import { parseIcs, awayBlocks, dayLoad, freeWindows, dayKey, today } from "../calendar.js";
import { dockDue, toTell, weekNote } from "../reminders.js";
import { kmBetween } from "../course.js";
import { validCoords } from "../kernel.js";

/** Kilometres from home to a plan's first base with a position, or null. */
function fromHome(home, basecamps) {
  if (!home || !validCoords(home.lat, home.lng)) return null;
  const base = (basecamps || []).find((b) => validCoords(b?.lat, b?.lng));
  return base ? kmBetween(home, { lat: Number(base.lat), lng: Number(base.lng) }) : null;
}
import { publicJob, jobFor, jobsFor, cancelJob } from "../jobs.js";

import { Raw, HttpError, clean, sortedPastTrips, keySource, unreadNudges, publicCache } from "../kernel.js";
import { liveTrips, liveOrder, departureTrouble, tripsDue, bookingSummary, tripTitle, departureOffers } from "../trips.js";

/** A key still sitting in the file when there is somewhere better for it. */
const keyCouldMove = () => Boolean(load().settings.apiKey) && keychain.available();

const routes = {
  // --- a copy of the store ---------------------------------------------------
  // Without the key or the calendar address, for the same reason the archive
  // leaves them out: a copy of a store is a thing that travels.
  "GET /api/store/export": () => ({ store: withoutSecrets(load()), exportedAt: new Date().toISOString() }),

  /** Acknowledged, so it stops being said on every load. */
  /**
   * Throw away the picture files nothing refers to any more.
   *
   * Deleting a trip or re-fetching a place leaves its old pictures on disk
   * with nothing pointing at them, and nothing ever collected them.
   */
  "POST /api/photos/sweep": async () => {
    const s = load();
    const keep = storeTrouble() ? null : photosInUse(s);
    if (!keep) {
      throw new HttpError(409, "Some stored data could not be read, so nothing was cleared - the pictures it uses can't be told apart.", "SWEEP_UNSAFE");
    }
    const { removed, bytes } = sweepPhotos(keep);
    return { removed, bytes };
  },

  "POST /api/store/trouble/seen": () => {
    forgetStoreTrouble();
    return { ok: true };
  },

  // Whether what is on screen is on disk yet. Asked a moment after a change,
  // since the write follows the answer; the x-save-failed header carries the news.
  "GET /api/store/saved": () => ({ saved: !saveTrouble() }),

  /** Write the store again now, rather than at the next retry. */
  "POST /api/store/retry": () => {
    const trouble = retrySave();
    if (trouble) throw new HttpError(507, `Still couldn't save: ${trouble.why}`, "SAVE_FAILED");
    return { saved: true };
  },

  "POST /api/store/import": async (body) => {
    if (!body?.store || typeof body.store !== "object")
      throw new HttpError(400, "Send the store as { store: ... }.", "NO_STORE");
    const current = load();
    // Refuse to flatten an account that already has something in it, unless
    // that is plainly what was asked for.
    const occupied = (current.trips?.length || 0) + (current.pastTrips?.length || 0) > 0;
    if (occupied && !body.replace)
      throw new HttpError(409,
        `This account already has ${current.trips?.length || 0} planned and ${current.pastTrips?.length || 0} logged trips. Pass replace: true to overwrite them.`,
        "OCCUPIED");

    const incoming = backupContents(body.store);
    refuseEmptyOver(current, incoming, body.allowEmpty === true);
    const next = migrateStore(incoming);
    // The key is per-install, not per-store: importing somebody's trips must
    // not drag their API key along with them. Nor the calendar, whose address
    // a copy never carries.
    next.settings = { ...next.settings, apiKey: current.settings?.apiKey ?? null, copyFolder: current.settings?.copyFolder ?? null };
    if (!next.calendar?.url) next.calendar = current.calendar ?? null;
    await endShares(next);
    Object.assign(load(), next);
    save();
    return { imported: true, trips: next.trips.length, pastTrips: next.pastTrips.length };
  },

  /**
   * What this has cost so far.
   *
   * Tokens are what is stored; money is worked out here from a price list
   * that will go stale, and the answer says so rather than presenting an
   * estimate as a bill.
   */
  /** The day's exchange rates, for costs side by side; null if none could be had. */
  "GET /api/rates": async () => ({ fx: await currentRates() }),

  /**
   * What changed since the build last opened: the spec's change entries dated
   * after it, said for a reader. The first time there is no record, the last
   * three. Empty once seen for this build.
   */
  "GET /api/whats-new": () => {
    const s = load();
    const b = buildInfo();
    const seen = s.seenBuild || null;
    if (!b.commit || seen?.commit === b.commit) return { news: [], build: publicBuild(b) };
    // The first time, only the newest round: three at once was a wall to read.
    const since = seen?.newsDate ? newsSince(seen.newsDate, b.news) : newsSince(null, b.news).slice(0, 1);
    const { news, more } = forReader(since, { most: seen ? 8 : 6 });
    return { news, more, build: publicBuild(b), firstTime: !seen, keyWorks: keyUsable() };
  },

  /** "What's new" read: not shown again until the next build. */
  "POST /api/whats-new/seen": () => {
    const s = load();
    const b = buildInfo();
    s.seenBuild = { commit: b.commit, newsDate: (b.news || []).map((e) => e.date).sort().at(-1) || null, at: new Date().toISOString() };
    save();
    return { ok: true };
  },

  /** A limit on what a month may cost, in dollars, or null for none. */
  "POST /api/spend/limit": (body) => {
    const s = load();
    const raw = body?.usd;
    const usd = raw === null || raw === "" || raw === undefined ? null : Number(raw);
    if (usd !== null && !(Number.isFinite(usd) && usd > 0 && usd <= 10000))
      throw new HttpError(400, "A limit is a number of dollars above zero, or empty for no limit.", "BAD_LIMIT");
    s.settings.spendLimit = usd === null ? null : Math.round(usd * 100) / 100;
    save();
    return { spendLimit: s.settings.spendLimit, spentThisMonth: monthSpend(s.spend, new Date().toISOString().slice(0, 7)) };
  },

  "GET /api/spend": () => readSpend(load().spend, MODEL) || { calls: 0 },

  // --- background jobs -----------------------------------------------------
  // A slow route asked for with ?async=1 starts one of these and answers at
  // once; these say how it is going, and stop it.
  "GET /api/jobs": () => ({ jobs: jobsFor(jobOwner()).map(publicJob) }),

  "GET /api/jobs/:id": (_body, { id }) => {
    const job = jobFor(id, jobOwner());
    if (!job) throw new HttpError(404, "No such job", "NO_JOB");
    return { job: publicJob(job) };
  },

  "DELETE /api/jobs/:id": (_body, { id }) => {
    const job = jobFor(id, jobOwner());
    if (!job) throw new HttpError(404, "No such job", "NO_JOB");
    cancelJob(job);
    return { job: publicJob(job) };
  },

  "DELETE /api/spend": () => {
    const s = load();
    s.spend = null;
    save();
    return { calls: 0 };
  },

  "GET /api/state": async (_body, _params, query) => {
    const s = load();
    // The feed's cards are two thirds of this answer (141 KB of 210 on the Mac
    // app's store) and change only when the feed does; the page says which it
    // has, and gets them again only when they have moved.
    const tag = feedTag(s.feed);
    const feedSame = Boolean(query?.feedTag) && query.feedTag === tag;
    // Once for every trip: the offers are fitted around each other.
    const offers = departureOffers(s);
    // Plans set aside until a day that has come are put back, whole.
    const day = new Date().toISOString().slice(0, 10);
    const back = s.trips.filter((t) => t.archivedAt && t.backOn && t.backOn <= day);
    for (const t of back) { t.archivedAt = null; delete t.backOn; t.touchedAt = new Date().toISOString(); }
    if (back.length) save();
    const live = liveTrips(s);
    return {
      hasKey: hasKey(),
      keyState: keyStatus(),
      keySource: keySource(),
      keyCouldMove: keyCouldMove(),
      model: MODEL,
      storePath: path.join(DATA_DIR, "store.json"),
      profile: s.profile,
      feed: feedSame ? undefined : s.feed,
      feedTag: tag,
      feedSame,
      signals: s.signals,
      pastTrips: sortedPastTrips(s),
      resume: s.resume,
      mapInsight: s.mapInsight,
      nextUp: s.nextUp || null,
      home: s.home || null,
      crew: s.crew || null,
      nudges: s.nudges || null,
      unreadNudges: unreadNudges(s.nudges),
      storeTrouble: storeTrouble(),
      spend: readSpend(s.spend, MODEL),
      // The monthly limit and this month so far, for Settings to show against each other.
      spendLimit: s.settings.spendLimit ?? null,
      // Which build is running, and when it was made: Settings says so, so a
      // build left behind main is noticed.
      build: publicBuild(buildInfo()),
      keySince: s.keyTrouble && keyStatus() !== "ok" ? s.keyTrouble.since : null,
      spentThisMonth: monthSpend(s.spend, new Date().toISOString().slice(0, 7)),
      year: s.year || null,
      calendar: publicCalendar(s.calendar),
      life: s.life || null,
      kit: s.kit || [],
      copyFolder: s.settings.copyFolder || null,
      weekends: s.weekends || null,
      tripOrder: liveOrder(s),
      due: tripsDue(s),
      handPins: s.pins.length, // the one pin source the rest of this payload can't show
      cache: publicCache(s.cache),
      // Sent to be answered later at half price, and not back yet.
      untouchedNotNow: s.untouchedNotNow || null,
      awayAsked: s.awayAsked || [], // calendar blocks already asked about: "from|what"
      myOrder: s.myOrder || null, // the undated plans as "This or that" left them
      later: (s.later || []).map((l) => ({ kind: l.kind, at: l.at, tripId: l.tripId || null })),
      trips: s.trips.map((t) => ({
        id: t.id,
        slug: t.slug || null,
        departure: t.departure || null,
        title: tripTitle(t),
        destination: t.destination,
        source: t.source || "feed",
        // Their own first words, for a trip left half-started: what it was meant to be.
        said: t.status !== "planned" ? String(t.description || t.qa?.[0]?.answer || "").slice(0, 200) || null : null,
        answered: t.status !== "planned" ? (t.qa || []).length : null,
        status: t.status,
        createdAt: t.createdAt,
        round: t.round,
        offline: Boolean(t.itinerary?.offline),
        scheduled: Boolean(t.schedule),
        departureTrouble: departureTrouble(t, s),
        headline: t.itinerary?.headline || null,
        tripLength: t.itinerary?.tripLength || null,
        // For the top of the list: when it could next go, what it costs, how
        // its season reads, and whether it was logged once it had been.
        suggestedDeparture: t.status === "planned" && !t.archivedAt ? offers.get(t.id) || null : null,
        season: t.itinerary?.season ? String(t.itinerary.season).split(/\s+[—–-]\s+|[;(]/)[0].trim().slice(0, 60) : null,
        budgetBand: t.itinerary?.budget?.band || null,
        // For laying plans side by side: what each costs, how many bases it
        // moves between, and how far its first one is from home.
        budgetTotal: t.itinerary?.budget?.total || null,
        perDay: t.itinerary?.budget?.perDay || null,
        bases: (t.itinerary?.basecamps || []).length || null,
        fromHomeKm: fromHome(s.home, t.itinerary?.basecamps),
        logged: s.pastTrips.some((p) => p.plannedTripId === t.id),
        building: Boolean(t.building),
        buildCutOff: t.buildCutOff || null,
        // What this trip needs from you, so the list can say so without being opened.
        ...bookingSummary(t),
        cover: (t.photos || []).find((p) => p.role === "hero")?.id || (t.photos || [])[0]?.id || null,
        archivedAt: t.archivedAt || null, // the list has to know what is set aside
        backOn: t.archivedAt ? t.backOn || null : null, // set aside until this day
        // The last time anything happened to it: opened, planned, dated, checked,
        // or worked on - a note, a tick, a question, a copy.
        // Other live plans with a base on the same ground, so the list can
        // say so without either being opened.
        sameGround: t.archivedAt ? [] : overlaps(t, live).map((o) => ({ id: o.id, title: tripTitle(s.trips.find((x) => x.id === o.id)) })),
        lastTouched: [t.openedAt, t.touchedAt, t.createdAt, t.plannedAt, t.itineraryBuiltAt, t.departureSetAt, t.dayChange?.at, t.facts?.checkedOn]
          .filter(Boolean).map(String).sort().at(-1) || null,
        shared: Boolean(t.share?.token), // a link is on: Settings counts them
      })),
    };
  },

  /**
   * What a notification should say now, marked as said. The Mac app asks when it
   * opens and every hour after; nothing else has a way of telling you anything.
   */
  /**
   * What the Dock says: how many bookings are overdue or due in the next week,
   * and which trips they are on. Read by the Mac app, which has no page to
   * ask when the window is closed.
   */
  "GET /api/reminders/dock": () => ({ ...dockDue(tripsDue(load())) }),

  /**
   * The Monday note, once a week: asked by the Mac app, said once per ISO
   * week. { note: null } when it has been said or there is nothing to say.
   */
  "POST /api/reminders/week": () => {
    const s = load();
    const now = new Date();
    const week = isoWeek(now);
    if (s.weekTold === week) return { note: null };
    const today = now.toISOString().slice(0, 10);
    const live = liveTrips(s);
    const cut = Date.now() - 60 * 86400000;
    const untouched = live.filter((t) => t.status === "planned" && !t.departure && Date.parse([t.openedAt, t.touchedAt, t.createdAt, t.plannedAt, t.itineraryBuiltAt].filter(Boolean).sort().at(-1) || 0) < cut).length;
    const leaving = live.filter((t) => t.departure && t.departure >= today)
      .map((t) => ({ title: tripTitle(t), days: Math.round((Date.parse(`${t.departure}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000) }))
      .filter((l) => l.days <= 14);
    const note = weekNote({ due: tripsDue(s), untouched, leaving });
    s.weekTold = week;
    save();
    return { note };
  },

  "POST /api/reminders/tell": () => {
    const s = load();
    const { notices, told } = toTell(tripsDue(s), s.reminded, liveTrips(s).map((t) => t.id));
    s.reminded = told;
    if (notices.length) save();
    return { notices };
  },

  /**
   * Save, move or forget the API key.
   *
   * Into the Keychain where there is one, which is the whole point: a secret
   * in store.json ends up in backups and in anything copied off the machine.
   * The plain-text field is cleared on the way, so saving a key does not
   * leave the old one sitting in the file it was just moved out of.
   */
  "POST /api/settings/key": async (body) => {
    const s = load();
    const key = clean(body.apiKey, 300);

    if (!key) {
      s.settings.apiKey = null;
      keychain.clear();
      save();
      return { hasKey: hasKey(), keySource: keySource(), keyState: keyStatus(), keptIn: null };
    }

    const inKeychain = keychain.write(key);
    // Only fall back to the file when the Keychain would not take it.
    s.settings.apiKey = inKeychain ? null : key;
    save();
    // Tried at once, so a key that will be turned away is said here, while
    // they are looking at it, and not after the next plan has been waited on.
    const keyState = await checkKey();
    return { hasKey: hasKey(), keySource: keySource(), keyState, keptIn: inKeychain ? "keychain" : "store" };
  },

  /**
   * Try the key, if it hasn't been tried. Asked by the page as it opens, so
   * the header can say a key was rejected before a plan is waited on.
   */
  "POST /api/settings/key/check": async (body) => ({
    // { again: true } tries it even if it has been tried: a key turned away
    // yesterday may have been fixed on the console since, without a new one.
    keyState: body?.again || keyStatus() === "unchecked" ? await checkKey() : keyStatus(),
  }),

  /**
   * Land anything sent to be answered later that has come back. Asked by the
   * page as it opens, so an answer that arrived while the app was shut is in
   * before the ten-minute timer comes round.
   */
  "POST /api/later/collect": async () => {
    const landed = await collectLater();
    return { landed: landed.map((l) => ({ kind: l.kind, id: l.id || null })) };
  },

  /**
   * Move a key an older build left in the file into the Keychain.
   *
   * Offered rather than done on startup: it is the person's key and moving it
   * is a thing they should be told about, not something that happens to them.
   */
  "POST /api/settings/key/secure": () => {
    const s = load();
    const key = s.settings.apiKey;
    if (!key) throw new HttpError(400, "There is no key in the file to move.", "NO_KEY_IN_STORE");
    if (!keychain.available()) throw new HttpError(400, "No Keychain on this system.", "NO_KEYCHAIN");
    if (!keychain.write(key)) throw new HttpError(500, "The Keychain refused it.", "KEYCHAIN_REFUSED");
    s.settings.apiKey = null;
    save();
    return { hasKey: hasKey(), keySource: keySource(), keptIn: "keychain" };
  },

  // --- the calendar -----------------------------------------------------------
  //
  // Subscribed, not connected: Google and Apple both hand out a secret .ics
  // address for a calendar, and fetching one needs no sign-in, no OAuth and no
  // permission to write anything. The address is a secret, so it is kept like
  // the API key and never sent back to the browser once saved.
  //
  // What is taken from it is narrow on purpose. Whole-day blocks, because that
  // is what a trip looks like in a calendar, and a count of how busy each day
  // is. Not who you are meeting, not where, not why.

  "POST /api/calendar": async (body) => {
    const s = load();
    const url = clean(body.url, 600);
    if (!url) throw new HttpError(400, "Paste the secret iCal address of your calendar.", "NO_URL");
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new HttpError(400, "That isn't a web address.", "BAD_URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "webcal:")
      throw new HttpError(400, "An iCal address should start with https or webcal.", "BAD_URL");

    let text;
    try {
      text = await fetchCalendar(url, { blockPrivate: false });
    } catch (err) {
      throw new HttpError(502, `Couldn't read that calendar: ${err.message}`, "FETCH_FAILED");
    }
    if (!/BEGIN:VCALENDAR/i.test(text))
      throw new HttpError(400, "That address didn't return a calendar.", "NOT_ICS");

    s.calendar = { url, ...summariseCalendar(text) };
    save();
    return { calendar: publicCalendar(s.calendar) };
  },

  /**
   * A calendar file chosen rather than an address pasted: an export from
   * Apple Calendar or Google, read once. No calendar had ever been connected,
   * and the only way in was a secret address to find and paste. Read again by
   * choosing a newer file.
   */
  "POST /api/calendar/file": (body) => {
    const s = load();
    const text = String(body?.text || "");
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new HttpError(400, "That file isn't a calendar (.ics).", "NOT_ICS");
    s.calendar = { url: null, file: clean(body?.name, 120) || "a calendar file", ...summariseCalendar(text) };
    save();
    return { calendar: publicCalendar(s.calendar) };
  },

  "POST /api/calendar/sync": async () => {
    const s = load();
    if (!s.calendar?.url) throw new HttpError(400, "No calendar is subscribed.", "NO_CALENDAR");
    try {
      const text = await fetchCalendar(s.calendar.url, { blockPrivate: false });
      s.calendar = { url: s.calendar.url, ...summariseCalendar(text) };
    } catch (err) {
      throw new HttpError(502, `Couldn't read that calendar: ${err.message}`, "FETCH_FAILED");
    }
    save();
    return { calendar: publicCalendar(s.calendar) };
  },

  /**
   * A stretch of time away in the calendar, asked about once it was over:
   * logged, not gone, or not a trip. Kept as "from|what", so the same block
   * read again from the calendar isn't asked twice.
   */
  "POST /api/calendar/away-asked": (body) => {
    const s = load();
    const from = clean(body?.from, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new HttpError(400, "Which stretch? Give its first day.", "BAD_DATE");
    const key = `${from}|${clean(body?.what, 120) || ""}`;
    s.awayAsked = [...new Set([...(s.awayAsked || []), key])].slice(-200);
    save();
    return { awayAsked: s.awayAsked };
  },

  "DELETE /api/calendar": () => {
    const s = load();
    s.calendar = null;
    save();
    return { calendar: null };
  },

  // --- taking a copy, and putting one back -----------------------------------
  //
  // "Erase everything" was the only thing on the Data shelf, which made the
  // only action anybody could take there the irreversible one. A store is a
  // few hundred kilobytes of someone's own writing - trips, notes, what they
  // liked, where they have been - and it lives in one file on one machine.
  //
  // The key is left out of the copy on purpose. A backup is a thing people
  // email themselves and drop in folders, and a secret that travels like that
  // stops being a secret. The calendar address goes the same way.

  /**
   * The folder the daily copy also goes to, or none. It has to be a folder
   * that exists and can be written to; today's copy is put there at once.
   */
  "POST /api/store/copy-folder": (body) => {
    const s = load();
    const folder = body?.folder ? String(body.folder).trim() : "";
    if (!folder) {
      s.settings.copyFolder = null;
      save();
      return { copyFolder: null };
    }
    if (!path.isAbsolute(folder)) throw new HttpError(400, "Give the folder's full path.", "BAD_FOLDER");
    try {
      if (!fs.statSync(folder).isDirectory()) throw new Error("not a folder");
      fs.accessSync(folder, fs.constants.W_OK);
    } catch {
      throw new HttpError(400, "That isn't a folder this app can write to.", "BAD_FOLDER");
    }
    s.settings.copyFolder = folder;
    save();
    const wrote = copyToFolder();
    if (!wrote) throw new HttpError(500, "The folder was kept, but today's copy couldn't be written there.", "COPY_FAILED");
    return { copyFolder: folder, wrote: path.basename(wrote) };
  },

  "GET /api/archive": () => {
    const safe = {
      ...withoutSecrets(load()),
      archivedAt: new Date().toISOString(),
      archivedBy: "path-finder",
    };
    const stamp = today();
    return new Raw(JSON.stringify(safe, null, 2), {
      contentType: "application/json; charset=utf-8",
      filename: `path-finder-${stamp}.json`,
    });
  },

  // The copies kept each day, and putting one back. Same rules as restoring a
  // file: the key and calendar address stay, shared links end.
  "GET /api/store/daily": () => ({ copies: dailyCopies(), folder: BACKUP_DIR }),

  "POST /api/store/daily/restore": async (body) => {
    const copy = readDailyCopy(clean(body?.day, 10));
    if (!copy) throw new HttpError(404, "There's no readable copy from that day.", "NO_COPY");
    // What is here now is kept aside first, so putting a day back can itself be undone.
    const kept = keepBeforeRestore();
    const out = await routes["POST /api/archive/restore"]({ store: copy, allowEmpty: body?.allowEmpty === true });
    return { ...out, kept };
  },

  "POST /api/archive/restore": async (body) => {
    const incoming = backupContents(body?.store);
    const s = load();
    refuseEmptyOver(s, incoming, body?.allowEmpty === true);
    // The key and the calendar address stay as they are on this machine: they
    // were never in the archive, and silently blanking them would log someone
    // out of their own app for restoring their own trips.
    const keep = { settings: s.settings, calendar: s.calendar };
    const { archivedAt, archivedBy, ...restored } = incoming;

    await endShares(restored);
    replaceStore({ ...restored, ...keep });
    const now = load();
    // Counts only. Spreading the map in here as well put its `pins` array over
    // the top of the count and the caller got an array where it printed a
    // number; the client reloads its own state anyway.
    return {
      restored: true,
      trips: now.trips.length,
      pins: now.pins.length,
      pastTrips: now.pastTrips.length,
    };
  },

  "POST /api/reset": async () => {
    await endShares(null);
    const key = load().settings.apiKey;
    const s = reset();
    s.settings.apiKey = key; // wiping your history should not log you out
    flush();
    return { ok: true };
  },
};

export default routes;

/** Every picture id the store still refers to. */
export function photosInUse(s) {
  const ids = new Set();
  for (const c of s.feed?.cards || []) {
    if (c.photo?.id) ids.add(c.photo.id);
    for (const p of c.placeBrief?.photos || []) if (p.id) ids.add(p.id);
  }
  for (const t of s.trips || []) for (const p of t.photos || []) if (p.id) ids.add(p.id);
  for (const t of s.pastTrips || []) for (const p of t.photos || []) if (p.id) ids.add(p.id);
  for (const v of Object.values(s.placePhotos || {})) for (const p of v.photos || []) if (p.id) ids.add(p.id);
  for (const p of s.resume?.photos || []) if (p.id) ids.add(p.id);
  return ids;
}

/**
 * The store inside a backup file, whichever kind of backup it is.
 *
 * There were two: "Export a copy" wrote { store, exportedAt }, and "Save a
 * copy" wrote the store itself marked archivedBy. Each restore understood
 * only its own - and "Restore from a file" read the other's wrapper as the
 * store, found no trips in it, and offered to replace everything with
 * nothing. Both kinds, and a bare store, are read the same way now.
 */
function backupContents(raw) {
  const inner = raw && typeof raw === "object" && raw.store && typeof raw.store === "object" && !Array.isArray(raw.store)
    ? raw.store
    : raw;
  const KNOWN = ["trips", "profile", "pins", "feed", "pastTrips", "settings", "version", "cache"];
  const looksLikeOne = inner && typeof inner === "object" && !Array.isArray(inner)
    && (KNOWN.some((k) => k in inner) || inner.archivedBy === "path-finder");
  if (!looksLikeOne) throw new HttpError(400, "That file isn't a Path Finder backup.", "NOT_ARCHIVE");
  const { archivedAt: _at, archivedBy: _by, exportedAt: _ex, ...store } = inner;
  return store;
}

/** What a store holds, counted the way somebody would miss it. */
const holdings = (s) => (s?.trips?.length || 0) + (s?.pastTrips?.length || 0) + (s?.pins?.length || 0);

/** Never replace something with nothing, unless that is plainly what was asked. */
function refuseEmptyOver(current, incoming, allowEmpty) {
  if (!allowEmpty && holdings(current) > 0 && holdings(incoming) === 0) {
    throw new HttpError(409,
      "That backup has no trips, places or past trips in it, and restoring it would replace everything here with nothing. Nothing was changed.",
      "EMPTY_BACKUP");
  }
}

/**
 * A store about to be replaced takes every link it made with it, and the one
 * coming in brings none: a link is turned on by hand, on this store, or not at
 * all. Even an archive from before links were stripped from copies.
 */
async function endShares(incoming) {
  for (const t of incoming?.trips || []) if (t && typeof t === "object") t.share = null;
}

/** A copy of the store that is safe to hand over: no key, no calendar address. */
/** The build, without the news it carries. */
const publicBuild = (b) => ({ commit: b.commit || null, builtAt: b.builtAt || null, from: b.from || null, branch: b.branch || null, dirty: Boolean(b.dirty) });

/** "2026-W49": the ISO week a date is in, so the Monday note is said once a week. */
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const start = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - start.getTime()) / 86400000 + 1) / 7)).padStart(2, "0")}`;
}

/** A short fingerprint of the feed, worked out again only when the store has changed. */
let feedTagged = { generation: -1, tag: "" };
function feedTag(feed) {
  const gen = storeGeneration();
  if (feedTagged.generation !== gen) {
    feedTagged = { generation: gen, tag: crypto.createHash("sha1").update(JSON.stringify(feed || null)).digest("hex").slice(0, 16) };
  }
  return feedTagged.tag;
}

/** Whose jobs these are: the one person this copy of the app serves. */
const jobOwner = () => "local";

// The counts the trips list needs: how much is outstanding, how much of it is
// already late, and whether any of it is a permit.
// Without a key the calendar still ranks them: soonest feasible first, then the
// ones whose windows have already gone. No reasons, because there is nobody to
// write them.
/**
 * Three places without a model, on reasoning that can be stated out loud.
 *
 * A place beside a trip already being planned is the cheapest one to add, so
 * those go first; then anywhere they cared enough to write a note against;
 * then whatever has sat on the list longest. No pretending to know a season.
 */
/**
 * A year without a model, from the one thing that can be worked out offline:
 * which hemisphere somewhere is in, and therefore roughly when it is warm.
 *
 * It says so plainly rather than dressing it up. This is a placeholder for
 * thinking, not thinking.
 */
/**
 * A year and a half of a calendar, reduced to what a trip actually cares about.
 *
 * Nothing about who or where: whole-day blocks with their names, because
 * "Chamonix trip" is the thing that stops you going somewhere else that week,
 * and a count of commitments per day so a month's weight is visible.
 */
function summariseCalendar(text) {
  const events = parseIcs(text);
  const from = today();
  const to = dayKey(new Date(`${today()}T00:00:00Z`).getTime() + 550 * 86400000);

  const inRange = events.filter((e) => e.end >= from && e.start <= to);
  const away = awayBlocks(inRange).filter((b) => b.to >= from);
  const load = dayLoad(inRange);

  // Per month rather than per day: a plan is made of months.
  const busyByMonth = {};
  for (const [day, n] of Object.entries(load)) {
    if (day < from || day > to) continue;
    const month = day.slice(0, 7);
    busyByMonth[month] = (busyByMonth[month] || 0) + n;
  }

  return {
    away,
    busyByMonth,
    windows: freeWindows({ events: inRange, from, to, minDays: 4 }),
    events: inRange.length,
    at: new Date().toISOString(),
  };
}

/** Everything about the calendar except its address, which is a secret. */
function publicCalendar(cal) {
  if (!cal) return null;
  const { url, ...rest } = cal;
  return { ...rest, subscribed: true, fromFile: !url ? cal.file || "a calendar file" : null };
}
