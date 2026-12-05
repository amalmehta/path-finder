// The opening page: its splash already drawn, its scripts named up front.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appShell, splashWorld } from "../server/shell.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nopening page\n");

const page = appShell(PUBLIC).body.toString();

test("the splash has the world in it before any script runs", () => {
  const splash = page.slice(page.indexOf('<div id="splash">'));
  assert.ok(splash.startsWith(`<div id="splash">${splashWorld()}`), "the drawing is the splash's first child");
  assert.match(splashWorld(), /<path class="land" d="M[^"]{10000,}"\/>/, "land, and a lot of it");
  assert.match(splashWorld(), /<path class="route" d="M\d+ \d+Q/, "and the route across it");
  // The page may run only its own scripts; a drawing is not one.
  assert.ok(!/<script/.test(splashWorld()) && !/\son\w+=/.test(splashWorld()));
});

test("small enough to send with every opening", () => {
  assert.ok(splashWorld().length < 40 * 1024, `${Math.round(splashWorld().length / 1024)} KB`);
});

test("no coast streaks across the world at the date line", () => {
  // A ring crossing 180° drawn as it comes jumps from one edge to the other:
  // one step half the frame wide, a band across the whole splash. Antarctica
  // is the one exception, and rightly: its outline closes along the bottom.
  const d = splashWorld().match(/class="land" d="([^"]+)"/)[1];
  let y = 0;
  for (const [, cmd, a, b] of d.matchAll(/([Ml])(-?\d+) ?(-?\d+)/g)) {
    const alongThePole = +b === 0 && y > 470;
    if (cmd === "l" && !alongThePole) assert.ok(Math.abs(+a) < 250, `a step ${a} wide at y ${y}`);
    y = cmd === "M" ? +b : y + +b;
    assert.ok(y >= 0 && y <= 500, `y ${y}`);
  }
});

test("every module the app imports is asked for up front, and only those", () => {
  const preloaded = [...page.matchAll(/<link rel="modulepreload" href="\/([\w-]+\.js)" \/>/g)].map((m) => m[1]);
  const imported = new Set();
  const walk = (file) => {
    for (const m of fs.readFileSync(path.join(PUBLIC, file), "utf8").matchAll(/from\s*"\.\/([\w-]+\.js)"/g)) {
      if (m[1] === "app.js" || imported.has(m[1])) continue;
      imported.add(m[1]);
      walk(m[1]);
    }
  };
  walk("app.js");
  assert.deepEqual([...preloaded].sort(), [...imported].sort());
  assert.ok(preloaded.includes("map.js") && preloaded.includes("dateline.js"));
  assert.ok(page.indexOf("modulepreload") < page.indexOf("</head>"), "in the head, where it is seen before the body");
});

test("the same page twice is the same tag, and built once", () => {
  const a = appShell(PUBLIC);
  const b = appShell(PUBLIC);
  assert.equal(a, b);
  assert.match(a.etag, /^W\/"[\w-]{16}"$/);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");

process.exit(failures ? 1 : 0);
