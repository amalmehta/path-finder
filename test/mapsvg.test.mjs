// The route picture: framing, resolution and how much of the world it carries.
import assert from "node:assert/strict";
import { routeSvg, THEMES } from "../server/mapsvg.js";
import { rangeShape, rangeShapes } from "../server/ranges.js";
import { massifRing } from "../public/massif.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const PAINE = [
  { lat: -51.73, lng: -72.51, label: "Puerto Natales" },
  { lat: -50.94, lng: -72.92, label: "Serón" },
  { lat: -50.82, lng: -73.11, label: "Dickson" },
];
const kb = (svg) => svg.length / 1024;

console.log("\nroute maps\n");

test("nothing placed draws nothing", () => {
  assert.equal(routeSvg([]), "");
  assert.equal(routeSvg([{ lat: null, lng: 4 }]), "");
});

test("every stop gets a numbered dot, in visiting order", () => {
  const svg = routeSvg(PAINE);
  assert.equal((svg.match(/<circle/g) || []).length, 3);
  // Numbered rather than named: nine camps a few kilometres apart piled their
  // labels into one illegible heap.
  for (const n of [1, 2, 3]) assert.ok(svg.includes(`>${n}</text>`), `dot ${n}`);
  assert.ok(!svg.includes("Puerto Natales"), "names live in the legend, not the picture");
});

test("a single stop still draws, with no route line", () => {
  const svg = routeSvg([{ lat: 21.57, lng: -157.9 }]);
  assert.equal((svg.match(/<circle/g) || []).length, 1);
  assert.ok(!svg.includes("stroke-dasharray"), "one place is not a journey");
});

test("a tight circuit is drawn on fine outlines, a world-spanning one on coarse", () => {
  // Same frame, different spans: the detail has to follow the zoom or a
  // ten-kilometre circuit is a featureless blob.
  const tight = routeSvg(PAINE);
  const wide = routeSvg([{ lat: -18.6, lng: -173.98 }, { lat: 51.5, lng: -0.1 }]);
  const points = (svg) => (svg.match(/[ML]/g) || []).length;
  assert.ok(points(tight) > 400, `a close view carries real coastline (got ${points(tight)})`);
  assert.ok(wide.includes("<path"), "and a wide one still draws land");
});

test("offscreen coastline is dropped instead of being clipped by the viewBox", () => {
  // Before this, a zoomed-in map carried every ring on earth at full detail:
  // 148KB of invisible Siberia for a view of Patagonia.
  for (const [name, pts] of [["tight", PAINE], ["wide", [{ lat: 62, lng: -6.9 }, { lat: 65.6, lng: -37.6 }]]])
    // 66 rather than 60 since the ranges became ground rather than lines: a
    // filled footprint costs about 3kB on a world map that is already 56kB of
    // coastline, and thinning it further only buys crude polygons. The guard
    // is here to catch runaway growth - it caught a 115kB regression once -
    // not to hold a number nobody chose.
    assert.ok(kb(routeSvg(pts)) < 66, `${name} map stays small (got ${kb(routeSvg(pts)).toFixed(0)}KB)`);
});

test("the frame holds every stop inside it", () => {
  const svg = routeSvg(PAINE, { width: 1000, height: 600 });
  const dots = [...svg.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)"/g)].map((m) => [+m[1], +m[2]]);
  assert.equal(dots.length, 3);
  for (const [x, y] of dots) {
    assert.ok(x > 0 && x < 1000, `x ${x} is on the canvas`);
    assert.ok(y > 0 && y < 600, `y ${y} is on the canvas`);
  }
});

test("both themes paint every layer, and differ", () => {
  const light = routeSvg(PAINE, { theme: THEMES.light });
  const dark = routeSvg(PAINE, { theme: THEMES.dark });
  for (const [name, theme] of Object.entries(THEMES)) {
    const svg = routeSvg(PAINE, { theme });
    for (const key of ["water", "land", "route", "halo"])
      assert.ok(svg.includes(theme[key]), `${name} uses its ${key}`);
  }
  assert.notEqual(light, dark);
});


test("a range is grown into ridges and spurs, the same way every time", () => {
  const spine = [[46.0, 6.0], [46.5, 9.0], [47.1, 12.0]];
  const once = rangeShape({ name: "Testmassif", spine });
  const twice = rangeShape({ name: "Testmassif", spine });
  assert.deepEqual(once, twice, "the Alps must not reshape themselves on redraw");

  assert.equal(once.ridges.length, 3, "a range is several ridges, not one line");
  assert.ok(once.massifs.length > 1, "and a run of lumps, not one shape");
  assert.ok(once.massifs.every((m) => m.r.length === 7 && Number.isFinite(m.a)),
    "each peak carries its radii and which way it lies");
  assert.ok(once.spurs.length > 0, "with spurs coming off it");
  // Short ranges are the ones at risk of coming out bare.
  for (const r of rangeShapes()) assert.ok(r.spurs.length > 0, `${r.name} has texture`);
  // The ridges sit either side of the spine rather than on top of it.
  const lngs = once.ridges.map((r) => r[0][1]);
  assert.ok(Math.max(...lngs) - Math.min(...lngs) > 0.01, "they are not the same line three times");

  // A different range with the same spine gets a different shape.
  const other = rangeShape({ name: "Elsewhere", spine });
  assert.notDeepEqual(other.ridges, once.ridges);
});

test("range detail suits the frame, so a world map is not mostly invisible geometry", () => {
  const world = routeSvg([{ lat: 64, lng: -21 }, { lat: -33, lng: 151 }, { lat: 35, lng: 139 }]);
  // A frame over a range, not merely a small one: spurs are culled when they
  // fall outside the frame, so a tight box beside the Dolomites proves nothing.
  const onTheAlps = routeSvg([{ lat: 45.9, lng: 7.5 }, { lat: 47.1, lng: 12.0 }]);

  // Mountains are stamped from one definition, so what varies with the frame
  // is how many go down, not what they are made of.
  const count = (svg) => (svg.match(/href="#peak\d/g) || []).length;
  assert.ok(count(world) > 0, "a world map still has mountains on it");
  assert.ok(count(onTheAlps) > count(world) / 2, "and a close one has more of them");
  assert.ok(!world.includes('id="ridges"'), "the crest line under them is close work only");
  assert.ok(onTheAlps.includes('id="ridges"'), "and is there when it can be seen");
  assert.ok(kb(world) < 66, `a world map stays small (got ${kb(world).toFixed(0)}KB)`);
});

test("the summits worth recognising are there, and are quiet about it", () => {
  const capped = rangeShapes().flatMap((r) => r.massifs.filter((m) => m.cap));
  assert.ok(capped.length >= 25, "a good few of them");
  assert.ok(capped.some((m) => m.cone), "some of them volcanoes, which are rounder");

  // Each one joins the range it is nearest, so it culls and travels with it.
  const himalaya = rangeShapes().find((r) => r.name === "Himalaya");
  assert.ok(himalaya.massifs.some((m) => m.cap), "Everest is on the Himalaya, not loose");

  // They show where they can be seen and not where they cannot.
  const alps = routeSvg([{ lat: 45.9, lng: 7.5 }, { lat: 47.1, lng: 12.0 }]);
  const world = routeSvg([{ lat: 64, lng: -21 }, { lat: -33, lng: 151 }, { lat: 35, lng: 139 }]);
  assert.ok(/href="#peakcap\d/.test(alps), "close in, Mont Blanc and the Matterhorn wear their ice");
  assert.ok(!/href="#peakcap\d/.test(world), "out at world scale it would be a lighter pixel nobody sees");

  // And the summits are not all the same mountain turned round.
  const used = new Set(alps.match(/href="#peak\d/g) || []);
  assert.ok(used.size >= 4, `a range wears several profiles (saw ${used.size})`);
});

test("every range makes geometry that lands on the planet", () => {
  for (const r of rangeShapes()) {
    const lumps = r.massifs.flatMap((m) => [massifRing(m, 1), massifRing(m, 0.34)]);
    for (const line of [...r.ridges, ...r.spurs, ...lumps]) {
      for (const [lat, lng] of line) {
        assert.ok(lat >= -90 && lat <= 90, `${r.name} latitude ${lat}`);
        assert.ok(lng >= -180 && lng <= 180, `${r.name} longitude ${lng}`);
      }
    }
  }
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");

process.exit(failures ? 1 : 0);
