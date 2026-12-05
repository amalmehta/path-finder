// What a plan sits near: the places already on their map, the other plans
// that go to the same ground, and the plan as a file a maps app can open.
//
// Nearby pins were only used for weekends; a plan never said that the place
// they pinned a year ago is an hour from its second base. Two plans could
// both stay in Bodø without either saying so. And places came in from Google
// Maps files but nothing went back out.
import { kmBetween } from "./course.js";
import { validCoords } from "./kernel.js";

/** How close counts as near a base: about two hours on the road. */
export const NEAR_KM = 120;
/** How close two bases have to be for two plans to be on the same ground. */
export const SAME_GROUND_KM = 60;

const bases = (trip) => (trip?.itinerary?.basecamps || []).filter((b) => validCoords(b.lat, b.lng));
const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/**
 * Their own pins within reach of any base, nearest first, each with the base
 * it is near and how far. A pin that is the base itself is left out.
 */
export function nearPins(trip, pins, km = NEAR_KM) {
  const stays = bases(trip);
  if (!stays.length) return [];
  const out = [];
  for (const p of pins || []) {
    if (!validCoords(p.lat, p.lng)) continue;
    let best = null;
    for (const b of stays) {
      const d = kmBetween(b, p);
      if (!best || d < best.km) best = { km: d, base: b.name };
    }
    if (!best || best.km > km) continue;
    if (best.km < 3 || same(p.name, best.base)) continue;
    out.push({ id: p.id, name: p.name, km: best.km, base: best.base, note: pinWords(p) });
  }
  return out.sort((a, b) => a.km - b.km).slice(0, 8);
}

/**
 * What to say beside a pin: what they want to do there, or their note. A pin
 * that a vague line was turned into keeps that line as "You wrote: Norway",
 * which read as a note they had written; it is said as what it is.
 */
export function pinWords(p) {
  if (p.experience) return p.experience;
  const note = String(p.yourNote || "").trim();
  const m = /^You wrote:\s*(.+)$/s.exec(note);
  return m ? `from your line "${m[1].trim()}"` : note;
}

/**
 * The other live plans with a base on the same ground as one of this plan's,
 * each with the two bases that meet. A copy and what it was copied from are
 * said too: that is the overlap the copy was made for.
 */
export function overlaps(trip, trips, km = SAME_GROUND_KM) {
  const mine = bases(trip);
  if (!mine.length) return [];
  const out = [];
  for (const other of trips || []) {
    if (other.id === trip.id || other.archivedAt) continue;
    let meet = null;
    for (const a of mine) for (const b of bases(other)) {
      const d = kmBetween(a, b);
      if (d <= km && (!meet || d < meet.km)) meet = { km: d, here: a.name, there: b.name };
    }
    if (meet) out.push({ id: other.id, copy: other.copyOf === trip.id || trip.copyOf === other.id, ...meet });
  }
  return out.sort((a, b) => a.km - b.km);
}

const esc = (v) => String(v ?? "").replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

/**
 * The plan as KML, for Google My Maps, Google Earth or anything else that
 * opens one: each base as a place with its nights and what each day there
 * holds, the route between them in order, and their own pins nearby.
 */
export function planKml(trip, near = []) {
  const it = trip.itinerary || {};
  const stays = bases(trip);
  const days = it.days || [];
  let from = 1;
  const placemarks = stays.map((b, i) => {
    const nights = Number(b.nights) || 0;
    const here = days.filter((d) => d.day >= from && d.day < from + Math.max(1, nights));
    from += Math.max(1, nights);
    const lines = [
      `${nights} night${nights === 1 ? "" : "s"}. ${b.whyHere || ""}`.trim(),
      ...here.map((d) => `Day ${d.day}: ${d.theme}`),
    ];
    return `    <Placemark>
      <name>${esc(`${i + 1}. ${b.name}`)}</name>
      <description>${esc(lines.join("\n"))}</description>
      <styleUrl>#base</styleUrl>
      <Point><coordinates>${b.lng},${b.lat},0</coordinates></Point>
    </Placemark>`;
  });
  const route = stays.length > 1
    ? `    <Placemark>
      <name>The route</name>
      <styleUrl>#route</styleUrl>
      <LineString><tessellate>1</tessellate><coordinates>${stays.map((b) => `${b.lng},${b.lat},0`).join(" ")}</coordinates></LineString>
    </Placemark>`
    : "";
  const pins = near.filter((p) => validCoords(p.lat, p.lng)).map((p) => `    <Placemark>
      <name>${esc(p.name)}</name>
      <description>${esc(`On your map, ${p.km} km from ${p.base}.${p.note ? ` ${p.note}` : ""}`)}</description>
      <styleUrl>#pin</styleUrl>
      <Point><coordinates>${p.lng},${p.lat},0</coordinates></Point>
    </Placemark>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(it.title || trip.destination)}</name>
    <Style id="base"><IconStyle><color>ff2e7ab8</color><scale>1.1</scale></IconStyle></Style>
    <Style id="pin"><IconStyle><color>ff888888</color><scale>0.8</scale></IconStyle></Style>
    <Style id="route"><LineStyle><color>ff2e7ab8</color><width>3</width></LineStyle></Style>
    <Folder>
      <name>Where you sleep</name>
${[...placemarks, route].filter(Boolean).join("\n")}
    </Folder>${pins.length ? `
    <Folder>
      <name>On your map nearby</name>
${pins.join("\n")}
    </Folder>` : ""}
  </Document>
</kml>
`;
}

/**
 * The bases in order as Google Maps directions, which opens in the Maps app
 * on a phone. Google takes at most nine stops between the ends.
 */
export function directionsUrl(trip) {
  const stays = bases(trip);
  if (stays.length < 2) {
    const one = stays[0];
    return one ? `https://www.google.com/maps/search/?api=1&query=${one.lat},${one.lng}` : null;
  }
  const at = (b) => `${b.lat},${b.lng}`;
  const middle = stays.slice(1, -1).slice(0, 9);
  return `https://www.google.com/maps/dir/?api=1&origin=${at(stays[0])}&destination=${at(stays.at(-1))}${middle.length ? `&waypoints=${encodeURIComponent(middle.map(at).join("|"))}` : ""}`;
}
