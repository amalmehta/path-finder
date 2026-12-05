// The Mac app. Runs the planner's own HTTP server inside Electron's main
// process and shows it in a native window. The server binds to loopback on a
// free port and keeps its data in ~/Library/Application Support/Path Finder,
// separate from the data/ folder the `npm start` dev server uses.
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeTheme, Notification, screen, session, shell, ShareMenu } from "electron";
import { once } from "node:events";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

let win = null;
let origin = null;
let logPath = null;

/**
 * Write a line to the app's own log, as well as the console.
 *
 * The console is not enough. Launched the way macOS launches things there is
 * often nowhere for stdout to go - one hung start in this app produced a
 * zero-byte log while the next, from the same binary, logged normally - so
 * anything worth having when something goes wrong has to be written down.
 */
function note(line) {
  const stamped = `${new Date().toISOString()} ${line}`;
  console.error(stamped);
  if (!logPath) return;
  try {
    // Kept small. Nobody is going to read a megabyte of this, and it lives in
    // their Application Support folder either way.
    if (fsSync.existsSync(logPath) && fsSync.statSync(logPath).size > 256 * 1024) {
      fsSync.writeFileSync(logPath, `${new Date().toISOString()} (earlier lines dropped)\n`);
    }
    fsSync.appendFileSync(logPath, `${stamped}\n`);
  } catch {
    // A log that cannot be written is not worth crashing over.
  }
}

// `npm run mac-check`: the real window checked, on a throwaway data folder,
// with the save dialog answering itself (electron/self-check.mjs). Never set
// otherwise.
const checking = process.env.PATH_FINDER_SELF_CHECK || null;
if (checking) {
  app.setPath("userData", path.join(checking, "user-data"));
  dialog.showSaveDialog = /** @type {any} */ (async (/** @type {any} */ opts) => ({ canceled: false, filePath: path.join(checking, path.basename(String(opts?.defaultPath || "saved.pdf"))) }));
  shell.showItemInFolder = () => {};
}

// Only one copy at a time: two servers writing the same store would clobber each other.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  start().catch((err) => {
    console.error("[path-finder] startup failed:", err);
    dialog.showErrorBox("Path Finder couldn't start", err.stack || String(err));
    app.exit(1);
  });
}

async function start() {
  await startLocalServer();
  await setUp();
}

/** The app's own server, on a free local port, with its data in Application Support. */
async function startLocalServer() {
  // The server modules read these as they load, so set them before importing.
  process.env.PATH_FINDER_DATA_DIR = path.join(app.getPath("userData"), "data");
  try {
    fsSync.mkdirSync(process.env.PATH_FINDER_DATA_DIR, { recursive: true });
    logPath = path.join(process.env.PATH_FINDER_DATA_DIR, "log.txt");
  } catch {}
  note(`[path-finder] starting, version ${app.getVersion()}`);
  process.env.PORT = "0";
  process.env.HOST = "127.0.0.1";

  const { server } = await import("../server/index.js");
  const { flush } = await import("../server/store.js");
  if (!server.listening) await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    try {
      flush();
    } catch {}
    server.close();
  });

  // A plan takes minutes to write and is lost if the app quits under it: the
  // server lives in this process. So quitting while one is running asks first.
  const { jobsFor } = await import("../server/jobs.js");
  let sure = false;
  app.on("before-quit", (e) => {
    const running = sure ? [] : jobsFor("local").filter((j) => j.state === "running");
    if (!running.length) return;
    e.preventDefault();
    const plan = running.some((j) => /itinerary|describe/.test(j.kind));
    dialog.showMessageBox({
      type: "question",
      buttons: ["Keep it running", "Quit anyway"],
      defaultId: 0,
      cancelId: 0,
      message: plan ? "A plan is still being written." : "Something is still being worked on.",
      detail: "Quitting now stops it, and what has been spent on it so far is lost. It usually takes a few minutes; Path Finder can stay open in the background while it finishes.",
    }).then(({ response }) => {
      if (response !== 1) return;
      sure = true;
      app.quit();
    });
  });
}

/**
 * The window, its menu-less lifecycle, the permission rules and the save, PDF
 * and notification handlers, all registered once Electron is ready.
 */
async function setUp() {
  registerSecondInstance();
  // Mac convention: closing the window keeps the app running; the dock icon reopens it.
  app.on("window-all-closed", () => {});
  app.on("activate", () => {
    if (app.isReady() && !win) openWindow();
  });

  await app.whenReady();
  // A packaged build gets its icon from the bundle. Run as `electron .`, the
  // Dock shows Electron's own icon unless it is told otherwise.
  if (process.platform === "darwin" && !app.isPackaged) {
    app.dock?.setIcon(path.join(here, "icon.png"));
  }
  watchBookings();
  watchDock();
  // ⌥⌘P from anywhere: a place to go, jotted down without the app's window.
  // Said in the log, not as an error, if another app already has it.
  if (!globalShortcut.register("Alt+Command+P", openCapture)) note("[capture] ⌥⌘P is taken by another app; the Dock menu still has it");
  watchWeek();

  // Downloading an itinerary asks where to put it, like any Mac app.
  // The page asks for nothing that needs a permission except writing to the
  // clipboard (Copy link). Everything else - camera, microphone, location,
  // notifications from the page itself - is refused rather than prompted for.
  const allowed = new Set(["clipboard-sanitized-write"]);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  session.defaultSession.on("will-download", (_event, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
  });

  // Print an itinerary to PDF with the app's own engine, then save it.
  // Save a page from this app as a file and show it to them in Finder, which is
  // what "share" means for a program with no account and no server: a single
  // file sitting selected, ready to drag into Mail or Messages.
  // A folder for the daily copy (Settings → Your data): the Mac's own panel.
  ipcMain.handle("choose-folder", async () => {
    const res = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], prompt: "Keep copies here" });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle("save-page", async (_event, { url, filename }) => {
    if (typeof url !== "string" || !url.startsWith(`${origin}/`)) throw new Error("That page isn't part of this app.");

    const res = await fetch(url, { headers: { host: new URL(origin).host } });
    if (!res.ok) throw new Error(`The app couldn't produce that file (${res.status}).`);
    const bytes = Buffer.from(await res.arrayBuffer());

    const name = String(filename || "path-finder.html");
    // The kind of file is the one being saved. Every save offered "Web page",
    // so a backup could go to disk as .html and then not be openable by the
    // restore, which looks for .json.
    const ext = path.extname(name).slice(1).toLowerCase() || "html";
    const KINDS = { html: "Web page", json: "Path Finder backup", md: "Markdown", ics: "Calendar" };
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: path.join(app.getPath("downloads"), name),
      filters: [{ name: KINDS[ext] || ext.toUpperCase(), extensions: [ext] }],
    });
    if (canceled || !filePath) return { saved: null };
    await fs.writeFile(filePath, bytes);
    shell.showItemInFolder(filePath);
    return { saved: filePath };
  });

  /**
   * One Mac notification per person there is something to say to.
   *
   * Shown only when the window is not already in front: being told about
   * something you are looking at is just noise. Clicking one brings the window
   * forward and opens that person, which is the only thing a notification
   * about a person is useful for.
   */
  ipcMain.handle("notify-people", (_event, { people }) => {
    if (!Notification.isSupported()) return { shown: 0 };
    if (win && !win.isMinimized() && win.isVisible() && win.isFocused()) return { shown: 0 };

    const list = Array.isArray(people) ? people.slice(0, 4) : [];
    let shown = 0;
    for (const person of list) {
      const who = String(person?.who || "").slice(0, 80);
      if (!who) continue;
      const note = new Notification({
        title: String(person.title || who).slice(0, 120),
        body: String(person.body || "").slice(0, 300),
        silent: person.urgency !== "now", // only the ones with a deadline make a sound
      });
      // Held, as the booking notices are: macOS drops the click handler of a
      // notification nothing keeps a reference to.
      showing.add(note);
      note.on("close", () => showing.delete(note));
      note.on("click", () => {
        showing.delete(note);
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        win.webContents.send("open-person", who);
      });
      note.show();
      shown++;
    }
    return { shown };
  });

  /**
   * A brief on a kept place, printed to a PDF in Documents/Path Finder/Briefs.
   *
   * No save dialog, because the point is that it is already there: it is
   * written when the brief is, and written again on every open, so the file
   * is always the brief as it stands. Only a plain file name is taken, so
   * nothing the page sends can write anywhere else.
   */
  ipcMain.handle("keep-pdf", async (_event, { url, filename, open = false }) => {
    if (typeof url !== "string" || !url.startsWith(`${origin}/`)) throw new Error("That page isn't part of this app.");
    const name = path.basename(String(filename || "")).replace(/[^\p{L}\p{N} .()-]+/gu, "").trim();
    if (!name || !name.toLowerCase().endsWith(".pdf")) throw new Error("A brief needs a .pdf name.");

    const folder = path.join(app.getPath("documents"), "Path Finder", "Briefs");
    const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await sheet.loadURL(url);
      const pdf = await sheet.webContents.printToPDF({
        printBackground: true,
        pageSize: "A4",
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
      });
      await fs.mkdir(folder, { recursive: true });
      const filePath = path.join(folder, name);
      await fs.writeFile(filePath, pdf);
      if (open) await shell.openPath(filePath);
      return { saved: filePath };
    } finally {
      sheet.destroy();
    }
  });

  /**
   * A plan as a PDF, handed to the Mac's own share menu: AirDrop to a phone,
   * Messages, Mail. A shared link only opens on this computer now there is no
   * hosted copy, and saving a PDF and then finding it to send was two jobs.
   * Written to the app's temporary folder; nothing is kept.
   */
  /**
   * "Listen to this plan": the plan read aloud by the Mac's own voice into an
   * audio file in Documents/Path Finder/Listen, shown in Finder and opened.
   * Offline and free - `say` is part of macOS. Text and file names are
   * passed as arguments, never through a shell.
   */
  ipcMain.handle("listen-plan", async (_event, { url, filename }) => {
    if (typeof url !== "string" || !url.startsWith(`${origin}/`)) throw new Error("That page isn't part of this app.");
    const res = await fetch(url);
    if (!res.ok) throw new Error(`The plan couldn't be read (${res.status}).`);
    const text = await res.text();
    const folder = path.join(app.getPath("documents"), "Path Finder", "Listen");
    await fs.mkdir(folder, { recursive: true });
    const name = path.basename(String(filename || "")).replace(/[^\p{L}\p{N} .()-]+/gu, "").trim().replace(/\.[a-z0-9]+$/i, "") || "plan";
    const input = path.join(app.getPath("temp"), `path-finder-${process.pid}-spoken.txt`);
    const out = path.join(folder, `${name}.m4a`);
    await fs.writeFile(input, text, "utf8");
    try {
      await new Promise((resolve, reject) => execFile("say", ["-f", input, "-o", out, "--file-format=m4af", "--data-format=aac"], { timeout: 10 * 60_000 }, (err) => (err ? reject(err) : resolve(null))));
    } finally {
      await fs.rm(input, { force: true });
    }
    shell.showItemInFolder(out);
    await shell.openPath(out);
    return { saved: out };
  });

  /**
   * A plan's to-dos into Reminders: one list named after the plan, a reminder
   * for each booking not made (due on its book-by date) and each thing left to
   * bring. Done by JavaScript for Automation, with the list passed as one JSON
   * argument - never put into the script's text - so nothing in a plan can
   * become code. Anything already on the list by name is left alone.
   */
  ipcMain.handle("to-reminders", async (_event, plan) => {
    const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
    const list = text(plan?.list, 120) || "Path Finder";
    const items = (Array.isArray(plan?.items) ? plan.items : []).slice(0, 200).map((x) => ({
      name: text(x?.name, 300), notes: text(x?.notes, 1000),
      due: /^\d{4}-\d{2}-\d{2}$/.test(String(x?.due || "")) ? x.due : null,
    })).filter((x) => x.name);
    if (!items.length) return { list, added: 0 };
    const script = `function run(argv) {
      const R = Application("Reminders");
      const data = JSON.parse(argv[0]);
      let found = R.lists.whose({ name: data.list });
      let l = found.length ? found[0] : null;
      if (!l) { l = R.List({ name: data.list }); R.lists.push(l); l = R.lists.whose({ name: data.list })[0]; }
      const have = new Set(l.reminders.name());
      let added = 0;
      for (const x of data.items) {
        if (have.has(x.name)) continue;
        const props = { name: x.name };
        if (x.notes) props.body = x.notes;
        if (x.due) props.dueDate = new Date(x.due + "T09:00:00");
        l.reminders.push(R.Reminder(props));
        added++;
      }
      return JSON.stringify({ added });
    }`;
    const out = await new Promise((resolve, reject) => execFile("osascript", ["-l", "JavaScript", "-e", script, JSON.stringify({ list, items })], { timeout: 60_000 },
      (err, stdout, stderr) => (err ? reject(new Error(/-1743|not allowed/i.test(String(stderr)) ? "Path Finder isn't allowed to use Reminders: turn it on in System Settings › Privacy & Security › Automation." : String(stderr || err.message).trim().slice(0, 200))) : resolve(stdout))));
    const { added } = JSON.parse(String(out).trim() || "{}");
    return { list, added: Number(added) || 0 };
  });

  ipcMain.handle("send-pdf", async (_event, { url, filename }) => {
    if (typeof url !== "string" || !url.startsWith(`${origin}/`)) throw new Error("That page isn't part of this app.");
    const name = path.basename(String(filename || "")).replace(/[^\p{L}\p{N} .()-]+/gu, "").trim() || "plan.pdf";
    const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await sheet.loadURL(url);
      const pdf = await sheet.webContents.printToPDF({ printBackground: true, pageSize: "A4", margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
      const folder = path.join(app.getPath("temp"), "Path Finder");
      await fs.mkdir(folder, { recursive: true });
      const filePath = path.join(folder, name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`);
      await fs.writeFile(filePath, pdf);
      new ShareMenu({ filePaths: [filePath] }).popup(win ? { window: win } : {});
      return { ready: filePath };
    } finally {
      sheet.destroy();
    }
  });

  ipcMain.handle("save-pdf", async (_event, { url, filename, landscape = false }) => {
    if (typeof url !== "string" || !url.startsWith(`${origin}/`)) throw new Error("That page isn't part of this app.");

    const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await sheet.loadURL(url);
      const pdf = await sheet.webContents.printToPDF({
        printBackground: true,
        pageSize: "A4",
        // A map is wider than it is tall, and a portrait page wastes half of it.
        landscape: Boolean(landscape),
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
      });
      const { canceled, filePath } = await dialog.showSaveDialog({
        defaultPath: path.join(app.getPath("downloads"), String(filename || "itinerary.pdf")),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (canceled || !filePath) return { saved: null };
      await fs.writeFile(filePath, pdf);
      // Same as sharing a page: leave it selected in Finder, ready to send.
      shell.showItemInFolder(filePath);
      return { saved: filePath };
    } finally {
      sheet.destroy();
    }
  });

  openWindow();
  if (checking) {
    const { run } = await import("./self-check.mjs");
    run({ win, out: checking, note }).catch((err) => { note(`[check] ${err.stack || err}`); app.exit(1); });
  }
}

let secondInstanceBound = false;
function registerSecondInstance() {
  if (secondInstanceBound) return;
  secondInstanceBound = true;
  app.on("second-instance", () => {
    if (!app.isReady()) return;
    if (!win) return openWindow();
    if (win.isMinimized()) win.restore();
    win.focus();
  });
}

// Where the window was, so it opens there again. It was 1180x860 in the
// middle every launch, resized by hand every day.
const windowStateFile = () => path.join(app.getPath("userData"), "window.json");

function savedBounds() {
  try {
    const saved = JSON.parse(fsSync.readFileSync(windowStateFile(), "utf8"));
    const { x, y, width, height } = saved;
    if (![x, y, width, height].every(Number.isFinite)) return null;
    // Only somewhere still on a screen: a display unplugged since would put
    // the window where nobody can reach it.
    const area = screen.getDisplayMatching({ x, y, width, height }).workArea;
    const overlaps = x < area.x + area.width && x + width > area.x && y < area.y + area.height && y + height > area.y;
    return overlaps ? { x, y, width, height, maximized: Boolean(saved.maximized) } : null;
  } catch {
    return null;
  }
}

function rememberBounds(w) {
  let timer = null;
  const write = () => {
    if (w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return;
    const state = { ...(w.isMaximized() ? w.getNormalBounds() : w.getBounds()), maximized: w.isMaximized() };
    try { fsSync.writeFileSync(windowStateFile(), JSON.stringify(state)); } catch {}
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(write, 400); };
  w.on("resize", soon);
  w.on("move", soon);
  w.on("close", () => { clearTimeout(timer); write(); });
}

/**
 * A menu bar of its own, with a way to every screen from the keyboard.
 *
 * It had Electron's default: no way to the screens but the mouse, and a View
 * menu of developer tools. Edit stays as the system's, so copy and paste and
 * undo work in every text box as they do everywhere else on the Mac.
 */
function buildMenu() {
  // With the window closed, ⌘1-6 used to open it on the default screen: the
  // message went to a page that had not loaded yet. It waits for the load,
  // and the page holds it until its state is in.
  const go = (where) => () => {
    if (!win) {
      openWindow();
      win?.webContents.once("did-finish-load", () => win?.webContents.send("go", where));
    } else {
      win.webContents.send("go", where);
    }
    win?.show();
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" },
    { role: "editMenu" },
    {
      label: "Go",
      submenu: [
        // The page keeps where you have been, so these step through it.
        { label: "Back", accelerator: "CmdOrCtrl+[", click: () => win?.webContents.navigationHistory.goBack() },
        { label: "Forward", accelerator: "CmdOrCtrl+]", click: () => win?.webContents.navigationHistory.goForward() },
        { type: "separator" },
        { label: "Describe a trip", accelerator: "CmdOrCtrl+1", click: go("describe") },
        { label: "Feed", accelerator: "CmdOrCtrl+2", click: go("feed") },
        { label: "Map", accelerator: "CmdOrCtrl+3", click: go("map") },
        { label: "Trips", accelerator: "CmdOrCtrl+4", click: go("trips") },
        { label: "Profile", accelerator: "CmdOrCtrl+5", click: go("profile") },
        { type: "separator" },
        { label: "Search…", accelerator: "CmdOrCtrl+K", click: go("search") },
        { label: "Settings…", accelerator: "CmdOrCtrl+,", click: go("settings") },
      ],
    },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]));
}

let menuBuilt = false;
// Macs drop a notification's click handler if nothing is holding on to it.
const showing = new Set();

/**
 * Bookings coming due, said by the app itself rather than the page, because
 * closing the window leaves the app running with no page to say anything.
 * Shown even with the window in front: the booking list is several screens away
 * from whatever is open. It can only happen while the app is running; anything
 * that came due meanwhile is said the next time it opens.
 */
function watchBookings() {
  const look = async () => {
    if (!Notification.isSupported()) return;
    try {
      const res = await fetch(`${origin}/api/reminders/tell`, { method: "POST" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const { notices } = await res.json();
      for (const { tripId, title, body, urgent } of notices) {
        const notice = new Notification({ title, body, silent: !urgent });
        showing.add(notice);
        notice.on("close", () => showing.delete(notice));
        notice.on("click", () => {
          showing.delete(notice);
          openTripWindow(tripId);
        });
        notice.show();
      }
    } catch (err) {
      note(`[reminders] could not look: ${err.message}`);
    }
  };
  // Not during the launch, which has enough to do.
  setTimeout(look, 15_000);
  setInterval(look, 60 * 60_000);
}

/**
 * A note on Monday morning saying what the week asks: what to book, which
 * offered dates need choosing, which plans have gone quiet. The Dock says a
 * number; a booking notice is said once per stage; neither says the week.
 * Asked from eight on a Monday, and at any later look that week if the app
 * was not running then; the server says it once per week.
 */
function watchWeek() {
  const look = async () => {
    const now = new Date();
    if (!Notification.isSupported() || now.getDay() !== 1 || now.getHours() < 8) return;
    try {
      const res = await fetch(`${origin}/api/reminders/week`, { method: "POST" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const { note: said } = await res.json();
      if (!said) return;
      const notice = new Notification({ title: said.title, body: said.body, silent: true });
      showing.add(notice);
      notice.on("close", () => showing.delete(notice));
      notice.on("click", () => {
        showing.delete(notice);
        if (said.tripId) openTripWindow(said.tripId);
        else if (win) { win.show(); win.focus(); }
      });
      notice.show();
    } catch (err) {
      note(`[week] could not look: ${err.message}`);
    }
  };
  setTimeout(look, 20_000);
  setInterval(look, 30 * 60_000);
}

/**
 * The Dock icon carries the count of bookings overdue or due this week, and
 * its menu lists the trips they are on. A notification is said once and
 * gone; the O Circuit's permits sat overdue with nothing to show for it
 * unless Trips was open. Looked at every ten minutes and when the window
 * comes forward, which is cheap: it is the app's own server.
 */
function watchDock() {
  if (!app.dock) return;
  const look = async () => {
    try {
      const res = await fetch(`${origin}/api/reminders/dock`);
      if (!res.ok) throw new Error(`status ${res.status}`);
      const { count, trips } = await res.json();
      app.dock.setBadge(count ? String(count) : "");
      app.dock.setMenu(Menu.buildFromTemplate([
        ...(trips.length
          ? [
              { label: "Book soon", enabled: false },
              ...trips.slice(0, 8).map((t) => ({
                label: `${t.title.slice(0, 60)} — ${t.count} to book${t.late ? ", overdue" : " this week"}`,
                click: () => openTripWindow(t.tripId),
              })),
            ]
          : [{ label: "Nothing to book this week", enabled: false }]),
        { type: "separator" },
        { label: "Jot down a place…", click: openCapture },
        { label: "Use the key on the clipboard", click: keyFromClipboard },
      ]));
    } catch (err) {
      note(`[dock] could not look: ${err.message}`);
    }
  };
  setTimeout(look, 5_000);
  setInterval(look, 10 * 60_000);
  app.on("browser-window-focus", () => look());
  // Ticking a booking off changes the count; the page says so, and the icon
  // follows at once rather than at the next look.
  ipcMain.on("dock-changed", () => look());
}

/**
 * The API key, from the clipboard, without opening Settings.
 *
 * The key was turned away for two weeks and everything that asks Claude sat
 * paused, because fixing it meant opening the app, finding Settings and
 * pasting. Copy a key from the Console, pick this from the Dock: it is checked
 * (free - it only asks whether the model is there), kept in the Keychain, and
 * the clipboard is emptied once it works so the key isn't left lying there.
 * Only something shaped like a key is sent anywhere.
 */
async function keyFromClipboard() {
  const say = (title, body) => new Notification({ title, body, silent: true }).show();
  const text = clipboard.readText().trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(text)) {
    say("No key on the clipboard", "Copy a key that starts sk-ant- from console.anthropic.com, then pick this again.");
    return;
  }
  try {
    const res = await fetch(`${origin}/api/settings/key`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apiKey: text }),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const { keyState, keptIn } = await res.json();
    if (keyState === "ok") {
      if (clipboard.readText().trim() === text) clipboard.clear();
      say("The key works", `Planning, fact checks and the rest are back on. Kept in the ${keptIn === "keychain" ? "Keychain" : "app's data"}; the clipboard is cleared.`);
    } else if (keyState === "unreached") {
      say("Key kept, not checked", "Anthropic couldn't be reached just now. It will be tried again when the app next asks.");
    } else if (keyState === "no-model") {
      say("The key works, the model doesn't", "This key can't use the model the app plans with. Check the account's access on the Console.");
    } else {
      say("That key was turned away", "Anthropic said no to it. Check it is active on console.anthropic.com, or make a new one.");
    }
    if (win && !win.isDestroyed()) win.webContents.send("key-changed");
  } catch (err) {
    note(`[dock] key from clipboard: ${err.message}`);
    say("The key couldn't be saved", "Open Settings and paste it there.");
  }
}

/**
 * Quick capture: a small window with one line in it, for a place to go,
 * from the Dock menu or ⌥⌘P wherever you are, without the app's window. It
 * closes itself once the place is on the bucket list.
 */
let capture = null;
function openCapture() {
  if (capture && !capture.isDestroyed()) { capture.show(); capture.focus(); return; }
  capture = new BrowserWindow({
    width: 460, height: 150, resizable: false, minimizable: false, maximizable: false, alwaysOnTop: true,
    title: "Jot down a place", show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#16181c" : "#f7f5f0",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  capture.once("ready-to-show", () => capture?.show());
  capture.on("closed", () => { capture = null; });
  capture.loadURL(`${origin}/capture.html`);
}

function openTripWindow(id) {
  if (!win) openWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  const send = () => win?.webContents.send("open-trip", id);
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", send);
  else send();
}

function openWindow() {
  if (!menuBuilt) { buildMenu(); menuBuilt = true; }
  const was = savedBounds();
  win = new BrowserWindow({
    width: was?.width || 1180,
    height: was?.height || 860,
    ...(was ? { x: was.x, y: was.y } : {}),
    minWidth: 420,
    minHeight: 560,
    title: "Path Finder",
    backgroundColor: windowBackground(), // matches the theme, so opening never flashes the wrong colour
    titleBarStyle: "hiddenInset",
    show: false,
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once("ready-to-show", () => {
    if (was?.maximized) win.maximize();
    win.show();
  });
  rememberBounds(win);

  // Nothing here reported anything from inside the window, so a renderer that
  // fell over showed the loading screen forever and left no trace anywhere.
  // These four lines are the difference between "it hung" and knowing why.
  // The window's own progress, so a start that stops halfway says where.
  win.webContents.on("did-start-loading", () => note("[window] loading"));
  win.webContents.on("dom-ready", () => note("[window] dom ready"));
  win.webContents.on("did-finish-load", () => note("[window] finished loading"));
  win.webContents.on("did-fail-load", (_e, code, description, url) => {
    if (code === -3) return; // an aborted load, which is normal navigation
    note(`[window] could not load ${url}: ${description} (${code})`);
  });
  win.webContents.on("render-process-gone", (_e, details) => {
    note(`[window] its process went away: ${details.reason}`);
  });
  win.on("unresponsive", () => note("[window] stopped responding"));
  win.webContents.on("console-message", (_e, level, message, line, sourceId) => {
    // Warnings and errors, plus the opening sequence's own markers, which are
    // the ones that say how far a hung start got.
    if (level < 2 && !String(message).startsWith("[boot]")) return;
    note(`[window] ${message}${sourceId ? ` (${sourceId}:${line})` : ""}`);
  });

  // If the window never gets as far as saying it is open, say so in the log.
  // A hang leaves nothing behind otherwise, which is how the first one got
  // away without being diagnosed at all.
  const openedBy = setTimeout(() => note("[window] still not open after 20s"), 20000);
  win.webContents.on("console-message", (_e, _l, message) => {
    if (String(message) === "[boot] open") clearTimeout(openedBy);
  });
  win.on("closed", () => clearTimeout(openedBy));

  // The window only ever shows the planner. Anything else - the map's
  // OpenStreetMap attribution link, say - opens in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });
  // A two-finger swipe on the trackpad, as in a browser.
  win.on("swipe", (_event, direction) => {
    if (direction === "right") win?.webContents.navigationHistory.goBack();
    if (direction === "left") win?.webContents.navigationHistory.goForward();
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin === origin) return;
    event.preventDefault();
    openOutside(url);
  });

  // Follow the system if it changes while the app is open.
  const onThemeChange = () => win?.setBackgroundColor(windowBackground());
  nativeTheme.on("updated", onThemeChange);

  win.on("closed", () => {
    nativeTheme.off("updated", onThemeChange);
    win = null;
  });
  note(`[window] opening ${origin}`);
  win.loadURL(origin);
}

// The page follows the system theme unless the user picks otherwise; the window
// behind it should start on the same side.
function windowBackground() {
  return nativeTheme.shouldUseDarkColors ? "#0e0f11" : "#faf9f7";
}

function openOutside(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}
