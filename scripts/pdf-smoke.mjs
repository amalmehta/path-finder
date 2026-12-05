// Renders a trip's print view to PDF with Electron's own engine - the same call
// the app's PDF button makes - so the path can be checked without opening a save
// dialog. Run with: PATH_FINDER_DATA_DIR=./data npx electron scripts/pdf-smoke.mjs out.pdf
import { app, BrowserWindow } from "electron";
import { once } from "node:events";
import fs from "node:fs/promises";

const out = process.argv.find((arg) => arg.endsWith(".pdf")) || "itinerary.pdf";
const log = (message) => console.log(`[pdf-smoke] ${message}`);

// Read by the server modules as they load, so set before importing them.
process.env.PORT = "0";
process.env.HOST = "127.0.0.1";

// Everything waits for the app to be ready; awaiting at the top level deadlocks.
app.whenReady().then(async () => {
  try {
    log("app ready");
    const { server } = await import("../server/index.js");
    const { load } = await import("../server/store.js");
    if (!server.listening) await once(server, "listening");
    log(`server on ${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`);

    const trip = load().trips.find((t) => t.itinerary);
    if (!trip) throw new Error("No trip with an itinerary in this data directory.");
    const url = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}/api/trips/${trip.id}/preview.html`;
    log(`loading ${url}`);

    const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    await sheet.loadURL(url);
    log("page loaded, printing");

    const pdf = await sheet.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    await fs.writeFile(out, pdf);
    log(`wrote ${out} — ${(pdf.length / 1024).toFixed(0)}KB, from "${trip.itinerary.title}"`);
    app.exit(0);
  } catch (err) {
    console.error("[pdf-smoke] failed:", err);
    app.exit(1);
  }
});
