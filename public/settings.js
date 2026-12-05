// settings: moved out of app.js, which it still shares state and helpers with.
import { el, $, $$, clear } from "./dom.js";
import { plural, recentEvents, shortWhen } from "./lib.js";
import { far, map, mapData, renderMap, setUnits, unitChoice } from "./map.js";
import { IN_MAC_APP, announce, api, applyTheme, banner, howTo, localDay, notice, refresh, renderAll, report, setFeedExhausted, setOpenTrip, setTasteDraft, sharesBox, show, state, syncNav, themeChoice } from "./app.js";
import { askInline } from "./pins.js";
import { course } from "./course.js";
import { sel } from "./record.js";

// --- settings ---------------------------------------------------------------

// --- what bounds a trip ------------------------------------------------------
//
// Taste says where you would like to go and none of it says whether you can.
// Six plain questions, kept exactly as answered.

const LIFE_QUESTIONS = [
  { key: "livesIn", label: "Where do you live?",
    hint: "The city you fly out of. This also becomes where the map measures from." },
  { key: "passport", label: "Which passport do you travel on?",
    hint: "The country on it, or both if you have two. Entry and visa rules are checked for this, not guessed from where you live." },
  { key: "work", label: "What do you do, and how does it sit with time off?",
    hint: "Between jobs, a notice period, term dates, on call every third week - whatever is actually true." },
  { key: "leave", label: "How much time can you take, and in what shape?",
    hint: "Twenty days but never two weeks together. Or: as long as I like until March." },
  { key: "withWhom", label: "Who do you usually go with?",
    hint: "Alone, a partner, two friends who can never agree on dates." },
  { key: "constraints", label: "Anything else that decides it?",
    hint: "A passport that expires, a dog, a budget, a knee, a wedding you cannot miss." },
];

function lifeBox() {
  const box = el("div", { class: "box lifebox" });
  const body = el("div");

  const draw = () => {
    clear(body);
    const life = state.life;
    const fields = {};

    for (const q of LIFE_QUESTIONS) {
      const input = el("textarea", { class: "life-input", rows: 2, text: life?.[q.key] || "", placeholder: q.hint });
      fields[q.key] = input;
      body.append(el("label", { class: "life-q" },
        el("span", { class: "life-label", text: q.label }),
        input
      ));
    }

    const said = el("span", { class: "muted" });
    const save = el("button", { class: "btn", text: life ? "Save changes" : "Save" });
    save.addEventListener("click", async () => {
      save.disabled = true;
      said.textContent = "Saving…";
      const answers = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value.trim()]));
      try {
        const out = await api("/life", "POST", answers);
        state.life = out.life;
        if (out.home) state.home = out.home;
        said.textContent = "Saved";
      } catch (err) {
        said.textContent = err.message;
      }
      save.disabled = false;
    });

    const row = el("div", { class: "row", style: "margin-top:14px" }, save, said);
    // Asked first, as Unsubscribe and Clear key are: these answers took
    // writing, and one slip should not lose them.
    if (life) row.append(el("button", { class: "btn ghost", text: "Clear answers", onclick: async () => {
      const ok = await askInline(body, "Clear these answers?", "Clear them", "Keep them");
      if (!ok) return;
      try {
        await api("/life", "DELETE");
        state.life = null;
        draw();
      } catch (err) {
        said.textContent = err.message;
      }
    } }));
    body.append(row);

    if (!state.home) body.append(el("p", { class: "muted life-note", text:
      "To put home on the map, right-click the place there and choose to make it home." }));
  };

  draw();
  box.append(body);
  return box;
}

// --- the calendar ------------------------------------------------------------
//
// Subscribed rather than connected. Google and Apple both hand out a secret
// .ics address; fetching one needs no sign-in and gives the app no way to
// write anything. The address is kept like the API key and never shown again.

function calendarBox() {
  const cal = state.calendar;
  return foldedSection("Your calendar", cal?.subscribed ? `${cal.events} events read` : "not connected",
    (body) => calendarBody(body));
}

function calendarBody(body) {
  const draw = () => {
    clear(body);
    const cal = state.calendar;

    if (cal?.subscribed) {
      const away = cal.away || [];
      const windows = cal.windows || [];
      body.append(el("div", { class: "banner" },
        el("b", { text: "Subscribed" }),
        ` — ${cal.events} events read${cal.at ? ` on ${cal.at.slice(0, 10)}` : ""}. ${away.length} whole-day blocks, ${windows.length} free runs of four days or more.`
      ));

      if (away.length) {
        const list = el("ul", { class: "cal-away" });
        for (const a of away.slice(0, 6)) {
          list.append(el("li", {}, el("b", { text: `${a.from} → ${a.to}` }), ` · ${a.days}d · ${a.what || "unnamed"}`));
        }
        body.append(el("p", { class: "muted", style: "margin:14px 0 6px", text: "What you are already away for:" }), list);
      }

      // Read from a file: read again by choosing a newer one.
      const sync = state.calendar.fromFile ? calendarFileButton("Choose a newer file", (cal) => { state.calendar = cal; draw(); }) : el("button", { class: "btn ghost", text: "Read it again" });
      if (!state.calendar.fromFile) sync.addEventListener("click", async () => {
        sync.disabled = true;
        sync.textContent = "Reading…";
        try {
          const out = await api("/calendar/sync", "POST", {});
          state.calendar = out.calendar;
          draw();
          return;
        } catch (err) {
          body.append(banner(err.message, "error"));
        }
        sync.disabled = false;
        sync.textContent = "Read it again";
      });
      body.append(el("div", { class: "row", style: "margin-top:14px" },
        sync,
        el("button", { class: "btn ghost", text: "Unsubscribe", onclick: async () => {
          // The address is never shown again once saved, so this is not one click.
          const ok = await askInline(body,
            "Unsubscribe? Its address isn't shown again once saved, so subscribing again means copying it from your calendar app.",
            "Unsubscribe", "Keep it");
          if (!ok) return;
          try {
            await api("/calendar", "DELETE");
            state.calendar = null;
            draw();
          } catch (err) { report(err); }
        } })
      ));
      return;
    }

    const input = el("input", { type: "password", class: "cal-input", "aria-label": "Calendar address", placeholder: "https://calendar.google.com/calendar/ical/…/basic.ics" });
    const said = el("span", { class: "muted" });
    const go = el("button", { class: "btn", text: "Subscribe" });
    go.addEventListener("click", async () => {
      const url = input.value.trim();
      if (!url) return;
      go.disabled = true;
      said.textContent = "Reading it…";
      try {
        const out = await api("/calendar", "POST", { url });
        state.calendar = out.calendar;
        draw();
        return;
      } catch (err) {
        said.textContent = err.message;
      }
      go.disabled = false;
    });

    body.append(
      el("p", { class: "muted", text: "Paste your calendar's secret address so trips fit around it." }),
      howTo("Where to find it, and what it reads",
        "Google Calendar: Settings, pick the calendar, then Secret address in iCal format. Apple Calendar: right-click the calendar, Share Calendar, Public Calendar, and copy the link.",
        "It reads which days are blocked and how busy each day is. Not who you're meeting, where, or why. The address is never shown again once saved."),
      el("div", { class: "row", style: "margin-top:12px" }, input, go),
      said,
      el("p", { class: "muted", style: "margin-top:12px", text: "Or choose a calendar file you've exported (.ics): Apple Calendar's File → Export, or Google's Settings → Import & export." }),
      el("div", { class: "row" }, calendarFileButton("Choose a calendar file", (cal) => { state.calendar = cal; draw(); }))
    );
  };

  draw();
}

/**
 * Choose a calendar file and read it. Only the events from a month ago on are
 * sent: an export can hold years, and what is past decides nothing.
 */
function calendarFileButton(label, done) {
  const input = el("input", { type: "file", accept: ".ics,text/calendar", class: "visually-hidden" });
  const b = el("button", { class: "btn ghost", text: label });
  b.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const f = input.files?.[0];
    input.value = "";
    if (!f) return;
    b.disabled = true;
    b.textContent = "Reading…";
    try {
      const text = recentEvents(await f.text());
      const out = await api("/calendar/file", "POST", { text, name: f.name });
      done(out.calendar);
      announce(`Read ${f.name}: trips now fit around it.`);
    } catch (err) {
      b.disabled = false;
      b.textContent = label;
      report(err);
    }
  });
  return el("span", {}, b, input);
}

/**
 * A section of Settings that stays folded until you want it.
 *
 * Everything below the calendar is something you set once and then never look
 * at again - a key that is already saved, a theme, and a button that erases
 * the lot. Leaving them all open meant the page's loudest item was the most
 * destructive one, sitting at the bottom in red, in the way every time.
 */
// Which sections were open, so changing something inside one - a theme, the
// units - does not fold every section shut on the redraw it causes.
export const openFolds = new Set();

export function foldedSection(title, hint, build) {
  const key = String(title).split(" — ")[0];
  const body = el("div", { class: "fold-body" });
  const head = el("button", { class: "fold-head" },
    el("span", { class: "fold-caret", text: "\u203a" }),
    el("span", { class: "fold-title", text: title }),
    hint ? el("span", { class: "fold-hint", text: hint }) : null
  );
  const box = el("section", { class: "fold" }, head, body);

  let open = openFolds.has(key);
  const draw = () => {
    box.classList.toggle("open", open);
    clear(body);
    if (open) build(body);
  };
  head.addEventListener("click", () => {
    open = !open;
    if (open) openFolds.add(key); else openFolds.delete(key);
    draw();
  });
  draw();
  return box;
}

/** Money, rounded the way money is read rather than the way floats print. */
export const money = (usd) =>
  usd === null || usd === undefined ? "—"
  : usd < 0.01 ? "under a cent"
  : `$${usd.toFixed(usd < 10 ? 2 : usd < 1000 ? 2 : 0)}`;

const thousands = (n) => Number(n || 0).toLocaleString("en-US");

/** Spend per day, as bars, with the days that cost nothing still drawn. */
function spendOverTime(spend) {
  const W = 560;
  const H = 70;
  const pad = 2;

  // Every day between the first and the last, so a gap reads as a gap rather
  // than closing up and making it look like steady use.
  const days = [];
  const seen = new Map(spend.byDay.map((d) => [d.day, d]));
  const at = (iso) => Date.parse(`${iso}T00:00:00Z`);
  for (let t = at(spend.byDay[0].day); t <= at(spend.byDay.at(-1).day); t += 86400000) {
    const key = new Date(t).toISOString().slice(0, 10);
    days.push({ day: key, usd: seen.get(key)?.usd ?? 0 });
  }

  const most = Math.max(...days.map((d) => d.usd), 0.0001);
  const colW = W / days.length;

  const svg = sel("svg", {
    class: "spend-chart", viewBox: `0 0 ${W} ${H}`, width: "100%",
    role: "img", "aria-label":
      `Spend per day from ${spend.byDay[0].day} to ${spend.byDay.at(-1).day}, ${money(spend.total.usd)} in total.`,
  });

  days.forEach((d, i) => {
    const h = Math.max(d.usd > 0 ? 1.5 : 0, (d.usd / most) * (H - 14));
    const g = sel("g", { class: "spend-col" });
    g.append(sel("rect", {
      class: "spend-col-bar",
      x: (i * colW + pad).toFixed(1), y: (H - 14 - h).toFixed(1),
      width: Math.max(1, colW - pad * 2).toFixed(1), height: h.toFixed(1), rx: 1.5,
    }));
    g.append(sel("title", { text: `${d.day}: ${d.usd > 0 ? money(d.usd) : "nothing"}` }));
    svg.append(g);
  });

  // Only the ends labelled; a tick per day is unreadable and says nothing.
  //
  // Labelled by day rather than by month: across a week both ends are the
  // same month, and two labels reading "Oct 2026" tell you nothing about
  // which end is which.
  const edge = (iso) => {
    const d = new Date(`${iso}T00:00:00Z`);
    const sameYear = iso.slice(0, 4) === days.at(-1).day.slice(0, 4);
    return `${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}` +
      (sameYear ? "" : ` ${d.getUTCFullYear()}`);
  };
  svg.append(sel("text", { class: "spend-tick", x: 1, y: H - 2, text: edge(days[0].day) }));
  svg.append(sel("text", { class: "spend-tick", x: W - 1, y: H - 2, "text-anchor": "end",
    text: edge(days.at(-1).day) }));

  return el("div", { class: "spend-over" }, svg);
}

/**
 * What this has cost.
 *
 * The app makes calls that take five or six minutes and it has never said
 * what any of them cost. Tokens are what it records; the money is worked out
 * from a price list in the source, which will go stale, so the panel says so
 * rather than presenting an estimate as a bill.
 */
function spendBox() {
  const spend = state.spend;
  const hint = spend ? `${money(spend.total.usd)} over ${plural(spend.calls, "call", "calls")}` : "nothing yet";

  return foldedSection("What this has cost", hint, (body) => {
    if (!spend) {
      body.append(el("p", { class: "lede", text:
        "Nothing has been asked of the model yet. Once it has, this says what it cost, and what the cost was for." }), limitRow());
      return;
    }

    body.append(el("p", { class: "lede" },
      `Since ${shortWhen(spend.since)}: `,
      el("b", { text: `${plural(spend.calls, "call", "calls")}, ${money(spend.total.usd)}` }),
      ". ",
      spend.priced
        ? "Worked out from published prices, so treat it as close rather than exact — your real bill is the one from the API."
        : `No published price here for ${spend.model}, so only the tokens are counted.`,
    ));

    const table = el("div", { class: "spend-table" });
    for (const row of spend.byKind) {
      const share = spend.total.usd ? (row.usd ?? 0) / spend.total.usd : 0;
      table.append(el("div", { class: "spend-row" },
        el("span", { class: "spend-what", text: row.what }),
        el("span", { class: "spend-bar" }, el("i", { style: `width:${Math.max(1, share * 100).toFixed(1)}%` })),
        el("span", { class: "spend-usd", text: money(row.usd) }),
      ));
    }
    body.append(table);

    // Per day, which was being recorded and never shown. One number says what
    // it cost; the shape says whether that was one afternoon or a habit.
    if (spend.byDay?.length > 1) body.append(spendOverTime(spend));

    body.append(el("p", { class: "muted spend-tokens", text:
      `${thousands(spend.total.in)} in, ${thousands(spend.total.out)} out, ` +
      `${thousands(spend.total.cacheRead)} read from cache.` +
      (spend.batched ? ` Work nobody was waiting for went as batches at half price, which saved ${money(spend.batched.usd)}.` : "") }));

    body.append(limitRow());

    const said = el("span", { class: "muted" });
    body.append(el("div", { class: "row", style: "margin-top:12px" },
      el("button", { class: "btn ghost small", text: "Start counting again", onclick: async () => {
        const ok = await askInline(body, "Start counting again? What has been spent so far is forgotten.", "Start again", "Keep counting");
        if (!ok) return;
        try {
          await api("/spend", "DELETE");
          state.spend = null;
          renderSettings();
          announce("Spend counter reset.");
        } catch (err) { said.textContent = report(err, { quiet: true }); }
      } }),
      said,
    ));
  });
}

/**
 * A copy of everything, as a file.
 *
 * The route to do this has existed the whole time and nothing ever linked to
 * it, so the only way to get your own ten itineraries out of the app was to
 * know the URL. Everything here is one JSON file and one machine; a backup
 * should not need curl.
 */
function backupBox() {
  const counts = [
    plural(state.feed.cards.length, "recommendation", "recommendations"),
    plural(state.trips.length, "trip", "trips"),
    plural(state.cache.learnings.length, "learning", "learnings"),
  ].join(" · ");
  // Saving, restoring and erasing in one place. Erasing had a section of its
  // own called "Data", next to this one called "Your data".
  return foldedSection("Your data", counts, (body) => {
    body.append(el("p", { class: "lede", text:
      "Everything is a single file on this machine. Nothing is sent anywhere except what goes to the API when you ask it for something." }));

    if (state.storePath) {
      body.append(el("p", { class: "muted mono-path", text: state.storePath }));
    }
    // Which build this is: a build left behind main is noticed here.
    const b = state.build;
    if (b?.commit) {
      const when = b.builtAt ? new Date(b.builtAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
      body.append(el("p", { class: "muted build-line", text: b.from === "package"
        ? `This is the build of ${b.commit}${b.branch && b.branch !== "HEAD" ? ` on ${b.branch}` : ""}, made ${when}${b.dirty ? ", with changes not yet committed" : ""}.`
        : `Running from a checkout at ${b.commit}, last committed ${when}.` }));
    }

    const said = el("span", { class: "muted" });

    // One way out and one way back in. There used to be two of each, in two
    // sections, writing two formats that each restore half understood - and
    // the one called "Restore" could replace everything with nothing.
    const download = el("button", { class: "btn", text: "Save a copy" });
    download.addEventListener("click", async () => {
      said.textContent = "Packing it up…";
      try {
        const name = `path-finder-${localDay()}.json`;
        // In the Mac app this goes through a save panel; in a browser it is a
        // download like any other.
        if (IN_MAC_APP && window.pathFinder?.savePage) {
          const out = await window.pathFinder.savePage(`${location.origin}/api/archive`, name);
          said.textContent = out?.saved ? "Saved." : "Cancelled.";
        } else {
          const a = el("a", { href: "/api/archive", download: name });
          document.body.append(a);
          a.click();
          a.remove();
          said.textContent = "Downloaded.";
        }
        announce(said.textContent);
      } catch (err) {
        said.textContent = report(err, { quiet: true });
      }
    });

    // Every plan in one page, to read through or print at once.
    const everyPlan = el("button", { class: "btn ghost", text: "Every plan, one page" });
    everyPlan.addEventListener("click", async () => {
      try {
        if (IN_MAC_APP && window.pathFinder?.savePage) {
          const out = await window.pathFinder.savePage(`${location.origin}/api/trips/all.html`, "every-plan.html");
          said.textContent = out?.saved ? "Saved." : "Cancelled.";
        } else {
          const a = el("a", { href: "/api/trips/all.html", download: "every-plan.html" });
          document.body.append(a);
          a.click();
          a.remove();
          said.textContent = "Downloaded.";
        }
        announce(said.textContent);
      } catch (err) {
        said.textContent = report(err, { quiet: true });
      }
    });

    // Restoring overwrites everything, so it is deliberately a two-step.
    const file = el("input", { type: "file", accept: "application/json,.json", class: "visually-hidden", id: "restore-file" });
    const restore = el("button", { class: "btn ghost", text: "Restore from a copy" });
    restore.addEventListener("click", () => file.click());

    file.addEventListener("change", async () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (!chosen) return;

      let parsed;
      try {
        parsed = JSON.parse(await chosen.text());
      } catch {
        said.textContent = report("That file isn't a Path Finder backup.", { quiet: true });
        return;
      }
      // Either kind of copy: the older export wrapped the store, the archive is it.
      const store = parsed?.store && typeof parsed.store === "object" ? parsed.store : parsed;
      const counts = [
        plural((store.trips || []).length, "trip", "trips"),
        plural((store.pins || []).length, "place", "places"),
        plural((store.pastTrips || []).length, "past trip", "past trips"),
      ].join(", ");
      const ok = await askInline(
        body,
        `Restore ${chosen.name}? It has ${counts}. This replaces everything here; your key and calendar stay as they are.`,
        "Replace everything",
        "Cancel",
      );
      if (!ok) return;

      said.textContent = "Restoring…";
      try {
        const out = await api("/archive/restore", "POST", { store });
        await refresh();
        setTasteDraft(null); // answers half-typed against the old store don't belong to this one
        renderAll();
        if (mapData) renderMap(); // the old places would otherwise stay on the map
        announce(`Restored ${plural(out.trips, "trip", "trips")} from the file.`);
        notice(`Restored ${plural(out.trips, "trip", "trips")} and ${plural(out.pins, "place", "places")} from ${chosen.name}.`);
      } catch (err) {
        said.textContent = report(err, { quiet: true });
      }
    });

    const tidy = el("button", { class: "btn ghost small", text: "Reclaim unused pictures" });
    tidy.addEventListener("click", async () => {
      tidy.disabled = true;
      said.textContent = "Looking…";
      try {
        const out = await api("/photos/sweep", "POST");
        said.textContent = out.removed
          ? `Removed ${plural(out.removed, "picture", "pictures")}, ${(out.bytes / 1e6).toFixed(1)} MB.`
          : "Nothing to reclaim.";
        announce(said.textContent);
      } catch (err) {
        said.textContent = report(err, { quiet: true });
      }
      tidy.disabled = false;
    });

    // The copies kept each day: what there is, and one click to put a day back.
    const daily = el("div", { class: "daily-copies", style: "margin-top:16px" });
    const drawDaily = async () => {
      let copies = [], folder = "";
      try { ({ copies, folder } = await api("/store/daily")); } catch { return; }
      const readable = copies.filter((c) => c.readable);
      if (!readable.length) {
        daily.replaceChildren(el("p", { class: "muted", text: "A copy of everything is kept each day, for a week, from the first change of the day. None yet." }));
        return;
      }
      const pick = el("select", { "aria-label": "Copy to put back" },
        readable.map((c) => el("option", { value: c.day, text: `${new Date(`${c.day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })} · ${plural(c.trips, "trip", "trips")}, ${plural(c.pins, "place", "places")}` })));
      const back = el("button", { class: "btn ghost small", text: "Put this day back" });
      back.addEventListener("click", async () => {
        const c = readable.find((x) => x.day === pick.value);
        if (!c) return;
        const ok = await askInline(daily,
          `Put back the copy from the start of ${c.day}? It has ${plural(c.trips, "trip", "trips")} and ${plural(c.pins, "place", "places")}. What is here now is kept aside first, so this can be undone the same way.`,
          "Put it back", "Cancel");
        if (!ok) return;
        back.disabled = true;
        try {
          const out = await api("/store/daily/restore", "POST", { day: c.day });
          await refresh();
          setTasteDraft(null);
          renderAll();
          if (mapData) renderMap();
          notice(`Put back ${c.day}: ${plural(out.trips, "trip", "trips")} and ${plural(out.pins, "place", "places")}. What was here is kept in ${out.kept}.`);
        } catch (err) {
          back.disabled = false;
          report(err);
        }
      });
      daily.replaceChildren(
        el("p", { class: "muted", text: `A copy of everything is kept each day for a week, before the first change of the day, in ${folder}.` }),
        el("div", { class: "row", style: "margin-top:8px" }, pick, back));
    };
    drawDaily();

    body.append(
      daily,
      copyFolderRow(),
      el("p", { class: "muted", style: "margin-top:16px", text:
        "Pictures fetched for trips and places stay on disk after the thing they belonged to has gone." }),
      el("div", { class: "row", style: "margin-top:14px" }, download, everyPlan, restore, tidy, said), file,
      allTripsOut(),
      el("div", { class: "row", style: "margin-top:22px" }, eraseButton(download)),
    );
  });
}

/**
 * Erase everything, asked in place, with a copy offered first: there is no
 * undo, and the one thing worth doing before it was three buttons away.
 * @param {HTMLElement} [saveCopy] the Save a copy button, to press on their behalf
 */
function eraseButton(saveCopy) {
  const reset = el("button", { class: "btn danger", text: "Erase everything" });
  const ask = () => new Promise((resolve) => {
    const done = (v) => { box.remove(); reset.disabled = false; resolve(v); };
    const box = el("div", { class: "confirm" },
      el("span", { text: "Erase your taste, profile, feed, trips and what it remembers? This can't be undone; your API key stays. " }),
      saveCopy ? el("button", { class: "btn ghost small", text: "Save a copy first", onclick: () => saveCopy.click() }) : null,
      el("button", { class: "btn danger small", text: "Erase everything", onclick: () => done(true) }),
      el("button", { class: "btn ghost small", text: "Cancel", onclick: () => done(false) }),
    );
    reset.disabled = true;
    reset.after(box);
    announce("Erase everything? This can't be undone. Save a copy first, Erase everything, or Cancel.");
  });
  reset.addEventListener("click", async () => {
    if (!(await ask())) return;
    reset.disabled = true;
    try {
      await api("/reset", "POST");
    } catch (err) {
      reset.disabled = false;
      report(err);
      return;
    }
    await refresh();
    setFeedExhausted(false);
    // Nothing typed or opened before the erase survives it: a survey draft
    // would otherwise come back with every erased answer filled in.
    setTasteDraft(null);
    setOpenTrip(null);
    renderAll();
    show("taste");
  });
  return reset;
}

/**
 * Every dated trip into your calendar at once, with what is still to book on
 * the day it has to be booked by. It was one download per trip, and the
 * deadlines were in none of them. Downloading again after a change updates
 * the same events rather than adding copies. (From amal/next-fifteen.)
 */
function allTripsOut() {
  const dated = (state.trips || []).filter((t) => !t.archivedAt && t.departure).length;
  const box = el("div", { class: "cal-out", style: "margin-top:18px" });
  if (!dated) {
    box.append(el("p", { class: "muted", text: "Once a trip has a date, every dated trip and its booking deadlines can go into your calendar from here, as one file." }));
    return box;
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const href = `/api/calendar.ics${zone ? `?tz=${encodeURIComponent(zone)}` : ""}`;
  box.append(
    el("p", { class: "muted", text: `${plural(dated, "dated trip", "dated trips")}, every day of ${dated === 1 ? "it" : "them"} and every booking still to make, as one calendar file. Open it again after a change and the same events update rather than doubling.` }),
    el("a", { class: "btn ghost small", href, download: "path-finder-trips.ics", text: "Add every trip to my calendar" }),
  );
  return box;
}

/**
 * A limit on what a month may cost. Some calls go out without being asked -
 * facts checked again before a trip, learnings tidied, a brief on a kept
 * place - so there is a ceiling to set. Checked before each call; one already
 * running finishes. (From amal/next-fifteen, which was never merged.)
 */
function limitRow() {
  const limit = state.spendLimit;
  const used = state.spentThisMonth || 0;
  const field = el("input", { type: "number", min: "1", step: "1", class: "limit-field", value: limit ?? "", placeholder: "no limit", "aria-label": "Monthly limit in dollars" });
  const said = el("span", { class: "muted", text: limit
    ? `${money(used)} of ${money(limit)} this month${used >= limit ? ": reached, so nothing more is sent until next month." : "."}`
    : `${money(used)} this month, with no limit.` });
  const set = el("button", { class: "btn ghost small", text: "Set limit" });
  set.addEventListener("click", async () => {
    set.disabled = true;
    try {
      const out = await api("/spend/limit", "POST", { usd: field.value.trim() === "" ? null : Number(field.value) });
      state.spendLimit = out.spendLimit;
      state.spentThisMonth = out.spentThisMonth;
      renderSettings();
      announce(out.spendLimit ? `Monthly limit set to ${money(out.spendLimit)}.` : "No monthly limit.");
    } catch (err) {
      set.disabled = false;
      said.textContent = report(err, { quiet: true });
    }
  });
  return el("div", { class: "row limit-row", style: "margin-top:14px;gap:8px;align-items:center" },
    el("label", { class: "muted", text: "A month may cost up to $" }), field, set, said);
}

/**
 * A folder the daily copy also goes to - iCloud Drive, say - so a lost disk
 * does not take every copy with it. Chosen with the Mac's own panel in the
 * app, typed as a path in a browser. The copy there has no key, calendar
 * address or live links in it.
 */
function copyFolderRow() {
  const wrap = el("div", { class: "copy-folder" });
  const draw = () => {
    const said = el("span", { class: "muted" });
    const set = async (folder) => {
      said.textContent = folder ? "Writing today's copy there…" : "";
      try {
        const res = await api("/store/copy-folder", "POST", { folder });
        state.copyFolder = res.copyFolder;
        draw();
        announce(res.copyFolder ? `Today's copy is in ${res.copyFolder}, and one goes there each day.` : "Copies stay in the app's own folder only.");
      } catch (err) {
        said.textContent = report(err, { quiet: true });
      }
    };
    const choose = el("button", { class: "btn ghost small", text: state.copyFolder ? "Change folder" : "Also keep a copy in a folder…" });
    choose.addEventListener("click", async () => {
      if (window.pathFinder?.chooseFolder) {
        const folder = await window.pathFinder.chooseFolder();
        if (folder) set(folder);
        return;
      }
      const input = el("input", { type: "text", class: "survey-own", placeholder: "/Users/you/Library/Mobile Documents/com~apple~CloudDocs/Path Finder", "aria-label": "Folder for the daily copy" });
      const keep = el("button", { class: "btn ghost small", text: "Keep copies there" });
      keep.addEventListener("click", () => set(input.value.trim()));
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") set(input.value.trim()); });
      choose.replaceWith(input, keep);
      input.focus();
    });
    const stop = state.copyFolder ? el("button", { class: "linklike", text: "Stop", onclick: () => set("") }) : null;
    wrap.replaceChildren(
      el("p", { class: "muted", text: state.copyFolder
        ? `Each day's copy also goes to ${state.copyFolder}, without your key, calendar address or live links. A week is kept there.`
        : "The copies are on this Mac only. A folder that syncs, like iCloud Drive, keeps one somewhere a lost disk doesn't reach." }),
      el("div", { class: "row", style: "gap:10px;align-items:center;margin-top:6px" }, choose, stop, said));
  };
  draw();
  return wrap;
}

let keyOffered = false;

// What trying the key found, said where the key is. It is tried when saved
// and when the app starts, by looking up the model, which costs nothing.
const KEY_WORDS = {
  ok: { head: "Key works", said: "Key saved, and it works." },
  bad: { head: "Key rejected", warn: true, say: (st) => `Anthropic has turned it away${st.keySince ? ` since ${new Date(st.keySince).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}` : ""}, so nothing is sent until a new one is saved. Paused meanwhile: plans written and rebuilt, facts checked again before a trip, learnings tidied (only exact repeats are merged), briefs on kept places, and questions asked of a plan. `, said: "Saved, but Anthropic rejected that key." },
  "no-model": { head: "Key can't use the model", warn: true, say: (st) => `it was taken, but ${st.model} isn't available to it. `, said: "Saved, but that key can't use the model." },
  unreached: { head: "Key not tried", say: () => "Anthropic couldn't be reached to try it; it will be tried again. ", said: "Key saved. Anthropic couldn't be reached to try it." },
  unchecked: { head: "Key found" },
};

function keySection() {
  return foldedSection(
    state.hasKey ? (KEY_WORDS[state.keyState]?.warn ? "API key — rejected" : "API key") : "API key — none saved",
    state.hasKey ? (KEY_WORDS[state.keyState]?.warn ? "replace it to plan again" : `saved in app · ${state.model}`) : "the app runs offline without one",
    (body) => {
      body.append(el("p", { class: "lede", text: `Recommendations, interviews and itineraries are written by ${state.model}. Without a key the app still runs, but in offline mode.` }));
      // A key turned away, or not reached, can be tried again as it is: the
      // fix may have been made on the console, not by pasting a new one.
      const tryAgain = state.hasKey && ["bad", "no-model", "unreached"].includes(state.keyState)
        ? el("button", { class: "linklike", text: "Try it again" })
        : null;
      tryAgain?.addEventListener("click", async () => {
        tryAgain.disabled = true;
        tryAgain.textContent = "Trying…";
        try {
          state.keyState = (await api("/settings/key/check", "POST", { again: true })).keyState;
          syncNav();
          announce(KEY_WORDS[state.keyState]?.head || "Tried.");
          renderSettings();
        } catch (err) {
          tryAgain.disabled = false;
          tryAgain.textContent = "Try it again";
          report(err);
        }
      });
      body.append(el("div", { class: `banner${KEY_WORDS[state.keyState]?.warn ? " warn" : ""}` },
        el("b", { text: state.hasKey ? KEY_WORDS[state.keyState]?.head || "Key found" : "No key" }),
        ` — ${state.hasKey ? `${KEY_WORDS[state.keyState]?.say?.(state) || ""}kept in: ${state.keySource}` : IN_MAC_APP ? "add one below" : "add one below, export ANTHROPIC_API_KEY, or drop it in a .env file"}`,
        tryAgain ? " " : null, tryAgain
      ));

      // A key an older build left in the file, with somewhere better for it.
      // Offered rather than done quietly: it is their key and moving it is a
      // thing they should be told about, not something that happens to them.
      if (state.keyCouldMove) {
        const said = el("span", { class: "muted" });
        const move = el("button", { class: "btn ghost small", text: "Move it to the Keychain" });
        move.addEventListener("click", async () => {
          move.disabled = true;
          said.textContent = "Moving…";
          try {
            Object.assign(state, await api("/settings/key/secure", "POST"));
            announce("Key moved to the Keychain.");
            renderSettings();
          } catch (err) {
            said.textContent = report(err, { quiet: true });
            move.disabled = false;
          }
        });
        body.append(el("div", { class: "banner warn" },
          el("b", { text: "This key is in a file. " }),
          "store.json is readable by anything running as you, and it travels into backups and copies. The Keychain is a better place for it. ",
          el("div", { class: "row", style: "margin-top:10px" }, move, said),
        ));
      }

      const input = el("input", { type: "password", placeholder: state.hasKey ? "•••••••• (saved)" : "sk-ant-…" });
      const status = el("span", { class: "muted" });
      const save = el("button", { class: "btn", text: "Save key" });
      save.addEventListener("click", async () => {
        const key = input.value.trim();
        // An empty box saved nothing - and said "Saving…" until reloaded.
        if (!key) { status.textContent = "Paste a key first."; input.focus(); return; }
        if (!key.startsWith("sk-ant-")) { status.textContent = "That doesn't look like an Anthropic key - they start sk-ant-."; return; }
        save.disabled = true;
        status.textContent = "Saving…";
        try {
          status.textContent = "Saving and trying it…";
          const res = await api("/settings/key", "POST", { apiKey: key });
          Object.assign(state, res);
          input.value = "";
          syncNav();
          renderSettings();
          announce(KEY_WORDS[res.keyState]?.said || "Key saved.");
        } catch (err) {
          save.disabled = false;
          status.textContent = report(err, { quiet: true });
        }
      });
      const clearKey = el("button", { class: "btn ghost", text: "Clear saved key" });
      clearKey.addEventListener("click", async () => {
        const ok = await askInline(body, "Clear the key? The app runs offline until one is saved again.", "Clear it", "Keep it");
        if (!ok) return;
        try {
          await api("/settings/key", "POST", { apiKey: "" });
          await refresh();
          renderSettings();
        } catch (err) { status.textContent = report(err, { quiet: true }); }
      });

      body.append(
        el("label", { class: "field" },
          el("span", { text: "Anthropic API key" }),
          el("small", { text: `Stored in ${state.storePath} on this machine only. Never sent anywhere but the Anthropic API.` }),
          input
        ),
        el("div", { class: "row" }, save, clearKey, status)
      );
    }
  );
}

export function renderSettings() {
  const host = clear($("#settings-body"));

  // A store that could not be read used to start the app empty with the
  // explanation in a console nobody has open: every trip gone, no reason.
  if (state.storeTrouble) {
    const t = state.storeTrouble;
    host.append(el("div", { class: "banner error" },
      el("b", { text: "Your data could not be read, so the app started empty. " }),
      t.kept === "server"
        ? `Nothing was thrown away — a copy is kept on the server (backup ${t.backup}). `
        : `Nothing was thrown away — the old file is saved at ${t.backup}. `,
      `(${t.why})`,
      el("div", { class: "row", style: "margin-top:10px" },
        el("button", { class: "btn ghost small", text: "Understood", onclick: async () => {
          await api("/store/trouble/seen", "POST");
          state.storeTrouble = null;
          renderSettings();
        } }),
      ),
    ));
  }

  // Without a key the app is in offline mode, and the header's one mention of
  // that sends you here, so the key leads - open the first time it's seen.
  if (!state.hasKey) {
    if (!keyOffered) { openFolds.add("API key"); keyOffered = true; }
    host.append(keySection());
  }
  host.append(calendarBox());
  host.append(foldedSection("You and your time", state.life ? "answered" : "where you live, time off, who you go with",
    (body) => body.append(lifeBox())));
  host.append(spendBox(), backupBox(), sharesBox());
  if (state.hasKey) host.append(keySection());


  const units = unitChoice();
  host.append(foldedSection(
    "Distances",
    units === "mi" ? "in miles" : "in kilometres",
    (body) => {
      body.append(el("p", { class: "muted", text:
        "Everything is measured in kilometres underneath; this is only how it is written down. Taken from your Mac's region to begin with." }));
      const pick = el("div", { class: "choices" });
      for (const [key, label] of [["km", "Kilometres"], ["mi", "Miles"]]) {
        pick.append(el("button", {
          class: key === units ? "on" : "",
          text: label,
          onclick: () => { setUnits(key); show("settings"); },
        }));
      }
      body.append(pick);
    }
  ));

  const chosen = themeChoice();
  // Only the Mac app knows it's on a Mac; in a browser or on a phone the
  // theme follows whatever the device is set to.
  const device = window.pathFinder ? "Mac" : "system";
  const THEME_LABELS = { auto: `follows your ${device}`, light: "light", dark: "dark" };
  host.append(foldedSection("Appearance", THEME_LABELS[chosen], (body) => {
    const themes = el("div", { class: "choices" });
    for (const [key, label] of [["auto", `Follow my ${device}`], ["light", "Light"], ["dark", "Dark"]]) {
      themes.append(el("button", {
        class: key === chosen ? "on" : "",
        text: label,
        onclick: () => { applyTheme(key); renderSettings(); },
      }));
    }
    body.append(themes);
  }));

}


