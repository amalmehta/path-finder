// Links out to the places that actually know the prices.
//
// This app does not quote flights or room rates and should not pretend to:
// anything it printed would be a guess that went stale the day it was written,
// and a wrong number here is worse than no number. What it can do is hand over
// the search already filled in - the right airports, the right month, the right
// town - so the real prices are one click away rather than twenty minutes of
// retyping.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-11" -> "November 2026". Anything else comes back empty. */
export function monthName(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ""));
  if (!m) return "";
  const i = Number(m[2]) - 1;
  if (i < 0 || i > 11) return "";
  return `${MONTHS[i]} ${m[1]}`;
}

/**
 * A flight search from home to somewhere, for a month.
 *
 * Google Flights is asked in words rather than IATA codes, because the app
 * knows "Tromsø" and not "TOS", and guessing a code puts someone on a plane to
 * the wrong country.
 */
/** @param {{ from: string, to: string, month?: string, out?: string|null, back?: string|null }} where */
export function flightSearch({ from, to, month, out = null, back = null }) {
  const origin = String(from || "").trim();
  const destination = String(to || "").trim();
  if (!origin || !destination) return null; // no home set, or nowhere to go
  // Real days when the trip has them - a date chosen, or one it is offered -
  // and the month otherwise.
  const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? d : null);
  const when = day(out)
    ? ` on ${day(out)}${day(back) ? ` returning ${day(back)}` : ""}`
    : monthName(month) ? ` in ${monthName(month)}` : "";
  const q = `Flights from ${origin} to ${destination}${when}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`;
}

/**
 * Somewhere to stay in a town.
 *
 * With the nights when they are known - a trip with a date, or one offered,
 * laid out base by base - and without when they are not: a date range the
 * app invented is how you end up looking at the wrong prices.
 */
/** @param {{ place: string, checkin?: string|null, checkout?: string|null }} where */
export function staySearch({ place, checkin = null, checkout = null }) {
  // A base is often named with a note on it - "Tórshavn (old harbour side)",
  // "Reine — the far end" - which a booking site's search reads as part of
  // the place and finds nothing for. The town is searched; the note is not.
  const where = String(place || "").replace(/\s*\([^)]*\)/g, "").split(/\s+[—–]\s+/)[0].trim();
  if (!where) return null;
  const day = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
  const dates = day(checkin) && day(checkout) && checkout > checkin ? `&checkin=${checkin}&checkout=${checkout}` : "";
  return `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(where)}${dates}`;
}

/**
 * Each base's nights on real dates, from the day the trip leaves: the first
 * base from the departure, each next one from where the last ended.
 * [{ name, checkin, checkout }], or [] with no date or no bases.
 */
export function baseNights(basecamps, leave, addDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(leave || ""))) return [];
  let at = leave;
  return (basecamps || []).map((b) => {
    const nights = Math.max(1, Number(b.nights) || 1);
    const out = { name: b.name, checkin: at, checkout: addDays(at, nights) };
    at = out.checkout;
    return out;
  });
}

/**
 * How to get there, from where they live.
 *
 * Driving directions rather than flights: at this range the question is which
 * road and how long, and the map knows that better than anything this app
 * could write down.
 */
export function drivingDirections({ from, to }) {
  const start = String(from || "").trim();
  const end = String(to || "").trim();
  if (!start || !end) return null;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(start)}&destination=${encodeURIComponent(end)}&travelmode=driving`;
}
