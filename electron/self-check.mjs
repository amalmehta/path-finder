// The Mac app checked as it really opens: its own window, title bar and
// all, and the PDF button's whole path to a saved file.
//
// The end-to-end test drives the page in a plain hidden window, so two things
// were never seen: the real window (title bar hidden, the traffic lights sat
// over the page's header) and "Save as PDF" past its save dialog - both were on
// the spec's not-done list from September. Run by `npm run mac-check`, which
// starts the app with PATH_FINDER_SELF_CHECK set to a folder: the app uses a
// throwaway data folder inside it, the save dialog answers itself with a file
// in it, and this writes a screenshot of each screen, light and dark, a PDF,
// and result.json there, then quits with 0 if every check passed.
import { app, nativeTheme } from "electron";
import fs from "node:fs/promises";
import path from "node:path";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{ win: import("electron").BrowserWindow, out: string, note: (line: string) => void }} opts
 */
export async function run({ win, out, note }) {
  const results = [];
  const step = async (name, fn) => {
    try {
      const problem = await fn();
      results.push({ name, ok: !problem, problem: problem || null });
    } catch (err) {
      results.push({ name, ok: false, problem: err.message });
    }
  };
  const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`);
  const until = async (code, ms = 10_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await js(code).catch(() => null);
      if (v) return v;
      await wait(150);
    }
    return null;
  };
  // A screenshot of the window, kept, and checked for being more than one
  // colour: a blank or half-drawn window is the failure this is here to see.
  const shoot = async (name) => {
    const image = await win.webContents.capturePage();
    await fs.writeFile(path.join(out, `${name}.png`), image.toPNG());
    const { width, height } = image.getSize();
    const bitmap = image.toBitmap();
    const seen = new Set();
    for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 40))) {
      for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 40))) {
        const i = (y * width + x) * 4;
        seen.add(`${bitmap[i] >> 4},${bitmap[i + 1] >> 4},${bitmap[i + 2] >> 4}`);
      }
    }
    return seen.size >= 6 ? null : `${name}.png is nearly one colour (${seen.size} shades)`;
  };

  if (!win.isVisible()) await new Promise((r) => win.once("show", r));
  await step("the window opens and the start finishes", async () =>
    (await until(`return !document.querySelector("#splash") && document.documentElement.classList.contains("mac-app")`, 20_000)) ? null : "still on the loading screen, or not marked as the Mac app");

  // hiddenInset puts the traffic lights over the top left of the page. Nothing
  // you can click may sit under them.
  await step("nothing in the header sits under the traffic lights", async () => {
    const under = await js(`return [...document.querySelectorAll("header.top button, header.top a, header.top input, header.top select")]
      .filter((n) => n.offsetParent && !n.hidden)
      .map((n) => ({ n, r: n.getBoundingClientRect() }))
      .filter(({ r }) => r.left < 78 && r.top < 30 && r.width > 0)
      .map(({ n }) => n.textContent.trim() || n.getAttribute("aria-label") || n.tagName)`);
    return under.length ? `under the traffic lights: ${under.join(", ")}` : null;
  });

  // What's new is the first thing a new build shows: kept, then put away so
  // it doesn't cover the screens.
  await step("What's new shows once, and goes", async () => {
    if (!(await until(`return document.querySelector(".whats-new")`, 5000))) return null; // nothing new for this build
    const problem = await shoot("whats-new");
    await js(`[...document.querySelectorAll(".whats-new button")].find((b) => b.textContent === "Got it").click()`);
    return problem || ((await until(`return !document.querySelector(".whats-new")`, 3000)) ? null : "it stayed after Got it");
  });

  nativeTheme.themeSource = "light";
  await wait(400);
  for (const view of ["describe", "feed", "map", "trips", "profile"]) {
    await step(`the ${view} screen, drawn in the real window`, async () => {
      await js(`document.querySelector('nav button[data-view="${view}"]').click()`);
      if (!(await until(`return document.querySelector("#view-${view}").classList.contains("active")`, 4000))) return "never became the active view";
      await wait(700);
      return shoot(`light-${view}`);
    });
  }

  await step("dark mode, drawn", async () => {
    nativeTheme.themeSource = "dark";
    await js(`document.querySelector('nav button[data-view="trips"]').click()`);
    await wait(700);
    const dark = await js(`return matchMedia("(prefers-color-scheme: dark)").matches`);
    const problem = await shoot("dark-trips");
    nativeTheme.themeSource = "light";
    return !dark ? "the page didn't hear the switch to dark" : problem;
  });

  // The PDF: a plan made offline, then the same button path a person takes -
  // the bridge, the main process printing it, the save dialog (answered with a
  // file here), the file written.
  await step("Save as PDF writes a real PDF", async () => {
    await js(`document.querySelector('nav button[data-view="describe"]').click()`);
    await js(`document.querySelector("#d-text").value = "Five days of walking somewhere foggy and quiet."; document.querySelector("#d-go").click();`);
    if (!(await until(`return document.querySelector("#view-trip").classList.contains("active") && document.querySelector("#trip-body").innerText.length > 50`, 20_000))) return "no plan was made";
    await shoot("light-trip");
    const res = await js(`const s = await (await fetch("/api/state")).json();
      const id = s.trips[0]?.id;
      return id ? await window.pathFinder.savePdf(location.origin + "/api/trips/" + id + "/preview.html", "check.pdf") : null`);
    if (!res?.saved) return "nothing was saved";
    const pdf = await fs.readFile(res.saved);
    if (pdf.subarray(0, 5).toString() !== "%PDF-") return "the file isn't a PDF";
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) || []).length;
    if (pages < 2) return `only ${pages} page`;
    results.push({ name: `  ${pages} pages, ${Math.round(pdf.length / 1024)} KB`, ok: true, problem: null });
    return null;
  });

  const failed = results.filter((r) => !r.ok);
  await fs.writeFile(path.join(out, "result.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  for (const r of results) note(`[check] ${r.ok ? "ok  " : "FAIL"} ${r.name}${r.problem ? ` — ${r.problem}` : ""}`);
  app.exit(failed.length ? 1 : 0);
}
