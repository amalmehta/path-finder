// The app driven in a real browser engine, start to finish.
//
// Everything else tests the server, or front-end helpers in isolation; none of
// it notices a button wired to the wrong thing or a screen that throws when it
// is opened. This starts the server on a throwaway data folder, opens the page
// in a hidden Electron window, and uses it the way a person would: every
// screen, the taste profile, the feed, saving a card for later, describing a
// trip and getting a plan back. Any error the page throws fails the run.
//
//   npm run e2e                       # locally
//   xvfb-run -a npm run e2e           # on Linux with no display (CI)
//
// Offline (no API key), so it costs nothing and gives the same answers every time.
import { app, BrowserWindow } from "electron";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-e2e-"));
Object.assign(process.env, { PATH_FINDER_DATA_DIR: dataDir, PATH_FINDER_NO_KEYCHAIN: "1", PORT: "0", HOST: "127.0.0.1" });
delete process.env.ANTHROPIC_API_KEY;

const results = [];
const pageErrors = [];

app.whenReady().then(async () => {
  let code = 1;
  try {
    const { server } = await import("../server/index.js");
    if (!server.listening) await once(server, "listening");
    const base = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;

    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true, contextIsolation: true } });
    win.webContents.on("console-message", (event) => {
      const { level, message, lineNumber, sourceId } = /** @type {any} */ (event);
      if (level === "error") pageErrors.push(`${message} (${String(sourceId).split("/").pop()}:${lineNumber})`);
    });
    win.webContents.on("render-process-gone", (_e, d) => pageErrors.push(`renderer gone: ${d.reason}`));

    const run = (js) => win.webContents.executeJavaScript(`(async () => { ${js} })()`);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // Poll the page until `js` returns something truthy, or give up.
    const until = async (js, ms = 8000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const v = await run(js).catch(() => null);
        if (v) return v;
        await wait(100);
      }
      return null;
    };
    const step = async (name, fn) => {
      try {
        const problem = await fn();
        results.push({ name, ok: !problem, problem });
      } catch (err) {
        results.push({ name, ok: false, problem: err.message });
      }
    };
    const go = (view) => run(`document.querySelector('nav button[data-view="${view}"]').click();`);

    await win.loadURL(base);
    await step("the app opens", async () =>
      (await until(`return !document.querySelector("#splash")`)) ? null : "still on the loading screen");

    await step("it opens on the one question, Describe", async () =>
      (await run(`return document.querySelector("#view-describe").classList.contains("active")`)) ? null : "opened somewhere else");

    await step("a first visit gets the Start here card, under the question", async () =>
      (await until(`return document.querySelector("#view-describe #first-run")?.innerText.length > 20`)) ? null : "no first-run card");

    await step("offline is said once, in the header", async () =>
      (await run(`return !document.querySelector("#offline-chip").hidden`)) ? null : "no offline label");

    for (const view of ["describe", "feed", "map", "trips", "profile", "settings"]) {
      await step(`the ${view} screen opens`, async () => {
        await go(view);
        return (await until(`return document.querySelector("#view-${view}").classList.contains("active")`, 3000)) ? null : "never became the active view";
      });
    }

    await step("four tabs, and You holds the profile, taste and settings", async () => {
      const tabs = await run(`return [...document.querySelectorAll("header nav button")].filter((b) => !b.hidden).map((b) => b.textContent.trim()).join("|")`);
      if (tabs !== "Describe|Feed|Map|Trips|You") return `the tabs are ${tabs}`;
      const lit = await run(`return document.querySelector('header nav button[aria-current="true"]')?.dataset.view`);
      if (lit !== "profile") return `Settings lit up ${lit}, not You`;
      await run(`[...document.querySelectorAll("#view-settings .you-nav button")].find((b) => b.textContent === "Profile").click();`);
      return (await until(`return document.querySelector("#view-profile").classList.contains("active")`, 3000)) ? null : "You's own line didn't move between its screens";
    });

    await step("a taste profile can be built", async () => {
      await run(`await fetch("/api/taste", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ music: ["Grouper"], film: ["Stalker"], books: ["Sebald"], activities: [], places: [], notes: "fog" }) });`);
      await win.webContents.reload();
      // Clicked while still loading, as the Mac app's Go menu can: must do nothing, not throw.
      await until(`return document.querySelector('nav button[data-view="profile"]')`);
      await go("profile").catch(() => {});
      await until(`return !document.querySelector("#splash")`);
      await go("profile");
      return (await until(`return /traveller/.test(document.querySelector("#view-profile").innerText)`)) ? null : "no traveller type on the profile";
    });

    await step("the feed shows a handful of slim cards", async () => {
      await go("feed");
      const n = await until(`const n = document.querySelectorAll("#feed-list .card").length; return n || null`);
      if (!n) return "no cards";
      if (n > 3) return `${n} cards up front`;
      return (await run(`return Boolean(document.querySelector("#feed-list .card .card-more"))`)) ? null : "no More fold on a card";
    });

    await step("the feed opens up as it is scrolled", async () => {
      const before = await run(`return document.querySelectorAll("#feed-list .card").length`);
      await run(`window.scrollTo(0, document.documentElement.scrollHeight);`);
      const after = await until(`const n = document.querySelectorAll("#feed-list .card").length; return n > ${before} ? n : null`);
      return after ? null : `still ${before} cards after scrolling to the end`;
    });

    await step("a card can be saved for later", async () => {
      await run(`[...document.querySelector("#feed-list .card").querySelectorAll(".card-actions button")].find((b) => b.textContent === "Save for later").click();`);
      return (await until(`return /Saved for later · 1/.test(document.querySelector("#feed-later")?.innerText || "")`)) ? null : "no Saved for later fold";
    });

    await step("describing a trip gets a plan", async () => {
      await go("describe");
      await run(`document.querySelector("#d-text").value = "Five days of walking somewhere foggy and quiet."; document.querySelector("#d-go").click();`);
      return (await until(`return document.querySelector("#view-trip").classList.contains("active") && document.querySelector("#trip-body").innerText.length > 50`, 15000))
        ? null : "no trip page";
    });

    await step("a trip's actions are one row, with Share and ⋯ as menus", async () => {
      const bars = await run(`return document.querySelectorAll("#trip-body .trip-bar").length`);
      if (bars !== 1) return `${bars} action rows`;
      await run(`[...document.querySelectorAll(".trip-bar summary")].find((s) => s.textContent === "Share").click();`);
      return (await until(`return [...document.querySelectorAll(".trip-bar details[open] button")].some((b) => /Share link/.test(b.textContent))`))
        ? null : "no Share link in the Share menu";
    });

    await step("a trip shows going back and sharing, with the title its own rename", async () => {
      const shown = await run(`return [...document.querySelectorAll(".trip-bar > .btn, .trip-bar-end > .btn, .trip-bar-end > details > summary")].map((b) => b.textContent.trim()).join("|")`);
      if (shown !== "← All trips|Share|⋯") return `the bar shows ${shown}`;
      const inMenu = await run(`return [...document.querySelectorAll(".trip-bar .download-menu > *")].map((b) => b.textContent).join("|")`);
      if (!/See on map/.test(inMenu) || !/Add to calendar/.test(inMenu)) return `the ⋯ menu holds ${inMenu}`;
      await run(`document.querySelector("#trip-body .title-edit").click();`);
      return (await until(`return document.querySelector("#trip-body .title-input")`)) ? null : "clicking the title didn't open it for renaming";
    });

    await step("the ⋯ menu offers a copy to change and the plan for a maps app", async () => {
      const inMenu = await run(`return [...document.querySelectorAll(".trip-bar .download-menu > *")].map((b) => b.textContent).join("|")`);
      return /Make a copy/.test(inMenu) && /maps app/.test(inMenu) ? null : `the ⋯ menu holds ${inMenu}`;
    });

    await step("a note can be written on the plan and stays when the box is left", async () => {
      await run(`document.querySelector("#trip-body .plan-note button").click();`);
      if (!(await until(`return document.querySelector("#trip-body .plan-note textarea")`))) return "no note box";
      await run(`const a = document.querySelector("#trip-body .plan-note textarea"); a.value = "Ask about the boat."; a.dispatchEvent(new Event("blur"));`);
      return (await until(`return /Ask about the boat\./.test(document.querySelector("#trip-body .plan-note")?.innerText || "")`)) ? null : "the note didn't stay";
    });

    await step("what to bring can be ticked, and the usual kit added to it", async () => {
      await run(`document.querySelector("#trip-body .more-plan").open = true;`);
      const has = await until(`return document.querySelector("#trip-body .packing")`);
      if (!has) return "no packing list on the plan";
      const tick = await run(`const t = document.querySelector("#trip-body .packing input[type=checkbox]"); if (!t) return "none"; t.click(); return "ok";`);
      if (tick === "ok" && !(await until(`return /packed/.test(document.querySelector("#trip-body .packing h3").textContent)`))) return "the tick wasn't counted";
      await run(`[...document.querySelectorAll("#trip-body .packing button")].find((b) => /usual kit/.test(b.textContent)).click();`);
      await run(`const a = document.querySelector("#trip-body .kit-edit textarea"); a.value = ["Passport", "Earplugs"].join(String.fromCharCode(10)); [...document.querySelectorAll("#trip-body .kit-edit button")].find((b) => b.textContent === "Keep").click();`);
      return (await until(`return /Earplugs/.test(document.querySelector("#trip-body .packing").innerText)`)) ? null : "the usual kit didn't join the list";
    });

    await step("the planned trip is listed", async () => {
      await go("trips");
      return (await until(`return document.querySelectorAll("#trips-list .trip-row, #trips-list .trip-card, #trips-list [role=button]").length`)) ? null : "no trips listed";
    });

    await step("Trips has its lists, and a picker for the ways of laying them out", async () => {
      const pick = await run(`return [...document.querySelectorAll("#trips-list .trips-view option")].map((o) => o.textContent).join("|")`);
      return pick === "Trips|Side by side|In order|Weekends|The year ahead" ? null : `picker offers "${pick}"`;
    });

    await step("with no key, Settings opens on the key", async () => {
      await go("settings");
      return (await run(`return document.querySelector("#settings-body .fold")?.matches(".open") && /API key/.test(document.querySelector("#settings-body .fold-title").textContent)`))
        ? null : "the key isn't first and open";
    });

    await step("Settings holds the calendar and the time-off questions", async () => {
      await go("settings");
      if (!(await run(`return /calendar/i.test(document.querySelector("#view-settings").innerText)`))) return "no calendar box";
      await run(`[...document.querySelectorAll(".fold-head")].find((h) => h.textContent.includes("You and your time")).click();`);
      return (await until(`return /Where do you live/.test(document.querySelector("#view-settings").innerText)`)) ? null : "the questions don't open";
    });

    await step("trips taken show the charts and the résumé", async () => {
      await run(`await fetch("/api/past-trips", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ destination: "Lofoten", when: "2024-06", days: 6, rating: 5 }) }); await (await fetch("/api/state")).json();`);
      await win.webContents.reload();
      await until(`return !document.querySelector("#splash")`);
      await go("trips");
      await run(`[...document.querySelectorAll("#trips-list button")].find((b) => /^Taken/.test(b.textContent))?.click();`);
      return (await until(`return /Travel résumé/.test(document.querySelector("#view-trips").innerText)`)) ? null : "no résumé under Taken";
    });

    await step("the map's tools are folded under it, and open", async () => {
      await go("map");
      if (!(await until(`return document.querySelector("#map-tools > summary")?.textContent.includes("Map tools")`))) return "no Map tools fold";
      await run(`document.querySelector("#map-tools").open = true;`);
      return (await until(`return /something you want to be at/i.test(document.querySelector("#map-tools").innerText)`)) ? null : "the tools are empty";
    });

    await step("the map's layers fold under one button", async () => {
      if (await run(`return document.querySelector("#map-legend .layers-menu") !== null`)) return "the layers are open before asked";
      await run(`document.querySelector("#map-legend .layers-toggle")?.click();`);
      return (await until(`return document.querySelectorAll("#map-legend .layers-menu button").length`)) ? null : "no layers to switch";
    });

    await step("on a phone the tabs are a bar along the bottom", async () => {
      win.setContentSize(375, 760);
      const ok = await until(`const r = document.querySelector("nav").getBoundingClientRect(); return innerWidth <= 640 && Math.abs(r.bottom - innerHeight) < 2`);
      return ok ? null : "the tabs aren't at the bottom";
    });

    // A window that is not painting - opened behind others, or not yet shown -
    // gets no animation frames. Start-up once waited on two of them and sat on
    // its splash until the window was shown, which every other step here,
    // in a window that paints, could not see.
    await step("start-up finishes in a window that isn't painting", async () => {
      const dark = new BrowserWindow({ show: false, width: 1000, height: 700, paintWhenInitiallyHidden: false,
        webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: true } });
      try {
        await dark.loadURL(base);
        const end = Date.now() + 6000;
        let gap = null;
        while (Date.now() < end) {
          gap = await dark.webContents.executeJavaScript(`(() => {
            const m = (n) => performance.getEntriesByName("boot:" + n)[0]?.startTime;
            return m("rendered") && m("state in hand") ? m("rendered") - m("state in hand") : null;
          })()`).catch(() => null);
          if (gap !== null) break;
          await wait(100);
        }
        return gap === null ? "never got from the state to drawn" : gap > 1000 ? `took ${Math.round(gap)} ms from the state to drawn` : null;
      } finally {
        dark.destroy();
      }
    });

    await step("the page threw nothing", async () => (pageErrors.length ? pageErrors.slice(0, 3).join(" | ") : null));

    for (const r of results) console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.name}${r.ok ? "" : `\n       ${r.problem}`}`);
    const failed = results.filter((r) => !r.ok).length;
    console.log(failed ? `\n${failed} failing\n` : "\nall passing\n");
    code = failed ? 1 : 0;
    server.close();
  } catch (err) {
    console.error(err);
  } finally {
    // After the store's own last write on exit: opening a plan notes when,
    // and that write can still be pending here.
    process.on("exit", () => fs.rmSync(dataDir, { recursive: true, force: true }));
    app.exit(code);
  }
});
