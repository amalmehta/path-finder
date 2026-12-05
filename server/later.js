// Work nobody is waiting for, sent at half price and collected when it's back.
//
// Two things run unasked: a dated trip's facts checked again as it comes
// close, and the learnings tidied once the list has grown. Both were live
// calls at full price, for answers nobody was looking at the screen for. Now
// each goes as a batch of one (server/claude.js) and is kept here, in the
// store, by its batch id, so an answer that arrives after the app has quit is
// collected the next time it runs. A batch that will not go - an endpoint that
// takes no batches - is run live instead, as before.
import { load, save } from "./store.js";
import { submitBatch, collectBatch, keyUsable } from "./claude.js";
import { foldLearnings, landTidy } from "./learnings.js";
import { newClaims } from "./recheck.js";

/** How long an unanswered batch is waited for before it is given up on. */
const GIVE_UP_AFTER = 30 * 60 * 60_000;

/** What is still out, for the profile and the plan to say. */
export const pending = (s, kind) => (s.later || []).filter((l) => !kind || l.kind === kind);

/**
 * Send one call to be answered later. Returns the entry, or null if no batch
 * could be made - the caller then runs the call live, as it always did.
 */
export async function sendLater(kind, args, meta) {
  // A kind of call a batch refused once runs live from then on.
  if (load().noBatch?.[kind]) return null;
  let sent;
  try {
    sent = await submitBatch(kind === "recheck" ? "research" : "structured", args);
  } catch (err) {
    if (err.code === "BAD_KEY" || err.code === "OFFLINE") throw err;
    console.warn(`[later] no batch for ${kind}, running it now: ${err.message}`);
    return null;
  }
  const s = load();
  const entry = { kind, batch: sent.batch, model: sent.model, what: args.what, at: new Date().toISOString(), ...meta };
  s.later = [...(s.later || []), entry];
  save();
  return entry;
}

/**
 * Look at everything still out, and land what has come back. Returns what
 * landed. One look at a time: the timer and the page opening can both ask,
 * and two looks at once could land the same answer twice.
 */
let looking = null;
export function collectLater(opts) {
  looking ||= look(opts).finally(() => { looking = null; });
  return looking;
}

async function look({ now = Date.now() } = {}) {
  if (!keyUsable()) return [];
  const landed = [];
  for (const entry of pending(load())) {
    let got;
    try {
      got = await collectBatch({ ...entry, kind: entry.kind === "recheck" ? "research" : "structured" });
    } catch (err) {
      console.warn(`[later] ${entry.kind}: ${err.message}`);
      if (err.code === "BAD_KEY") break;
      continue;
    }
    if (got.state === "waiting" && now - Date.parse(entry.at) < GIVE_UP_AFTER) continue;
    const s = load();
    s.later = (s.later || []).filter((l) => l.batch !== entry.batch);
    if (got.state === "done") {
      const did = LAND[entry.kind]?.(s, entry, got.value);
      if (did) landed.push({ kind: entry.kind, ...did });
    } else {
      console.warn(`[later] ${entry.kind} came back without an answer: ${got.error || "timed out"}`);
      if (got.refused) s.noBatch = { ...(s.noBatch || {}), [entry.kind]: new Date().toISOString() };
      // The recheck is tried again at once, live, rather than in a week.
      if (entry.kind === "recheck") {
        const trip = s.trips.find((t) => t.id === entry.tripId);
        if (trip) delete trip.factsAutoAt;
      }
    }
    save();
  }
  return landed;
}

const LAND = {
  /** A tidy lands only on the list it read; lines learned since are kept on the end. */
  tidy(s, entry, answer) {
    const now = s.cache.learnings || [];
    // The list it was shown, found again by text and date: the store has been
    // read afresh since, so the same lines are new objects.
    const byKey = new Map(now.map((l) => [`${l.text}\u0000${l.at}`, l]));
    const shown = (entry.shown || []).map((k) => byKey.get(k));
    if (shown.some((l) => !l)) return null; // forgotten or replaced since: out of date
    const out = foldLearnings(shown, answer);
    const at = new Date().toISOString();
    if (out.after < out.before) {
      const tidied = landTidy(shown, now, out.learnings);
      if (!tidied) return null;
      s.cache.learningsBefore = { learnings: now, at };
      s.cache.learnings = tidied;
    }
    s.cache.lastTidy = { at, auto: true, batched: true, before: out.before, after: out.after, dropped: out.dropped.length };
    return { before: out.before, after: out.after };
  },

  /** A fact check lands on its trip, with what is new since the last one. */
  recheck(s, entry, items) {
    const trip = s.trips.find((t) => t.id === entry.tripId);
    if (!trip || !items?.length) return null;
    const fresh = { checkedOn: entry.at.slice(0, 10), forWhen: entry.forWhen, about: entry.about, passport: entry.passport || null, items };
    const news = newClaims(trip.facts, fresh);
    trip.factsNews = news.length ? { at: entry.at, since: trip.facts?.checkedOn || null, claims: news.slice(0, 8) } : null;
    trip.facts = fresh;
    return { id: trip.id, news: news.length };
  },
};

/** The key a learning is found again by, once the store has been read afresh. */
export const learningKey = (l) => `${l.text}\u0000${l.at}`;
