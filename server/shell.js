// The page the app opens on, with what its first paint needs already inside it.
//
// The loading screen is the world, and it used to be drawn by app.js: the
// page painted an empty splash, then waited for the scripts, then fetched a
// 108 KB atlas and projected it, and only then did the land appear - about
// half a second of a blank screen on every launch of the Mac app. Drawn here
// once and written into the page, the world is there in the very first frame.
//
// The page's scripts are a tree of modules, and the browser only learns of
// app.js's imports once app.js has arrived and been parsed. Naming every one
// of them in the head lets them all be fetched at once.
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { acrossDateline } from "../public/dateline.js";

const require = createRequire(import.meta.url);
const { feature } = require("topojson-client");

const WIDTH = 1000;
const HEIGHT = 500;
const project = ([lng, lat]) => [Math.round(((lng + 180) / 360) * WIDTH), Math.round(((90 - lat) / 180) * HEIGHT)];

let splash = null;

/**
 * The splash's world as inline SVG, styled by the page's own stylesheet.
 *
 * Whole units of a 1000-wide frame are finer than the 1:110m outline itself,
 * and each step is written relative to the last, which keeps the path to
 * about half the size of absolute coordinates.
 */
export function splashWorld() {
  if (splash) return splash;
  const world = require("world-atlas/land-110m.json");
  let land = "";
  for (const f of acrossDateline(feature(world, world.objects.land)).features) {
    for (const polygon of f.geometry.coordinates) {
      for (const ring of polygon) {
        let at = null;
        for (const point of ring) {
          const [x, y] = project(point);
          if (!at) land += `M${x} ${y}`;
          else if (x !== at[0] || y !== at[1]) land += `l${x - at[0]} ${y - at[1]}`.replace(/ -/g, "-");
          else continue;
          at = [x, y];
        }
        land += "z";
      }
    }
  }
  // A flight across the map, from Lisbon to Tokyo.
  const [ax, ay] = project([-9.14, 38.72]);
  const [bx, by] = project([139.69, 35.69]);
  const route = `M${ax} ${ay}Q${Math.round((ax + bx) / 2)} ${Math.min(ay, by) - 150} ${bx} ${by}`;
  splash = `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">`
    + `<path class="land" d="${land}"/><path class="route" d="${route}"/></svg>`;
  return splash;
}

// A static `import ... from "./x.js"` or `export ... from "./x.js"`. The
// app's modules only ever import each other by relative path.
const IMPORT = /^\s*(?:import|export)\b[^;]*?\bfrom\s*["']\.\/([\w-]+\.js)["']/gm;

/** Every module app.js pulls in, directly or not, in the order found. */
function moduleTree(dir, entry) {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    let source = "";
    try {
      source = fs.readFileSync(path.join(dir, name), "utf8");
    } catch {
      return;
    }
    for (const m of source.matchAll(IMPORT)) visit(m[1]);
  };
  visit(entry);
  seen.delete(entry); // already asked for by its own script tag
  return [...seen];
}

let built = null;

/** When each of these files last changed, as one string. */
const stampOf = (dir, files) => files.map((f) => {
  try {
    return fs.statSync(path.join(dir, f)).mtimeMs;
  } catch {
    return 0;
  }
}).join(",");

/**
 * index.html as sent: the splash drawn, the module tree named in the head.
 *
 * Kept until a file it was made from changes, so it costs nothing per load and
 * an edited page or script still shows on the next reload. The tag carries a
 * hash of what is sent, since the page is no longer the file on disk.
 */
export function appShell(dir) {
  if (built && built.stamp === stampOf(dir, built.files)) return built;
  const modules = moduleTree(dir, "app.js");
  const files = ["index.html", "app.js", ...modules];
  const preload = modules.map((m) => `  <link rel="modulepreload" href="/${m}" />`).join("\n");
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8")
    .replace('<div id="splash">', `<div id="splash">${splashWorld()}`)
    .replace("</head>", `${preload}\n</head>`);
  const body = Buffer.from(html);
  const etag = `W/"${crypto.createHash("sha1").update(body).digest("base64url").slice(0, 16)}"`;
  built = { body, etag, files, stamp: stampOf(dir, files) };
  return built;
}
