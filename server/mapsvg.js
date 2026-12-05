// A route map drawn as plain SVG from the same world outlines the app's map
// uses. It goes inside the downloaded itinerary, so the file carries its own
// picture and needs no network to render.
import { createRequire } from "node:module";
import { rangeShapes } from "./ranges.js";
import { massifRing } from "../public/massif.js";
import { peakShapes, silhouette, litFace } from "../public/mountains.js";

const require = createRequire(import.meta.url);
const { feature } = require("topojson-client");

// Outlines at three resolutions, each parsed at most once. A route across an
// ocean is well served by the coarse set; a circuit whose camps sit ten
// kilometres apart is drawn on it as a featureless blob, and needs the fine one.
const LAND = new Map();
function landPolygons(res = "110m") {
  if (!LAND.has(res)) {
    const world = require(`world-atlas/land-${res}.json`);
    const geo = feature(world, world.objects.land);
    const features = geo.type === "FeatureCollection" ? geo.features : [geo];
    LAND.set(res, features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)));
  }
  return LAND.get(res);
}

// Span is in unit-Mercator, where 1 is the whole world: 0.15 is about 54° of
// longitude, 0.02 about 7°.
const PEAKS = peakShapes();

const ring = (points) => `M${points.map(([x, y]) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).join("L")}Z`;

/** One mountain profile, defined once and used a few hundred times. */
function peakDef(n, shape, theme, capped) {
  const top = shape.crest[shape.apex];
  const cap = capped
    ? `<path d="${ring([[top[0] - 3.4, top[1] + 9], top, [top[0] + 3.4, top[1] + 9], [top[0], top[1] + 4.5]])}" fill="${theme.snow}"/>`
    : "";
  return `<g id="peak${capped ? "cap" : ""}${n}" filter="url(#soft)">`
    + `<path d="${ring(silhouette(shape))}" fill="${theme.ridge}" fill-opacity="0.5" transform="translate(3.4,3.4)"/>`
    + `<path d="${ring(silhouette(shape))}" fill="${theme.hills[2]}"/>`
    + `<path d="${ring(litFace(shape))}" fill="${theme.hills[0]}"/>`
    + cap
    + `</g>`;
}

const resolutionFor = (span) => (span > 0.15 ? "110m" : span > 0.02 ? "50m" : "10m");

// Web Mercator, matching the app's map, in unit space.
function project(lng, lat) {
  const clamped = Math.max(-85, Math.min(85, lat));
  return [
    (lng + 180) / 360,
    (1 - Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360)) / Math.PI) / 2,
  ];
}

// Same warm land and cool water as the app's own map, so a download looks like it.
// Kept in step with the map on screen, deliberately: a map you send someone
// arriving in different colours from the one you were looking at is a quiet
// lie about what you made. `shallow` is the band of lighter water along every
// coast, and `deep` the far end of the open-ocean fall-off.
const LIGHT = { snow: "#fbf4e6", hills: ["#d9c296", "#c0a476", "#a98d60"], grain: 0.055, grainBlend: "multiply", ridge: "#9c8156", ridgeHaze: "#c6ab7c", water: "#9ecce9", deep: "#7cb6dc", shallow: "#d5edfb", land: "#f3e1b8", coast: "#ab8f5d", route: "#b8863b", ink: "#1c1e22", halo: "#ffffff" };
export const DARK = { snow: "#9d8f78", hills: ["#574728", "#6d5733", "#846a41"], grain: 0.09, grainBlend: "soft-light", ridge: "#8a6f45", ridgeHaze: "#4a3a25", water: "#0b2139", deep: "#040e1b", shallow: "#1c4670", land: "#3a3021", coast: "#675237", route: "#d8a25a", ink: "#e8e4dc", halo: "#11131a" };

export const THEMES = { light: LIGHT, dark: DARK };

/**
 * @param points [{ lat, lng, label }] in the order they are visited
 * @returns an <svg> string
 */
export function routeSvg(points, { width = 1100, height = 560, theme = LIGHT, line = true, numbered = true, radius = 11 } = {}) {
  const spots = (points || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!spots.length) return "";

  const xy = spots.map((p) => project(p.lng, p.lat));
  let [minX, minY] = [Math.min(...xy.map((p) => p[0])), Math.min(...xy.map((p) => p[1]))];
  let [maxX, maxY] = [Math.max(...xy.map((p) => p[0])), Math.max(...xy.map((p) => p[1]))];

  // Give a single place, or places very close together, some room to breathe -
  // but not so much that a circuit whose camps sit a few kilometres apart is
  // drawn as one dot in an ocean of empty land.
  const minSpan = 0.012;
  const padX = Math.max((maxX - minX) * 0.14, minSpan);
  const padY = Math.max((maxY - minY) * 0.14, (minSpan * height) / width);
  [minX, maxX, minY, maxY] = [minX - padX, maxX + padX, minY - padY, maxY + padY];

  // Match the view's aspect ratio so nothing is squashed.
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const aspect = width / height;
  if (spanX / spanY > aspect) {
    const grow = (spanX / aspect - spanY) / 2;
    minY -= grow;
    maxY += grow;
  } else {
    const grow = (spanY * aspect - spanX) / 2;
    minX -= grow;
    maxX += grow;
  }

  const sx = (x) => ((x - minX) / (maxX - minX)) * width;
  const sy = (y) => ((y - minY) / (maxY - minY)) * height;
  const round = (n) => Math.round(n * 10) / 10;

  // Only the rings that actually reach the frame. Without this the file carries
  // every coastline on earth for the viewBox to clip, which at fine resolution
  // is a third of a megabyte of invisible Siberia.
  const margin = Math.max(width, height) * 0.25;
  const paths = [];
  for (const polygon of landPolygons(resolutionFor(Math.max(maxX - minX, maxY - minY)))) {
    for (const ring of polygon) {
      const pts = ring.map(([lng, lat]) => {
        const [px, py] = project(lng, lat);
        return [sx(px), sy(py), lng];
      });
      let [loX, hiX, loY, hiY] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, y] of pts) {
        if (x < loX) loX = x;
        if (x > hiX) hiX = x;
        if (y < loY) loY = y;
        if (y > hiY) hiY = y;
      }
      if (hiX < -margin || loX > width + margin || hiY < -margin || loY > height + margin) continue;

      // Zoomed in on a circuit, one continental ring still crosses the frame and
      // carries fifty thousand points of coastline nobody can see. Runs of
      // off-frame points collapse to their endpoints: every edge that crosses
      // the boundary is kept, so the silhouette inside the frame is exact and
      // the rest becomes the straight lines it already looked like.
      const inside = pts.map(([x, y]) => x >= -margin && x <= width + margin && y >= -margin && y <= height + margin);
      let d = "";
      let last = -1;
      for (let i = 0; i < pts.length; i++) {
        if (!inside[i] && !inside[(i + 1) % pts.length] && !inside[(i - 1 + pts.length) % pts.length]) continue;
        // The source data closes the great Eurasia-America ring with one edge at
        // latitude 64.98 running from -180 to 180, which draws as a line ruled
        // straight across the world. Any step of more than half the globe is
        // that seam, not a coastline, so the path lifts and starts again.
        const jumped = last >= 0 && Math.abs(pts[i][2] - pts[last][2]) > 180;
        d += `${d && !jumped ? "L" : "M"}${round(pts[i][0])},${round(pts[i][1])}`;
        last = i;
      }
      if (d) paths.push(`${d}Z`);
    }
  }

  const dots = spots.map((p, i) => {
    const [px, py] = project(p.lng, p.lat);
    return { x: round(sx(px)), y: round(sy(py)), label: p.label || "", color: p.color || null, first: i === 0 };
  });
  // A route joins its stops in order. A map of everywhere you have pinned has no
  // order to join, so it asks for the dots alone.
  const route = line && dots.length > 1
    ? `<path d="${dots.map((d, i) => `${i ? "L" : "M"}${d.x},${d.y}`).join("")}" fill="none" stroke="${theme.route}" stroke-width="2.5" stroke-dasharray="1 8" stroke-linecap="round" opacity="0.85"/>`
    : "";

  // Stops are numbered rather than named. Nine campsites on a circuit sit within
  // a few kilometres of each other, and their names landed in a single illegible
  // pile; the order is what the picture has to carry, and the names belong in a
  // legend beside it where they have room.
  const marks = dots
    .map((d, i) => {
      const fill = d.color || theme.route;
      const dot = `<circle cx="${d.x}" cy="${d.y}" r="${radius}" fill="${fill}" stroke="${theme.halo}" stroke-width="${radius > 7 ? 2.5 : 1.4}"/>`;
      if (!numbered) return dot;
      return dot +
        `<text x="${d.x}" y="${d.y}" font-family="ui-sans-serif, -apple-system, Helvetica, sans-serif" font-size="12.5"` +
        ` font-weight="700" fill="${theme.halo}" text-anchor="middle" dominant-baseline="central">${i + 1}</text>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Route map">
<defs>
<radialGradient id="sea" cx="50%" cy="18%" r="105%">
<stop offset="0%" stop-color="${theme.water}"/><stop offset="100%" stop-color="${theme.deep}"/>
</radialGradient>
<path id="coast" d="${paths.join("")}"/>
</defs>
<rect width="${width}" height="${height}" fill="url(#sea)"/>
${/* The shelf is the same outline stroked three times over. Referenced rather
      than repeated: the coastline is most of this file's weight, and writing
      it four times made a world map 115kB. */""}
${[[8.5, 0.3], [4.5, 0.44], [2, 0.62]].map(([w, o]) =>
  `<use href="#coast" fill="none" stroke="${theme.shallow}" stroke-width="${w}" stroke-opacity="${o}" stroke-linejoin="round"/>`
).join("\n")}
<use href="#coast" fill="${theme.land}" stroke="${theme.coast}" stroke-width="0.8" fill-rule="evenodd"/>
${/* Mountains, so a map you send someone has the same ground as the one you
      were looking at. Only the ranges that reach the frame. */""}
${(() => {
  const draw = (line) => {
    const pts = line.map(([lat, lng]) => {
      const [px, py] = project(lng, lat);
      return [round(sx(px)), round(sy(py))];
    });
    const near = pts.some(([x, y]) => x > -margin && x < width + margin && y > -margin && y < height + margin);
    return near ? `M${pts.map((q) => q.join(",")).join("L")}` : "";
  };

  // Detail to suit the frame, the way the coastline already picks a
  // resolution. On a map of the whole world three ridges a third of a degree
  // apart land on the same pixel and the spurs are shorter than a pixel: all
  // that geometry is invisible and still has to be written into a file
  // somebody is going to email. A world map was 76kB of mostly nothing.
  const span = Math.max(maxX - minX, maxY - minY);
  // Thresholds of its own rather than the coastline's: a spur is about four
  // tenths of a degree, which is still several pixels wide at a span the
  // coastline already considers coarse. Borrowing resolutionFor's numbers
  // meant spurs were never drawn in an exported map at all.
  const detail = span > 0.3 ? "crest" : span > 0.12 ? "ridges" : "full";

  // Out at world scale a range is a sliver: the inner bands land on the same
  // few pixels as the footprint, and a ragged edge nobody can resolve is
  // still bytes in a file somebody emails. So out there it is the footprint
  // alone, every other point, rounded to whole pixels.
  const coarse = detail === "crest";
  const drawRing = (ring) => {
    const pts = ring.map(([lat, lng]) => {
      const [px, py] = project(lng, lat);
      const x = sx(px), y = sy(py);
      return coarse ? [Math.round(x), Math.round(y)] : [round(x), round(y)];
    });
    const near = pts.some(([x, y]) => x > -margin && x < width + margin && y > -margin && y < height + margin);
    return near ? `M${pts.map((q) => q.join(",")).join("L")}Z` : "";
  };

  // The same lumps the app draws, from the same geometry. Out at world scale
  // the shoulders and the tops land inside the same few pixels as the lump
  // itself, so only the lump is written.
  // Only as much of them as the frame can resolve. Out at world scale a lump
  // is a pixel or two: its shoulders and its top land inside it, neighbouring
  // lumps land on each other, and the ragged edge is below the resolution of
  // the paper. So out there it is every third lump, fattened to keep the
  // chain joined up, at five points and whole pixels. Drawn in full it was
  // 87kB of a map nobody can see.
  // Mountains are stamped, the same way the app stamps them: one peak defined
  // once, then placed a few hundred times at different sizes and turns. A
  // <use> costs about sixty bytes where a polygon costs a few hundred, so the
  // detailed version is cheaper than the shapes it replaces, not dearer.
  const mid = detail === "ridges";
  const everyNth = coarse ? 14 : mid ? 3 : 1;
  // Six silhouettes are worth having when you can see them and are three
  // kilobytes of definitions when you cannot.
  const profiles = coarse ? 2 : PEAKS.length;

  let ridges = "", peaks = "", capped = "";
  for (const range of rangeShapes()) {
    range.massifs.forEach((blob, n) => {
      if (n % everyNth) return;
      const [px, py] = project(blob.c[1], blob.c[0]);
      const x = round(sx(px)), y = round(sy(py));
      if (x < -margin || x > width + margin || y < -margin || y > height + margin) return;

      // The same measurement the app makes: a peak's size in degrees, turned
      // into the size it should be on this page.
      const degrees = blob.r.reduce((t, r) => t + r, 0) / blob.r.length;
      const across = Math.abs(sx(project(1, 0)[0]) - sx(project(0, 0)[0])) || 1;
      const size = Math.max(3, Math.min(90, degrees * across * 4.4));
      const turn = round((((blob.a || 0) % 1) - 0.5) * 28); // degrees, and never far

      const pick = Math.floor(Math.abs((blob.a || 0) * 1000)) % profiles;
      const place = `transform="translate(${x},${y}) rotate(${turn}) scale(${round(size / 40)})"`;
      if (blob.cap && !coarse) capped += `<use href="#peakcap${pick}" ${place}/>`;
      else peaks += `<use href="#peak${pick}" ${place}/>`;
    });
    // The crest line underneath is for close work. Out at world scale the
    // stamped peaks already are the range, and a line under them is bytes
    // spent on something indistinguishable.
    if (!coarse) for (const ridge of range.ridges) ridges += draw(ridge);
  }

  const spurs = "";
  const hills = [peaks, "", ""];
  if (!ridges && !hills[0]) return "";

  const defs = `<defs>${ridges ? `<path id="ridges" d="${ridges}"/>` : ""}${spurs ? `<path id="spurs" d="${spurs}"/>` : ""}`
    + `<filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="0.9"/></filter>`
    + `<filter id="softer" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.1"/></filter>`
    + PEAKS.slice(0, profiles).map((shape, i) => peakDef(i, shape, theme, false)).join("")
    + (coarse ? "" : PEAKS.map((shape, i) => peakDef(i, shape, theme, true)).join(""))
    + `</defs>`;
  const pass = (id, w, o, c) =>
    `<use href="#${id}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const fill = (id, c, o, dx = 0, dy = 0) =>
    `<use href="#${id}" fill="${c}" fill-opacity="${o}" fill-rule="nonzero" stroke="none"${dx || dy ? ` transform="translate(${dx},${dy})"` : ""}/>`;

  // Shadow down-right, light up-left, then the ground itself: the same trick
  // the app uses, and the reason flat fill reads as something standing up.
  // Stamped, then the whole sheet softened once - a range rather than a
  // thousand stickers, which is the last step of the same recipe the app uses.
  const ground = ridges
    ? [[13, 0.1], [7, 0.12]].map(([w, o]) =>
        `<use href="#ridges" fill="none" stroke="${theme.hills[1]}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round" stroke-linejoin="round"/>`
      ).join("")
    : "";

  return defs
    + ground
    + (peaks ? `<g filter="url(#softer)" opacity="0.84">${peaks}</g>` : "")
    + (capped ? `<g filter="url(#softer)" opacity="0.95">${capped}</g>` : "")
    + (ridges ? pass("ridges", 0.8, 0.18, theme.ridge) : "");
})()}
${route}${marks}
${/* The same tooth the map on screen has, over everything including the
      route, so a printed one does not come out flatter than the screen. */""}
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" stitchTiles="stitch"/></filter>
<rect width="${width}" height="${height}" filter="url(#grain)" opacity="${theme.grain}" style="mix-blend-mode:${theme.grainBlend}"/>
</svg>`;
}

