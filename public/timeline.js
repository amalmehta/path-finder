// Trips taken, read out of a Google Maps Timeline export.
//
// Taken has been empty since September: logging a trip was a form per trip,
// filled from memory. Google keeps where you were, and hands it over as a
// file - on the phone (Settings → Location → Timeline → Export) as
// Timeline.json, or from Google Takeout as one file per month. This reads
// either, keeps only the stays somewhere far from home, and joins the days
// away into trips, for the person to look over before any is logged.
//
// Read in the page: an export runs to tens of megabytes and never needs to
// leave the machine whole. Plain functions of their arguments, so tested
// without a browser.

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export const kmApart = (a, b) => {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
};

/** "48.8566°, 2.3522°" or "geo:48.8566,2.3522" as { lat, lng }, or null. */
function latLngOf(v) {
  const m = /(-?\d+(?:\.\d+)?)°?,\s*(-?\d+(?:\.\d+)?)°?/.exec(String(v || "").replace(/^geo:/, ""));
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * Every visit in an export, whichever kind it is, as
 * { lat, lng, start, end, name } with ISO times. Unknown shapes give [].
 */
export function readVisits(json) {
  const out = [];
  const push = (pos, start, end, name = "") => {
    if (!pos || !start) return;
    const s = Date.parse(start), e = Date.parse(end || start);
    if (!Number.isFinite(s)) return;
    out.push({ ...pos, start: new Date(s).toISOString(), end: new Date(Number.isFinite(e) ? e : s).toISOString(), name: String(name || "").slice(0, 120) });
  };
  // The phone's export: { semanticSegments: [...] }, or the older Android one: a bare list of segments.
  const segments = Array.isArray(json) ? json : json?.semanticSegments;
  for (const seg of Array.isArray(segments) ? segments : []) {
    const top = seg?.visit?.topCandidate;
    if (top) push(latLngOf(top.placeLocation?.latLng ?? top.placeLocation), seg.startTime, seg.endTime);
  }
  // Takeout's monthly files: { timelineObjects: [{ placeVisit: {...} }] }.
  for (const obj of Array.isArray(json?.timelineObjects) ? json.timelineObjects : []) {
    const v = obj?.placeVisit;
    if (!v?.location) continue;
    const pos = Number.isFinite(v.location.latitudeE7) ? { lat: v.location.latitudeE7 / 1e7, lng: v.location.longitudeE7 / 1e7 } : null;
    push(pos, v.duration?.startTimestamp ?? v.duration?.startTimestampMs, v.duration?.endTimestamp ?? v.duration?.endTimestampMs, v.location.name || v.location.address);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * The days away, as trips: visits further than `awayKm` from home, joined
 * while each starts within `gapDays` of the last ending, kept when they cover
 * a night. Each trip: { start, end, days, lat, lng, km, names, visits }, its
 * position the stay where most time was spent. Newest first.
 */
export function tripsFromVisits(visits, home, { awayKm = 100, gapDays = 2 } = {}) {
  if (!home || !Number.isFinite(home.lat)) return [];
  const away = visits.filter((v) => kmApart(home, v) >= awayKm);
  const runs = [];
  for (const v of away) {
    const last = runs.at(-1);
    if (last && Date.parse(v.start) - Date.parse(last.at(-1).end) <= gapDays * 86400000) last.push(v);
    else runs.push([v]);
  }
  return runs.map((run) => {
    const start = run[0].start.slice(0, 10);
    const end = run.reduce((m, v) => (v.end > m ? v.end : m), run[0].end).slice(0, 10);
    const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
    const stay = (v) => Date.parse(v.end) - Date.parse(v.start);
    const main = run.reduce((m, v) => (stay(v) > stay(m) ? v : m), run[0]);
    const names = [...new Set(run.map((v) => v.name).filter(Boolean))].slice(0, 4);
    return { start, end, days, lat: main.lat, lng: main.lng, km: kmApart(home, main), names, visits: run.length };
  }).filter((t) => t.days >= 2).sort((a, b) => b.start.localeCompare(a.start));
}
