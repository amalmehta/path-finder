// Which part of the world a pin sits in, from its coordinates alone.
//
// These are boxes, not borders. They are drawn to be right about where people
// actually pin things and to fail quietly elsewhere: order matters, the first
// box that contains the point wins, and anything that falls through is
// "Elsewhere" rather than a guess. Nothing here decides anything - it only
// groups pins by colour on the map - so approximate is the honest trade.

export const REGION_NAMES = [
  "Europe",
  "Africa",
  "Middle East",
  "South Asia",
  "East Asia",
  "Southeast Asia",
  "Oceania",
  "North America",
  "Latin America",
  "Polar",
  "Elsewhere",
];

const within = (v, lo, hi) => v >= lo && v <= hi;

// Ordered most specific first. Overlaps are resolved by position in this list.
const BOXES = [
  // Both ends of the world, before anything else can claim them.
  { name: "Polar", test: (lat) => lat < -60 || lat > 73 },

  // Mainland Southeast Asia runs further north than the islands do, and south of
  // it China starts: past 110°E anything above Luzon is East Asia, not Southeast.
  { name: "Southeast Asia", test: (lat, lng) => within(lat, -11, 28.5) && within(lng, 92, 110) },
  { name: "Southeast Asia", test: (lat, lng) => within(lat, -11, 18.5) && within(lng, 110, 141) },
  { name: "East Asia", test: (lat, lng) => within(lat, 18, 55) && within(lng, 92, 146) },
  { name: "South Asia", test: (lat, lng) => within(lat, 5, 38) && within(lng, 60, 92) },
  { name: "Middle East", test: (lat, lng) => within(lat, 12, 43) && within(lng, 34, 63) },

  // New Zealand and the Pacific, including the far side of the dateline.
  { name: "Oceania", test: (lat, lng) => within(lat, -50, 0) && (lng >= 110 || lng <= -130) },
  { name: "Oceania", test: (lat, lng) => within(lat, -50, -28) && within(lng, 160, 180) },

  // Iceland sits inside the Greenland box below, so it is claimed first.
  { name: "Europe", test: (lat, lng) => within(lat, 62, 67.5) && within(lng, -25, -12) },
  // Greenland, which nothing else covers: its east coast reaches -17, which the
  // Europe box would take, and its middle longitudes fall in the gap between the
  // Europe and North America boxes entirely. Above 73 it is already Polar.
  { name: "North America", test: (lat, lng) => within(lat, 58, 84) && within(lng, -75, -17) },

  // Europe precedes Africa, or the Aegean reads as African: Milos and Crete sit
  // south of Tunis. The cost is the reverse error on the Maghreb coast - Tunis
  // and Tangier land in Europe. The Strait of Gibraltar is 14km wide and these
  // are boxes; at this resolution one of the two has to be wrong.
  { name: "Europe", test: (lat, lng) => within(lat, 35, 73) && within(lng, -32, 60) },
  { name: "Africa", test: (lat, lng) => within(lat, -35, 38) && within(lng, -20, 52) },

  // Mexico and everything below it read as Latin America, so this precedes North America.
  { name: "Latin America", test: (lat, lng) => within(lat, -56, 32.5) && within(lng, -118, -34) },
  { name: "North America", test: (lat, lng) => within(lat, 13, 84) && within(lng, -172, -50) },
];

export function regionOf(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // Pins can carry a wrapped longitude after being dragged across the dateline.
  const x = ((((lng + 180) % 360) + 360) % 360) - 180;
  for (const box of BOXES) if (box.test(lat, x)) return box.name;
  return "Elsewhere";
}
