// The web check, again, on its own, as a dated trip comes close.
//
// Facts older than a month were flagged on the plan, and checking them again
// was a button. Nothing pressed it: the O Circuit's permit window shut with
// nothing looked at since the plan was written. Rules, closures and prices
// move, and the weeks before leaving are when a change still helps. So a
// trip leaving in the next eight weeks whose facts are a fortnight old, or
// were checked for another month or passport, is checked again unasked - at
// most twice a run, each trip at most once a week - and what is new since
// the last check is kept so the plan can say so.
import { load, save } from "./store.js";
import { keyUsable } from "./claude.js";
import { checkFacts, factsAsk, liveTrips } from "./trips.js";
import { pending, sendLater } from "./later.js";
import { factsRecheck } from "../public/lib.js";

const DAY = 86_400_000;
const daysFrom = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** The trips worth checking again now, soonest first. */
export function dueForRecheck(trips, today, passport = null) {
  return trips
    .filter((t) => t.departure && t.destination && t.itinerary && !t.itinerary.offline)
    .filter((t) => { const d = daysFrom(today, t.departure); return d >= 7 && d <= 56; })
    .filter((t) => !t.factsAutoAt || daysFrom(t.factsAutoAt.slice(0, 10), today) >= 7)
    .filter((t) => !t.facts?.checkedOn || daysFrom(t.facts.checkedOn, today) >= 14 || factsRecheck(t.facts, t.departure, today, passport))
    .sort((a, b) => a.departure.localeCompare(b.departure));
}

/** The claims in `fresh` that `old` did not have, by their words. */
export function newClaims(old, fresh) {
  const had = new Set((old?.items || []).map((f) => String(f.claim).trim().toLowerCase()));
  return (fresh?.items || []).map((f) => f.claim).filter((c) => !had.has(String(c).trim().toLowerCase()));
}

/**
 * Check what is due. Sent as a batch, at half price, and landed when it comes
 * back (server/later.js); run live only where no batch could be made. A
 * search that fails leaves the facts as they were and is tried next week.
 */
export async function recheckDue({ limit = 2, today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!keyUsable()) return [];
  const s = load();
  const out = new Set(pending(s, "recheck").map((l) => l.tripId));
  const done = [];
  for (const trip of dueForRecheck(liveTrips(s), today, s.life?.passport || null).filter((t) => !out.has(t.id)).slice(0, limit)) {
    trip.factsAutoAt = new Date().toISOString();
    save();
    const { when, ask } = factsAsk(trip, s);
    let later = null;
    try {
      later = await sendLater("recheck", ask, { tripId: trip.id, forWhen: when, about: trip.destination, passport: s.life?.passport || null });
    } catch (err) {
      console.warn(`[recheck] ${trip.destination}: ${err.message}`);
      continue;
    }
    if (later) { done.push({ id: trip.id, sent: true }); continue; }
    let fresh = null;
    try { fresh = await checkFacts(trip, s); } catch (err) { console.warn(`[recheck] ${trip.destination}: ${err.message}`); }
    if (!fresh) continue;
    const news = newClaims(trip.facts, fresh);
    trip.factsNews = news.length ? { at: trip.factsAutoAt, since: trip.facts?.checkedOn || null, claims: news.slice(0, 8) } : null;
    trip.facts = fresh;
    save();
    done.push({ id: trip.id, news: news.length });
  }
  return done;
}
