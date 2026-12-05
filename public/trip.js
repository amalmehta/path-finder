// trip: moved out of app.js, which it still shares state and helpers with.
import { $, clear, el } from "./dom.js";
import { convertCost, costText, dayNotes, factsRecheck, leaveDays, packingFor, parseCost, plural, offerWhy, stillOpen, weatherKit } from "./lib.js";
import { renderMap, setFocusTrip, unitChoice } from "./map.js";
import { foldedSection, renderSettings } from "./settings.js";
import { announce, lookingAt, readyElsewhere, report } from "./notices.js";
import { photoEl, photoSrc } from "./feed.js";
import { renderInterview, renderReady, titleRow } from "./describe.js";
import { briefReading, scheduleBox } from "./schedule.js";
import { askInline } from "./pins.js";
import { compareCurrency, openTripById, pastLogButton, ratesNow, renderTrips, setTripsTab } from "./trips.js";
import { TIME_ZONE, api, apiJob, waitForJob, banner, icon, localDay, longSpinner, openTrip, refresh, setOpenTrip, show, spinner, state, tripName, wasCancelled } from "./app.js";

// Nights as a row of dots: three nights and six nights look different at a
// glance, which the numeral alone doesn't manage. Long stays fall back to text.
function nightDots(nights) {
  const n = Number(nights) || 0;
  const wrap = el("span", { class: "nights", title: `${n} night${n === 1 ? "" : "s"}` });
  if (n > 10) { wrap.append(el("i", { text: `${n} nights` })); return wrap; }
  for (let i = 0; i < n; i++) wrap.append(el("span", { class: "dot" }));
  wrap.append(el("i", { text: `${n} night${n === 1 ? "" : "s"}` }));
  return wrap;
}

const DAY_MS = 86400000;
// The day where they are. This was the UTC date, so from five in the evening
// in California a deadline due today read "was" and counted as overdue.
const today = () => localDay();

export const niceDate = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

// How a deadline reads once you know today's date.
export function deadlineState(deadline) {
  if (!deadline) return null;
  const days = Math.round((Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / DAY_MS);
  if (days < 0) return { tone: "late", text: `was ${niceDate(deadline)}` };
  if (days === 0) return { tone: "soon", text: "today" };
  if (days <= 30) return { tone: "soon", text: `by ${niceDate(deadline)} — ${days} day${days === 1 ? "" : "s"}` };
  return { tone: "", text: `by ${niceDate(deadline)}` };
}

// The booking list, which is the only part of a plan that has to happen before
// the trip does. Ticking something off is saved, so this survives reloads and
// tells you next time what you already did.
/**
 * When you are going: the question every undated trip was stuck on.
 *
 * It lived inside "Book ahead", at the end of the days, under a heading about
 * bookings - and a trip with nothing to book had no way to set one at all, so
 * it could never be scheduled. Eleven of twelve trips had no date. It sits
 * with what the trip is now, and says what a date unlocks.
 */
function departureOfferNote(offer) {
  const { date, bookBy, missedThisYear } = offer;
  const month = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  return [
    offer.movedFrom ? "The earliest this season that fits." : "The earliest this season that can still be booked.",
    offerWhy(offer),
    missedThisYear ? `${month} ${Number(date.slice(0, 4)) - 1} is too late to book.` : "",
    bookBy ? `First booking by ${niceDate(bookBy)}.` : "",
  ].filter(Boolean).join(" ");
}

function departureControl(t) {
  const box = el("div", { class: "depart" });
  const when = el("input", { type: "date", class: "book-date", value: t.departure || "", min: localDay(), "aria-label": "Leaving on" });
  const leaveOn = async (date) => {
    when.disabled = true;
    try {
      const res = await api(`/trips/${t.id}/departure`, "POST", { date });
      // The whole trip, not two fields of it: a date that clashes, has gone
      // by, or no longer does is in departureTrouble.
      setOpenTrip({ ...openTrip, ...res.trip });
      await refresh();
      if (lookingAt(t.id)) renderTrip();
    } catch (err) {
      box.append(banner(err.message, "error"));
      when.disabled = false;
    }
  };
  when.addEventListener("change", () => leaveOn(when.value));
  box.append(el("label", { class: "depart-row" },
    el("span", { class: "depart-label", text: t.departure ? "Leaving" : "When are you going?" }),
    when,
    t.departure ? null : el("span", { class: "muted", text: "A date puts real deadlines on the bookings and lays the days against the weather." })));
  const earliest = t.suggestedDeparture;
  if (earliest) {
    box.append(el("p", { class: "depart-offer" },
      el("button", { class: "btn ghost", text: `Leave on ${niceDate(earliest.date)}`, onclick: (e) => { e.currentTarget.disabled = true; leaveOn(earliest.date); } }),
      el("span", { class: "muted", text: departureOfferNote(earliest) })));
    // One week offered, and nothing dated when it didn't suit: the other
    // times the season allows, clear of the calendar, one click each.
    const others = earliest.choices || [];
    if (others.length) {
      box.append(el("p", { class: "depart-choices" },
        el("span", { class: "muted", text: "Or: " }),
        ...others.map((c) => el("button", { class: "btn ghost small", title: c.bookBy ? `${c.why}. First booking by ${niceDate(c.bookBy)}.` : `${c.why}.`,
          text: niceDate(c.date), onclick: (e) => { e.currentTarget.disabled = true; leaveOn(c.date); } })),
        el("span", { class: "muted", text: ` ${others.map((c) => c.why).join("; ")}.` })));
    }
  }

  // Everything wrong with the date, said rather than left to be noticed: set
  // against an older plan, already gone by, or running over something the
  // calendar already has.
  for (const trouble of t.departureTrouble || []) {
    box.append(el("p", { class: `book-trouble is-${trouble.kind}` }, trouble.says,
      // A shut permit window: the next date that works, one click away.
      trouble.moveTo ? el("button", { class: "btn ghost small", style: "margin-left:8px", text: `Move to ${niceDate(trouble.moveTo)}`,
        onclick: (e) => { e.currentTarget.disabled = true; leaveOn(trouble.moveTo); } }) : null));
  }
  return box;
}

function bookingBox(t) {
  const box = el("div", { class: "box booking" });
  const list = el("div", { class: "book-list" });

  const draw = () => {
    clear(list);
    const rows = t.bookings || [];
    const done = rows.filter((b) => b.bookedAt).length;
    const overdue = rows.filter((b) => !b.bookedAt && b.deadline && b.deadline < today()).length;

    clear(head).append(
      el("h3", { text: "Book ahead" }),
      el("span", { class: "book-count", text: `${done} of ${rows.length}` })
    );
    if (overdue) head.append(el("span", { class: "book-flag", text: `${overdue} overdue` }));

    const permits = rows.filter((b) => !b.bookedAt && b.kind === "permit").length;
    if (permits) head.append(el("span", { class: "book-permits", text: `${permits} permit${permits === 1 ? "" : "s"}` }));

    // What to do first, then the next two, then the rest folded. Six or seven
    // equal rows in vague wording ("a few months ahead") gave no first step,
    // and none of seventy across twelve trips had been ticked. The server has
    // already put them in the order to do them: permits, then longest lead.
    const open = rows.filter((b) => !b.bookedAt);
    const booked = rows.filter((b) => b.bookedAt);
    const SHORT = 3;
    const shown = showAll ? [...open, ...booked] : open.slice(0, SHORT);

    for (const b of shown) {
      const state = deadlineState(b.deadline);
      const first = b === open[0];
      const row = el("label", { class: `book-row${b.bookedAt ? " done" : ""}${first ? " first" : ""}` });
      const tick = el("input", { type: "checkbox", "data-key": b.key });
      tick.checked = Boolean(b.bookedAt);
      tick.addEventListener("change", async () => {
        tick.disabled = true;
        try {
          const res = await api(`/trips/${t.id}/booked`, "POST", { item: b.item, done: tick.checked });
          Object.assign(t, { bookings: res.trip.bookings });
          setOpenTrip({ ...openTrip, bookings: res.trip.bookings });
          draw();
          // The list is drawn again; the box just ticked keeps the keyboard.
          const again = list.querySelector(`input[data-key="${CSS.escape(b.key)}"]`);
          // Ticked off, it folds away with the done ones: the next one to do then.
          const next = again || list.querySelector("input[type=checkbox]:not(:checked)") || list.querySelector("button");
          if (next instanceof HTMLElement) next.focus();
          // The list of trips and what is due across them are worked out from this,
          // and so is the count on the Mac app's Dock icon.
          refresh().catch(() => {});
          window.pathFinder?.dockChanged?.();
        } catch (err) {
          tick.checked = !tick.checked;
          tick.disabled = false;
          box.append(banner(err.message, "error"));
        }
      });

      row.append(tick,
        el("div", { class: "book-text" },
          el("div", { class: "book-item" },
            // A permit is the one kind with no substitute, so it says so.
            first ? el("span", { class: "book-start", text: "Start here" }) : null,
            b.kind === "permit" ? el("span", { class: "tag-permit", text: "permit" }) : null,
            el("span", { text: b.item })
          ),
          el("div", { class: "book-when" },
            // Without a departure date there is nothing to count back from, so
            // the planner's own wording stands in for the deadline.
            state && !b.bookedAt
              ? el("b", { class: `book-by ${state.tone}`.trim(), text: state.text })
              : el("span", { class: "book-lead", text: b.whenToBook }),
            b.note ? el("span", { class: "book-note", text: b.note }) : null
          ),
          // Read from a pasted confirmation: the reference, when, what to have to hand.
          b.confirmation ? el("div", { class: "book-conf" }, [
            b.confirmation.reference ? `Ref ${b.confirmation.reference}` : "",
            b.confirmation.when,
            b.confirmation.note,
          ].filter(Boolean).join(" · ")) : null
        )
      );
      list.append(row);
    }

    const hidden = rows.length - shown.length;
    if (hidden > 0 || showAll) {
      const more = el("button", { class: "linklike book-more", text: showAll
        ? "Show fewer"
        : `Show all ${rows.length}${booked.length ? ` · ${booked.length} booked` : ""}` });
      more.addEventListener("click", (e) => { e.preventDefault(); showAll = !showAll; draw(); });
      list.append(more);
    }
    if (!open.length && rows.length) list.prepend(el("p", { class: "muted", text: "Everything here is booked." }));
  };
  let showAll = false;

  const head = el("div", { class: "book-head" });
  box.append(head);

  // Counted back from the date at the top of the trip, said so here.
  box.append(el("p", { class: "book-depart muted", text: t.departure
    ? `Counted back from leaving on ${niceDate(t.departure)}.`
    : "Set when you're going, at the top of the trip, and each of these gets a real date to book by." }));

  box.append(list);
  if (state.hasKey) box.append(confirmationPaste(t, (res) => {
    Object.assign(t, { bookings: res.trip.bookings });
    setOpenTrip({ ...openTrip, bookings: res.trip.bookings });
    draw();
    refresh().catch(() => {});
    window.pathFinder?.dockChanged?.();
  }));
  draw();
  return box;
}

/**
 * Paste a confirmation - the email, the receipt - and the lines it covers
 * are ticked, with the reference and time kept beside them.
 */
function confirmationPaste(t, landed) {
  const wrap = el("div", { class: "book-paste" });
  const open = el("button", { class: "linklike", text: "Paste a confirmation" });
  open.addEventListener("click", () => {
    const area = el("textarea", { class: "life-input", rows: 5, placeholder: "The confirmation email or receipt, as it is. Only what it covers is ticked.", "aria-label": "A booking confirmation" });
    const go = el("button", { class: "btn ghost small", text: "Read it" });
    const said = el("span", { class: "muted" });
    go.addEventListener("click", async () => {
      go.disabled = true;
      said.textContent = "Reading — a few seconds.";
      try {
        const res = await api(`/trips/${t.id}/confirmation`, "POST", { text: area.value });
        landed(res);
        const what = res.matched.length ? `Booked: ${res.matched.join("; ")}.` : "It didn't match anything on this list.";
        announce(`${what}${res.unmatched ? ` Also in it: ${res.unmatched}.` : ""}`);
      } catch (err) {
        go.disabled = false;
        said.textContent = report(err, { quiet: true });
      }
    });
    open.replaceWith(el("div", {}, area, el("div", { class: "row", style: "gap:10px;align-items:center;margin-top:6px" }, go, said)));
    area.focus();
  });
  wrap.append(open);
  return wrap;
}

// A labelled line of trip metadata. Absent values drop out rather than printing
// an em dash, which is one more thing to read for no information.
/**
 * The plan's all-in estimate in the currency Side by side uses, when the plan
 * wrote it in another: 12,000–15,000 DKK means little at a glance from San
 * Jose. Filled in when the day's rates arrive; nothing shown without them.
 */
function inYourMoney(it) {
  const cost = parseCost(it.budget?.total);
  const to = compareCurrency();
  if (!cost || cost.cur === to) return null;
  const row = el("div", { class: "meta-row", hidden: true });
  ratesNow().then((fx) => {
    const c = convertCost(cost, fx, to);
    if (!c || !row.isConnected) return;
    row.append(el("b", { text: "All in" }), el("span", { title: `${it.budget.total} — at the ECB rate of ${fx.date}`, text: `${costText(c)} at the day's rate, from the plan's ${cost.cur}` }));
    row.hidden = false;
  });
  return row;
}

/**
 * "6 hours ahead of you", or "the same time as you": against this machine's
 * own clock, which is where they are now; "about" when the place's zone was
 * worked out from its longitude.
 */
function clocksLine(d) {
  if (!d || !Number.isFinite(d.hours)) return "";
  const n = Math.abs(d.hours);
  const h = `${Number.isInteger(n) ? n : n.toFixed(1)} hour${n === 1 ? "" : "s"}`;
  const said = d.hours === 0 ? "the same time as you" : `${d.about ? "about " : ""}${h} ${d.hours > 0 ? "ahead of" : "behind"} you`;
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/**
 * "12 days: longer than the 10 days off you said you have", when it is; the
 * answer under Time off in Settings had only ever gone into prompts.
 */
function leaveLine(length) {
  const have = leaveDays(state.life?.leave);
  const n = Number(length) || 0;
  if (!have || n <= have) return "";
  return `${n} days: longer than the ${have} days off you said you have`;
}

/**
 * A day's light where it is spent: sunrise to sunset, and the golden hours
 * either end, on the date or the offered one.
 */
function lightLine(t, day) {
  const l = t.light?.days?.[day];
  if (!l) return null;
  const said = l.allDay
    ? `Light ${l.sunrise}–${l.sunset}, low and golden all day`
    : `Light ${l.sunrise}–${l.sunset} · golden until ${l.morningEnds} and from ${l.eveningStarts}`;
  return el("p", { class: "day-light", title: `${shortDay(l.date)}${t.light.from === "offered" ? ", the offered date" : ""}${l.about ? "; times worked out from the longitude, so may be an hour out" : ""}` },
    el("span", { "aria-hidden": "true", text: "☀ " }), said);
}

/** "20 Sep" from "2027-09-20". */
const shortDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function metaRow(label, value) {
  if (!value) return null;
  return el("div", { class: "meta-row" }, el("b", { text: label }), el("span", { text: value }));
}

export function slot(label, block, which) {
  if (!block) return null;
  // The title is the plan; the detail is the reasoning behind it. Showing both
  // in full, four times a day for ten days, is the thing that made this
  // unreadable - so the reasoning starts folded and opens on a click.
  const [detail, more] = foldable(el("div", { class: "slot-detail", text: block.detail }));
  return el("div", { class: "slot" },
    el("span", { class: "slot-icon" }, icon(which), el("i", { text: label })),
    el("div", { class: "slot-text" },
      el("div", { class: "slot-title", text: block.title }),
      detail,
      more
    )
  );
}

// Prose that starts folded, with a control to open it. How many lines show is
// the caller's business (a --lines custom property); this only wires the toggle.
function foldable(node) {
  node.classList.add("clip");
  const more = el("button", { class: "more-toggle", type: "button", text: "more" });
  more.addEventListener("click", () => {
    more.textContent = node.classList.toggle("clip") ? "more" : "less";
  });
  return [node, more];
}

// A clamp only earns its button when there is something hidden behind it, and
// that depends on the rendered width, so it can only be known once it is drawn.
// Each is measured as it comes near the screen, not all at once: measuring one
// inside a day the browser has not laid out yet (content-visibility) forces
// that whole day to lay out, which is the cost skipping it was meant to save.
const clampWatch = typeof IntersectionObserver === "function"
  ? new IntersectionObserver((seen) => {
    for (const e of seen) {
      if (!e.isIntersecting) continue;
      clampWatch?.unobserve(e.target);
      settleClamp(/** @type {HTMLElement} */ (e.target));
    }
  }, { rootMargin: "600px 0px" })
  : null;
function settleClamp(d) {
  if (d.scrollHeight <= d.clientHeight + 2) {
    d.classList.remove("clip");
    d.nextElementSibling?.remove();
  }
}
export function settleClamps(host) {
  const all = /** @type {NodeListOf<HTMLElement>} */ (host.querySelectorAll(".clip"));
  if (clampWatch) for (const d of all) clampWatch.observe(d);
  else requestAnimationFrame(() => all.forEach(settleClamp));
}

// A note in a day that isn't a scheduled block - the fallback, the spend.
function aside(label, text, which) {
  if (!text) return null;
  return el("div", { class: "slot slot-aside" },
    el("span", { class: "slot-icon" }, icon(which), el("i", { text: label })),
    el("div", { class: "slot-text" }, el("div", { class: "slot-detail", text }))
  );
}

const SLOTS = [
  ["morning", "Morning", "morning"],
  ["afternoon", "Afternoon", "afternoon"],
  ["evening", "Evening", "evening"],
  ["meal", "Eat", "meal"],
];

export const slugify = (text) =>
  String(text || "itinerary").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "itinerary";

// Which base you sleep at on each night, by running the basecamps in order and
// counting nights off. Days past the last night are the journey home, which has
// no base - returning null for those is the honest answer, not day one again.
function bedByDay(it) {
  const beds = [];
  for (const b of it.basecamps || []) {
    const n = Math.max(0, Math.round(Number(b.nights) || 0));
    for (let i = 0; i < n; i++) beds.push(b.name);
  }
  return beds;
}

// The shape of the trip before any of the words: one row per day, the theme,
// and a rail down the side that changes colour when you change beds. The detail
// is below, once - this is for finding your way to it, not reading it twice.
function dayGlance(it) {
  const beds = bedByDay(it);
  const names = [...new Set(beds)];
  const strip = el("div", { class: "glance" });

  for (const d of it.days || []) {
    const bed = beds[d.day - 1] || null;
    const prev = d.day > 1 ? beds[d.day - 2] || null : null;
    const tone = bed ? names.indexOf(bed) % 4 : null;

    const rail = el("span", { class: bed ? `glance-rail t${tone}` : "glance-rail none" });
    const row = el("a", {
      class: "glance-row",
      href: `#day-${d.day}`,
      title: bed ? `Night ${d.day}: ${bed}` : "Travelling — no bed here",
    },
      rail,
      el("span", { class: "glance-n", text: String(d.day) }),
      el("span", { class: "glance-theme", text: d.theme }),
      // Only where it changes: repeating one village down ten rows says nothing,
      // and an empty placeholder costs a whole line on a narrow screen.
      bed !== prev
        ? el("span", { class: "glance-bed" }, icon("bed", 13), el("span", { text: bed || "On the move" }))
        : null
    );
    strip.append(row);
  }
  return strip;
}

function photoFigure(p) {
  return el("figure", { class: "photo" },
    photoEl({ src: photoSrc(p.id, 1600), alt: p.subject }),
    el("figcaption", {},
      el("span", { text: p.subject }),
      el("span", { class: "spacer" }),
      el("span", { text: [p.credit, p.license].filter(Boolean).join(" · ") || "Wikimedia Commons" }),
      p.sourceUrl && el("a", { href: p.sourceUrl, target: "_blank", rel: "noopener", text: "source" })
    )
  );
}

// Whether the app is currently dark, however that was decided.
const isDark = () => {
  const choice = document.documentElement.getAttribute("data-theme");
  return choice ? choice === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
};

// Where the trip actually goes, drawn in order. It costs nothing to produce -
// the coordinates are already in the plan - and it is the one picture of a trip
// that is true rather than evocative.
function routeMap(t) {
  const placed = (t.itinerary?.basecamps || []).filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng));
  if (!placed.length) return null;

  // Keyed on when the plan was built, so a rebuilt route isn't served from cache.
  const stamp = encodeURIComponent(t.itineraryBuiltAt || t.createdAt || placed.length);
  const src = () => `/api/trips/${t.id}/route.svg?theme=${isDark() ? "dark" : "light"}&v=${stamp}`;
  // Sized up front (the server always draws 1100x640), so the page below
  // doesn't jump when the picture arrives.
  const img = el("img", { class: "route-map", src: src(), width: 1100, height: 640, alt: `Route map: ${placed.map((b) => b.name).join(" to ")}`, loading: "lazy" });
  // The picture has its colours baked in, so it has to be refetched on a theme
  // change the way the canvas map has to be redrawn. Once the trip page is
  // gone, the listener removes itself rather than piling up one per trip.
  const onTheme = () => {
    if (!img.isConnected) return window.removeEventListener("pathfinder:theme", onTheme);
    img.src = src();
  };
  window.addEventListener("pathfinder:theme", onTheme);
  // The names live beside the picture, numbered to match the dots, where they
  // have room to be read.
  const legend = el("ol", { class: "route-legend" });
  for (const b of placed) {
    legend.append(el("li", {},
      el("b", { text: b.name }),
      b.nights ? el("span", { text: `${b.nights} night${b.nights === 1 ? "" : "s"}` }) : null
    ));
  }

  // Taller than wide-screen: these routes run north-south as often as not.
  // Under it, the same route for a maps app: directions that open in Google
  // Maps (the Maps app on a phone), and a file My Maps or Google Earth opens.
  const out = el("div", { class: "route-out" },
    t.searches?.flights ? el("a", { href: t.searches.flights, target: "_blank", rel: "noopener",
      text: t.searches.from === "date" ? "Flights for your dates" : t.searches.from === "offered" ? "Flights for the offered dates" : "Flights" }) : null,
    t.mapsUrl ? el("a", { href: t.mapsUrl, target: "_blank", rel: "noopener", text: "Open the route in Google Maps" }) : null,
    el("a", { href: `/api/trips/${t.id}/plan.kml`, download: "", text: "Save for My Maps or Google Earth (.kml)" }));
  return el("figure", { class: "route-wrap" }, img, placed.length > 1 ? legend : el("figcaption", { text: placed[0].name }), out);
}

/**
 * A week or so out, what is still open, in one place at the top: the
 * bookings not marked booked, what to bring not ticked, what is new in the
 * facts. Each was in its own part of the plan, further down.
 */
function stillOpenBox(open) {
  const when = open.days === 0 ? "You leave today" : open.days === 1 ? "You leave tomorrow" : `You leave in ${open.days} days`;
  const jump = (sel, text) => el("button", { class: "linklike", text, onclick: () => {
    const target = $(`#trip-body ${sel}`);
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.closest("details")?.setAttribute("open", "");
    target?.scrollIntoView({ block: "center" });
  } });
  const items = [];
  if (open.bookings.length) items.push(el("li", {}, `${plural(open.bookings.length, "booking", "bookings")} not marked booked: ${open.bookings.slice(0, 3).join("; ")}${open.bookings.length > 3 ? "…" : ""} `, jump(".booking", "Go to them")));
  if (open.packing) items.push(el("li", {}, `${plural(open.packing, "thing", "things")} to bring not ticked off `, jump(".packing", "Go to the list")));
  if (open.news) items.push(el("li", {}, `${plural(open.news, "fact", "facts")} new since the plan was checked `, jump(".facts", "Read them")));
  return el("div", { class: "still-open" }, el("b", { text: `${when}. Still open:` }), el("ul", { class: "plain" }, items));
}

/**
 * Both plans made into one new plan, ready to build: both interviews, and a
 * line saying to make one trip of them. The two stay as they are.
 */
function combineButton(t, o) {
  const b = el("button", { class: "linklike", text: "Combine them into one plan" });
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      const { trip } = await api("/trips/combine", "POST", { ids: [t.id, o.id] });
      await refresh();
      await openTripById(trip.id);
      announce(`A new plan from both, ready to build. ${tripName(t)} and ${o.title} are as they were.`);
    } catch (err) {
      b.disabled = false;
      report(err);
    }
  });
  return b;
}

/**
 * With no passport named, entry rules are checked for one guessed from where
 * they live. Asked here, under the rules it changes, rather than only in
 * Settings; once named, the facts say they want checking again for it.
 */
function passportAsk(t) {
  const input = el("input", { type: "text", class: "survey-own", placeholder: "e.g. US, or UK and Irish", "aria-label": "Which passport do you travel on?" });
  const keep = el("button", { class: "btn ghost small", text: "Keep" });
  const said = el("span", { class: "muted" });
  const save = async () => {
    const passport = input.value.trim();
    if (!passport) { input.focus(); return; }
    keep.disabled = true;
    try {
      const res = await api("/life", "POST", { ...(state.life || {}), passport });
      state.life = res.life;
      announce(`Entry rules will be checked for ${passport} from now on.`);
      renderTrip();
    } catch (err) {
      keep.disabled = false;
      said.textContent = report(err, { quiet: true });
    }
  };
  keep.addEventListener("click", save);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  return el("div", { class: "passport-ask" },
    el("p", { class: "muted", text: `These entry rules were checked for a passport guessed from ${state.life?.livesIn || "where you live"}. Which do you travel on?` }),
    el("div", { class: "row", style: "gap:10px;align-items:center" }, input, keep, said));
}

/**
 * What the plan sits near: pins of theirs within reach of a base, and other
 * plans that stay on the same ground. Neither was said anywhere: the two
 * Lofoten plans both go through Bodø, and nothing on either mentioned it.
 */
function surroundingsBox(t) {
  const near = t.nearPins || [];
  const over = (t.overlaps || []);
  if (!near.length && !over.length) return null;
  const box = el("div", { class: "near" });
  if (over.length) {
    for (const o of over) {
      const where = o.here === o.there ? `both stay at ${o.here}`
        : o.km <= 5 ? `this one's ${o.here} and its ${o.there} are the same place`
        : `this one's ${o.here} is ${o.km} km from its ${o.there}`;
      box.append(el("p", { class: "near-over" },
        el("span", { text: `${o.copy ? "Its copy" : "Another plan"}, ${o.title}, is on the same ground: ${where}. ` }),
        el("button", { class: "linklike", text: "Open it", onclick: () => openTripById(o.id) }), " · ",
        el("button", { class: "linklike", text: "Side by side", onclick: () => { setTripsTab("compare"); show("trips"); renderTrips(); } }),
        o.copy ? null : " · ",
        o.copy ? null : combineButton(t, o)));
    }
  }
  if (near.length) {
    box.append(el("p", { class: "near-head" }, el("b", { text: "On your map, within reach" })),
      el("ul", { class: "plain near-list" }, near.map((p) => el("li", {},
        el("span", { text: p.name }),
        el("span", { class: "muted", text: ` · ${p.km} km from ${p.base}${p.note ? ` — ${p.note}` : ""}` })))));
  }
  return box;
}

function photoStrip(t) {
  const photos = t.photos || [];
  const hero = photos.find((p) => p.role === "hero") || photos[0];
  const wrap = el("div", { class: `trip-hero${hero ? "" : " empty-photo"}` });
  if (hero) wrap.append(photoFigure(hero));
  const acts = el("div", { class: "trip-hero-acts" });
  wrap.append(acts);

  const button = el("button", { class: "btn ghost", text: photos.length ? "Refresh photos" : "Add photos" });
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Finding photos…";
    try {
      const { trip } = await api(`/trips/${t.id}/photos`, "POST");
      setOpenTrip({ ...openTrip, ...trip });
      renderTrip();
    } catch (err) {
      button.disabled = false;
      button.textContent = photos.length ? "Refresh photos" : "Add photos";
      wrap.append(banner(err.message, "error"));
    }
  });

  // Which picture represents a place is not something an encyclopaedia decides
  // well: windward Oʻahu arrives as a war memorial on the other coast. One
  // click steps to the next candidate.
  if (hero) {
    const another = el("button", { class: "btn ghost", text: "Another picture" });
    another.addEventListener("click", async () => {
      another.disabled = true;
      another.textContent = "Looking…";
      try {
        const { trip } = await api(`/trips/${t.id}/photos`, "POST", { only: "cover", nextCover: true });
        setOpenTrip({ ...openTrip, ...trip });
        renderTrip();
      } catch (err) {
        another.disabled = false;
        another.textContent = "Another picture";
        wrap.append(banner(err.message, "error"));
      }
    });
    acts.append(another);
  }
  acts.append(button);
  return wrap;
}

/** Does this trip have days the calendar file can put anywhere? The server's rule, in calendarDays. */
const hasCalendarDates = (t) => Boolean(t.departure) || Boolean(t.schedule?.days?.length && !t.schedule.stale);

// The zone goes in the address: a download is a plain link, which cannot send
// the header every other request carries, and the times in it are theirs.
export const calendarHref = (base) => `${base}/calendar.ics${TIME_ZONE ? `?tz=${encodeURIComponent(TIME_ZONE)}` : ""}`;

/**
 * What you can do with a plan, in one row: back on the left; the map, the
 * calendar and sharing on the right; the rest one click in. It was two
 * uneven rows with "Share link" and "Share" side by side.
 */
function tripBar(t, it, sharing) {
  const base = `/api/trips/${t.id}`;
  const stem = tripName(t) || it.title;
  sharing.button.dataset.shuts = "";
  const log = pastLogButton(t, it);
  log.dataset.shuts = "";
  return el("div", { class: "trip-bar" },
    el("button", { class: "btn ghost", text: "← All trips", onclick: () => { show("trips"); renderTrips(); } }),
    // Going back and sharing are the two things done from here most; the
    // rest is one tap further, under the dots.
    el("div", { class: "trip-bar-end" },
      menu("Share", [sharing.button, shareButton(`${base}/export.html`, `${slugify(stem)}.html`, "Save as a file")]),
      menu("⋯", [
        el("button", { text: "See on map", "data-shuts": "", onclick: () => { setFocusTrip(t.id); show("map"); renderMap(); } }),
        calendarAction(base, stem, hasCalendarDates(t)),
        log, copyButton(t), listenButton(t, stem), pdfButton(`${base}/preview.html`, `${slugify(stem)}.pdf`), ...fileLinks(base),
      ], { title: "More" })));
}

/**
 * A copy to try another month, length or company on, opened at once with the
 * box for a change in front of it. The original stays as it was.
 */
function copyButton(t) {
  return el("button", {
    text: "Make a copy to try a change", "data-shuts": "",
    onclick: async () => {
      try {
        const { trip } = await api(`/trips/${t.id}/copy`, "POST");
        await refresh();
        await openTripById(trip.id);
        announce(`${tripName(trip)}: a copy. Change it below; the original is as it was.`);
        const change = $("#trip-body .survey-own");
        if (change instanceof HTMLElement) { change.scrollIntoView({ block: "center" }); change.focus(); }
      } catch (err) {
        report(err);
      }
    },
  });
}

/**
 * What to bring, ticked off as it goes in the bag, kept with the plan: the
 * plan's own list, then their usual kit (anything the plan already names
 * left out). The kit is edited here, and goes on every plan. What is left
 * to pack can be copied as plain lines, for Reminders or Notes.
 */
function packingBox(t, it) {
  const box = el("div", { class: "box packing" });
  // What the weather on its days says to bring, once the usual weather is in
  // (kept on the plan after the first time it is looked up).
  let weather = [];
  api(`/trips/${t.id}/climate`).then((r) => {
    weather = weatherKit(r.climate, unitChoice()).filter((w) => !it.packing?.some((p) => p === w));
    if (weather.length && box.isConnected) draw();
  }).catch(() => {});
  const draw = () => {
    clear(box);
    const { own, kit } = packingFor(it, state.kit);
    const all = [...own, ...kit, ...weather];
    const head = el("h3");
    const count = () => {
      const done = all.filter((p) => t.packed?.[p]).length;
      head.textContent = done ? `Bring — ${done} of ${all.length} packed` : "Bring";
    };
    const row = (p) => {
      const tick = el("input", { type: "checkbox" });
      tick.checked = Boolean(t.packed?.[p]);
      const li = el("li", { class: tick.checked ? "done" : "" }, el("label", { class: "pack-item" }, tick, el("span", { text: p })));
      tick.addEventListener("change", async () => {
        tick.disabled = true;
        try {
          const res = await api(`/trips/${t.id}/packed`, "POST", { item: p, done: tick.checked });
          t.packed = res.trip.packed;
          setOpenTrip({ ...openTrip, packed: res.trip.packed });
          li.classList.toggle("done", tick.checked);
          count();
        } catch (err) {
          tick.checked = !tick.checked;
          report(err);
        } finally {
          tick.disabled = false;
          tick.focus();
        }
      });
      return li;
    };
    const copy = el("button", { class: "linklike", text: "Copy what's left" });
    copy.addEventListener("click", async () => {
      const left = all.filter((p) => !t.packed?.[p]);
      try {
        await navigator.clipboard.writeText(left.map((p) => `- ${p}`).join("\n"));
        announce(left.length ? `${plural(left.length, "thing", "things")} to bring, copied: paste into Reminders or Notes.` : "Everything is packed; nothing to copy.");
      } catch (err) {
        report(err);
      }
    });
    const editKit = el("button", { class: "linklike", text: state.kit?.length ? "Edit your usual kit" : "Add your usual kit" });
    editKit.addEventListener("click", () => {
      const area = el("textarea", { class: "life-input", rows: 5, text: (state.kit || []).join("\n"), placeholder: "What you bring on every trip, one a line: passport, charger, earplugs…", "aria-label": "Your usual kit, one thing a line" });
      const keep = el("button", { class: "btn ghost small", text: "Keep" });
      keep.addEventListener("click", async () => {
        keep.disabled = true;
        try {
          state.kit = (await api("/kit", "POST", { text: area.value })).kit;
          draw();
          announce("Your usual kit is on every plan.");
        } catch (err) { keep.disabled = false; report(err); }
      });
      // Where to start: the kinds of kit three or more of their plans ask for.
      const ideas = el("div", { class: "kit-ideas" });
      api("/kit/suggest").then(({ suggest, of }) => {
        if (!suggest?.length) return;
        ideas.append(el("p", { class: "muted", text: `Your ${of} plans keep asking for these. Tick any to add:` }),
          ...suggest.map((x) => {
            const tick = el("input", { type: "checkbox" });
            tick.addEventListener("change", () => {
              const lines = area.value.split("\n").map((l) => l.trim()).filter(Boolean);
              area.value = (tick.checked ? [...lines, x.item] : lines.filter((l) => l !== x.item)).join("\n");
            });
            return el("label", { class: "pack-item" }, tick, el("span", { text: x.item }), el("span", { class: "muted", text: ` · ${x.plans} plans` }));
          }));
      }).catch(() => {});
      editKit.replaceWith(el("div", { class: "kit-edit" }, area, ideas, el("div", { class: "row", style: "gap:10px;margin-top:6px" }, keep)));
      area.focus();
    });
    count();
    box.append(head, el("ul", { class: "plain" }, own.map(row)));
    if (kit.length) box.append(el("p", { class: "muted kit-head", text: "Your usual kit" }), el("ul", { class: "plain" }, kit.map(row)));
    if (weather.length) box.append(el("p", { class: "muted kit-head", text: "For the weather on its days" }), el("ul", { class: "plain" }, weather.map(row)));
    box.append(el("div", { class: "row pack-acts" }, copy, remindersButton(t, all), editKit));
  };
  draw();
  return box;
}

/**
 * Their own note on the plan (day null) or on one day. Shown when there is
 * one; otherwise a quiet "Add a note". Saved when the box is left. Kept out
 * of shared links and saved copies.
 */
function noteFor(t, day) {
  const notes = dayNotes(t.myNotes, t.itinerary?.days);
  const said = day === null ? t.myNotes?.plan || "" : notes.byDay.get(day) || "";
  const wrap = el("div", { class: `my-note${day === null ? " plan-note" : ""}` });
  // Notes on days the rebuild changed, kept under the plan's own note rather
  // than shown on a different day.
  const before = day === null && notes.orphans.length
    ? el("div", { class: "my-note-before" },
        el("p", { class: "muted", text: "Notes on days the plan no longer has, from before it was rebuilt:" }),
        el("ul", { class: "plain" }, notes.orphans.map((o) => el("li", {}, el("b", { text: `Day ${o.day}${o.theme ? ` (${o.theme})` : ""}: ` }), o.text))))
    : null;
  const draw = (text, editing) => {
    clear(wrap);
    if (!editing) {
      if (text) {
        wrap.append(el("p", { class: "my-note-text", text }),
          el("button", { class: "linklike", text: "Edit note", onclick: () => draw(text, true) }));
      } else {
        wrap.append(el("button", { class: "linklike", text: day === null ? "Add a note to this plan" : "Add a note", onclick: () => draw("", true) }));
      }
      return;
    }
    const box = el("textarea", { class: "life-input", rows: 3, text, placeholder: day === null ? "Your own words on this plan. Only you see these." : `Your own words on day ${day}.` });
    const status = el("span", { class: "muted" });
    const done = async () => {
      const next = box.value.trim();
      if (next === text) return draw(text, false);
      status.textContent = "Saving…";
      try {
        const res = await api(`/trips/${t.id}/notes`, "POST", { day, text: next });
        t.myNotes = res.trip.myNotes;
        setOpenTrip({ ...openTrip, myNotes: res.trip.myNotes });
        for (const a of document.querySelectorAll("#trip-body .notes-copy")) /** @type {HTMLElement} */ (a).hidden = !res.trip.myNotes;
        draw(next, false);
        wrap.querySelector("button")?.focus();
      } catch (err) {
        status.textContent = report(err, { quiet: true });
      }
    };
    box.addEventListener("blur", done);
    box.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { box.value = text; box.blur(); }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) box.blur();
    });
    wrap.append(box, status);
    box.focus();
  };
  draw(said, false);
  return before ? el("div", {}, wrap, before) : wrap;
}

/**
 * Ask about this plan: one practical question, answered from the web with
 * where each line came from, kept with the plan.
 */
function askBox(t) {
  const box = el("details", { class: "facts ask" },
    el("summary", {}, el("b", { text: "Ask about this plan" }),
      el("span", { class: "muted", text: (t.asked || []).length ? ` · ${plural(t.asked.length, "question", "questions")} answered` : " · answered from the web, with sources" })));
  if (!state.hasKey) {
    box.append(el("p", { class: "muted", text: "Answering from the web needs an API key." }));
    return box;
  }
  const input = el("input", { type: "text", class: "survey-own", placeholder: "Can a hire car go on the ferry? Is the trail open in May?", "aria-label": "Your question about this plan" });
  const go = el("button", { class: "btn ghost", text: "Ask" });
  const said = el("span", { class: "muted", style: "font-size:12px" });
  const list = el("div", { class: "ask-list" });
  const drawList = () => {
    clear(list);
    for (const q of t.asked || []) {
      const forget = el("button", { class: "linklike", text: "Remove", "aria-label": `Remove the question: ${q.question}` });
      forget.addEventListener("click", async () => {
        try {
          const res = await api(`/trips/${t.id}/ask/${q.id}`, "DELETE");
          t.asked = res.trip.asked;
          setOpenTrip({ ...openTrip, asked: res.trip.asked });
          drawList();
          input.focus();
        } catch (err) { report(err); }
      });
      list.append(el("div", { class: "ask-item" },
        el("p", { class: "ask-q" }, el("b", { text: q.question }), " ", el("span", { class: "muted", text: niceDate(q.at.slice(0, 10)) }), " ", forget),
        q.answer.length
          ? el("ul", { class: "plain facts-list" }, q.answer.map((f) => el("li", {}, f.claim, " ",
              ...f.sources.map((src, i) => el("a", { href: src.url, target: "_blank", rel: "noopener", class: "fact-src", text: `[${i + 1}]`, title: src.title })))))
          : el("p", { class: "muted", text: "Nothing the search found settled it." })));
    }
  };
  const ask = async () => {
    const question = input.value.trim();
    if (!question) { said.textContent = "Ask something first."; input.focus(); return; }
    go.disabled = input.disabled = true;
    said.textContent = "Searching — usually under a minute, a few cents.";
    try {
      const res = await api(`/trips/${t.id}/ask`, "POST", { question });
      t.asked = res.trip.asked;
      setOpenTrip({ ...openTrip, asked: res.trip.asked });
      input.value = "";
      said.textContent = "";
      drawList();
      announce(res.entry.answer.length ? "Answered, with sources." : "The search didn't settle it.");
    } catch (err) {
      said.textContent = report(err, { quiet: true });
    } finally {
      go.disabled = input.disabled = false;
      input.focus();
    }
  };
  go.addEventListener("click", ask);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") ask(); });
  if ((t.asked || []).length) box.open = true;
  drawList();
  box.append(el("div", { class: "row", style: "margin:10px 0;gap:10px;align-items:center" }, input, go, said), list);
  return box;
}

// Download, Markdown, and either a real PDF (the Mac app) or a print view (a browser).
// Sending something to someone, for a program with no account and no server:
// one self-contained file, saved where they chose and revealed in Finder so it
// can be dragged straight into Mail. In a browser there is no Finder, so it
// falls back to an ordinary download.
export function shareButton(path, filename, label = "Share") {
  if (!window.pathFinder?.savePage) {
    return el("a", { class: "btn ghost", href: path, download: filename, text: label });
  }
  const btn = el("button", { class: "btn ghost", text: label });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      const res = await window.pathFinder.savePage(`${location.origin}${path}`, filename);
      btn.textContent = res?.saved ? "Saved — shown in Finder" : label;
    } catch (err) {
      btn.textContent = "Couldn't save";
      console.error(err);
    }
    btn.disabled = false;
    setTimeout(() => { btn.textContent = label; }, 3000);
  });
  return btn;
}

// A PDF of any page in this app. The Mac app prints its own and leaves it
// selected in Finder; a browser has no printer bridge, so it opens the page and
// lets the system print dialog do it.
export function pdfButton(path, filename, { landscape = false, label = "PDF" } = {}) {
  if (!window.pathFinder?.savePdf) {
    return el("a", { class: "btn ghost", href: path, target: "_blank", rel: "noopener", text: "Print view" });
  }
  const btn = el("button", { class: "btn ghost", text: label });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Making PDF…";
    try {
      const res = await window.pathFinder.savePdf(`${location.origin}${path}`, filename, { landscape });
      btn.textContent = res?.saved ? "Saved — shown in Finder" : label;
    } catch (err) {
      btn.textContent = "PDF failed";
      console.error(err);
    }
    btn.disabled = false;
    setTimeout(() => { btn.textContent = label; }, 3000);
  });
  return btn;
}

/**
 * Getting a plan out: two things up front and the rest one click in.
 *
 * Four buttons sat over every trip, two of them the same file ("Share" and
 * "Download"), and the calendar - the one place a dated trip is most use -
 * was offered only once a schedule existed, which none did. Share and PDF
 * are what get used; the page itself, Markdown and the calendar are under
 * More, the calendar as soon as there is a date.
 */
export function downloadLinks(base, stem, { calendar = null } = {}) {
  return el("div", { class: "download-group" },
    shareButton(`${base}/export.html`, `${slugify(stem)}.html`),
    pdfButton(`${base}/preview.html`, `${slugify(stem)}.pdf`),
    calendar === null ? null : calendarAction(base, stem, calendar),
    menu("More", [sendButton(`${base}/preview.html`, `${slugify(stem)}.pdf`), ...fileLinks(base)]));
}

/**
 * To your phone, in the Mac app: the plan as a PDF in the Mac's share menu,
 * where AirDrop is. Nothing in a browser, which has no such menu to open.
 */
/**
 * "Listen to this plan", in the Mac app: the day by day read aloud by the
 * Mac's own voice into an audio file, for a drive or a walk. Offline, free.
 */
function listenButton(t, stem) {
  if (!window.pathFinder?.listenPlan) return null;
  const b = el("button", { text: "Listen to this plan" });
  b.addEventListener("click", async () => {
    b.disabled = true;
    b.textContent = "Reading it aloud…";
    try {
      const out = await window.pathFinder.listenPlan(`${location.origin}/api/trips/${t.id}/spoken.txt`, `${slugify(stem)}.m4a`);
      announce(`Saved as ${String(out?.saved || "").split("/").pop()}, in Documents › Path Finder › Listen.`);
    } catch (err) {
      report(err);
    } finally {
      b.disabled = false;
      b.textContent = "Listen to this plan";
    }
  });
  return b;
}

/**
 * The plan's to-dos in Reminders (Mac app): what is left to bring, and each
 * booking not yet made, due on its book-by date where there is one. The ticks
 * lived only in here and the app went unopened for weeks; Reminders is on the
 * phone through iCloud. One list per plan, named after it; sending again adds
 * only what isn't on it.
 */
function remindersButton(t, bring) {
  if (!window.pathFinder?.toReminders) return null;
  const b = el("button", { class: "linklike", text: "Send to Reminders" });
  b.addEventListener("click", async () => {
    const items = [
      ...(t.bookings || []).filter((x) => !x.bookedAt).map((x) => ({
        name: `Book: ${x.item}`, notes: [x.whenToBook, x.note].filter(Boolean).join(" — "), due: x.deadline || null })),
      ...bring.filter((p) => !t.packed?.[p]).map((p) => ({ name: p, notes: "", due: null })),
    ];
    if (!items.length) { announce("Nothing left to book or bring."); return; }
    b.disabled = true;
    try {
      const res = await window.pathFinder.toReminders({ list: tripName(t), items });
      announce(res?.added ? `${plural(res.added, "reminder", "reminders")} added to the list “${res.list}” in Reminders.` : `Everything is already on “${res?.list}” in Reminders.`);
    } catch (err) {
      report(`Couldn't add to Reminders: ${err.message}`);
    } finally { b.disabled = false; }
  });
  return b;
}

function sendButton(path, filename) {
  if (!window.pathFinder?.sendPdf) return null;
  const label = "Send to your phone…";
  const b = el("button", { type: "button", text: label, title: "AirDrop, Messages or Mail, as a PDF" });
  b.addEventListener("click", async () => {
    b.disabled = true;
    b.textContent = "Making the PDF…";
    try { await window.pathFinder.sendPdf(`${location.origin}${path}`, filename); }
    catch (err) { report(`Couldn't make the PDF to send: ${err.message}`); }
    b.disabled = false;
    b.textContent = label;
  });
  return b;
}

const fileLinks = (base) => [
  el("a", { href: `${base}/export.html`, download: "", text: "The page, to keep" }),
  el("a", { href: `${base}/export.md`, download: "", text: "Markdown" }),
  el("a", { href: `${base}/plan.kml`, download: "", text: "For a maps app (.kml)" }),
  // With their own notes in it, for themselves; offered only when there are
  // some, and shown as soon as the first is written (noteFor).
  el("a", { href: `${base}/export.html?notes=1`, download: "", class: "notes-copy", hidden: !openTrip?.myNotes, text: "The page with my notes" }),
];

/**
 * A button that opens a short list of actions. Shut again by a click anywhere
 * else, as a menu is, and by following a link in it. A button in it that
 * reports progress in its own label ("Saving…") leaves it open to be read.
 */
export function menu(label, items, { title } = /** @type {{ title?: string }} */ ({})) {
  for (const item of items) if (item) item.classList.remove("btn", "ghost");
  const list = el("div", { class: "download-menu" }, ...items);
  const box = el("details", { class: "download-more" },
    el("summary", { class: "btn ghost", text: label, title, "aria-label": title }), list);
  const close = (e) => {
    if (!box.isConnected) return document.removeEventListener("click", close); // its page is gone
    if (!box.contains(e.target)) box.open = false;
  };
  document.addEventListener("click", close);
  list.addEventListener("click", (e) => { if (/** @type {HTMLElement} */ (e.target).closest("a, [data-shuts]")) box.open = false; });
  return box;
}

/**
 * Add to calendar, in the trip's menu.
 *
 * Listed on an undated trip too, switched off and saying why, so the way to
 * get it is in the menu rather than the item turning up one day.
 */
function calendarAction(base, stem, dated) {
  if (dated) {
    return el("a", { class: "btn ghost", href: calendarHref(base), download: `${slugify(stem)}.ics`, text: "Add to calendar" });
  }
  return el("button", { class: "btn ghost", text: "Add to calendar · needs a date", disabled: true, title: "Set when you're going first" });
}

// --- shared links -------------------------------------------------------------

/** The address a shared link opens at: wherever this app is being served from. */
const shareUrl = (token) => `${location.origin}/s/${token}`;

/**
 * Turn a link off, after asking.
 *
 * Asked the way deleting a log or erasing everything is, because there is no
 * undo: a link turned back on is a new address, and whoever had the old one
 * has a dead link from this moment.
 */
async function revokeShare(tripId, name, host) {
  // Asked in place, as the rest of the app asks: the browser's own box looked
  // like another program interrupting, and does nothing in some shells.
  const ok = await askInline(host,
    `Turn off the shared link to "${name}"? Anyone who has it will get "Not found" from now on. Sharing again makes a new link.`,
    "Turn it off", "Keep it");
  if (!ok) return false;
  await api(`/trips/${tripId}/share`, "DELETE");
  announce(`The link to ${name} is off.`);
  return true;
}

/**
 * A read-only link to this plan, for somebody without the app.
 *
 * Nothing exists until it is asked for. The panel says exactly what the link
 * shows and what it does not, since the person reading it is not the person
 * who will open it.
 */
function shareLink(t) {
  const panel = el("div", { class: "share-panel", hidden: true });
  const button = el("button", { class: "btn ghost", text: t.share ? "Shared link" : "Share link", "aria-expanded": "false" });

  const shut = () => { panel.hidden = true; button.setAttribute("aria-expanded", "false"); };
  const draw = () => {
    clear(panel);
    const url = shareUrl(openTrip.share.token);
    const field = el("input", { type: "text", class: "share-url", readonly: true, value: url, "aria-label": "Shared link" });
    field.addEventListener("focus", () => field.select());
    const said = el("span", { class: "muted", role: "status" });
    const copy = el("button", { class: "btn small", text: "Copy" });
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(url); said.textContent = "Copied"; }
      catch { field.focus(); said.textContent = "Selected — copy it from here"; }
    });
    const off = el("button", { class: "btn danger small", text: "Turn off link" });
    off.addEventListener("click", async () => {
      off.disabled = true;
      try {
        if (!(await revokeShare(t.id, tripName(openTrip), off.parentElement || panel))) { off.disabled = false; return; }
        openTrip.share = null;
        button.textContent = "Share link";
        shut();
        await refresh();
      } catch (err) {
        off.disabled = false;
        said.textContent = report(err, { quiet: true });
      }
    });
    panel.append(
      el("div", { class: "row" }, field, copy, said),
      el("p", { class: "muted", text: "Anyone with this link can read the title, dates, places and day plan. They can't see your taste profile, learnings, other trips, or notes you've marked private — and they can't change anything." }),
      el("p", { class: "muted", text: "This copy of the app only answers on this computer, so the link opens here and nowhere else." }),
      el("div", { class: "row" }, off,
        el("a", { href: url, target: "_blank", rel: "noopener noreferrer", text: "See what they'll see" })),
    );
  };

  button.addEventListener("click", async () => {
    if (!panel.hidden) return shut();
    if (!openTrip.share) {
      button.disabled = true;
      try {
        const res = await api(`/trips/${t.id}/share`, "POST");
        openTrip.share = { token: res.share.token, createdAt: res.share.createdAt };
        button.textContent = "Shared link";
        refresh();
      } catch (err) {
        report(err);
        return;
      } finally {
        button.disabled = false;
      }
    }
    draw();
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    panel.querySelector(".share-url")?.focus();
  });
  return { button, panel };
}

/** Every link that is on, with a way to turn each off. */
export function sharesBox() {
  const live = state.trips.filter((t) => t.shared).length;
  return foldedSection("Shared links", live ? `${live} on` : "none on", (body) => {
    body.append(el("p", { class: "muted", text: "Read-only links to a trip's title, dates, places and day plan. Turning one off stops it at once." }));
    const list = el("ul", { class: "plain share-list" }, el("li", { class: "muted", text: "Loading…" }));
    body.append(list);
    api("/shares").then(({ shares }) => {
      clear(list);
      if (!shares.length) { list.append(el("li", { class: "muted", text: "No trip is shared." })); return; }
      for (const sh of shares) {
        const off = el("button", { class: "btn danger small", text: "Turn off" });
        off.addEventListener("click", async () => {
          off.disabled = true;
          try {
            if (!(await revokeShare(sh.tripId, sh.title, off.parentElement || list))) { off.disabled = false; return; }
            if (openTrip?.id === sh.tripId) openTrip.share = null;
            await refresh();
            renderSettings();
          } catch (err) { off.disabled = false; report(err); }
        });
        list.append(el("li", { class: "share-row" },
          el("div", {},
            el("b", { text: sh.title }),
            sh.archived ? el("span", { class: "muted", text: " · set aside" }) : null,
            el("div", { class: "muted", text: `Since ${niceDate(sh.createdAt.slice(0, 10))}` }),
            el("a", { href: shareUrl(sh.token), target: "_blank", rel: "noopener noreferrer", class: "share-link", text: shareUrl(sh.token) })),
          off));
      }
    }).catch((err) => { clear(list); list.append(el("li", { class: "muted", text: report(err, { quiet: true }) })); });
  });
}

/**
 * The web check on its own, for facts that are missing, old, or for another
 * month - without rebuilding the plan around them. It runs as a job, like a
 * build, so leaving the page doesn't throw the search away.
 */
function factsAgain(t, why) {
  const again = el("button", { class: "btn ghost small", text: "Check again" });
  const row = el("div", { class: "row facts-again" }, el("span", { class: "muted", text: why }), again);
  again.addEventListener("click", async () => {
    const id = t.id;
    const name = tripName(t);
    const before = JSON.stringify(t.facts || null);
    const stop = new AbortController();
    row.replaceWith(longSpinner("Checking on the web — usually under a minute.", () => stop.abort(), { typical: 45 }));
    try {
      const res = await apiJob(`/trips/${id}/facts`, undefined, { signal: stop.signal });
      // A search that fails keeps what was there, so the same facts back means
      // nothing new was found rather than that something was.
      const changed = JSON.stringify(res.trip.facts || null) !== before;
      if (!lookingAt(id)) {
        if (changed) readyElsewhere(`${name}: checked on the web again.`, id);
        return;
      }
      setOpenTrip({ ...openTrip, ...res.trip });
      renderTrip();
      const box = $("#trip-body .facts");
      if (box) box.open = true;
      if (!changed) $("#trip-body").prepend(banner("Nothing new came back from the web. What was here is kept."));
    } catch (err) {
      if (!lookingAt(id)) {
        if (!wasCancelled(err)) report(`${name}: the web check didn't finish: ${err.message}`);
        return;
      }
      renderTrip();
      if (!wasCancelled(err)) $("#trip-body").prepend(banner(err.message, "error"));
    }
  });
  return row;
}

// A day being rewritten. One at a time: finishing redraws the plan, which would
// take a second one's spinner with it.
let changingDay = null;

/** "Change this day": a line under the day, opened from its heading. */
function dayEditor(t, d) {
  const open = el("button", { class: "btn ghost small day-change-open", text: "Change this day", disabled: Boolean(changingDay) });
  const panel = el("div", { class: "day-change", hidden: true });
  const input = el("input", { type: "text", class: "survey-own", maxlength: "600", placeholder: "\u201cA slower morning, less walking\u201d", "aria-label": `What to change about day ${d.day}` });
  const said = el("span", { class: "muted day-change-said" });
  const go = el("button", { class: "btn small", text: "Change it" });
  const never = el("button", { class: "btn ghost small", text: "Leave it" });
  panel.append(input, el("div", { class: "row day-change-row" }, go, never, said));

  const close = () => { panel.hidden = true; open.hidden = false; open.focus(); };
  open.addEventListener("click", () => { open.hidden = true; panel.hidden = false; input.focus(); });
  never.addEventListener("click", close);

  const change = async () => {
    const note = input.value.trim();
    if (!note) { said.textContent = "Say what to change first."; input.focus(); return; }
    const id = t.id;
    const name = tripName(t);
    const stop = new AbortController();
    changingDay = { id, day: d.day };
    for (const b of document.querySelectorAll(".day-change-open")) /** @type {HTMLButtonElement} */ (b).disabled = true;
    clear(panel);
    panel.append(longSpinner(`Rewriting day ${d.day}. The rest of the plan stays as it is.`, () => stop.abort(), { typical: 60 }));
    const landOn = (...before) => {
      renderTrip();
      const day = document.getElementById(`day-${d.day}`);
      if (before.length) day?.querySelector(".day-body")?.prepend(...before);
      day?.scrollIntoView({ block: "start" });
    };
    try {
      const res = await apiJob(`/trips/${id}/day`, { day: d.day, note }, { signal: stop.signal });
      changingDay = null;
      await refresh();
      if (!lookingAt(id)) { readyElsewhere(`${tripName(res.trip)}: day ${d.day} changed.`, id); return; }
      setOpenTrip({ ...openTrip, ...res.trip });
      landOn();
    } catch (err) {
      changingDay = null;
      if (!lookingAt(id)) {
        if (!wasCancelled(err)) report(`${name}: day ${d.day} didn't change: ${err.message}`);
        return;
      }
      landOn(wasCancelled(err) ? banner("Stopped. This day is as it was.") : banner(err.message, "error"));
    }
  };
  go.addEventListener("click", change);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") change();
    if (e.key === "Escape") close();
  });
  return { open, panel };
}

/** Under the day last changed: what that left wrong elsewhere, and the way back. */
function dayChanged(t, d) {
  const scheduled = !t.schedule?.stale && t.schedule?.days?.some((r) => r.planDay === d.day);
  const note = el("p", { class: "day-changed-note" },
    t.dayChange.knockOn || "Nothing else in the plan had to move.",
    scheduled ? " Its start time and weather notes went with the old day, until the schedule is worked out again." : "");
  const back = el("button", { class: "btn ghost small", text: "Put the old day back" });
  back.addEventListener("click", async () => {
    back.disabled = true;
    try {
      const res = await api(`/trips/${t.id}/day/undo`, "POST", {});
      await refresh();
      setOpenTrip({ ...openTrip, ...res.trip });
      renderTrip();
      document.getElementById(`day-${d.day}`)?.scrollIntoView({ block: "start" });
    } catch (err) {
      note.replaceWith(banner(err.message, "error"));
      back.remove();
    }
  });
  return el("div", { class: "day-changed" }, note, back);
}

function renderItinerary(host) {
  const t = openTrip;
  const it = t.itinerary;
  const sharing = shareLink(t);

  host.append(
    tripBar(t, it, sharing),
    sharing.panel,
    photoStrip(t),
    titleRow(t),
    el("p", { class: "lede", text: it.headline })
  );
  // Being rebuilt: the plan below is the one it replaces until the new one lands.
  if (t.building) {
    const slot = el("div", { class: "rebuilding" },
      el("p", { class: "muted", text: "A new version of this plan is being written. This is the one it replaces." }));
    host.append(slot);
    followBuild(t.id, (wait) => slot.append(wait)).then((found) => { if (!found) slot.remove(); });
  }

  const open = stillOpen(t, today(), state.kit);
  if (open) host.append(stillOpenBox(open));

  host.append(
    el("div", { class: "readback", text: it.premise }),
    // Where and how long fit on one line; season and budget are sentences, so
    // they keep a label - inline and quiet, not a column heading over them.
    el("div", { class: "meta", style: "margin-bottom:26px" },
      el("div", { class: "meta-lead", text: [it.destination, `${it.tripLength} days`].filter(Boolean).join("  ·  ") }),
      metaRow("Season", it.season),
      // perDay already ends in "per day" - the old "/day" suffix turned it into
      // "...including lodging, boats and food/day".
      metaRow("Budget", [it.budget?.band, it.budget?.perDay].filter(Boolean).join(" · ")),
      inYourMoney(it),
      metaRow("Clocks", clocksLine(t.timeDifference)),
      // Against the time off they said they have, when that says a number.
      metaRow("Leave", leaveLine(it.tripLength))
    ),
    departureControl(t),
    // Either can be nothing (an offline plan has no placed base), and a bare
    // null handed to append is written on the page as the word "null".
    routeMap(t) || "",
    surroundingsBox(t) || ""
  );

  if (t.description) {
    host.append(el("details", { style: "margin-bottom:14px" },
      el("summary", { class: "muted", text: "What you asked for" }),
      el("p", { style: "margin-top:8px;color:var(--ink-2)", text: t.description })
    ));
  }

  // What was checked on the web for this plan, each with where it came from.
  // Folded: worth a look before booking, not every time the plan is read.
  const facts = t.facts?.items || [];
  if (!it.offline) {
    const box = el("details", { class: "facts" },
      el("summary", {}, el("b", { text: facts.length ? "Checked on the web" : "Not checked on the web" }),
        el("span", { class: "muted", text: facts.length
          ? ` · ${plural(facts.length, "fact", "facts")}, ${t.facts.checkedOn}`
          : " · prices, permits and entry rules here are from the model's own knowledge" })));
    // What a check made unasked, as the trip came close, found that the one
    // before it hadn't. Open and first, since it is why the check was made.
    const news = t.factsNews?.claims || [];
    if (news.length) {
      box.open = true;
      box.querySelector("summary")?.append(el("span", { class: "facts-new-count", text: ` · ${news.length} new` }));
      box.append(el("div", { class: "facts-new" },
        el("p", { class: "facts-new-head", text: `Checked again on its own on ${niceDate(t.factsNews.at.slice(0, 10))}${t.factsNews.since ? `. New since ${niceDate(t.factsNews.since)}:` : ":"}` }),
        el("ul", { class: "plain" }, news.map((c) => el("li", { text: c })))));
    }
    const ul = el("ul", { class: "plain facts-list" });
    for (const f of facts) {
      ul.append(el("li", {}, f.claim, " ",
        ...f.sources.map((src, i) => el("a", { href: src.url, target: "_blank", rel: "noopener", class: "fact-src", text: `[${i + 1}]`, title: src.title }))));
    }
    box.append(ul, el("p", { class: "muted facts-note", text: "Things change. Confirm visas, permits and safety with the official source before you book." }));
    if (!state.life?.passport) box.append(passportAsk(t));
    // Sent off to be checked again: said, so it isn't checked twice by hand.
    if (t.factsChecking) {
      box.querySelector("summary")?.append(el("span", { class: "muted", text: " · being checked again, back within the day" }));
    }
    const why = state.hasKey && !t.factsChecking ? factsRecheck(t.facts, t.departure, today(), state.life?.passport || null) : "";
    if (why) box.querySelector("summary").after(factsAgain(t, why));
    host.append(box);
  }

  host.append(noteFor(t, null));
  if (!it.offline) host.append(askBox(t));

  const reading = briefReading(it);
  if (reading) host.append(reading);

  if ((it.assumptions || []).length) {
    const ul = el("ul", { class: "plain" });
    for (const a of it.assumptions) ul.append(el("li", { text: a }));
    // The plan lists what it decided for you, so it has to be correctable here.
    const change = el("input", { type: "text", class: "survey-own", placeholder: "Change something — \u201cbase me at Tiniteqilaaq instead\u201d" });
    const again = el("button", { class: "btn ghost", text: "Rebuild with this change" });
    const said = el("span", { class: "muted", style: "font-size:12px" });

    const rebuild = async () => {
      const note = change.value.trim();
      if (!note) { said.textContent = "Say what to change first."; return; }
      again.disabled = true;
      const row = again.parentElement;
      // The same as a first build: it can be stopped, and finishing after you
      // have gone elsewhere says so rather than pulling you back to this page.
      const id = openTrip.id;
      const name = tripName(openTrip);
      const stop = new AbortController();
      const wait = state.hasKey
        ? longSpinner("Rebuilding the itinerary — usually five or six minutes.", () => stop.abort(), { typical: 330 })
        : spinner("Assembling an offline scaffold\u2026");
      row.replaceWith(wait);
      try {
        const res = await apiJob(`/trips/${id}/itinerary`, { note }, { signal: stop.signal, onProgress: (job) => /** @type {any} */ (wait).show?.(job.soFar) });
        await refresh();
        if (!lookingAt(id)) { readyElsewhere(`${tripName(res.trip)}: rebuilt with your change.`, id); return; }
        setOpenTrip({ ...openTrip, ...res.trip });
        renderTrip();
      } catch (err) {
        if (!lookingAt(id)) {
          if (!wasCancelled(err)) report(`${name}: the rebuild didn't finish: ${err.message}`);
          return;
        }
        renderTrip();
        $("#trip-body").prepend(wasCancelled(err)
          ? banner("Stopped. The plan is as it was before the rebuild.")
          : banner(err.message, "error"));
      }
    };
    again.addEventListener("click", rebuild);
    change.addEventListener("keydown", (e) => { if (e.key === "Enter") rebuild(); });

    host.append(el("div", { class: "box", style: "margin-bottom:8px" },
      el("h3", { text: "What was decided for you" }),
      el("p", { class: "muted", style: "margin-bottom:8px", text: "You didn't say these. Anything wrong, say so and it gets planned again with the correction on the record." }),
      ul,
      el("div", { class: "row", style: "margin-top:12px;gap:10px;align-items:center" }, change, again, said)
    ));
  }

  if ((it.basecamps || []).length) {
    host.append(el("h2", { text: "Where you sleep" }));
    const stays = new Map((t.photos || []).filter((p) => p.role === "stay").map((p) => [p.subject, p]));
    // Rooms searched for each base's own nights, when the trip has a date or
    // is offered one; by place alone when not.
    const rooms = new Map((t.searches?.stays || []).map((x) => [x.base, x]));
    const onOffer = t.searches?.from === "offered";
    for (const b of it.basecamps) {
      const photo = stays.get(b.name);
      const room = rooms.get(b.name);
      const nights = room?.checkin ? ` · ${shortDay(room.checkin)}–${shortDay(room.checkout)}${onOffer ? ", the offered dates" : ""}` : "";
      host.append(el("div", { class: "stay-row" },
        photo && photoEl({ class: "stay-photo", src: photoSrc(photo.id, 480), alt: b.name }),
        el("div", { class: "kv", style: "flex:1;margin:0" },
          el("b", {}, icon("bed"), el("span", { text: b.name }), nightDots(b.nights)),
          el("span", { text: `${b.whyHere} ${b.lodgingStyle}` }),
          room?.url ? el("a", { class: "stay-find", href: room.url, target: "_blank", rel: "noopener", text: `Find a room${nights}` }) : null
        )
      ));
    }
  }

  if ((it.days || []).length) host.append(el("h2", { text: "The shape of it" }), dayGlance(it));

  host.append(el("h2", { text: "Day by day" }));
  // On the trip: today's day marked, and opened at.
  const todayDay = dayOnTrip(t, today());
  for (const d of it.days || []) {
    // Rewriting a day takes the model, which an offline plan was written without.
    const editor = state.hasKey && !it.offline ? dayEditor(t, d) : null;
    host.append(
      el("div", { class: `day${d.day === todayDay ? " today" : ""}`, id: `day-${d.day}` },
        el("div", { class: "day-head" },
          el("span", { class: "day-n", text: String(d.day) }),
          el("span", { class: "day-theme", text: d.theme }),
          d.day === todayDay ? el("span", { class: "today-tag", text: "Today" }) : null,
          editor?.open
        ),
        lightLine(t, d.day),
        t.dayChange?.day === d.day && dayChanged(t, d),
        editor?.panel,
        noteFor(t, d.day),
        el("div", { class: "day-body" },
          slot("Morning", d.morning, "morning"),
          slot("Afternoon", d.afternoon, "afternoon"),
          slot("Evening", d.evening, "evening"),
          slot("Eat", d.meal, "meal"),
          aside("If it falls apart", d.backup, "backup"),
          aside("Spend", d.budgetNote, "spend")
        )
      )
    );
  }

  if ((t.bookings || []).length) host.append(bookingBox(t));
  scheduleBox(host);

  // The plan is where you sleep and what each day holds. The rest - money,
  // what to bring, why it suits you, what it learned - is worth having and not
  // worth reading every time, so it waits under one fold at the end.
  const boxes = el("div", { class: "grid2" });

  if ((it.budget?.breakdown || []).length) {
    const box = el("div", { class: "box" }, el("h3", { text: `Money — ${it.budget.total}` }));
    for (const b of it.budget.breakdown) box.append(el("div", { class: "kv" }, el("span", { text: b })));
    boxes.append(box);
  }

  if ((it.packing || []).length || state.kit?.length) boxes.append(packingBox(t, it));

  if ((it.tasteCallbacks || []).length) {
    const box = el("div", { class: "box" }, el("h3", { text: "Where your taste shows up" }));
    for (const c of it.tasteCallbacks) box.append(el("div", { class: "kv" }, el("span", { text: c })));
    boxes.append(box);
  }

  if (it.oneStretch) {
    boxes.append(el("div", { class: "box" },
      el("h3", { text: "The one uncomfortable thing" }),
      el("div", { class: "kv" }, el("span", { text: it.oneStretch }))
    ));
  }

  if (it.pacingNote) boxes.append(el("div", { class: "box" }, el("h3", { text: "Pacing" }), el("p", { class: "muted", text: it.pacingNote })));

  const more = el("details", { class: "more-plan" }, el("summary", { text: "More about this plan" }));
  if (boxes.childElementCount) more.append(boxes);

  if ((it.learnings || []).length) {
    more.append(el("h3", { text: "Filed away for next time" }),
      el("p", { class: "muted", text: "These go into the cache and shape every future trip you plan here." }));
    const ul = el("ul", { class: "plain" });
    for (const l of it.learnings) ul.append(el("li", { text: l }));
    more.append(ul);
  }
  if (more.childElementCount > 1) host.append(more);

  settleClamps(host);
  // Opened while the trip is under way: straight to today, unless something
  // else (a search match) has already asked for a day.
  if (todayDay) {
    requestAnimationFrame(() => {
      if (host.querySelector(".day.found, .found")) return;
      $(`#day-${todayDay}`)?.scrollIntoView({ block: "start" });
    });
  }
}

/**
 * Which day of the plan today is, on a trip under way, or null. From the
 * schedule's dates where there is one, from the departure date where not.
 */
export function dayOnTrip(t, on) {
  const days = t.itinerary?.days || [];
  const fromSchedule = (t.schedule?.days || []).find((d) => d.date === on && d.planDay);
  if (fromSchedule) return fromSchedule.planDay;
  if (!t.departure) return null;
  const n = Math.round((Date.parse(`${on}T00:00:00Z`) - Date.parse(`${t.departure}T00:00:00Z`)) / DAY_MS) + 1;
  return days.some((d) => d.day === n) ? n : null;
}

/**
 * A plan still being written, picked up where it is.
 *
 * Reloading, or opening the trip from the list, used to show the plan as it
 * was - or, on a first build, the Build button again, as if nothing had been
 * started - while it was being written the whole time. This finds the job,
 * shows the wait with what is finished so far, and draws the plan when it
 * lands. Returns whether there was one to follow.
 *
 * @param {string} tripId
 * @param {(node: HTMLElement) => void} mount where the wait goes
 */
export async function followBuild(tripId, mount) {
  let jobs = [];
  try { ({ jobs } = await api("/jobs")); } catch { return false; }
  const job = jobs.find((j) => j.state === "running" && j.label === `/api/trips/${tripId}/itinerary`);
  if (!job || !lookingAt(tripId)) return false;
  const stop = new AbortController();
  const wait = longSpinner("This plan is being written — usually five or six minutes in all.", () => stop.abort(),
    { typical: 330, since: Date.parse(job.startedAt) || 0 });
  mount(wait);
  /** @type {any} */ (wait).show?.(job.soFar);
  try {
    const result = await waitForJob(job.id, { signal: stop.signal, onProgress: (j) => /** @type {any} */ (wait).show?.(j.soFar) });
    await refresh();
    if (!lookingAt(tripId)) { if (result?.trip) readyElsewhere(`${tripName(result.trip)}: the itinerary is ready.`, tripId); return true; }
    if (result?.trip) setOpenTrip({ ...openTrip, ...result.trip, questions: [], ready: true });
    renderTrip();
  } catch (err) {
    if (!lookingAt(tripId)) return true;
    // The trip as it now is: the build gone, whatever it left.
    try { setOpenTrip({ ...openTrip, ...(await api(`/trips/${tripId}`)).trip }); } catch {}
    renderTrip();
    $("#trip-body").prepend(wasCancelled(err)
      ? banner("Stopped. Nothing more is being written or spent on it.")
      : banner(err.message, "error"));
  }
  return true;
}

export function renderTrip() {
  const host = clear($("#trip-body"));
  if (!openTrip) { show("trips"); return; }
  if (openTrip.itinerary) renderItinerary(host);
  else if (openTrip.ready) renderReady(host);
  else renderInterview(host);
  show("trip");
}
