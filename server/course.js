// Ordering the trips into a route worth actually flying.
//
// Sorting by date gives a course that is at least honest about time, but it
// takes no view on the route: it will send you Greenland, Hawaii, the Faroes,
// because that is the order the seasons happen to fall in. What you want is the
// cheapest way through all of them that still respects when each one can run -
// trips that sit near each other, and feel like each other, taken together.
//
// That is a travelling-salesman problem with time windows, so there is no neat
// closed form. It is solved here by beam search: build the course one stop at a
// time, keep the best few hundred partial courses at each step, and let the
// rest die. Exhaustive search is 9! = 362,880 orders for this map and grows
// factorially; the beam gets the same answer on everything tested here and
// keeps its nerve at thirty trips.
//
// Three things make a leg expensive: distance, a jump in character, and dead
// months waiting for the next season to open. Nothing here is allowed to move a
// trip outside the months it can actually run.

import { vibeOf, vibeDistance } from "./vibe.js";
import { nextFeasible } from "./season.js";
import { todayDate } from "./days.js";

const R_EARTH = 6371;
const toRad = (d) => (d * Math.PI) / 180;
const DAY = 86400000;

/** Great-circle kilometres between two points, rounded. */
export function kmBetween(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h))));
}

// Half the planet's circumference: the furthest two places can be. Distances
// are scored against it so that geo, vibe and waiting are all 0-1 and the
// weights below mean what they say.
const SPAN_KM = 20015;
// A year of waiting is as bad as crossing the planet.
const WAIT_CAP_DAYS = 365;

export const DEFAULT_WEIGHTS = { geo: 1, vibe: 0.75, wait: 0.5 };

// Bitmasks keep the frontier cheap, which caps this at 31 trips. Past that the
// search is skipped rather than quietly wrong - see planCourse.
const MAX_SEARCHABLE = 31;

const dayCount = (t) => Math.max(1, Math.round(Number(t) || 1));

/**
 * What one leg costs, 0 (same place, same character, no wait) upward.
 * Returned in parts so the panel can say which of the three it was.
 */
export function legCost(from, to, { fromVibe, toVibe, waitDays = 0 }, weights = DEFAULT_WEIGHTS) {
  const km = from ? kmBetween(from, to) : 0;
  const geo = km / SPAN_KM;
  // The first leg comes from a pin on the map, which has no character to jump
  // from, so only distance counts there.
  const vibe = fromVibe && toVibe ? vibeDistance(fromVibe, toVibe) : 0;
  const wait = Math.min(1, Math.max(0, waitDays) / WAIT_CAP_DAYS);
  return {
    km,
    geo, vibe, wait,
    total: weights.geo * geo + weights.vibe * vibe + weights.wait * wait,
  };
}

/**
 * The best run of trips to take, and when each one lands.
 *
 * `start` is somewhere to leave from - any pin on the map - or null to begin at
 * whichever trip the search likes first. `length` is how many stops the course
 * should have: fewer than all of them turns this from "what order" into "which
 * ones", which is where a trip's character starts deciding anything. Visiting
 * everything leaves the seasons so little room that geography settles it alone.
 */
export function planCourse(rows, {
  start = null,
  today = todayDate(),
  weights = DEFAULT_WEIGHTS,
  beam = 250,
  length = null,
} = {}) {
  const stops = (rows || []).filter(
    (r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.months?.length
  );
  const n = stops.length;
  const want = Math.max(1, Math.min(Number(length) || n, n));
  const empty = { legs: [], order: [], totalKm: 0, cost: 0, examined: 0, searched: false, complete: false };
  if (!n) return empty;

  const vibes = stops.map((r) => vibeOf(r));
  const todayMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (n > MAX_SEARCHABLE) return { ...empty, ...byDate(stops, vibes, start, today, weights, todayMs), searched: false };

  let frontier = [{ mask: 0, path: [], whens: [], waits: [], at: todayMs, cost: 0 }];
  let examined = 0;

  for (let depth = 0; depth < want; depth++) {
    const next = [];
    for (const state of frontier) {
      const prev = state.path.length ? stops[state.path.at(-1)] : start;
      const prevVibe = state.path.length ? vibes[state.path.at(-1)] : null;
      for (let i = 0; i < n; i++) {
        if (state.mask & (1 << i)) continue;
        examined++;
        const trip = stops[i];
        // Cannot start before you are home from the last one. This is the
        // constraint the date-sorted course never had, and why it could put
        // two ten-day trips on the same first of September.
        const when = nextFeasible(trip.months, trip.leadDays, today, new Date(state.at));
        if (!when) continue;

        const startMs = Date.parse(`${when.start}T00:00:00Z`);
        const waitDays = Math.round((startMs - state.at) / DAY);
        const cost = legCost(prev, trip, { fromVibe: prevVibe, toVibe: vibes[i], waitDays }, weights);

        next.push({
          mask: state.mask | (1 << i),
          path: [...state.path, i],
          whens: [...state.whens, when],
          waits: [...state.waits, waitDays],
          at: startMs + dayCount(trip.tripLength) * DAY,
          // The opening stop has nowhere to come from when there is no start
          // pin, so it is not charged for a leg it did not fly.
          cost: state.cost + (prev ? cost.total : 0),
        });
      }
    }
    if (!next.length) break;
    next.sort((a, b) => a.cost - b.cost);
    frontier = next.slice(0, beam);
  }

  const best = frontier.find((s) => s.path.length === want) || frontier[0];
  if (!best || !best.path.length) return { ...empty, searched: true };

  return { ...assemble(best, stops, vibes, start, weights), examined, searched: true, complete: best.path.length === want };
}

/** Turn a searched path back into legs, which is all the map and panel want. */
function assemble(state, stops, vibes, start, weights) {
  const legs = [];
  let km = 0;
  state.path.forEach((idx, pos) => {
    const to = stops[idx];
    const from = pos === 0 ? start : stops[state.path[pos - 1]];
    if (!from) return;
    const fromVibe = pos === 0 ? null : vibes[state.path[pos - 1]];
    const cost = legCost(from, to, { fromVibe, toVibe: vibes[idx], waitDays: state.waits[pos] }, weights);
    km += cost.km;
    legs.push(leg(from, to, state.whens[pos], cost, state.waits[pos], km, Boolean(fromVibe)));
  });
  const first = stops[state.path[0]];
  return {
    legs,
    order: state.path.map((i) => stops[i].id),
    head: start ? null : { id: first.id, name: first.destination, lat: first.lat, lng: first.lng, on: state.whens[0].start },
    totalKm: km,
    cost: Number(state.cost.toFixed(4)),
    from: state.whens[0].start,
    until: state.whens.at(-1).start,
  };
}

/** The old behaviour, kept for maps too big to search. */
function byDate(stops, vibes, start, today, weights, todayMs) {
  const dated = stops.map((r, i) => ({ r, i, when: nextFeasible(r.months, r.leadDays, today) }))
    .filter((x) => x.when)
    .sort((a, b) => a.when.start.localeCompare(b.when.start));
  const legs = [];
  let km = 0, cost = 0, at = todayMs;
  let prev = start, prevVibe = null;
  for (const { r, i, when } of dated) {
    const startMs = Date.parse(`${when.start}T00:00:00Z`);
    const waitDays = Math.round((startMs - at) / DAY);
    if (prev) {
      const c = legCost(prev, r, { fromVibe: prevVibe, toVibe: vibes[i], waitDays }, weights);
      km += c.km; cost += c.total;
      legs.push(leg(prev, r, when, c, waitDays, km, Boolean(prevVibe)));
    }
    at = startMs + dayCount(r.tripLength) * DAY;
    prev = r; prevVibe = vibes[i];
  }
  return { legs, order: dated.map((x) => x.r.id), totalKm: km, cost: Number(cost.toFixed(4)), complete: true };
}

function leg(from, to, when, cost, waitDays, runningKm, comparable = true) {
  return {
    from: { id: from.id ?? null, name: from.destination ?? from.name, lat: from.lat, lng: from.lng },
    to: { id: to.id, name: to.destination, lat: to.lat, lng: to.lng },
    on: when.start,
    nights: dayCount(to.tripLength),
    permits: to.permits?.length || 0,
    slipped: !!when.missedThisYear,
    km: cost.km,
    runningKm,
    waitDays: Math.max(0, waitDays),
    // 0-1, how far the character jumps across this leg, or null when there is
    // nothing to compare to. A leg flown from a pin on the map scores 0 because
    // a pin has no character, and reporting that as 0 reads as "much the same
    // trip", which is a different claim entirely.
    vibeGap: comparable ? Number(cost.vibe.toFixed(3)) : null,
  };
}

// --- showing its working ------------------------------------------------------
//
// A route with no account of itself is just an assertion. The search already
// knows what every rejected stop would have cost, so the honest thing is to
// keep that and say it: at each step, what won, what came second, and which of
// the three costs actually decided between them.

const TERMS = { geo: "distance", vibe: "character", wait: "waiting" };

/** Which cost term separated two candidates, in a word. */
function decidedBy(winner, loser, weights) {
  const parts = ["geo", "vibe", "wait"].map((k) => ({
    term: k,
    delta: weights[k] * (loser[k] - winner[k]),
  }));
  parts.sort((a, b) => b.delta - a.delta);
  return parts[0].delta > 0 ? TERMS[parts[0].term] : TERMS.geo;
}

/**
 * The course, with the reasoning kept.
 *
 * Replays the chosen path and re-costs every stop that was still available at
 * each step. That is a second pass over the same arithmetic the search did, so
 * the numbers here are the numbers it decided on, not a story told afterwards.
 */
export function explainCourse(rows, opts = {}) {
  const result = planCourse(rows, opts);
  const { today = todayDate(), weights = DEFAULT_WEIGHTS, start = null } = opts;
  const stops = (rows || []).filter(
    (r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.months?.length
  );
  if (!result.order?.length) return { ...result, steps: [], stats: null };

  const byId = new Map(stops.map((r) => [r.id, r]));
  const vibes = new Map(stops.map((r) => [r.id, vibeOf(r)]));
  const todayMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());

  const steps = [];
  const taken = new Set();
  let at = todayMs;
  let prev = start, prevVibe = null;

  for (const id of result.order) {
    const chosen = byId.get(id);
    const options = [];
    for (const cand of stops) {
      if (taken.has(cand.id)) continue;
      const when = nextFeasible(cand.months, cand.leadDays, today, new Date(at));
      if (!when) continue;
      const startMs = Date.parse(`${when.start}T00:00:00Z`);
      const waitDays = Math.round((startMs - at) / DAY);
      const cost = legCost(prev, cand, {
        fromVibe: prevVibe, toVibe: vibes.get(cand.id), waitDays,
      }, weights);
      options.push({ trip: cand, when, cost, waitDays, startMs });
    }
    options.sort((a, b) => a.cost.total - b.cost.total);
    const mine = options.find((o) => o.trip.id === id);
    if (!mine) break;

    const rank = options.indexOf(mine) + 1;
    // Rank 1 means it was also the cheapest step on its own. Beam search does
    // not require that: it will take a dearer leg now when the rest of the
    // course pays for it, and saying "beat X by -0.196" would be a lie about
    // what happened. So the two cases are reported as the different things
    // they are.
    const runnerUp = rank === 1 ? options.find((o) => o.trip.id !== id) || null : null;
    const cheaper = rank > 1 ? options[0] : null;
    steps.push({
      name: chosen.destination,
      on: mine.when.start,
      considered: options.length,
      rank,
      km: mine.cost.km,
      waitDays: Math.max(0, mine.waitDays),
      vibeGap: prevVibe ? Number(mine.cost.vibe.toFixed(3)) : null,
      // No leg is flown into the opening stop when there is no start pin, so
      // there is nothing to justify beyond the season.
      opening: !prev,
      onlyOption: options.length === 1,
      runnerUp: runnerUp ? {
        name: runnerUp.trip.destination,
        km: runnerUp.cost.km,
        waitDays: Math.max(0, runnerUp.waitDays),
        lostBy: Number((runnerUp.cost.total - mine.cost.total).toFixed(3)),
        decidedBy: decidedBy(mine.cost, runnerUp.cost, weights),
      } : null,
      // What was cheaper right here and got passed over anyway.
      passedOver: cheaper ? {
        name: cheaper.trip.destination,
        km: cheaper.cost.km,
        waitDays: Math.max(0, cheaper.waitDays),
        cheaperBy: Number((mine.cost.total - cheaper.cost.total).toFixed(3)),
        decidedBy: decidedBy(cheaper.cost, mine.cost, weights),
      } : null,
    });

    taken.add(id);
    at = mine.startMs + dayCount(chosen.tripLength) * DAY;
    prev = chosen;
    prevVibe = vibes.get(id);
  }

  return { ...result, steps, stats: stats(result, stops, rows, opts) };
}

function stats(result, stops, rows, opts) {
  const want = result.order.length;
  // How many orders exist at this length: n!/(n-k)!
  let orders = 1;
  for (let i = 0; i < want; i++) orders *= stops.length - i;

  const dateOrder = [...stops]
    .map((r) => ({ r, when: nextFeasible(r.months, r.leadDays, opts.today || todayDate()) }))
    .filter((x) => x.when)
    .sort((a, b) => a.when.start.localeCompare(b.when.start));

  // Does taking them soonest-first even produce a schedule you could keep?
  let clashes = 0, back = null;
  for (const { r, when } of dateOrder) {
    const st = Date.parse(`${when.start}T00:00:00Z`);
    if (back !== null && st < back) clashes++;
    back = st + dayCount(r.tripLength) * DAY;
  }
  let dateKm = 0;
  for (let i = 1; i < dateOrder.length; i++) dateKm += kmBetween(dateOrder[i - 1].r, dateOrder[i].r);

  return {
    trips: stops.length,
    stops: want,
    orders,
    examined: result.examined || 0,
    beam: opts.beam || 250,
    dateOrderKm: dateKm,
    dateOrderClashes: clashes,
  };
}
