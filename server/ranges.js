// The world's mountains, roughly.
//
// Nothing vendored here knows about elevation: world-atlas is coastlines and
// borders, and a real relief layer is a raster nobody wants to ship with a
// travel planner. So these are spines - the line a range runs along - drawn
// coarse enough that being approximate is the right amount of precision.
//
// They are approximate. A spine is where a range goes, not where its peaks
// are, and at the zoom these are visible that is the honest level of detail.
// What they are for is giving the land somewhere to be high, and saying why
// half this map's trips are where they are: the Lofoten wall, the Caucasus
// behind Bazarduzu, the Andes behind Torres del Paine, the Karakoram behind a
// highway on the want list.
//
// [lat, lng] to match Leaflet, which is the only consumer that cares.

export const RANGES = [
  { name: "Scandes", spine: [[69.5, 20.5], [67.5, 16.0], [65.0, 13.5], [62.5, 9.0], [60.5, 7.5], [59.5, 6.5]] },
  { name: "Lofoten Wall", spine: [[68.4, 15.0], [68.1, 13.8], [67.8, 13.0], [67.5, 12.2]] },
  { name: "Scottish Highlands", spine: [[58.4, -4.9], [57.6, -5.0], [57.0, -4.5], [56.6, -5.0], [56.2, -4.6]] },
  { name: "Pyrenees", spine: [[43.3, -1.6], [42.9, -0.5], [42.7, 0.7], [42.5, 1.6], [42.4, 2.6]] },
  { name: "Alps", spine: [[46.0, 6.0], [45.9, 7.5], [46.5, 9.0], [46.9, 10.5], [47.1, 12.0], [47.4, 13.5]] },
  { name: "Dolomites", spine: [[46.55, 11.4], [46.4, 11.9], [46.3, 12.3]] },
  { name: "Apennines", spine: [[44.2, 10.0], [43.2, 12.3], [42.3, 13.6], [41.0, 14.9], [39.5, 16.2]] },
  { name: "Carpathians", spine: [[49.5, 19.0], [48.9, 21.5], [47.9, 24.0], [46.5, 25.5], [45.4, 24.0], [45.6, 22.0]] },
  { name: "Pindus", spine: [[40.5, 20.8], [39.9, 21.0], [39.4, 21.3], [38.8, 21.8]] },
  { name: "Caucasus", spine: [[43.4, 40.5], [43.1, 42.5], [42.7, 44.5], [42.0, 46.5], [41.3, 48.0]] },
  { name: "Urals", spine: [[67.0, 65.0], [64.0, 59.5], [60.0, 59.0], [56.0, 58.5], [52.0, 58.0]] },
  { name: "Taurus", spine: [[37.5, 29.5], [37.2, 32.0], [37.6, 35.0], [37.9, 37.5]] },
  { name: "Zagros", spine: [[38.0, 45.0], [35.5, 47.0], [33.0, 49.5], [30.5, 52.0], [28.5, 54.5]] },
  { name: "Hindu Kush", spine: [[36.5, 70.5], [35.8, 69.5], [35.0, 68.0]] },
  { name: "Karakoram", spine: [[36.4, 74.8], [36.0, 76.0], [35.5, 77.3]] },
  { name: "Himalaya", spine: [[35.3, 74.5], [34.0, 77.5], [32.0, 79.5], [30.3, 81.5], [28.5, 84.0], [27.8, 87.0], [27.5, 89.5], [28.2, 92.0]] },
  { name: "Tien Shan", spine: [[42.8, 74.0], [42.3, 77.0], [42.0, 80.0], [42.5, 83.0]] },
  { name: "Altai", spine: [[50.5, 86.0], [49.5, 88.0], [48.5, 89.5]] },
  { name: "Japanese Alps", spine: [[36.8, 137.6], [36.3, 137.7], [35.7, 138.0]] },
  { name: "Andes", spine: [[10.0, -73.0], [5.0, -75.5], [0.0, -78.0], [-5.0, -78.5], [-10.0, -76.0], [-15.5, -71.5], [-20.0, -68.5], [-27.0, -69.0], [-33.0, -70.0], [-38.0, -71.0], [-43.0, -71.8], [-48.0, -73.0], [-51.5, -73.0]] },
  { name: "Rockies", spine: [[60.0, -128.0], [55.0, -122.0], [50.0, -116.0], [45.0, -111.0], [40.0, -106.5], [35.5, -106.0]] },
  { name: "Cascades", spine: [[49.0, -121.0], [47.0, -121.5], [45.0, -121.8], [43.0, -122.0], [41.0, -122.0]] },
  { name: "Sierra Nevada", spine: [[40.0, -121.0], [38.5, -119.8], [37.0, -118.6], [35.8, -118.2]] },
  { name: "Alaska Range", spine: [[63.5, -150.0], [62.8, -147.0], [62.0, -144.0]] },
  { name: "Appalachians", spine: [[45.5, -70.5], [43.0, -72.5], [40.5, -76.0], [37.5, -80.5], [35.0, -83.5]] },
  { name: "Sierra Madre Oriental", spine: [[26.0, -100.5], [23.5, -99.5], [21.5, -99.0], [19.5, -98.0]] },
  { name: "Atlas", spine: [[31.0, -8.5], [31.8, -6.5], [33.0, -4.5], [34.5, -2.0], [35.5, 0.5]] },
  { name: "Ethiopian Highlands", spine: [[13.5, 38.0], [11.5, 38.5], [9.5, 39.0], [7.5, 38.5]] },
  { name: "Drakensberg", spine: [[-25.5, 30.5], [-28.0, 29.5], [-30.0, 28.8], [-31.5, 28.0]] },
  { name: "Southern Alps", spine: [[-42.0, 172.0], [-43.3, 170.8], [-44.5, 168.8]] },
  { name: "Great Dividing Range", spine: [[-17.0, 145.5], [-22.0, 148.0], [-28.0, 152.0], [-33.0, 150.5], [-37.0, 147.0]] },
  { name: "Serra Geral", spine: [[-22.0, -44.5], [-25.0, -49.0], [-28.5, -50.0], [-29.5, -50.5]] },
];

// --- the ones worth recognising ----------------------------------------------
//
// A few dozen summits that someone who knows mountains would expect to find,
// placed properly rather than left to the scatter. They are drawn the same way
// as every other peak and then given one extra pass: a small pale cap, which
// at this scale is what snow and ice look like from above.
//
// It is meant to be quiet. Nothing is labelled and nothing is outlined; the
// cap is a shade, and you either notice that Everest and Denali are brighter
// than what surrounds them or you do not. `cone` is for the ones that stand
// alone and are near enough symmetrical - a volcano is a circle from above,
// where a ridge summit is not.
export const NOTABLE = [
  { name: "Everest", lat: 27.988, lng: 86.925 },
  { name: "K2", lat: 35.881, lng: 76.513 },
  { name: "Kangchenjunga", lat: 27.703, lng: 88.147 },
  { name: "Nanga Parbat", lat: 35.238, lng: 74.589 },
  { name: "Denali", lat: 63.069, lng: -151.007 },
  { name: "Logan", lat: 60.567, lng: -140.405 },
  { name: "Aconcagua", lat: -32.653, lng: -70.011 },
  { name: "Mont Blanc", lat: 45.8326, lng: 6.8652 },
  { name: "Matterhorn", lat: 45.9766, lng: 7.6585 },
  { name: "Eiger", lat: 46.5775, lng: 8.0053 },
  { name: "Elbrus", lat: 43.3499, lng: 42.4453, cone: true },
  { name: "Aoraki", lat: -43.595, lng: 170.1418 },
  { name: "Fitz Roy", lat: -49.2718, lng: -73.0439 },
  { name: "Torres del Paine", lat: -50.9423, lng: -73.4068 },
  { name: "Kilimanjaro", lat: -3.0674, lng: 37.3556, cone: true },
  { name: "Mount Kenya", lat: -0.152, lng: 37.308, cone: true },
  { name: "Fuji", lat: 35.3606, lng: 138.7274, cone: true },
  { name: "Rainier", lat: 46.8523, lng: -121.7603, cone: true },
  { name: "Baker", lat: 48.7767, lng: -121.8144, cone: true },
  { name: "Shasta", lat: 41.4092, lng: -122.1949, cone: true },
  { name: "Etna", lat: 37.751, lng: 14.993, cone: true },
  { name: "Teide", lat: 28.2724, lng: -16.6425, cone: true },
  { name: "Damavand", lat: 35.955, lng: 52.109, cone: true },
  { name: "Ararat", lat: 39.702, lng: 44.298, cone: true },
  { name: "Cotopaxi", lat: -0.6807, lng: -78.4377, cone: true },
  { name: "Chimborazo", lat: -1.4692, lng: -78.8175, cone: true },
  { name: "Olympus", lat: 40.0853, lng: 22.3588 },
  { name: "Ben Nevis", lat: 56.7969, lng: -5.0036 },
  { name: "Snæfellsjökull", lat: 64.8081, lng: -23.7764, cone: true },
  { name: "Hvannadalshnúkur", lat: 64.0194, lng: -16.6758 },
];

/**
 * The notable summits as peaks, marked so they can be given their cap.
 *
 * Slightly larger than the scatter around them, because they are, and seeded
 * off their own name so each keeps its shape between redraws.
 */
export function notablePeaks() {
  return NOTABLE.map((peak) => {
    const rnd = mulberry32(seedOf(`notable:${peak.name}`));
    const base = peak.cone ? 0.3 : 0.26;
    const rough = peak.cone ? 0.08 : 0.3; // a volcano is nearly a circle from above
    const r = [];
    for (let k = 0; k < 7; k++) r.push(round3(base * (1 - rough / 2 + rnd() * rough)));
    return { c: [peak.lat, peak.lng], r, a: round3(rnd() * Math.PI), cap: true, cone: Boolean(peak.cone) };
  });
}

// --- turning a spine into something with a texture ---------------------------
//
// A range drawn as one stroked line reads as a road. What makes it read as
// ground is that a range is not a line at all: it is several ridges running
// roughly parallel, with spurs coming off them, none of it straight.
//
// So the spine above is a skeleton, and the shape below is grown from it:
// a few wandering ridges either side of the centre, and short spurs along
// them. All of it from a seeded generator keyed on the range's own name, so
// the Alps look like the Alps on every redraw, in the app and in an exported
// map, rather than shimmering into a new shape each time.

/** Small, fast, and the same sequence every time for a given seed. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(name) {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Degrees of longitude shrink toward the poles; a shape drawn without this leans. */
const squeeze = (lat) => Math.max(0.2, Math.cos(lat * Math.PI / 180));

/** Walk the spine at a fixed step so the texture does not bunch up at corners. */
function densify(spine, step) {
  const out = [];
  for (let i = 0; i < spine.length - 1; i++) {
    const [la1, ln1] = spine[i];
    const [la2, ln2] = spine[i + 1];
    const dy = la2 - la1;
    const dx = (ln2 - ln1) * squeeze((la1 + la2) / 2);
    const span = Math.hypot(dx, dy);
    const n = Math.max(1, Math.round(span / step));
    for (let k = 0; k < n; k++) out.push([la1 + (dy * k) / n, ln1 + ((ln2 - ln1) * k) / n]);
  }
  out.push(spine[spine.length - 1]);
  return out;
}

/** The unit vector across the range at each point, pointing left of travel. */
function normals(points) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dy = b[0] - a[0];
    const dx = (b[1] - a[1]) * squeeze(p[0]);
    const len = Math.hypot(dx, dy) || 1;
    return [-dx / len, dy / len]; // [dLat, dLng-ish], scaled back when used
  });
}

/** Smooth a run of random values so the wander is a wander, not a jitter. */
function smooth(values, passes = 2) {
  let v = values.slice();
  for (let p = 0; p < passes; p++) {
    v = v.map((_, i) => {
      const a = v[Math.max(0, i - 1)];
      const b = v[i];
      const c = v[Math.min(v.length - 1, i + 1)];
      return (a + b + b + c) / 4;
    });
  }
  return v;
}

const round = (n) => Math.round(n * 1000) / 1000;

/**
 * One range as drawable geometry: ridges to stroke, and spurs coming off them.
 *
 * `width` is how far across the range is in degrees, which is the one number
 * worth varying by hand - the Andes are long and narrow, the Tien Shan short
 * and broad - but a sensible default from the spine's own length is close
 * enough for every range here.
 */
export function rangeShape(range) {
  const rnd = mulberry32(seedOf(range.name));
  const spine = range.spine;

  // Long ranges get a coarser step: the point is texture, not survey data.
  let span = 0;
  for (let i = 0; i < spine.length - 1; i++) {
    span += Math.hypot(
      spine[i + 1][0] - spine[i][0],
      (spine[i + 1][1] - spine[i][1]) * squeeze(spine[i][0])
    );
  }
  // Scaled to the range rather than fixed: a flat floor gave the Dolomites
  // three sample points, one candidate spur and a coin toss over whether it
  // got drawn at all, so four of the shorter ranges came out with no texture.
  const step = Math.min(2.2, Math.max(0.12, span / 16));
  const width = range.width || Math.min(1.5, Math.max(0.35, span / 22));

  const line = densify(spine, step);
  const norm = normals(line);
  const across = (p, n, d) => [
    round(p[0] + n[1] * d),
    round(p[1] + (n[0] * d) / squeeze(p[0])),
  ];

  // How fat the range is at each point along it, so the footprint is not a
  // lens. Two frequencies: a slow one that makes whole massifs, and a fast
  // rough one that keeps the edge from being a curve. A smooth outline is the
  // single thing that most made this look drawn rather than seen.
  const slow = smooth(line.map(() => rnd()), 4);
  const fast = smooth(line.map(() => rnd()), 1);
  const bulge = line.map((_, i) => slow[i] * 0.72 + fast[i] * 0.28);

  // Three ridges: one near the centre and one to either side, each wandering.
  const ridges = [];
  for (const seat of [-0.62, 0.04, 0.58]) {
    const wobble = smooth(line.map(() => rnd() - 0.5));
    ridges.push(line.map((p, i) => across(p, norm[i], (seat + wobble[i] * 0.7) * width)));
  }

  // Spurs: short strokes running off the range, alternating sides, skipping
  // some so the spacing is not a comb.
  const spurs = [];
  for (let i = 1; i < line.length - 1; i++) {
    if (rnd() < 0.42) continue;
    const side = rnd() < 0.5 ? -1 : 1;
    const from = (0.1 + rnd() * 0.35) * side * width;
    const to = from + side * (0.45 + rnd() * 0.75) * width;
    spurs.push([across(line[i], norm[i], from), across(line[i], norm[i], to)]);
  }

  // --- the body of the range ------------------------------------------------
  //
  // Strokes were the problem: however many you draw, a range made of lines
  // reads as lines. Ground reads as ground when it is filled, when it rises,
  // and when it is lumpy.
  //
  // --- the peaks it is actually made of -------------------------------------
  //
  // A dozen big lumps laid end to end still reads as streaks, because that is
  // what it is: long shapes smeared along a line. What a range looks like from
  // above is not a few masses, it is a great many summits packed together, and
  // the texture is the gaps and shadows between them.
  //
  // So the unit is a peak, not a massif: small, roughly round rather than
  // drawn out, and scattered across the whole width of the range instead of
  // threaded along its middle. There are three or four per step where there
  // used to be one.
  //
  // Each travels as a centre and seven radii rather than a finished polygon,
  // and public/massif.js grows the ring at both ends, so the app and an
  // exported map cannot disagree about where a mountain is.
  const massifs = [];
  for (let i = 0; i < line.length; i += 1) {
    const t = line.length === 1 ? 0.5 : i / (line.length - 1);
    // Thinning out toward the ends, where a range runs out rather than stops.
    const taper = Math.sin(Math.PI * t) ** 0.45;
    const here = 2 + Math.floor(rnd() * 3); // three or four, give or take

    for (let k = 0; k < here; k++) {
      if (rnd() > 0.35 + taper * 0.65) continue; // sparser at the tips

      // Across the full width, not along the middle: a range has flanks.
      const lean = (rnd() * 2 - 1) * width * 1.05;
      // And along it, so the peaks do not fall into rows.
      const drift = (rnd() - 0.5) * step * 0.9;
      const base = width * (0.16 + rnd() * 0.26) * (0.5 + taper * 0.6);

      const radii = [];
      for (let q = 0; q < 7; q++) radii.push(base * (0.68 + rnd() * 0.64));
      const smoothed = radii.map((_, q) => {
        const a = radii[(q + radii.length - 1) % radii.length];
        const c = radii[(q + 1) % radii.length];
        return round3((a + radii[q] * 2 + c) / 4);
      });

      const at = across(line[i], norm[i], lean);
      massifs.push({
        c: [round3(at[0] + drift * norm[i][1]), round3(at[1] + drift * norm[i][0])],
        r: smoothed,
        // Turned every which way. Peaks are not combed.
        a: round3(rnd() * Math.PI),
      });
    }
  }

  return { name: range.name, spine, ridges, spurs, massifs };
}

const round3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Every range, as geometry, with the notable summits folded in.
 *
 * Each notable peak joins whichever range it is nearest, so it travels and
 * culls with that range rather than needing a list of its own everywhere.
 */
let shaped = null;
export function rangeShapes() {
  if (shaped) return shaped;
  shaped = RANGES.map(rangeShape);

  for (const peak of notablePeaks()) {
    let nearest = null;
    let best = Infinity;
    for (const range of shaped) {
      for (const [lat, lng] of range.spine) {
        const d = Math.hypot(lat - peak.c[0], (lng - peak.c[1]) * squeeze(lat));
        if (d < best) { best = d; nearest = range; }
      }
    }
    (nearest || shaped[0]).massifs.push(peak);
  }
  return shaped;
}
