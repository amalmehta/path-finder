// HTTP server. Zero framework - node:http plus a small router - so the only
// dependency in the project is the Anthropic SDK itself.
import { load, save, secureStoreFile, storeTrouble } from "./store.js";
import { MODEL, watchSpend, guardCalls, ClaudeError } from "./claude.js";
import { sweepPhotos } from "./photos.js";
import { record as recordSpend, overLimit } from "./spend.js";
import { appShell } from "./shell.js";

import { PUBLIC, keySource } from "./kernel.js";
import { createServer } from "./http.js";
import settingsRoutes, { photosInUse } from "./routes/settings.js";
import profileRoutes from "./routes/profile.js";
import tripRoutes from "./routes/trips.js";
import mapRoutes from "./routes/map.js";
import planRoutes from "./routes/plans.js";
import { recheckDue } from "./recheck.js";
import { checkKey } from "./claude.js";
import { collectLater } from "./later.js";
import { tidyIfDue } from "./tidy.js";

const PORT = Number(process.env.PORT || 4400);
// Loopback only: this server holds an API key and spends credits, and has no
// sign-in. (Hosting with accounts lives on the hosted-and-ios branch.)
const HOST = process.env.HOST || "127.0.0.1";

// --- route handlers ---------------------------------------------------------

// One table, written by area in routes/. No path appears in two of them, so
// the order they are spread in decides nothing.
const routes = {
  ...settingsRoutes,
  ...profileRoutes,
  ...tripRoutes,
  ...mapRoutes,
  ...planRoutes,
};

export const server = createServer(routes);

// Every model call, as it completes, folds what it spent into the store.
//
// Set once, here, because this is the only module that knows where the store
// is; claude.js just reports. The write is the ordinary debounced one, so a
// burst of calls costs one disk write like everything else.
watchSpend(({ what, model, usage }) => {
  const s = load();
  s.spend = recordSpend(s.spend, { what, model, usage });
  save();
});

// The monthly limit, if one is set: checked before each call goes out, so a
// call already under way finishes and the next one is refused.
guardCalls(() => {
  const s = load();
  const over = overLimit(s.spend, s.settings?.spendLimit, new Date().toISOString().slice(0, 10));
  if (over) throw new ClaudeError(over.says, "SPEND_LIMIT");
});

function announce() {
  const src = keySource();
  // PORT=0 asks the OS for a free port, so read it back rather than echoing PORT.
  console.log(`\n  Path Finder  →  ${`http://localhost:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`}`);
  console.log(`  model: ${MODEL}`);
  console.log(src ? `  api key: found (${src})` : `  api key: none — running in offline mode (add one in Settings)`);
  console.log("");
  // The opening page is drawn once, a tenth of a second for the world on its
  // splash. Done now, while a window is still starting up to ask for it,
  // rather than on that first request.
  setImmediate(() => {
    try {
      appShell(PUBLIC);
    } catch (err) {
      console.error("[shell] couldn't prepare the opening page:", err.message);
    }
  });
}

// A store written by an older build is group- and world-readable, and it has
// an API key in it. Narrowed on the way up, before anything is served.
{
  const was = secureStoreFile();
  if (was !== null) console.log(`  store: tightened from ${was.toString(8)} to 600`);
}

server.listen(PORT, HOST, announce);

// A plan still marked as being written when the server starts was cut off by
// the last one stopping. Said on the trip, so it can be written again.
{
  const s = load();
  const cut = s.trips.filter((t) => t.building);
  for (const t of cut) {
    t.buildCutOff = t.building.since;
    delete t.building;
  }
  if (cut.length) {
    save();
    console.log(`  plans: ${cut.length} cut off when the app last closed`);
  }
}

// Facts for trips leaving soon, checked again unasked: a few minutes after
// start, then every six hours while it runs. Never in tests, which start and
// stop servers far faster than that.
const recheck = () => recheckDue()
  .then((done) => { if (done.length) console.log(`  facts: checked again for ${done.length} trip(s) leaving soon`); })
  .catch((err) => console.error("[recheck]", err.message));
setTimeout(recheck, 3 * 60_000).unref();
setInterval(recheck, 6 * 60 * 60_000).unref();

// The key, tried once on the way up, so a rejected one is said in the header
// before anything is asked of it. Costs nothing: it looks up the model.
setTimeout(() => {
  checkKey()
    .then((state) => { if (state !== "ok" && state !== "none") console.log(`  key: ${state}`); })
    .then(() => tidyIfDue())
    .catch((err) => console.error("[key]", err.message));
}, 1500).unref();

// What was sent to be answered later, looked at every ten minutes and landed
// when it is back. The first look waits for the key check.
const later = () => collectLater()
  .then((done) => { if (done.length) console.log(`  later: ${done.map((d) => d.kind).join(", ")} came back`); })
  .catch((err) => console.error("[later]", err.message));
setTimeout(later, 20_000).unref();
setInterval(later, 10 * 60_000).unref();

// Pictures nothing refers to any more - a replaced cover, a deleted trip's -
// are cleared a minute after start, the way Settings' button does it. Only
// files over an hour old go, so nothing fetched this session is touched.
setTimeout(() => {
  // A store that could not be read started empty, and would make every
  // picture look unused: leave them all until it is sorted out.
  try {
    const s = load();
    if (storeTrouble()) return;
    const { removed, bytes } = sweepPhotos(photosInUse(s));
    if (removed) console.log(`  photos: cleared ${removed} unused (${Math.round(bytes / 1024)} KB)`);
  } catch (err) {
    console.error("[photos] sweep failed:", err.message);
  }
}, 60_000).unref();
