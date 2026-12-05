// How long the app takes to open and to switch tabs, measured in a hidden
// Electron window against a store of your choosing (a copy of a real one is
// the honest test: an empty store is fast at everything).
//
//   npx electron scripts/perf.mjs <data-folder>      # a folder holding store.json
//
// For each tab it reports the time from the click to the next painted frame,
// the median of several switches, and the longest task the page ran. Offline:
// no key is used, so nothing is spent. The store is copied first, so a run
// never writes into the folder it is given.
import { app, BrowserWindow } from "electron";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const from = process.argv.find((a, i) => i > 1 && fs.existsSync(path.join(a, "store.json")));
if (!from) {
  console.error("Give a folder holding store.json.");
  process.exit(2);
}
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-perf-"));
fs.cpSync(from, dataDir, { recursive: true });
Object.assign(process.env, { PATH_FINDER_DATA_DIR: dataDir, PATH_FINDER_NO_KEYCHAIN: "1", PORT: "0", HOST: "127.0.0.1" });
delete process.env.ANTHROPIC_API_KEY;

const ROUNDS = 5;
const TABS = ["describe", "feed", "map", "trips", "profile", "settings"];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

app.whenReady().then(async () => {
  let code = 1;
  try {
    const { server } = await import("../server/index.js");
    if (!server.listening) await once(server, "listening");
    const base = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
    const win = new BrowserWindow({
      show: false, width: 1280, height: 900,
      // Hidden windows are throttled; this one is the measuring instrument.
      webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
      paintWhenInitiallyHidden: true,
    });
    const run = (js) => win.webContents.executeJavaScript(`(async () => { ${js} })()`);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    const t0 = Date.now();
    await win.loadURL(base);
    while (await run(`return Boolean(document.querySelector("#splash"))`)) await wait(20);
    const opened = Date.now() - t0;
    const marks = await run(`return performance.getEntriesByType("mark").filter((m) => m.name.startsWith("boot:")).map((m) => m.name.slice(5) + " " + Math.round(m.startTime) + " ms").join(", ")`);
    const nav = await run(`const n = performance.getEntriesByType("navigation")[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }`);
    await run(`window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: "longtask" });`);
    await wait(1500); // let the start-up work settle

    const rows = [];
    for (const tab of TABS) {
      const times = [];
      let longest = 0;
      for (let i = 0; i < ROUNDS; i++) {
        // Somewhere else first, so every click is a real switch.
        const away = tab === "describe" ? "settings" : "describe";
        await run(`document.querySelector('nav button[data-view="${away}"]').click()`);
        await wait(250);
        await run(`window.__long = []`);
        const ms = await run(`
          const t = performance.now();
          document.querySelector('nav button[data-view="${tab}"]').click();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return performance.now() - t;`);
        await wait(400); // anything the screen fetched and drew after the first frame
        longest = Math.max(longest, ...(await run(`return window.__long`)));
        times.push(ms);
      }
      rows.push({ tab, median: Math.round(median(times)), worst: Math.round(Math.max(...times)), longTask: Math.round(longest) });
    }

    // Opening a plan from the list: the other thing done all the time.
    const tripTimes = [];
    const ids = await run(`return (await (await fetch("/api/state")).json()).trips.filter((x) => x.status === "planned").map((x) => x.id)`);
    for (let i = 0; i < ROUNDS; i++) {
      await run(`document.querySelector('nav button[data-view="trips"]').click()`);
      await wait(300);
      tripTimes.push(await run(`
        const t = performance.now();
        location.hash = "#/trip/${ids[i % ids.length]}";
        const start = performance.now();
        while (!document.querySelector("#view-trip.active .day") && performance.now() - start < 8000) await new Promise((r) => setTimeout(r, 5));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return performance.now() - t;`));
    }

    console.log(`\nopened in ${opened} ms, splash gone (DOMContentLoaded ${nav.dcl} ms, load ${nav.load} ms)`);
    console.log(`boot: ${marks}\n`);
    console.log("tab        click→frame median   worst   longest task");
    for (const r of rows) console.log(`${r.tab.padEnd(10)} ${String(r.median).padStart(8)} ms ${String(r.worst).padStart(10)} ms ${String(r.longTask).padStart(9)} ms`);
    console.log(`${"open plan".padEnd(10)} ${String(Math.round(median(tripTimes))).padStart(8)} ms ${String(Math.round(Math.max(...tripTimes))).padStart(10)} ms\n`);
    code = 0;
    server.close();
  } catch (err) {
    console.error(err);
  } finally {
    process.on("exit", () => fs.rmSync(dataDir, { recursive: true, force: true }));
    app.exit(code);
  }
});
