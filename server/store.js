// Durable JSON store. Everything the planner learns about you lives here:
// the raw taste input, the derived travel profile, every card the feed has
// ever shown, every trip, and the rolling cache of learnings that gets fed
// back into future prompts.
//
// One file, loaded once and written back debounced.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// PATH_FINDER_DATA_DIR lets tests (and a second profile) point at their own
// store. TRIP_DATA_DIR is its old name, still read so existing setups keep working.
export const DATA_DIR = process.env.PATH_FINDER_DATA_DIR || process.env.TRIP_DATA_DIR || path.join(here, "..", "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

const EMPTY = () => ({
  version: 1,
  createdAt: new Date().toISOString(),
  settings: { apiKey: null },
  profile: {
    taste: { music: [], film: [], books: [], activities: [], places: [], notes: "" },
    derived: null,
    derivedAt: null,
  },
  // `daily` is the day today's picks were last drawn for; the picks themselves
  // are ordinary cards marked with that day, so they plan and pin like any other.
  feed: { cards: [], seen: [], daily: null },
  signals: [],
  trips: [],
  pastTrips: [], // trips actually taken, logged by hand
  resume: null, // the travel résumé, built on request
  mapInsight: null, // the last reading of the map as a whole
  nextUp: null, // the three places worth booking next, when last asked
  home: null, // where you set out from: { name, lat, lng, at }
  experiences: {}, // what you want to do somewhere, keyed by map pin id like notes
  eventInfo: {}, // when a pin is something that happens rather than somewhere that is
  crew: null, // who is up for going somewhere, read from a conversation you pasted
  // One thing worth saying about each of them, and what you have already seen
  // and pencilled in. Kept apart from `crew` so re-reading a conversation does
  // not wipe what you did about the last one.
  nudges: null,
  reminded: {}, // which bookings a notification has mentioned, and how close they were then
  spend: null, // what every model call has cost, in tokens
  later: [], // calls sent as batches at half price, not back yet (server/later.js)
  rates: null, // the day's reference exchange rates, for costs side by side
  kit: [], // what they bring on every trip, added to every plan's list
  year: null, // the months ahead and what belongs in them
  calendar: null, // a subscribed .ics feed: its address, and what it last said
  life: null, // work, where you live, how much leave - the things that bound a trip
  weekends: null, // what to do with the next few, measured from home
  // The planned trips put in order, when last asked. Listed here so that an
  // import that replaces everything replaces this too, rather than keeping
  // the old store's order of trips that no longer exist.
  tripOrder: null,
  pins: [], // hand-dropped map pins
  geo: {}, // coordinates by pin id, placed by the model or dragged by hand
  notes: {}, // your own note, one per pin id, whatever the pin was made from
  privateNotes: {}, // pin ids whose note is kept off a shared trip link
  // Somewhere you have actually been, by pin id: { on, note, at }. Kept apart
  // from the pin's kind because a trip pin and a pasted pin are different
  // things with the same question asked of them - have you been yet.
  visits: {},
  // What you did there, by pin id. A place can hold several, because going
  // back is normal and the second time is not the first time.
  logs: {},
  placePhotos: {}, // landmark photos by place name, so a pin is only ever fetched once
  cache: { learnings: [], constraints: {}, destinationsSeen: [] },
});

let state = null;
let writeTimer = null;

function migrate(raw) {
  const base = EMPTY();
  const s = { ...base, ...raw };
  s.settings = { ...base.settings, ...(raw.settings || {}) };
  s.profile = { ...base.profile, ...(raw.profile || {}) };
  s.profile.taste = { ...base.profile.taste, ...(raw.profile?.taste || {}) };
  s.feed = { ...base.feed, ...(raw.feed || {}) };
  s.cache = { ...base.cache, ...(raw.cache || {}) };
  s.signals = raw.signals || [];
  // A trip set aside rather than deleted. Null for everything written before
  // there was anywhere to set one aside to.
  // `share` is the trip's read-only link, null while there is none.
  s.trips = (raw.trips || []).map((t) => ({ ...t, archivedAt: t.archivedAt || null, share: t.share || null }));
  s.pastTrips = raw.pastTrips || [];
  s.resume = raw.resume || null;
  s.mapInsight = raw.mapInsight || null;
  s.nextUp = raw.nextUp || null;
  s.home = raw.home || null;
  s.pins = raw.pins || [];

  // What you want to do somewhere is keyed by map pin id, the way notes,
  // visits and logs already are, so it can be said of a trip or a saved card
  // and not only of a pin you dropped yourself. A short-lived earlier version
  // wrote it onto the pin record; move those across.
  s.experiences = { ...(raw.experiences || {}) };
  s.eventInfo = { ...(raw.eventInfo || {}) };
  s.crew = raw.crew || null;
  s.nudges = raw.nudges || null;
  s.reminded = raw.reminded || {};
  s.spend = raw.spend || null;
  s.later = raw.later || [];
  s.rates = raw.rates || null;
  s.kit = Array.isArray(raw.kit) ? raw.kit : [];
  s.year = raw.year || null;
  s.calendar = raw.calendar || null;
  s.life = raw.life || null;
  s.weekends = raw.weekends || null;
  for (const pin of s.pins) {
    if (pin.experience && !s.experiences[`pin:${pin.id}`]) s.experiences[`pin:${pin.id}`] = pin.experience;
    delete pin.experience;
  }
  s.geo = raw.geo || {};
  s.notes = raw.notes || {};
  s.privateNotes = raw.privateNotes || {};
  s.visits = raw.visits || {};
  s.logs = raw.logs || {};
  // Pasted "been" pins predate visits and carry no date. They are still places
  // you have been, so they are recorded as such with the date unknown rather
  // than quietly dropping out of the count.
  for (const p of s.pins) {
    if (p.kind === "been" && !s.visits[`pin:${p.id}`]) {
      s.visits[`pin:${p.id}`] = { on: null, note: "", at: p.createdAt || s.createdAt };
    }
  }
  s.placePhotos = raw.placePhotos || {};
  // Hand-dropped pins used to carry their note inline; notes are per pin id now.
  for (const p of s.pins) {
    if (p.note && s.notes[`pin:${p.id}`] === undefined) s.notes[`pin:${p.id}`] = p.note;
    delete p.note;
  }
  return s;
}

/**
 * Set when a store could not be read, so the screen can say so.
 *
 * Kept in memory rather than written down: it describes this run of the app,
 * and writing it into the fresh store would make it part of the thing it is
 * reporting on.
 */
let lostStore = null;
export const storeTrouble = () => lostStore;
export const forgetStoreTrouble = () => { lostStore = null; };

export function load() {
  if (state) return state;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(STORE_PATH)) {
    try {
      state = migrate(JSON.parse(fs.readFileSync(STORE_PATH, "utf8")));
    } catch (err) {
      // Never silently lose a corrupt store - park it and start clean.
      //
      // And never silently START clean either, which is what this used to do:
      // the explanation went to a console nobody has open and the person was
      // shown an empty app with every trip gone and no reason given.
      const bak = path.join(DATA_DIR, `store.corrupt.${Date.now()}.bak`);
      fs.copyFileSync(STORE_PATH, bak);
      console.error(`[store] could not parse store.json (${err.message}); backed up to ${bak}`);
      lostStore = { why: err.message, backup: bak, at: new Date().toISOString() };
      state = EMPTY();
    }
  } else {
    state = EMPTY();
  }
  return state;
}

/**
 * The mode the store is written with: readable by its owner and nobody else.
 *
 * It holds an API key in plain text, and it was being written with whatever
 * the umask gave it - 0644 on a normal Mac, which is every process running as
 * any user on the machine. The key is still in plain text; this is the cheap
 * half of fixing that, and the half that is wrong by accident rather than by
 * design.
 */
const OWNER_ONLY = 0o600;

/**
 * A copy of the store as it stood before the first write of each day, for
 * the last week.
 *
 * Everything lives in one file, eleven plans that each cost a model call
 * among it, and the only copies were the ones somebody remembered to export.
 * A bad import, a change regretted the next morning or a file damaged on disk
 * now has yesterday to go back to. A copy that fails never stops the save.
 */
export const BACKUP_DIR = path.join(DATA_DIR, "backups");
const KEEP_DAILY = 7;
const DAILY = /^store-(\d{4}-\d{2}-\d{2})\.json$/;

export function dailyCopy(now = new Date()) {
  try {
    if (!fs.existsSync(STORE_PATH)) return null;
    const day = now.toISOString().slice(0, 10);
    const to = path.join(BACKUP_DIR, `store-${day}.json`);
    if (fs.existsSync(to)) return null;
    fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    fs.copyFileSync(STORE_PATH, to);
    fs.chmodSync(to, OWNER_ONLY); // it holds what the store holds, key included
    const all = fs.readdirSync(BACKUP_DIR).filter((f) => DAILY.test(f)).sort();
    for (const old of all.slice(0, -KEEP_DAILY)) fs.rmSync(path.join(BACKUP_DIR, old), { force: true });
    copyToFolder(day);
    return to;
  } catch (err) {
    console.warn("[store] couldn't keep today's copy:", err.message);
    return null;
  }
}

/**
 * Today's copy into a folder of their choosing as well - iCloud Drive, say -
 * where a lost or failed disk does not take it with the app's own copies.
 * Without the key, the calendar address or any live link: a folder that
 * syncs somewhere is not a place for secrets. A week kept, as here.
 */
const FOLDER_DAILY = /^path-finder-(\d{4}-\d{2}-\d{2})\.json$/;
export function copyToFolder(day = new Date().toISOString().slice(0, 10)) {
  const folder = state?.settings?.copyFolder;
  if (!folder) return null;
  try {
    const to = path.join(folder, `path-finder-${day}.json`);
    fs.writeFileSync(to, JSON.stringify({ ...withoutSecrets(load()), archivedAt: new Date().toISOString(), archivedBy: "path-finder" }, null, 2), { mode: OWNER_ONLY });
    const all = fs.readdirSync(folder).filter((f) => FOLDER_DAILY.test(f)).sort();
    for (const old of all.slice(0, -KEEP_DAILY)) fs.rmSync(path.join(folder, old), { force: true });
    return to;
  } catch (err) {
    console.warn(`[store] couldn't copy to ${folder}:`, err.message);
    return null;
  }
}

/** The store with what must not travel taken out: the key, the calendar address, live links. */
export function withoutSecrets(s) {
  // storeTrouble too: it is about this copy of the store, and restored
  // somewhere else it would report a problem that place never had.
  const { settings, calendar, storeTrouble: _trouble, ...rest } = s;
  return {
    ...rest,
    // A link is a working key to a trip. A copy carries the trip, not the key.
    trips: (rest.trips || []).map((t) => ({ ...t, share: null })),
    settings: { ...settings, apiKey: null, copyFolder: null },
    calendar: calendar ? { ...calendar, url: null } : null,
  };
}

/** The daily copies there are, newest first, with what is in each. */
export function dailyCopies() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => DAILY.test(f)).sort().reverse().map((f) => {
    const file = path.join(BACKUP_DIR, f);
    let trips = null, pins = null;
    try { const s = JSON.parse(fs.readFileSync(file, "utf8")); trips = (s.trips || []).length; pins = (s.pins || []).length; } catch {}
    return { day: DAILY.exec(f)[1], bytes: fs.statSync(file).size, trips, pins, readable: trips !== null };
  });
}

/** The store as it is now, kept aside before a daily copy is put back over it. */
export function keepBeforeRestore() {
  flush();
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const to = path.join(BACKUP_DIR, "store-before-restore.json");
  fs.copyFileSync(STORE_PATH, to);
  fs.chmodSync(to, OWNER_ONLY);
  return to;
}

/** One daily copy's contents, or null. */
export function readDailyCopy(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return null;
  const file = path.join(BACKUP_DIR, `store-${day}.json`);
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function writeNow() {
  dailyCopy();
  const tmp = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: OWNER_ONLY });
  // writeFileSync only applies the mode when it creates the file, and the temp
  // file survives a crash, so an existing one keeps whatever it had.
  fs.chmodSync(tmp, OWNER_ONLY);
  fs.renameSync(tmp, STORE_PATH); // atomic swap so a crash mid-write can't truncate
}

/** Narrow an existing store written by an older build. */
export function secureStoreFile() {
  try {
    if (!fs.existsSync(STORE_PATH)) return null;
    const before = fs.statSync(STORE_PATH).mode & 0o777;
    if (before === OWNER_ONLY) return null;
    fs.chmodSync(STORE_PATH, OWNER_ONLY);
    return before;
  } catch {
    return null; // a store we cannot chmod is not a store we should refuse to open
  }
}

/**
 * Set while the store on disk is behind what is in memory because writing it
 * failed: a full disk, a folder whose permissions changed, a drive gone.
 *
 * The write happens after the request has answered, so a failure used to go
 * to the console and nowhere else - the screen said a change was made, and
 * quitting lost it. Now every answer says so while it lasts (see
 * `saveTrouble`), and the write is tried again until it goes through.
 */
let saveFailing = null;
let retryTimer = null;
const RETRY_MS = 15_000;

/** Why the last write failed and since when, or null when the disk is up to date. */
export const saveTrouble = () => saveFailing;

/** What the disk said, in words a person can act on. The raw message goes to the log. */
function plainWhy(err) {
  switch (err?.code) {
    case "ENOSPC": return "the disk is full";
    case "EACCES":
    case "EPERM": return "Path Finder isn't allowed to write to its data folder";
    case "EROFS": return "the drive its data folder is on is read-only";
    case "ENOENT": return "its data folder is missing";
    case "EDQUOT": return "you are over your disk quota";
    default: return err?.message || "the disk refused the write";
  }
}

/** Write now, and keep the record of whether that worked. Throws what the disk said. */
function writeAndNote() {
  try {
    writeNow();
  } catch (err) {
    if (!saveFailing) console.error("[store] write failed:", err.message);
    saveFailing = { why: plainWhy(err), since: saveFailing?.since || new Date().toISOString() };
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        try { writeAndNote(); } catch {}
      }, RETRY_MS);
      retryTimer.unref?.();
    }
    throw err;
  }
  if (saveFailing) console.error("[store] writing again after a failure");
  saveFailing = null;
}

/** Try the write again now, for a person who has just freed up some space. */
export function retrySave() {
  if (writeTimer) { clearTimeout(writeTimer); writeTimer = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (state) try { writeAndNote(); } catch {}
  return saveFailing;
}

// Debounced so a burst of feed signals doesn't hammer the disk, but flushed
// on exit so nothing is lost.
/**
 * How many times the store has been changed since the server started. Every
 * change is followed by save(), so anything worked out from the whole store
 * can be kept until this moves (the map: `mapForReading` in server/map.js).
 */
let generation = 0;
export const storeGeneration = () => generation;

export function save() {
  generation++;
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try { writeAndNote(); } catch {}
  }, 150);
}

export function flush() {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (state) writeAndNote();
}

/**
 * Put a whole store back, from an archive.
 *
 * Everything coming in goes through the same forward-migration a file on disk
 * gets, so an archive taken before a field existed restores into a store that
 * has it, rather than one missing half of itself.
 */
export function replaceStore(incoming) {
  generation++;
  state = migrate(incoming || {});
  flush();
  return state;
}

export function reset() {
  state = EMPTY();
  flush();
  return state;
}

// A blank store, and the forward-migration a file on disk gets.
export { EMPTY as emptyStore, migrate as migrateStore };

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    try { flush(); } catch {}
    process.exit(0);
  });
}
process.on("exit", () => { try { flush(); } catch {} });
