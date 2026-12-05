// Runs in <head>, before the first paint. A file rather than an inline script
// so the page's Content-Security-Policy can refuse every inline script.

// Inside the Mac app the window has no title bar, so the header stands in for one.
if (navigator.userAgent.includes("Electron")) document.documentElement.classList.add("mac-app");
// Light or dark, applied before the first paint so the theme never flashes.
try {
  const choice = localStorage.getItem("path_finder.theme");
  if (choice === "light" || choice === "dark") document.documentElement.setAttribute("data-theme", choice);
} catch {}
