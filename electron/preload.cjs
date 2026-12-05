// The only bridge between the page and the app. Sandboxed, so CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pathFinder", {
  // Print an itinerary to PDF and ask where to save it.
  savePdf: (url, filename, opts) => ipcRenderer.invoke("save-pdf", { url, filename, ...(opts || {}) }),
  // Print a place's brief into Documents/Path Finder/Briefs, and open it if asked.
  keepPdf: (url, filename, opts) => ipcRenderer.invoke("keep-pdf", { url, filename, ...(opts || {}) }),
  // Make a plan's PDF and open the Mac's share menu on it: AirDrop, Messages, Mail.
  sendPdf: (url, filename) => ipcRenderer.invoke("send-pdf", { url, filename }),
  listenPlan: (url, filename) => ipcRenderer.invoke("listen-plan", { url, filename }),
  // A plan's bookings and what's left to bring, as a list in Reminders.
  toReminders: (plan) => ipcRenderer.invoke("to-reminders", plan),
  // Save a page as a file and reveal it in Finder, ready to send to someone.
  savePage: (url, filename) => ipcRenderer.invoke("save-page", { url, filename }),
  chooseFolder: () => ipcRenderer.invoke("choose-folder"),
  dockChanged: () => ipcRenderer.send("dock-changed"),

  // One Mac notification per person worth saying something to. The page sends
  // what to say; the main process decides whether to show it, because only it
  // knows whether the window is already in front.
  notify: (people) => ipcRenderer.invoke("notify-people", { people }),
  // And clicking one brings that person up.
  onOpenPerson: (fn) => ipcRenderer.on("open-person", (_e, who) => fn(who)),
  // And clicking one about a booking brings up its trip.
  onOpenTrip: (fn) => ipcRenderer.on("open-trip", (_e, id) => fn(id)),

  // The Go menu and its shortcuts, which live in the app's own menu bar.
  onGo: (fn) => ipcRenderer.on("go", (_e, where) => fn(where)),
  // A key set from the Dock menu, so the header and Settings catch up.
  onKeyChanged: (fn) => ipcRenderer.on("key-changed", () => fn()),
});
