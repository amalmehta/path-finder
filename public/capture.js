// Quick capture: a place to go, from the Dock menu or ⌥⌘P, onto the bucket
// list without the app's window. One line, as it is said - "Kyoto — the moss
// gardens" keeps what you'd do there - placed on the map the way a pasted list
// is. Something already on the map is said, not added twice.
const form = /** @type {HTMLFormElement} */ (document.getElementById("capture"));
const what = /** @type {HTMLInputElement} */ (document.getElementById("what"));
const said = /** @type {HTMLElement} */ (document.getElementById("said"));

what.focus();
document.addEventListener("keydown", (e) => { if (e.key === "Escape") window.close(); });

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = what.value.trim();
  if (!text) return;
  said.textContent = "Adding…";
  try {
    const res = await fetch("/api/places/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: "want", text }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || `status ${res.status}`);
    if (out.needsConfirm) {
      said.textContent = `Already on your map: ${(out.clashes || []).map((c) => c.name || c).join(", ")}.`;
      return;
    }
    said.textContent = "On your bucket list.";
    what.value = "";
    setTimeout(() => window.close(), 900);
  } catch (err) {
    said.textContent = `Couldn't add it: ${err.message}`;
  }
});
