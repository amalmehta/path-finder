// trips: moved out of app.js, which it still shares state and helpers with.
import { $, clear, el, glide } from "./dom.js";
import { UNTOUCHED_DAYS, leaveDays, startingPoints, convertCost, costText, homeCurrency, parseCost, plural, travelGuess, untouchedPlans, yearTotal, shortName, tripListOrder, tripsToAsk, weekendDates, offerWhy, awayToAsk, awayPlace, nextDuel, duelOrder } from "./lib.js";
import { far, keepTyping, offerUndo, typed, unitChoice } from "./map.js";
import { renderJourneyCharts, renderResume, sel } from "./record.js";
import { nudgesBox } from "./crew.js";
import { announce, notice, report } from "./notices.js";
import { readVisits, tripsFromVisits } from "./timeline.js";
import { feedFitter, photoEl, photoSrc, planFrom, renderFeed } from "./feed.js";
import { renderDescribe } from "./describe.js";
import { deadlineState, menu, niceDate, renderTrip } from "./trip.js";
import { api, banner, howTo, localDay, longSpinner, openTrip, refresh, setOpenTrip, show, spinner, state, tripName, wasCancelled } from "./app.js";

// --- trips list -------------------------------------------------------------

let openingTrip = null;
let openSeq = 0;

export async function openTripById(id) {
  if (openingTrip === id) return; // a second click while the first is still working
  openingTrip = id;
  // Only the latest open may draw. Opening A (a twenty-second resume) and then
  // B left A's late answer to land on top of B.
  const mine = ++openSeq;
  const stale = () => mine !== openSeq;

  // Move to the trip straight away and say so. Picking up a half-finished interview
  // regenerates its round, which is a model call: without this the click looks dead.
  setOpenTrip(null);
  clear($("#trip-body")).append(spinner("Opening the trip…"));
  show("trip");

  try {
    const { trip } = await api(`/trips/${id}`);
    if (stale()) return;
    setOpenTrip({ ...trip, questions: [], ready: trip.status !== "interviewing" });

    if (trip.status === "interviewing") {
      // Stopping goes back to the list: nothing was asked, and the trip is as it was.
      const stop = new AbortController();
      clear($("#trip-body")).append(longSpinner("Working out what to ask you — about twenty seconds.", () => stop.abort()));
      try {
        const res = await api(`/trips/${trip.id}/resume`, "POST", undefined, { signal: stop.signal });
        if (stale()) return;
        setOpenTrip({ ...res.trip, questions: res.questions, ready: res.ready, readSoFar: res.readSoFar });
      } catch (err) {
        if (stale()) return;
        if (wasCancelled(err)) { show("trips"); renderTrips(); return; }
        // No next round means nothing to answer, so fall through to building from
        // what is already there - but say why, rather than swallowing it.
        openTrip.ready = true;
        openTrip.resumeError = err.message;
      }
    }
    // Still on the trip page: opened from the list and then left for the map,
    // the answer is kept for when they come back rather than dragging them here.
    if (!$("#view-trip")?.classList.contains("active")) return;
    renderTrip();
  } catch (err) {
    if (stale()) return;
    const host = clear($("#trip-body"));
    host.append(
      el("div", { class: "row", style: "margin-bottom:18px" },
        el("button", { class: "btn ghost", text: "← All trips", onclick: () => { show("trips"); renderTrips(); } })
      ),
      banner(`Couldn't open that trip: ${err.message}`, "error")
    );
  } finally {
    if (openingTrip === id) openingTrip = null;
  }
}

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const whenLabel = (next) => {
  if (!next) return "no season named";
  return `${MONTH_SHORT[next.month - 1]} ${next.year}`;
};

const DAY = 86400000;
const monthStart = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
const addMonths = (ms, n) => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
};

// The plan on a calendar. Each trip is a block at the first month it can run,
// with a line running back to the date it has to be booked by - the runway you
// actually have. Read down the rows and the shape of the next two years is
// there: where the clear water is, which runways have already run out, and
// which two trips are competing for one September.
function planChart(ranked) {
  const rows = (ranked || []).filter((r) => r.nextFeasible);
  if (rows.length < 2) return null;

  const now = Date.now();
  const from = monthStart(new Date(now));
  const ends = rows.map((r) => Date.parse(`${r.nextFeasible.start}T00:00:00Z`) + (r.tripLength || 10) * DAY);
  const to = addMonths(monthStart(new Date(Math.max(...ends))), 2);

  const W = 920;
  const ROW = 30;
  const pad = { left: 170, right: 14, top: 26, bottom: 26 };
  const H = pad.top + rows.length * ROW + pad.bottom;
  const x = (ms) => pad.left + ((ms - from) / (to - from)) * (W - pad.left - pad.right);

  const parts = [];

  // Year bands behind everything, so a two-year span reads as two years.
  for (let m = from, i = 0; m < to; m = addMonths(m, 1), i++) {
    const d = new Date(m);
    if (d.getUTCMonth() !== 0 && i !== 0) continue;
    const next = Date.UTC(d.getUTCFullYear() + 1, 0, 1);
    parts.push(sel("line", { class: "plan-year", x1: x(m).toFixed(1), x2: x(m).toFixed(1), y1: pad.top - 10, y2: H - pad.bottom + 4 }));
    parts.push(sel("text", { class: "plan-axis", x: (x(m) + 5).toFixed(1), y: pad.top - 14, text: String(d.getUTCFullYear()) }));
    if (next >= to) break;
  }

  // Quarter ticks, quiet, just enough to judge distance.
  for (let m = from; m < to; m = addMonths(m, 3)) {
    const d = new Date(m);
    if (d.getUTCMonth() === 0) continue;
    parts.push(sel("text", { class: "plan-tick", x: x(m).toFixed(1), y: H - pad.bottom + 16, text: MONTH_SHORT[d.getUTCMonth()] }));
  }

  rows.forEach((r, i) => {
    const y = pad.top + i * ROW + ROW / 2;
    const start = Date.parse(`${r.nextFeasible.start}T00:00:00Z`);
    const end = start + (r.tripLength || 10) * DAY;
    const by = Date.parse(`${r.nextFeasible.bookBy}T00:00:00Z`);
    // Not "is the booking date past" - it never is, since the next feasible
    // window is chosen to be one you can still book. What is worth flagging is a
    // trip whose nearer window has already gone, pushing it a year out.
    const tone = r.nextFeasible.missedThisYear ? "late" : r.permits?.length ? "permit" : "ok";
    const delay = `${0.05 + i * 0.07}s`;

    parts.push(sel("text", { class: "plan-name", x: pad.left - 12, y: y + 4, text: shortName(r.destination) }));
    // The runway: from the booking date to the trip.
    parts.push(sel("line", {
      class: `plan-lead ${tone}`, x1: x(Math.max(by, from)).toFixed(1), x2: x(start).toFixed(1), y1: y, y2: y,
      style: `animation-delay:${delay}`,
    }));
    parts.push(sel("circle", {
      class: `plan-by ${tone}`, cx: x(Math.max(by, from)).toFixed(1), cy: y, r: 3.5,
      style: `animation-delay:${delay}`,
    }));
    parts.push(sel("rect", {
      class: `plan-trip ${tone}`, x: x(start).toFixed(1), y: y - 7,
      width: Math.max(5, x(end) - x(start)).toFixed(1), height: 14, rx: 3,
      style: `animation-delay:${delay}`,
    }, sel("title", { text: `${r.destination} — book by ${r.nextFeasible.bookBy}` })));
  });

  // Today, over the top of everything.
  parts.push(sel("line", { class: "plan-now", x1: x(now).toFixed(1), x2: x(now).toFixed(1), y1: pad.top - 10, y2: H - pad.bottom + 4 }));
  parts.push(sel("text", { class: "plan-now-label", x: x(now).toFixed(1), y: H - pad.bottom + 16, text: "now" }));

  return sel("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart-svg plan-chart", role: "img",
    "aria-label": `When each of ${rows.length} trips can run, and when each has to be booked` }, ...parts);
}

// Enough of a destination to recognise, without the parentheticals.

// Several plans and no sense of which comes first. The calendar half is worked
// out on the server - season plus the longest booking lead gives the earliest
// date each one could still run - and the reasons are written on top of it.
function renderOrder(host) {
  const planned = state.trips.filter((t) => t.status === "planned");
  if (planned.length < 2) {
    host.append(el("div", { class: "empty" },
      el("p", { text: "Plan a second trip and there'll be an order worth working out." })
    ));
    return;
  }

  const body = el("div");
  const build = async (btn) => {
    btn.disabled = true;
    const slot = clear($("#order-working"));
    const stop = new AbortController();
    slot.append(state.hasKey ? longSpinner("Working out the order — about half a minute.", () => stop.abort()) : spinner("Sorting by date…"));
    try {
      const { order } = await api("/trips/order", "POST", undefined, { signal: stop.signal });
      state.tripOrder = order;
      clear(slot);
      draw();
    } catch (err) {
      // Stopped: whatever order there was before is still there.
      if (wasCancelled(err)) clear(slot);
      else clear(slot).append(banner(err.message, "error"));
    } finally {
      btn.disabled = false;
    }
  };

  const draw = () => {
    clear(body);
    const order = state.tripOrder;
    if (!order) {
      body.append(el("div", { class: "empty" },
        el("p", { text: "Work out which of these to do first, and which belong in the same journey." }),
        el("button", { class: "btn", text: "Put them in order", onclick: (e) => build(e.target) })
      ));
      return;
    }

    body.append(el("div", { class: "order-head" },
      el("h2", { text: order.headline || "In order" }),
      order.reading ? el("p", { class: "muted", text: order.reading }) : null,
      // The date is the earliest the season and the booking lead allow, which is
      // not the same as when you will go: three trips wanting one September get
      // one each, and the order says which year. Without this the column and the
      // reason beside it appear to contradict each other.
      el("p", { class: "order-note", text: "The earliest each trip's season and bookings allow." })
    ));
    if (order.waiting) body.append(el("div", { class: "order-waiting", text: order.waiting }));

    // The same answer as a picture: two years of calendar with every trip on it.
    const chart = planChart(order.ranked);
    if (chart) body.append(el("figure", { class: "plan-wrap" },
      chart,
      el("figcaption", {},
        el("span", { class: "key ok" }, "window"),
        el("span", { class: "key permit" }, "needs a permit"),
        el("span", { class: "key late" }, "slipped a year"),
        el("span", { class: "key-note", text: "the line is how long you have to book it" })
      )
    ));

    const list = el("ol", { class: "order-list" });
    for (const r of order.ranked || []) {
      const next = r.nextFeasible;
      list.append(el("li", { class: "order-row" },
        el("div", { class: "order-when" },
          el("i", { text: "earliest" }),
          el("b", { class: next?.missedThisYear ? "slipped" : "", text: whenLabel(next) }),
          next ? el("span", { text: `book by ${next.bookBy}` }) : null
        ),
        el("div", { class: "order-what" },
          el("div", { class: "order-name", text: tripName(r) }),
          r.why ? el("p", { class: "order-why", text: r.why }) : null,
          el("div", { class: "order-tags" },
            r.permits?.length ? el("span", { class: "flag permit", text: `${r.permits.length} permit${r.permits.length === 1 ? "" : "s"}` }) : null,
            r.overdue ? el("span", { class: "flag late", text: `${r.overdue} overdue` }) : null,
            next?.missedThisYear ? el("span", { class: "flag late", text: "this year has gone" }) : null,
            r.pairWith ? el("span", { class: "flag", text: `pairs with ${(order.ranked.find((x) => x.id === r.pairWith) || {}).destination?.split(/[,—]/)[0] || "another"}` }) : null
          )
        )
      ));
    }
    body.append(list);
    body.append(el("div", { class: "row", style: "margin-top:18px" },
      el("button", { class: "btn ghost", text: "Work it out again", onclick: (e) => build(e.target) })
    ));
  };

  host.append(el("div", { id: "order-working" }), body);
  draw();
}

// --- the weekends ------------------------------------------------------------
//
// The year ahead is the long view. This is the other end of it, and the end
// that comes up most often: it is Thursday, you are not going anywhere, and
// there are two days coming that could be something.
//
// It is the one thing here that cannot work without knowing where you live,
// because a weekend is defined by how far it is from home and nothing else.

const STRETCH = {
  easy: "a day out, with time spare",
  full: "both days, properly used",
  big: "out Friday night, back late Sunday",
};


function renderWeekends(host) {
  const body = el("div");
  const weekends = state.weekends;

  const work = async (button, count) => {
    button.disabled = true;
    button.textContent = "Looking…";
    // Said above the last answer, not in place of it: a call that fails used
    // to leave nothing but the error where the weekends had been.
    const note = el("p", { class: "muted", text:
      `Going through what is within a few hours of ${state.home?.name || "home"}, weekend by weekend.` });
    body.querySelectorAll(":scope > .banner.error").forEach((b) => b.remove()); // the last failure, not every one
    body.prepend(note);
    try {
      const out = await api("/weekends", "POST", { weekends: count });
      state.weekends = out.weekends;
      renderTrips();
      return;
    } catch (err) {
      note.replaceWith(banner(weekends?.weekends?.length ? `${err.message} The last answer is still below.` : err.message, "error"));
      if (!state.home) body.prepend(el("p", { class: "muted", text:
        "Right-click the place you live on the map and choose to make it home." }));
    }
    button.disabled = false;
    button.textContent = weekends ? "Work them out again" : "Fill in my weekends";
  };

  if (weekends?.weekends?.length) {
    if (weekends.reading) body.append(el("p", { class: "year-reading", text: weekends.reading }));
    body.append(el("p", { class: "muted weekend-count", text:
      `${weekends.weekends.length} of the next ${weekends.looked}, from ${weekends.from}. ${weekends.looked - weekends.wereFree} already spoken for.` }));

    const list = el("ol", { class: "year-list" });
    for (const w of weekends.weekends) {
      const links = el("div", { class: "year-links" });
      if (w.directions) links.append(el("a", { class: "btn ghost small", href: w.directions, target: "_blank", rel: "noreferrer", text: "Directions" }));
      if (w.stay) links.append(el("a", { class: "btn ghost small", href: w.stay, target: "_blank", rel: "noreferrer", text: `Somewhere in ${shortName(w.goingTo)}` }));

      const facts = el("dl", { class: "year-facts" });
      const fact = (label, value) => {
        if (!value) return;
        facts.append(el("dt", { text: label }), el("dd", { text: value }));
      };
      fact("Getting there", w.hours);
      fact("The two days", w.doing);
      fact("The night", w.night);

      list.append(el("li", { class: `year-slot weekend ${w.stretch}` },
        el("div", { class: "year-head" },
          el("span", { class: "year-month", text: weekendDates(w) }),
          el("b", { text: w.name }),
          el("span", { class: "year-span", text: STRETCH[w.stretch] || w.stretch })
        ),
        w.why ? el("p", { class: "year-why", text: w.why }) : null,
        facts.children.length ? facts : null,
        links.children.length ? links : null
      ));
    }
    body.append(list);

    if (weekends.nearby) body.append(el("p", { class: "year-left" },
      el("b", { text: "Nearby, not yet · " }), weekends.nearby));

    const again = el("button", { class: "btn ghost", text: "Work them out again" });
    again.addEventListener("click", () => work(again, 6));
    const further = el("button", { class: "btn ghost", text: "Look further out" });
    further.addEventListener("click", () => work(further, 12));
    body.append(el("div", { class: "row", style: "margin-top:18px" }, again, further));
  } else {
    const go = el("button", { class: "btn", text: "Fill in my weekends" });
    go.addEventListener("click", () => work(go, 6));
    body.append(
      el("p", { class: "muted", text: "Something within a few hours of home for each free weekend." }),
      state.home
        ? el("p", { class: "muted weekend-home", text: `Measured from ${state.home.name}.` })
        : el("p", { class: "muted weekend-home", text: "No home set yet. Right-click where you live on the map and make it home." }),
      el("div", { class: "row", style: "margin-top:14px" }, go)
    );
  }

  host.append(body);
}

// --- the year ahead ----------------------------------------------------------
//
// A wish list is silently seasonal. This lays the months out and puts
// something in the ones worth going somewhere, around what is already booked
// and around the dates that do not move.
//
// It cannot know what a flight costs and does not pretend to. What it can do
// is hand over the search with the airports and the month already in it.

function renderYear(host) {
  const body = el("div");
  const year = state.year;

  const work = async (button, months) => {
    button.disabled = true;
    button.textContent = "Working it out…";
    const note = el("p", { class: "muted", text:
      "Going through the map a month at a time: what each place is like then, what is already booked, and what the dates will not let you move." });
    body.querySelectorAll(":scope > .banner.error").forEach((b) => b.remove()); // the last failure, not every one
    body.prepend(note);
    try {
      const out = await api("/year", "POST", { months });
      state.year = out.year;
      renderTrips();
      return;
    } catch (err) {
      note.replaceWith(banner(year?.slots?.length ? `${err.message} The last answer is still below.` : err.message, "error"));
    }
    button.disabled = false;
    button.textContent = year ? "Work it out again" : "Lay out the year";
  };

  if (year?.slots?.length) {
    if (year.reading) body.append(el("p", { class: "year-reading", text: year.reading }));
    if (year.needsHome) body.append(el("p", { class: "muted year-nohome", text:
      "No home is set, so there are no flight searches. Right-click somewhere on the map and make it home." }));

    const list = el("ol", { class: "year-list" });
    for (const slot of year.slots) {
      const links = el("div", { class: "year-links" });
      if (slot.flights) links.append(el("a", { class: "btn ghost small", href: slot.flights, target: "_blank", rel: "noreferrer", text: "Flights" }));
      if (slot.stay) links.append(el("a", { class: "btn ghost small", href: slot.stay, target: "_blank", rel: "noreferrer", text: `Stays in ${shortName(slot.stayIn)}` }));

      const facts = el("dl", { class: "year-facts" });
      const fact = (label, value) => {
        if (!value) return;
        facts.append(el("dt", { text: label }), el("dd", { text: value }));
      };
      fact("Weather", slot.weather);
      fact("Holidays", slot.holidays);
      fact("Worth doing", slot.doing);
      fact("Book", slot.book);

      list.append(el("li", { class: `year-slot${slot.isEvent ? " is-event" : ""}` },
        el("div", { class: "year-head" },
          el("span", { class: "year-month", text: slot.monthName }),
          el("b", { text: slot.name }),
          slot.dates ? el("span", { class: "year-dates", text: slot.dates }) : null,
          slot.span ? el("span", { class: "year-span", text: slot.span }) : null,
          slot.isEvent ? el("span", { class: "year-tag", text: "dated" }) : null,
          !slot.onYourList ? el("span", { class: "year-tag new", text: "not on your map" }) : null
        ),
        slot.why ? el("p", { class: "year-why", text: slot.why }) : null,
        facts.children.length ? facts : null,
        links.children.length ? links : null
      ));
    }
    body.append(list);

    if (year.leftOut) body.append(el("p", { class: "year-left" },
      el("b", { text: "Left out · " }), year.leftOut));

    const again = el("button", { class: "btn ghost", text: "Work it out again" });
    again.addEventListener("click", () => work(again, 12));
    const longer = el("button", { class: "btn ghost", text: "Eighteen months" });
    longer.addEventListener("click", () => work(longer, 18));
    body.append(el("div", { class: "row", style: "margin-top:18px" },
      again, longer,
      el("span", { class: "muted", text: `From ${year.from} through ${year.through}` })
    ));
  } else {
    const go = el("button", { class: "btn", text: "Lay out the year" });
    go.addEventListener("click", () => work(go, 12));
    body.append(
      el("p", { class: "muted", text: "The next twelve months, and which trip belongs in each." }),
      el("div", { class: "row", style: "margin-top:14px" }, go)
    );
  }

  host.append(body);
}

// --- who is actually up for it -----------------------------------------------
//
// The hard part of a trip with other people is not where, it is which of them
// meant it. This reads a conversation you paste in and sorts the people in it
// by how far past saying it they got.
//
// It reads what you paste and nothing else. The app does not go looking
// through Messages or WhatsApp, which is a deliberate choice and not a
// missing feature: a thread you chose beats a database you forgot you had.

export const FIRMNESS = {
  planning: { label: "Planning it", rank: 0 },
  keen: { label: "Keen", rank: 1 },
  mentioned: { label: "Mentioned it", rank: 2 },
};

function crewBox() {
  const box = el("div", { class: "box crewbox" });
  const body = el("div");

  const draw = () => {
    clear(body);
    const crew = state.crew;

    const area = el("textarea", {
      class: "crew-paste", rows: crew ? 2 : 4,
      placeholder: "Paste a group chat, a thread, a few messages…",
    });
    const read = el("button", { class: crew ? "btn ghost" : "btn", text: crew ? "Read another" : "Read it" });

    read.addEventListener("click", async () => {
      const text = area.value.trim();
      if (!text) return;
      read.disabled = true;
      read.textContent = "Reading…";
      try {
        const out = await api("/crew", "POST", { text });
        state.crew = out.crew;
        draw();
      } catch (err) {
        body.append(banner(err.message, "error"));
        read.disabled = false;
        read.textContent = crew ? "Read another" : "Read it";
      }
    });

    if (crew?.people?.length || crew?.reading) {
      if (crew.reading) body.append(el("p", { class: "crew-reading", text: crew.reading }));
      if (crew.together) body.append(el("p", { class: "crew-together" },
        el("b", { text: "Together · " }), crew.together));

      const list = el("div", { class: "crew-list" });
      const sorted = [...(crew.people || [])].sort(
        (a, b) => (FIRMNESS[a.firmness]?.rank ?? 9) - (FIRMNESS[b.firmness]?.rank ?? 9)
      );
      for (const person of sorted) {
        list.append(el("div", { class: `crew-row ${person.firmness}` },
          el("div", { class: "crew-head" },
            el("b", { text: person.who }),
            el("span", { class: "crew-firm", text: FIRMNESS[person.firmness]?.label || person.firmness }),
            person.when ? el("span", { class: "crew-when", text: person.when }) : null
          ),
          person.upFor ? el("p", { class: "crew-for", text: person.upFor }) : null,
          person.blockers ? el("p", { class: "crew-block", text: `Said it depends on: ${person.blockers}` }) : null,
          // The quote is here so you can see what this was built on.
          person.said ? el("blockquote", { class: "crew-said", text: person.said }) : null
        ));
      }
      if (sorted.length) body.append(list);
      else body.append(el("p", { class: "muted", text: "Nobody in that one said anything about going anywhere." }));

      body.append(el("div", { class: "row", style: "margin-top:14px" },
        area, read,
        el("button", { class: "btn ghost", text: "Forget it", onclick: async () => {
          await api("/crew", "DELETE");
          state.crew = null;
          draw();
        } })
      ));
      return;
    }

    body.append(
      el("p", { class: "muted", text: "Paste a group chat to see who's really up for it." }),
      howTo("What it reads", "Only what you paste. It never looks through Messages or WhatsApp itself."),
      el("div", { class: "row", style: "margin-top:12px" }, area, read)
    );
  };

  draw();
  box.append(el("div", { class: "course-head" }, el("h3", { text: "Who's actually up for it" })), body);
  return box;
}

export function renderTrips() {
  const host = clear($("#trips-list"));
  const tab = (key, label) =>
    el("button", {
      class: tripsTab === key ? "on" : "",
      text: label,
      onclick: () => { tripsTab = key; editingPast = null; renderTrips(); },
    });
  // Trips the app put in front of you and trips you went looking for are different
  // things, and reading them in one list made both harder to scan.
  // Set-aside trips leave both lists rather than cluttering the one they
  // happened to come from.
  const live = state.trips.filter((t) => !t.archivedAt);
  const archived = state.trips.filter((t) => t.archivedAt);
  // One list. "Suggested" and "Your own" split trips by how each was started,
  // which is the one thing nobody remembers when looking for one.
  if (tripsTab === "described") tripsTab = "planned";

  const tabs = el("div", { class: "seg" },
    tab("planned", `Planned · ${live.length}`),
    tab("taken", `Taken · ${state.pastTrips.length}`)
  );
  // Only once there is something in it: an empty tab is a question nobody asked.
  if (archived.length) tabs.append(tab("archived", `Set aside · ${archived.length}`));
  // The lists are things you have; these are ways of laying plans out. Side by
  // side as five tabs they read as one kind of thing, and wrapped on a phone.
  const views = { list: "Trips", compare: "Side by side", order: "In order", weekends: "Weekends", year: "The year ahead" };
  const pick = el("select", { "aria-label": "Show" },
    Object.entries(views).map(([key, label]) => el("option", { value: key, text: label })));
  pick.value = views[tripsTab] && tripsTab !== "list" ? tripsTab : "list";
  pick.addEventListener("change", () => {
    tripsTab = pick.value === "list" ? "planned" : pick.value;
    editingPast = null;
    renderTrips();
  });
  host.append(el("div", { class: "trips-switch" }, tabs,
    el("label", { class: "trips-view" }, el("span", { class: "muted", text: "Show" }), pick)));

  // Who is coming belongs beside the trips themselves, not over the top of the
  // year or the ordering, which are about when rather than who.
  // Only once there is a crew: before that they were two boxes and a textarea
  // over every list of trips, for something not yet used. One line offers it.
  const due = tripsTab === "planned" ? dueBox() : null;
  if (due) host.append(due);
  const stale = tripsTab === "planned" ? untouchedBox(live) : null;
  if (stale) host.append(stale);
  if (tripsTab === "planned" && state.hasKey && live.filter((t) => t.status === "planned").length > 1) host.append(acrossBox());
  if (tripsTab === "planned") { const fits = feedFitsBox(); if (fits) host.append(fits); }
  if (tripsTab === "planned") { const duel = thisOrThatBox(live); if (duel) host.append(duel); }
  if (tripsTab !== "year" && tripsTab !== "order" && tripsTab !== "weekends" && tripsTab !== "compare") {
    if (state.crew?.people?.length) host.append(nudgesBox(), crewBox());
    else {
      const offer = el("button", { class: "linklike", text: "Who's coming? Paste a group chat and it works out who is up for what." });
      const slot = el("div", { class: "crew-offer" }, offer);
      offer.addEventListener("click", () => slot.replaceWith(crewBox()));
      host.append(slot);
    }
  }

  if (tripsTab === "compare") renderCompare(host, live);
  else if (tripsTab === "weekends") renderWeekends(host);
  else if (tripsTab === "year") renderYear(host);
  else if (tripsTab === "order") renderOrder(host);
  else if (tripsTab === "taken") renderTaken(host);
  else if (tripsTab === "archived") renderPlanned(host, archived, false, true);
  else renderPlanned(host, live, false);
}

/**
 * The plans next to each other, to choose between.
 *
 * Ten plans had no date, and the only way to weigh them was to open each and
 * remember the last: how long, what it costs, how far, how much to arrange.
 * "Which one next?" orders them by when; this lays out what. A row opens the
 * trip; a column heading sorts by it, and again the other way.
 */
// Kept between visits and launches: a table sorted by cost should come back so.
let compareBy = (() => {
  try { const k = JSON.parse(localStorage.getItem("pf-compare-by") || "null"); if (k?.key && (k.dir === 1 || k.dir === -1)) return k; } catch {}
  return { key: "when", dir: 1 };
})();
// The first number in a cost as written - "about 2,400 EUR" - for sorting
// only; the cell shows the words, since currencies differ between plans.
const firstNumber = (v) => {
  const m = /\d[\d,.]*/.exec(String(v || ""));
  return m ? Number(m[0].replace(/,/g, "")) : null;
};
// In the units the map is set to, as the schedule does.
const temp = (c) => (unitChoice() === "mi" ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`);

/**
 * Side by side's filters: a month it could go in, no permits, under a cost in
 * the table's currency, and within so many hours of home. The questions
 * "Ask across your plans" takes to the model, for the ones the plans' own
 * data can answer - which, with the key turned away, is all of them.
 */
let compareFilter = { month: "", noPermits: false, under: "", hours: "" };

const FILTER_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Whether a plan passes the filters. A plan whose answer isn't known passes, said as unknown rather than hidden. */
function planPasses(t, f, { when, cost }) {
  if (f.month) {
    const on = when(t);
    const inMonth = on ? FILTER_MONTHS[Number(on.slice(5, 7)) - 1] === f.month : false;
    const inSeason = new RegExp(`\\b${f.month}\\b`, "i").test(t.season || "");
    if (!inMonth && !inSeason) return false;
  }
  if (f.noPermits && (t.permits || 0) > 0) return false;
  if (f.under) {
    const c = cost(t);
    if (c && c.lo > Number(f.under)) return false;
  }
  if (f.hours) {
    const g = travelGuess(t.fromHomeKm);
    if (g && g.hours > Number(f.hours)) return false;
  }
  return true;
}

function filterRow(of, showing) {
  const month = el("select", { "aria-label": "A month it could go in" },
    el("option", { value: "", text: "Any month" }), FILTER_MONTHS.map((m) => el("option", { value: m, text: m, selected: compareFilter.month === m })));
  const permits = el("input", { type: "checkbox", checked: compareFilter.noPermits });
  const under = el("input", { type: "number", min: "0", step: "100", class: "filter-num", placeholder: "any", value: compareFilter.under, "aria-label": "Costing less than" });
  const hours = el("select", { "aria-label": "Within so many hours of home" },
    el("option", { value: "", text: "any distance" }), [4, 8, 12, 16, 24].map((h) => el("option", { value: String(h), text: `within ${h} h`, selected: compareFilter.hours === String(h) })));
  const apply = () => {
    compareFilter = { month: month.value, noPermits: permits.checked, under: under.value, hours: hours.value };
    renderTrips();
  };
  month.addEventListener("change", apply);
  permits.addEventListener("change", apply);
  hours.addEventListener("change", apply);
  under.addEventListener("change", apply);
  const any = compareFilter.month || compareFilter.noPermits || compareFilter.under || compareFilter.hours;
  return el("div", { class: "row compare-filters" },
    month,
    el("label", { class: "muted" }, permits, " no permits"),
    el("label", { class: "muted" }, "under ", under),
    hours,
    any ? el("span", { class: "muted", text: `${showing} of ${of}` }) : null,
    any ? el("button", { class: "linklike", text: "Clear", onclick: () => { compareFilter = { month: "", noPermits: false, under: "", hours: "" }; renderTrips(); } }) : null);
}

/** Each plan's usual weather once asked this session: undefined while asking, null with none. */
const climates = new Map();

/** The day's rates once fetched this session: undefined before asking, null with none. */
let fx;
let asking = null;
/** The day's rates, asked for once a session and shared with the plan page. */
export function ratesNow() {
  if (fx !== undefined) return Promise.resolve(fx);
  asking ||= api("/rates").then((r) => (fx = r.fx || null)).catch(() => (fx = null));
  return asking;
}
const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "JPY", "DKK", "NOK", "SEK", "ISK"];
export function compareCurrency() {
  let kept = null;
  try { kept = localStorage.getItem("pf-currency"); } catch {}
  return kept && CURRENCIES.includes(kept) ? kept : homeCurrency(state.home?.name || state.life?.livesIn);
}

function renderCompare(host, trips) {
  const plans = trips.filter((t) => t.status === "planned");
  if (plans.length < 2) {
    host.append(el("p", { class: "muted", text: "Side by side needs two planned trips." }));
    return;
  }
  const when = (t) => t.departure || t.suggestedDeparture?.date || null;
  // Each plan's estimate, in one currency at the day's rate; as written when
  // there is no rate, or the estimate names no currency.
  const to = compareCurrency();
  if (fx === undefined) ratesNow().then((r) => { if (r && tripsTab === "compare") renderTrips(); });
  const inOne = (t) => convertCost(parseCost(t.budgetTotal), fx, to);
  const costCell = (t) => {
    const c = inOne(t);
    if (!c) return t.budgetTotal || t.budgetBand || "–";
    return el("span", { title: t.budgetTotal, text: costText(c) });
  };
  // What the weather usually is over each plan's days, asked for once per
  // plan per session and drawn when it has all come back. One at a time: the
  // weather service turned away six of eleven asked for at once (429).
  const unasked = plans.filter((t) => !climates.has(t.id));
  if (unasked.length) {
    for (const t of unasked) climates.set(t.id, undefined);
    (async () => {
      const busy = [];
      const ask = async (t) => {
        try {
          const r = await api(`/trips/${t.id}/climate`);
          climates.set(t.id, r.climate);
          return Boolean(r.busy);
        } catch { climates.set(t.id, null); return false; }
      };
      for (const t of unasked) if (await ask(t)) busy.push(t);
      if (tripsTab === "compare") renderTrips();
      // Turned away for asking too much at once: once more, a little later.
      if (!busy.length) return;
      await new Promise((r) => setTimeout(r, 30_000));
      for (const t of busy) await ask(t);
      if (tripsTab === "compare") renderTrips();
    })();
  }
  const weatherCell = (t) => {
    const c = climates.get(t.id);
    if (c === undefined) return el("span", { class: "muted", text: "…" });
    if (!c) return "–";
    return el("span", { title: `${c.kind === "forecast" ? "Forecast" : "Ten years of records"} at ${c.at}, from ${shortDate(c.from)}` },
      `${temp(c.high)} / ${temp(c.low)}`, el("br"), el("span", { class: "muted", text: `${c.summary}, rain ${c.rainDays} days in 10` }));
  };
  const cols = [
    { key: "name", label: "Plan", sort: (t) => tripName(t).toLowerCase(), cell: (t) => el("b", { text: tripName(t) }) },
    { key: "days", label: "Days", num: true, sort: (t) => t.tripLength, cell: (t) => {
      if (!t.tripLength) return "–";
      // More days than the time off they said they have, said so.
      const have = leaveDays(state.life?.leave);
      return have && t.tripLength > have
        ? el("span", { class: "over-leave", title: `Longer than the ${have} days off you said you have` }, String(t.tripLength), " ⚑")
        : String(t.tripLength);
    } },
    { key: "when", label: "When", sort: when, cell: (t) => t.departure ? `Leaving ${shortDate(t.departure)}`
      : t.suggestedDeparture ? `Could leave ${shortDate(t.suggestedDeparture.date)}` : (t.season || "–") },
    { key: "cost", label: "Cost, all in", num: true, sort: (t) => inOne(t)?.lo ?? (fx ? null : firstNumber(t.budgetTotal)), cell: costCell },
    { key: "weather", label: "Weather", num: true, sort: (t) => climates.get(t.id)?.high ?? null, cell: weatherCell },
    { key: "far", label: "From home", num: true, sort: (t) => t.fromHomeKm, cell: (t) => {
      if (t.fromHomeKm == null) return "–";
      const g = travelGuess(t.fromHomeKm);
      return el("span", { title: "A rough guess from the distance: flying at about 800 km an hour with a change past 2,500 km. The booking links have real routes." },
        far(t.fromHomeKm), el("br"),
        el("span", { class: "muted", text: !g ? "" : g.drive ? `≈ ${g.hours} h driving` : `≈ ${g.hours} h, ${g.changes ? `${g.changes === 1 ? "a change" : "two changes"}` : "direct"}` }));
    } },
    { key: "bases", label: "Bases", num: true, sort: (t) => t.bases, cell: (t) => t.bases ? String(t.bases) : "–" },
    { key: "permits", label: "Permits", num: true, sort: (t) => t.permits || 0, cell: (t) => t.permits ? String(t.permits) : "none" },
    { key: "book", label: "To book", num: true, sort: (t) => (t.bookings || 0) - (t.booked || 0), cell: (t) => String((t.bookings || 0) - (t.booked || 0)) },
  ];
  const col = cols.find((c) => c.key === compareBy.key) || cols[2];
  // Nothing known sorts last whichever way round.
  // The filters, answered from the plans themselves: no key, no model.
  const shown = plans.filter((t) => planPasses(t, compareFilter, { when, cost: inOne }));
  const sorted = [...shown].sort((a, b) => {
    const x = col.sort(a), y = col.sort(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * compareBy.dir;
  });
  const head = el("tr", {}, cols.map((c) => {
    const on = c.key === col.key;
    const b = el("button", { class: "linklike", type: "button", text: c.label });
    b.addEventListener("click", () => {
      compareBy = { key: c.key, dir: on ? -compareBy.dir : 1 };
      try { localStorage.setItem("pf-compare-by", JSON.stringify(compareBy)); } catch {}
      renderTrips();
      /** @type {HTMLElement} */ (document.querySelector(`.compare th[data-key="${c.key}"] button`))?.focus();
    });
    return el("th", { scope: "col", class: c.num ? "num" : "", "data-key": c.key,
      "aria-sort": on ? (compareBy.dir > 0 ? "ascending" : "descending") : "none" }, b, on ? (compareBy.dir > 0 ? " ↑" : " ↓") : "");
  }));
  const rows = sorted.map((t) => {
    const tr = el("tr", { class: "compare-row" }, cols.map((c, i) => i === 0
      ? el("th", { scope: "row" }, el("button", { class: "linklike", type: "button", onclick: () => openTripById(t.id).catch(report) }, c.cell(t)))
      : el("td", { class: c.num ? "num" : "" }, c.cell(t))));
    return tr;
  });
  const pick = el("select", { "aria-label": "Show costs in" },
    CURRENCIES.map((c) => el("option", { value: c, text: c, selected: c === to })));
  pick.addEventListener("change", () => {
    try { localStorage.setItem("pf-currency", pick.value); } catch {}
    renderTrips();
    /** @type {HTMLElement} */ (document.querySelector(".compare select"))?.focus();
  });
  const said = fx
    ? `Costs are each plan's own estimate, in ${to} at the ECB rate of ${shortDate(fx.date)}; hover one for its own words. Some include flights and some don't.`
    : "Costs are each plan's own estimate, in its own currency: the day's rates couldn't be fetched.";
  host.append(el("div", { class: "compare" },
    el("div", { class: "row compare-head", style: "gap:10px;align-items:center;margin-bottom:8px" },
      el("label", { class: "muted" }, "Costs in ", pick),
      filterRow(plans.length, shown.length),
      el("span", { class: "muted", text: `${said} Distance is to the first place you sleep.` })),
    el("div", { class: "compare-scroll" }, el("table", {}, el("thead", {}, head), el("tbody", {}, rows))),
    yearLine()));
  // What the year's plans come to, together: each plan only ever said its own.
  function yearLine() {
    const sum = yearTotal(plans, { fx, to, today: localDay(), when, cost: (t) => parseCost(t.budgetTotal) });
    if (!sum) return null;
    const range = sum.lo === sum.hi ? sum.lo.toLocaleString("en-US") : `${sum.lo.toLocaleString("en-US")}–${sum.hi.toLocaleString("en-US")}`;
    return el("p", { class: "compare-total" },
      el("b", { text: `≈ ${range} ${sum.cur}` }),
      ` for the ${plural(sum.counted, "plan", "plans")} dated or offered in the next twelve months, if you did every one`,
      sum.unknown ? `, and ${plural(sum.unknown, "more", "more")} whose cost couldn't be read` : "",
      ".");
  }
}

/**
 * The feed's three best fits now, where plans are made. Plans come from
 * Describe and from here; the feed had 66 cards and two reactions since
 * September, so what it found was mostly never seen. Each opens as a plan.
 */
/**
 * "This or that": the undated plans two at a time, keeping one each time,
 * until one is left. Ten of eleven finished plans had no date and none had a
 * booking; weighing ten at once is what didn't happen. No key needed. The
 * list then follows your order, and your pick is offered its dates.
 */
function thisOrThatBox(live) {
  const undated = live.filter((t) => t.status === "planned" && !t.departure && !t.archivedAt);
  if (undated.length < 3) return null;
  const mine = state.myOrder;
  const box = el("div", { class: "box trip-ask-row this-or-that" });
  const ids = undated.map((t) => t.id);
  const byId = new Map(undated.map((t) => [t.id, t]));
  const pick = mine?.ids?.find((id) => byId.has(id));
  const start = el("button", { class: mine ? "btn ghost small" : "btn small", text: mine ? "Pick again" : "Start" });
  start.addEventListener("click", () => duel(box, ids, byId));
  box.append(el("p", { class: "trip-ask-line" },
    el("b", { text: "This or that" }),
    el("span", { class: "muted", text: pick
      ? ` Your pick: ${tripName(byId.get(pick))}. The list below follows your order; give your pick a date and its bookings come up in Book soon.`
      : ` Can't choose? See the ${undated.length} undated plans two at a time and keep one: about ${undated.length - 1} picks, and the list follows your order.` })),
    el("div", { class: "row" }, start, pick ? el("button", { class: "btn small", text: `Open ${tripName(byId.get(pick))}`, onclick: () => openTripById(pick).catch(report) }) : null));
  return box;
}

function duel(box, ids, byId) {
  // Soonest it could go first, so the first pairs are the ones most pressing.
  const order = [...ids].sort((a, b) => String(byId.get(a).suggestedDeparture?.date || "9").localeCompare(String(byId.get(b).suggestedDeparture?.date || "9")));
  /** @type {{ a: string, b: string, won: string }[]} */
  const duels = [];
  const save = async () => {
    try {
      const res = await api("/trips/my-order", "POST", { ids: duelOrder(order, duels), picks: duels.length });
      state.myOrder = res.myOrder;
    } catch (err) { report(err); }
    renderTrips();
  };
  const side = (t, other) => {
    const offer = t.suggestedDeparture;
    const facts = [t.tripLength ? plural(t.tripLength, "day", "days") : "", t.budgetBand || "", t.season || ""].filter(Boolean).join(" · ");
    const keep = el("button", { class: "btn", text: "This one" });
    keep.addEventListener("click", () => { duels.push({ a: t.id, b: other.id, won: t.id }); draw(); });
    return el("div", { class: "duel-side" },
      el("b", { text: tripName(t) }),
      t.headline ? el("p", { class: "duel-headline", text: t.headline }) : null,
      facts ? el("p", { class: "muted", text: facts }) : null,
      offer ? el("p", { class: "muted", text: `Could leave ${shortDate(offer.date)}` }) : null,
      keep);
  };
  const draw = () => {
    const next = nextDuel(order, duels);
    if (!next) { save(); return; }
    const [a, b] = next.map((id) => byId.get(id));
    clear(box).append(
      el("p", { class: "trip-ask-line" }, el("b", { text: "This or that" }),
        el("span", { class: "muted", text: ` Pick ${duels.length + 1} of ${order.length - 1}. Which would you rather do?` })),
      el("div", { class: "duel" }, side(a, b), el("span", { class: "duel-or muted", text: "or" }), side(b, a)),
      el("div", { class: "row" },
        el("button", { class: "linklike", text: duels.length ? "Stop here and keep these picks" : "Not now", onclick: () => (duels.length ? save() : renderTrips()) })));
  };
  draw();
}

function feedFitsBox() {
  const picks = startingPoints(state.feed?.cards, { day: localDay(), fit: feedFitter(), count: 3 });
  if (!picks.length) return null;
  return el("div", { class: "box feed-fits" },
    el("p", { class: "trip-ask-line" }, el("b", { text: "From your feed" }),
      el("span", { class: "muted", text: " The three that fit best now: in season soon, and like the plans you've made." })),
    el("div", { class: "feed-fits-row" }, picks.map((c) => {
      const go = el("button", { type: "button", class: "feed-fit", title: c.oneLiner || c.name },
        el("span", { class: "start-photo" }, photoEl({ src: photoSrc(c.photo.id, 480), alt: "" })),
        el("span", { class: "start-name", text: c.name }),
        el("span", { class: "muted feed-fit-line", text: [c.idealLength, (c.bestMonths || []).slice(0, 3).join(", ")].filter(Boolean).join(" · ") }));
      go.addEventListener("click", async () => {
        go.disabled = true;
        try { await planFrom({ slug: c.slug }); } catch (err) { go.disabled = false; report(err); }
      });
      return go;
    })));
}

/** The last question asked across the plans this session, and its answer. */
let across = null;

/**
 * One question across every plan, answered from the plans themselves, with
 * the ones it rests on one click away. Kept for the session, not saved: the
 * plans change, and the answer with them.
 */
function acrossBox() {
  const box = el("details", { class: "box across" }, el("summary", {}, el("b", { text: "Ask across your plans" }),
    el("span", { class: "muted", text: " · which works in March, which has no permits, which is cheapest from home" })));
  const input = el("input", { type: "text", class: "survey-own", placeholder: "Which of these works in March without a permit?", "aria-label": "A question across all your plans", value: across?.question || "" });
  const go = el("button", { class: "btn ghost", text: "Ask" });
  const said = el("span", { class: "muted", style: "font-size:12px" });
  const out = el("div", { class: "across-answer" });
  const show = () => {
    clear(out);
    if (!across?.answer) return;
    out.append(el("p", { text: across.answer }),
      el("ul", { class: "plain" }, across.plans.map((p) => el("li", {},
        el("button", { class: "linklike", text: p.title, onclick: () => openTripById(p.id).catch(report) }),
        el("span", { class: "muted", text: ` — ${p.why}` })))));
  };
  const ask = async () => {
    const question = input.value.trim();
    if (!question) { said.textContent = "Ask something first."; input.focus(); return; }
    go.disabled = input.disabled = true;
    said.textContent = "Reading your plans — about ten seconds, under a cent.";
    try {
      across = { question, ...(await api("/trips/ask-across", "POST", { question })) };
      said.textContent = "";
      show();
      announce("Answered from your plans.");
    } catch (err) {
      said.textContent = report(err, { quiet: true });
    } finally {
      go.disabled = input.disabled = false;
      input.focus();
    }
  };
  go.addEventListener("click", ask);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") ask(); });
  if (across?.answer) box.open = true;
  show();
  box.append(el("div", { class: "row", style: "margin:10px 0;gap:10px;align-items:center" }, input, go, said), out);
  return box;
}

/**
 * Plans nothing has happened to in two months, offered to be set aside, each
 * ticked and untickable. Twelve were live with none dated and none set aside,
 * so the list read as twelve things in progress. Set aside is not deleted:
 * each comes back whole from the Set aside tab. "Not now" asks again in two
 * months.
 */
function untouchedBox(live) {
  const quiet = state.untouchedNotNow;
  if (quiet && Date.now() - Date.parse(quiet) < UNTOUCHED_DAYS * 86400000) return null;
  const old = untouchedPlans(live.filter((t) => t.status === "planned"), localDay());
  if (!old.length) return null;
  const picks = old.map((t) => {
    const tick = el("input", { type: "checkbox", checked: true, "data-id": t.id });
    return { t, tick, row: el("label", { class: "pack-item" }, tick,
      el("span", { text: tripName(t) }), el("span", { class: "muted", text: ` · nothing since ${shortDate(t.lastTouched.slice(0, 10))}` })) };
  });
  const go = el("button", { class: "btn ghost small", text: "Set aside" });
  // For good, or until a day: a plan for a season that isn't this one can
  // come back on its own when it might be.
  const howLong = el("select", { "aria-label": "For how long" },
    el("option", { value: "", text: "until I bring them back" }),
    [1, 3, 6, 12].map((n) => el("option", { value: String(n), text: n === 12 ? "for a year" : `for ${n === 1 ? "a month" : `${n} months`}` })));
  const later = el("button", { class: "linklike", text: "Not now" });
  const said = el("span", { class: "muted" });
  const box = el("div", { class: "box untouched" },
    el("h3", { text: `${plural(old.length, "plan", "plans")} untouched for two months` }),
    el("p", { class: "muted", text: "Not opened, rebuilt, dated or checked. Set aside, a plan leaves the list, the map and the picks, and comes back whole from Set aside." }),
    el("div", { class: "untouched-list" }, picks.map((p) => p.row)),
    el("div", { class: "row", style: "gap:12px;align-items:center;margin-top:10px" }, go, howLong, later, said));
  const count = () => {
    const n = picks.filter((p) => p.tick.checked).length;
    go.textContent = n ? `Set ${n === 1 ? "1 plan" : `${n} plans`} aside` : "Set aside";
    go.disabled = !n;
  };
  for (const p of picks) p.tick.addEventListener("change", count);
  count();
  later.addEventListener("click", () => {
    box.remove();
    api("/trips/untouched/not-now", "POST")
      .then((r) => { state.untouchedNotNow = r.untouchedNotNow; })
      .catch((err) => report(err));
  });
  go.addEventListener("click", async () => {
    const ids = picks.filter((p) => p.tick.checked).map((p) => p.t.id);
    go.disabled = true;
    said.textContent = "Setting aside…";
    try {
      const until = howLong.value ? monthsOn(Number(howLong.value)) : null;
      for (const id of ids) await api("/trips/archive", "POST", { id, until });
      await refresh();
      renderTrips();
      // One way back from here too, as removing anything else has.
      notice(`${plural(ids.length, "plan", "plans")} set aside, whole, under Set aside.`, { actions: [["Undo", async () => {
        try {
          for (const id of ids) await api("/trips/archive", "POST", { id, put: "back" });
          await refresh();
          renderTrips();
          announce(`${plural(ids.length, "plan", "plans")} back in the list.`);
        } catch (err) { report(err); }
      }]] });
    } catch (err) {
      said.textContent = report(err, { quiet: true });
      go.disabled = false;
    }
  });
  return box;
}

// What has to be booked soon across every trip, above the list of them. Each
// plan only ever showed its own, so you had to open the right one to find out.
function dueBox() {
  const due = state.due || [];
  if (!due.length) return null;
  const SHOWN = 2;
  return el("div", { class: "box due" },
    el("h3", { text: "Book soon" }),
    ...due.map((trip) => el("button", { class: "due-trip", onclick: () => openTripById(trip.tripId).catch(report) },
      el("span", { class: "due-title", text: trip.title }),
      ...trip.items.slice(0, SHOWN).map((b) => {
        const when = deadlineState(b.deadline);
        return el("span", { class: "due-row" },
          b.kind === "permit" ? el("span", { class: "tag-permit", text: "permit" }) : null,
          el("span", { class: "due-item", text: b.item }),
          el("b", { class: `book-by ${when.tone}`.trim(), text: when.text }));
      }),
      trip.items.length > SHOWN ? el("span", { class: "muted due-more", text: `and ${trip.items.length - SHOWN} more` }) : null
    )));
}

// The badges on a trip row. Overdue is the loud one - it means a window has
// already shut - with permits next, because those are the ones with no
// substitute. A trip with nothing outstanding says nothing at all.
function tripFlags(t) {
  const flags = [];
  if (t.overdue) flags.push(el("span", { class: "flag late", text: `${t.overdue} overdue` }));
  if (t.permits) flags.push(el("span", { class: "flag permit", text: `${t.permits} permit${t.permits === 1 ? "" : "s"}` }));
  if (!t.overdue && t.bookings && t.booked === t.bookings)
    flags.push(el("span", { class: "flag done", text: "all booked" }));
  else if (!t.overdue && t.booked)
    flags.push(el("span", { class: "flag", text: `${t.booked}/${t.bookings} booked` }));
  // Nothing booked yet was the one state that said nothing at all.
  else if (!t.overdue && t.bookings)
    flags.push(el("span", { class: "flag", text: `${t.bookings} to book` }));
  // Set aside until a day: when it comes back on its own.
  if (t.backOn) flags.push(el("span", { class: "flag", text: `back ${shortDate(t.backOn)}` }));
  // Two plans for the same ground were two rows that never mentioned each other.
  for (const o of (t.sameGround || []).slice(0, 1))
    flags.push(el("span", { class: "flag", title: `${o.title} stays on the same ground`, text: `same ground as ${shortName(o.title)}` }));
  return flags;
}

// Trips arrive without a picture, and a list of names is a filing cabinet. The
// cover is fetched once, in the background, one at a time so a page of trips
// doesn't open ten connections to Wikimedia at once. Failures stay silent: a
// missing photograph is not worth an error message.
let coverRun = null;
// Trips asked about this session and found to have no picture. Asked again
// on every draw of the list, they were a failed request each, every time.
const noCover = new Set();

function fillCovers(trips) {
  const missing = trips.filter((t) => !t.cover && t.status === "planned" && !noCover.has(t.id));
  if (!missing.length || coverRun) return;
  coverRun = (async () => {
    for (const t of missing) {
      try {
        const { trip } = await api(`/trips/${t.id}/photos`, "POST", { only: "cover" });
        const id = (trip.photos || [])[0]?.id;
        if (!id) { noCover.add(t.id); continue; }
        t.cover = id;
        // Only touch the row that just got its picture.
        for (const row of document.querySelectorAll(`.trip-row[data-trip="${t.id}"]`)) {
          if (row.querySelector(".trip-cover")) continue;
          row.classList.add("has-cover");
          const img = photoEl({ class: "trip-cover", src: photoSrc(id, 480), alt: "" });
          img.addEventListener("load", () => img.classList.add("in"), { once: true });
          (row.querySelector(".trip-photo") || row).prepend(img);
        }
      } catch (err) {
        // Nothing found for this one is permanent and harmless - a long
        // destination like "Værøy, Lofoten, Norway (with Bodø as the hinge)"
        // just isn't an article title - so move on to the next trip.
        if (err.code === "NO_PHOTOS") { noCover.add(t.id); continue; }
        // Anything else is the connection or a rate limit, and working on down
        // the list only digs in deeper. Wikimedia answers 429 to exactly this
        // kind of eagerness. The next visit to this screen tries again.
        break;
      }
    }
    coverRun = null;
  })();
}

/** Set a trip aside from the top of the list, then draw it again. */
async function setAside(t, button) {
  button.disabled = true;
  try {
    await api("/trips/archive", "POST", { id: t.id, put: "away" });
  } catch (err) {
    button.disabled = false;
    return report(err);
  }
  await redrawKeepingPlace(button);
}

/**
 * Redraw the list after a small action from its top, and put the keyboard
 * back near where it was. The whole list is drawn again, so the button
 * pressed is gone and focus fell to the top of the page: the next line's
 * button of the same kind if there is one, the heading if not.
 * @param {HTMLElement} pressed
 */
async function redrawKeepingPlace(pressed) {
  const row = pressed.closest(".trip-ask-item, .trip-ask-row");
  const rows = row ? [...document.querySelectorAll(".trip-ask-item, .trip-ask-row")] : [];
  const at = rows.indexOf(/** @type {Element} */ (row));
  const kind = pressed.textContent;
  await refresh();
  renderTrips();
  if (!row) return;
  const now = [...document.querySelectorAll(".trip-ask-item, .trip-ask-row")];
  const next = now[Math.min(at, now.length - 1)];
  const same = next && [...next.querySelectorAll("button")].find((b) => b.textContent === kind)
    || next?.querySelector("button");
  if (same instanceof HTMLElement) { same.focus(); return; }
  const heading = document.querySelector("#view-trips h1");
  if (heading instanceof HTMLElement) { heading.tabIndex = -1; heading.focus(); }
}

/** Give a trip a date, or take its date away, from the top of the list. */
async function dateFromList(t, date, button) {
  button.disabled = true;
  try {
    await api(`/trips/${t.id}/departure`, "POST", { date });
  } catch (err) {
    button.disabled = false;
    return report(err);
  }
  await redrawKeepingPlace(button);
}

const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * What the list asks before it lists: how a trip that ended went, what to do
 * with one left half-started, and which undated plan to give a date. Each is
 * a line with its buttons, not a card, and only there when it applies.
 */
function askBoxes(trips) {
  const { howDidItGo, unfinished, undated } = tripsToAsk(trips, localDay());
  const boxes = [];

  for (const t of howDidItGo.slice(0, 2)) {
    const log = el("button", { class: "btn small", text: "Log how it went", onclick: () =>
      openPastForm({ destination: t.destination || tripName(t), days: t.tripLength || "", when: t.departure.slice(0, 7), plannedTripId: t.id }) });
    const didnt = el("button", { class: "btn ghost small", text: "I didn't go" });
    didnt.addEventListener("click", () => dateFromList(t, "", didnt));
    boxes.push(el("div", { class: "box trip-ask-row" },
      el("p", { class: "trip-ask-line" },
        el("b", { text: `How did ${tripName(t)} go?` }),
        el("span", { class: "muted", text: ` Back since ${shortDate(t.endsOn)}. What you say goes into every plan after this one.` })),
      el("div", { class: "row" }, log, didnt)));
  }

  // The calendar's own time away, once it is over: it may have been a trip.
  const away = awayToAsk(state.calendar?.away || [], { pastTrips: state.pastTrips, trips, asked: state.awayAsked || [], today: localDay() });
  for (const b of away.slice(0, 2)) {
    const place = awayPlace(b.what) || b.what || "";
    const days = Math.round((Date.parse(b.to) - Date.parse(b.from)) / 86400000) + 1;
    const done = async (button) => {
      button.disabled = true;
      try {
        const res = await api("/calendar/away-asked", "POST", { from: b.from, what: b.what || "" });
        state.awayAsked = res.awayAsked;
        renderTrips();
      } catch (err) { button.disabled = false; report(err); }
    };
    const log = el("button", { class: "btn small", text: "Log it", onclick: () =>
      openPastForm({ destination: place, days, when: b.from.slice(0, 7) }) });
    const didnt = el("button", { class: "btn ghost small", text: "I didn't go" });
    didnt.addEventListener("click", () => done(didnt));
    const notTrip = el("button", { class: "btn ghost small", text: "Not a trip" });
    notTrip.addEventListener("click", () => done(notTrip));
    boxes.push(el("div", { class: "box trip-ask-row" },
      el("p", { class: "trip-ask-line" },
        el("b", { text: `Did you go${place ? ` to ${place}` : ""}?` }),
        el("span", { class: "muted", text: ` Your calendar had you away ${shortDate(b.from)} to ${shortDate(b.to)}. Logged, it counts in your year and what later plans learn from.` })),
      el("div", { class: "row" }, log, didnt, notTrip)));
  }

  if (unfinished.length) {
    const list = el("div", { class: "trip-ask-list" });
    for (const t of unfinished) {
      const drop = el("button", { class: "btn ghost small", text: "Set aside" });
      drop.addEventListener("click", () => setAside(t, drop));
      const where = t.buildCutOff ? "the app closed while its plan was being written"
        : t.status === "ready" ? "the interview is done, the plan isn't written" : "still mid-interview";
      // Built from what's already said: the interview stops, anything unsaid
      // becomes an assumption the plan states, and the trip opens on its Build
      // button. "Finish it" asked the next round of questions first.
      const build = t.status === "interviewing" && t.answered
        ? el("button", { class: "btn ghost small", text: "Build from what's said" })
        : null;
      build?.addEventListener("click", async () => {
        build.disabled = true;
        try {
          await api(`/trips/${t.id}/ready`, "POST");
          await refresh();
          await openTripById(t.id);
        } catch (err) { build.disabled = false; report(err); }
      });
      list.append(el("div", { class: "trip-ask-item" },
        el("span", { class: "trip-ask-what" }, el("b", { text: tripName(t) }),
          el("span", { class: "muted", text: ` · started ${shortDate(String(t.createdAt).slice(0, 10))}, ${where}` }),
          t.said ? el("span", { class: "trip-ask-said", text: `“${t.said}${t.said.length >= 200 ? "…" : ""}”` }) : null),
        el("span", { class: "row" },
          el("button", { class: "btn small", text: t.status === "ready" ? "Build it" : "Finish it", onclick: () => openTripById(t.id).catch(report) }), build, drop)));
    }
    boxes.push(el("div", { class: "box trip-ask-row" },
      el("p", { class: "trip-ask-line" }, el("b", { text: unfinished.length === 1 ? "Left half-started" : `${unfinished.length} left half-started` }),
        el("span", { class: "muted", text: " Finish or set aside; set aside keeps everything." })),
      list));
  }

  if (undated.length) {
    const SHOWN = 4;
    const list = el("div", { class: "trip-ask-list" });
    for (const [i, t] of undated.entries()) {
      const offer = t.suggestedDeparture;
      const take = el("button", { class: "btn small", text: `Leave ${shortDate(offer.date)}` });
      take.addEventListener("click", () => dateFromList(t, offer.date, take));
      const facts = [
        t.tripLength ? plural(t.tripLength, "day", "days") : "",
        t.budgetBand || "",
        t.season || "",
      ].filter(Boolean).join(" · ");
      const when = [
        offer.bookBy ? `book by ${shortDate(offer.bookBy)}` : "",
        offer.missedThisYear ? "this year's window has gone" : "",
        offerWhy(offer).replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase()),
      ].filter(Boolean).join(", ");
      const item = el("div", { class: "trip-ask-item" },
        el("span", { class: "trip-ask-what" },
          el("button", { class: "linklike", text: tripName(t), onclick: () => openTripById(t.id).catch(report) }),
          el("span", { class: "muted", text: ` · ${facts}` }),
          when ? el("span", { class: "trip-ask-when", text: when }) : null),
        el("span", { class: "row" }, take, ...(offer.choices || []).map((c) => {
          // The other times its season allows, for when that week won't do.
          const other = el("button", { class: "btn ghost small", text: shortDate(c.date), title: `${c.why}${c.bookBy ? `; book by ${shortDate(c.bookBy)}` : ""}` });
          other.addEventListener("click", () => dateFromList(t, c.date, other));
          return other;
        })));
      if (i >= SHOWN) item.hidden = true;
      list.append(item);
    }
    const more = undated.length > SHOWN
      ? el("button", { class: "linklike", text: `${undated.length - SHOWN} more`, onclick: (e) => {
          for (const n of list.children) /** @type {HTMLElement} */ (n).hidden = false;
          /** @type {HTMLElement} */ (e.currentTarget).remove();
        } })
      : null;
    boxes.push(el("div", { class: "box trip-ask-row" },
      el("p", { class: "trip-ask-line" }, el("b", { text: "Which one next?" }),
        el("span", { class: "muted", text: ` ${undated.length} plans have no date. Each is offered the earliest day in its season that can still be booked and is clear of your calendar, your dated trips and the others here, soonest first.` })),
      list, more));
  }
  return boxes;
}

/** The day `n` months from today, as YYYY-MM-DD. */
function monthsOn(n) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}

function renderPlanned(host, trips, described, archivedView = false) {
  if (archivedView) {
    host.append(el("p", { class: "muted", style: "margin:14px 0 0", text:
      "Kept whole - the interview, the plan and the bookings are all still here. These stay off the map, out of the order and out of what to go next." }));
  }
  if (!trips.length) {
    host.append(el("div", { class: "empty" },
      el("p", { text: archivedView
        ? "Nothing set aside."
        : "No trips yet. Plan one from a place the feed suggests, or describe one in your own words." }),
      archivedView ? null : el("div", { class: "row", style: "justify-content:center" },
        el("button", { class: "btn", text: "Open the feed", onclick: () => { renderFeed(); show("feed"); } }),
        el("button", { class: "btn ghost", text: "Describe a trip", onclick: () => { renderDescribe(); show("describe"); } }))
    ));
    return;
  }
  if (!archivedView) host.append(...askBoxes(trips));
  const grid = el("div", { class: "trip-grid" });
  const drafts = el("div", { class: "trip-drafts" });
  const ordered = archivedView ? [...trips].reverse() : tripListOrder(trips, localDay(), state.myOrder?.ids || []);
  // The next one coming up, if there is one, is what the list is about.
  const next = archivedView ? null : ordered.find((t) => t.status === "planned" && t.departure >= localDay());
  for (const t of ordered) {
    // The trip's name, with where it is underneath. Listed by destination,
    // two trips to Lofoten read the same, and one described without a place
    // had no name at all - and was taken for lost.
    const label = tripName(t);
    const where = t.destination && t.destination !== label ? t.destination : null;
    const planned = t.status === "planned";
    const name = el("span", { class: "name", text: label });
    // When it is, not when it was made: the date that decides anything.
    const foot = el("div", { class: "trip-foot" },
      el("span", { class: `trip-when${t.departure ? "" : " muted"}`, text: t.departure
        ? `${t.departure < localDay() ? "Left" : "Leaving"} ${niceDate(t.departure)}`
        : planned ? "No date yet" : "" }),
      // What this trip is waiting on, so you don't have to open it to find out.
      ...tripFlags(t)
    );
    const body = el("div", { class: "trip-body" },
      planned ? null : el("div", { class: "trip-head" }, name,
        el("span", { class: "status", text: t.status === "ready" ? "ready to build" : `interview · round ${t.round}` })),
      where && planned ? el("p", { class: "trip-where", text: where }) : null,
      planned && t.headline ? el("p", { class: "trip-line", text: t.headline }) : null,
      foot
    );
    // One shape whether or not a picture has arrived, so a cover landing later
    // doesn't reflow anything.
    const row = el("div", { class: `trip-row ${planned ? "trip-card" : "trip-draft"}${t === next ? " is-next" : ""}${t.cover ? " has-cover" : ""}` },
      planned
        ? el("div", { class: "trip-photo" },
            t.cover ? el("img", { class: "trip-cover", src: photoSrc(t.cover, 480), alt: "", loading: "lazy", decoding: "async" }) : null,
            name)
        : null,
      body
    );
    row.setAttribute("data-trip", t.id);
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.addEventListener("click", (e) => {
      if (!/** @type {HTMLElement} */ (e.target).closest(".trip-actions")) openTripById(t.id);
    });
    row.addEventListener("keydown", (e) => {
      // Only the row's own keys. Enter on its Delete button bubbled up here,
      // was cancelled, and opened the trip instead of deleting it.
      if (e.target !== row) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openTripById(t.id); }
    });

    // Set aside first, delete second: the reversible one should be the easy one.
    const shelve = el("button", {
      class: "btn ghost",
      text: archivedView ? "Put it back" : "Set aside",
    });
    shelve.addEventListener("click", async (e) => {
      e.stopPropagation();
      shelve.disabled = true;
      try {
        await api("/trips/archive", "POST", { id: t.id, put: archivedView ? "back" : "away" });
      } catch (err) {
        shelve.disabled = false; // a failure shouldn't leave the button dead until the list redraws
        report(err);
        return;
      }
      await refresh();
      renderTrips();
    });

    const del = el("button", { class: "btn danger", text: "Remove" });
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      // No "are you sure": it goes at once and the bar that follows brings it back.
      del.disabled = true;
      let out;
      try {
        out = await api(`/trips/${t.id}`, "DELETE");
      } catch (err) {
        del.disabled = false;
        report(err);
        return;
      }
      await refresh();
      renderTrips();
      if (out?.undoable) offerUndo(out.name, "/trips/undelete");
    });
    const actions = menu("⋯", [shelve, del], { title: `More for ${label}` });
    actions.classList.add("trip-actions");
    row.append(actions);
    (planned ? grid : drafts).append(row);
  }
  if (grid.children.length) host.append(grid);
  if (drafts.children.length) host.append(el("h3", { class: "trip-drafts-head", text: "Not written yet" }), drafts);
  fillCovers(trips);
}

// --- pasting a list of places ------------------------------------------------

export const pasteOpen = { want: false, been: false };

/**
 * What clashed, and what to do about each one.
 *
 * Identical ones default to skipped, because the same place written twice is
 * almost never wanted. Similar ones default to skipped too but say what they
 * look like, since "Kyoto" beside a planned "Kyoto, Japan" might well be a
 * different thing the person means to keep.
 */
function clashBox(res, go) {
  const box = el("div", { class: "clash" });
  const n = res.clashes.length;
  box.append(
    el("h4", { text: n === 1 ? "One of these is already written down" : `${n} of these are already written down` }),
    el("p", { class: "muted", text: res.fresh.length
      ? `The other ${res.fresh.length} ${res.fresh.length === 1 ? "is new and will be added" : "are new and will be added"}. Tick anything below you want anyway.`
      : "Tick anything you want anyway." })
  );

  const boxes = new Map();
  const list = el("ul", { class: "clash-list" });
  for (const c of res.clashes) {
    const tick = el("input", { type: "checkbox" });
    boxes.set(c.name, tick);
    list.append(el("li", {},
      el("label", { class: "clash-row" },
        tick,
        el("span", {},
          el("b", { text: c.name }),
          el("span", { class: "clash-why", text:
            c.how === "identical"
              ? ` — ${c.what}` + (normaliseSame(c.name, c.match) ? "" : ` as “${c.match}”`)
              : ` — looks like “${c.match}”, ${c.what}` })
        )
      )
    ));
  }
  box.append(list);

  const addAll = el("button", { class: "btn ghost", text: "Add them all anyway" });
  const carryOn = el("button", { class: "btn", text: res.fresh.length ? `Add the other ${res.fresh.length}` : "Add nothing" });

  const run = async (button, allow) => {
    addAll.disabled = carryOn.disabled = true;
    button.textContent = "Adding…";
    try { await go(allow); } catch (err) {
      clear(box);
      box.append(banner(err.message, "error"));
    }
  };
  addAll.addEventListener("click", () => run(addAll, res.clashes.map((c) => c.name)));
  carryOn.addEventListener("click", () => {
    const allow = [...boxes].filter(([, t]) => t.checked).map(([name]) => name);
    if (!allow.length && !res.fresh.length) return go([]); // nothing to do; close out
    run(carryOn, allow);
  });
  // The button says what it will do, and that changes as boxes are ticked.
  const retitle = () => {
    const picked = [...boxes].filter(([, t]) => t.checked).length;
    const total = res.fresh.length + picked;
    carryOn.textContent = total ? `Add ${total}` : "Add nothing";
  };
  for (const [, t] of boxes) t.addEventListener("change", retitle);

  box.append(el("div", { class: "row", style: "margin-top:12px" }, carryOn, addAll));
  return box;
}

// Whether the two names differ only in how they were written, in which case
// repeating the match back adds nothing.
const normaliseSame = (a, b) =>
  String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

export function pasteBox(target, done) {
  const been = target === "been";
  const box = el("div", { class: "box paste-box" });
  const area = keepTyping(el("textarea", {
    rows: 6,
    placeholder: been ? "Porto\nLofoten\nKyoto" : "Tbilisi\nThe Westfjords\nOaxaca, Mexico",
  }), `paste-${target}`);
  const count = el("span", { class: "muted" });
  const status = el("div");
  const add = el("button", { class: "btn", text: been ? "Add to my trip log" : "Add to the map" });
  // Or a file: Google Maps saved places, a My Maps layer, a sheet. Read here
  // and sent as it is; the server keeps where each place is.
  /** @type {{ name: string, text: string } | null} */
  let file = null;
  const picker = el("input", { type: "file", accept: ".json,.geojson,.kml,.csv,.txt", class: "visually-hidden" });
  const choose = el("button", { class: "btn ghost", text: "Choose a file" });
  choose.title = "Google Maps saved places (.json), a My Maps layer (.kml), or a sheet (.csv) with a name column";
  const pastePlaceholder = area.placeholder;
  // Chosen by mistake, or the wrong one: back to typing, with nothing sent.
  const unchoose = () => {
    file = null;
    area.disabled = false;
    area.placeholder = pastePlaceholder;
    choose.textContent = "Choose a file";
    retally();
  };
  choose.addEventListener("click", () => {
    if (file) { unchoose(); area.focus(); }
    else picker.click();
  });
  picker.addEventListener("change", async () => {
    const f = picker.files?.[0];
    picker.value = "";
    if (!f) return;
    if (f.size > 1_800_000) { clear(status); status.append(banner("That file is too big to read here. Split it, or paste the names.", "error")); return; }
    file = { name: f.name, text: await f.text() };
    area.value = "";
    area.disabled = true;
    area.placeholder = `${f.name}: ready to add.`;
    count.textContent = f.name;
    choose.textContent = "Paste instead";
  });
  const body = () => (file ? { file, target } : { text: area.value, target });

  const retally = () => {
    const lines = area.value.split(/[\n;]+/).map((l) => l.trim()).filter(Boolean).length;
    count.textContent = lines ? `${lines} line${lines === 1 ? "" : "s"}` : "";
  };
  area.addEventListener("input", retally);

  const finish = (res) => {
    const unplaced = res.unplaced.length;
    const parts = [`Added ${res.added}`];
    if (res.skipped) parts.push(`skipped ${res.skipped} already on file`);
    clear(status);
    status.append(el("div", { class: "banner" },
      `${parts.join(", ")}.${unplaced ? ` ${unplaced} still need a spot on the map.` : ""}`
    ));
    area.value = "";
    delete typed[`paste-${target}`];
    if (res.fromFile && res.placed) status.append(el("p", { class: "muted", text: `${res.placed} placed where the file said they are.` }));
    unchoose();
    setTimeout(done, 2000); // long enough to read the count before the box closes
  };

  add.addEventListener("click", async () => {
    if (!file && !area.value.trim()) return area.focus();
    add.disabled = true;
    add.textContent = "Adding…";
    clear(status);
    try {
      let res = await api("/places/import", "POST", body());

      // Some of what was pasted is already written down somewhere. Nothing has
      // been saved; show what clashed and let them pick before going on.
      if (res.needsConfirm) {
        clear(status);
        status.append(clashBox(res, async (allow) => {
          clear(status);
          const out = await api("/places/import", "POST", { ...body(), allow, confirmed: true });
          await refresh();
          finish(out);
        }));
        add.disabled = false;
        add.textContent = been ? "Add to my trip log" : "Add to the map";
        return;
      }

      await refresh();
      finish(res);
    } catch (err) {
      status.append(banner(err.message, "error"));
    }
    add.disabled = false;
    add.textContent = been ? "Add to my trip log" : "Add to the map";
  });

  box.append(
    el("h3", { text: been ? "Paste places you've been" : "Paste places you want to go" }),
    el("p", { class: "muted", style: "margin-bottom:10px", text: been
      ? "One per line, or separated by commas. Bullets and numbering are fine. They join your trip log as bare entries — open one later to add when you went and how it was."
      : "One per line, or separated by commas. Bullets and numbering are fine. Anywhere the built-in list knows goes straight onto the map; the rest wait under it to be placed." }),
    area,
    el("div", { class: "row", style: "margin-top:10px" }, add, choose, count),
    picker,
    status
  );
  setTimeout(() => area.focus(), 0);
  return box;
}

// --- trips you've taken ------------------------------------------------------

let tripsTab = "planned";
let editingPast = null; // the logged trip open in the form: an existing entry, or a prefill for a new one
// What has been typed into that form so far. The form is rebuilt whenever the
// Trips screen is, and going to the map and back used to empty it.
let pastDraft = null; // { of: the entry it was typed against, v: the values }

const COMPANY_LABELS = { solo: "Solo", partner: "Partner", friends: "Friends", family: "Family", work: "Work" };
const RETURN_LABELS = { yes: "Yes", maybe: "Maybe", no: "No" };

export function monthLabel(when) {
  if (!when) return "";
  const [y, m] = when.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

export function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);

export function openPastForm(entry) {
  editingPast = entry;
  tripsTab = "taken";
  renderTrips();
  show("trips");
}

// On a planned itinerary: log how the real trip went, linked to the plan.
export function pastLogButton(t, it) {
  const logged = state.pastTrips.find((p) => p.plannedTripId === t.id);
  return el("button", {
    class: "btn ghost",
    text: logged ? "Edit your trip log" : "Been? Log how it went",
    onclick: () => openPastForm(logged || { destination: it.destination, days: it.tripLength, plannedTripId: t.id }),
  });
}

/** Trips read from a Timeline export, waiting to be looked over; null when none is open. */
let timelineFound = null;

/**
 * "From Google Maps Timeline": a file chosen, read here in the page
 * (public/timeline.js), its days away joined into trips, named on the
 * server from places already known, and listed to tick before any is logged.
 */
function timelineButton() {
  const input = el("input", { type: "file", accept: "application/json,.json", class: "visually-hidden", multiple: true });
  const b = el("button", { class: "btn ghost", text: "From Google Maps Timeline" });
  b.title = "On your phone: Settings → Location → Timeline → Export. Or Google Takeout's Location History. Read here; only the trips found are sent to the app.";
  b.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const files = [...(input.files || [])];
    input.value = "";
    if (!files.length) return;
    if (!state.home?.lat) { report("Set where home is first (on the map), so it can tell which days were away."); return; }
    b.disabled = true;
    b.textContent = "Reading…";
    try {
      const visits = [];
      for (const f of files) visits.push(...readVisits(JSON.parse(await f.text())));
      const trips = tripsFromVisits(visits.sort((x, y) => x.start.localeCompare(y.start)), state.home);
      if (!visits.length) throw new Error("No visits in that file. It takes the phone's Timeline export or Takeout's Location History.");
      const named = await api("/past-trips/timeline", "POST", { trips: trips.map(({ visits: _v, ...t }) => t) });
      timelineFound = named.trips.map((t) => ({ ...t, pick: !t.already, destination: t.name }));
      announce(trips.length ? `${plural(trips.length, "trip", "trips")} away from home found.` : "No nights away from home in that file.");
      renderTrips();
    } catch (err) {
      report(err instanceof SyntaxError ? "That file isn't JSON. It takes the phone's Timeline export or Takeout's Location History." : err);
    } finally {
      b.disabled = false;
      b.textContent = "From Google Maps Timeline";
    }
  });
  return el("span", {}, b, input);
}

function timelineBox() {
  const found = timelineFound || [];
  const go = el("button", { class: "btn small" });
  const count = () => { const n = found.filter((t) => t.pick).length; go.textContent = n ? `Log ${n === 1 ? "1 trip" : `${n} trips`}` : "Log"; go.disabled = !n; };
  const rows = found.map((t) => {
    const tick = el("input", { type: "checkbox", checked: t.pick });
    tick.addEventListener("change", () => { t.pick = tick.checked; count(); });
    const name = el("input", { type: "text", class: "survey-own timeline-name", value: t.destination, "aria-label": `Where this was, ${t.start}` });
    name.addEventListener("input", () => { t.destination = name.value; });
    return el("div", { class: "timeline-row" }, tick, name,
      el("span", { class: "muted", text: ` ${shortDate(t.start)} · ${plural(t.days, "day", "days")}${t.km ? ` · ${far(t.km)} from home` : ""}${t.already ? ` · already logged as ${t.already}` : t.named === "none" ? " · name it" : ""}` }));
  });
  go.addEventListener("click", async () => {
    const chosen = found.filter((t) => t.pick && String(t.destination).trim());
    go.disabled = true;
    try {
      const res = await api("/past-trips/bulk", "POST", { trips: chosen.map((t) => ({ destination: t.destination.trim(), when: t.start.slice(0, 7), days: t.days, lat: t.lat, lng: t.lng })) });
      timelineFound = null;
      await refresh();
      renderTrips();
      announce(`${plural(res.added, "trip", "trips")} logged. Each new plan learns from them; say how each went when you like.`);
    } catch (err) { go.disabled = false; report(err); }
  });
  count();
  return el("div", { class: "box timeline-box" },
    el("h3", { text: found.length ? `${plural(found.length, "trip", "trips")} away, from your Timeline` : "No nights away found" }),
    el("p", { class: "muted", text: "Days more than 100 km from home, joined while no more than two days apart. Untick any that weren't trips; rename any; then log them." }),
    el("div", { class: "timeline-list" }, rows),
    el("div", { class: "row", style: "gap:10px;margin-top:10px" }, go,
      el("button", { class: "linklike", text: "Close", onclick: () => { timelineFound = null; renderTrips(); } })));
}

function renderTaken(host) {
  host.append(el("p", {
    class: "muted",
    style: "margin:0 0 16px",
    text: "Where you've been, and how it went. Every new plan learns from these.",
  }));

  if (editingPast) {
    host.append(pastForm(editingPast));
  } else {
    host.append(el("div", { class: "row", style: "margin-bottom:14px" },
      el("button", { class: "btn", text: "Log a trip", onclick: () => { editingPast = {}; renderTrips(); } }),
      el("button", {
        class: "btn ghost",
        text: pasteOpen.been ? "Close the list" : "Paste a list",
        onclick: () => { pasteOpen.been = !pasteOpen.been; renderTrips(); },
      }),
      timelineButton()
    ));
    if (pasteOpen.been) host.append(pasteBox("been", () => { pasteOpen.been = false; renderTrips(); }));
    if (timelineFound) host.append(timelineBox());
  }

  if (!state.pastTrips.length) {
    if (!editingPast) host.append(el("div", { class: "empty", text: "No trips logged yet. When you're back from one, come tell it how it went." }));
    return;
  }

  for (const p of state.pastTrips) {
    const meta = [monthLabel(p.when), p.days && `${p.days} day${p.days === 1 ? "" : "s"}`, p.with && COMPANY_LABELS[p.with]]
      .filter(Boolean).join(" · ");
    const row = el("div", { class: `trip-row${editingPast && editingPast.id === p.id ? " editing" : ""}` },
      el("span", { class: "name", text: p.destination }),
      meta && el("span", { class: "muted", text: meta }),
      el("span", { class: "spacer" }),
      p.rating && el("span", { class: "stars", title: `${p.rating} out of 5`, text: stars(p.rating) }),
      p.loved && el("span", { class: "muted", style: "flex-basis:100%", text: p.loved })
    );
    // Reachable from the keyboard, as the planned trips are: a click-only
    // row meant a logged trip could not be opened to edit without a mouse.
    const openIt = () => {
      editingPast = p;
      renderTrips();
      window.scrollTo({ top: 0, behavior: glide() });
      $("#trips-list .past-form input, #trips-list input")?.focus();
    };
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-label", `Edit your log of ${p.destination}`);
    row.addEventListener("click", openIt);
    row.addEventListener("keydown", (e) => {
      if (e.target !== row) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); }
    });
    host.append(row);
  }

  // What the log adds up to: the charts and the résumé, under the trips they count.
  if (!editingPast) {
    renderJourneyCharts(host);
    renderResume(host);
  }
}

function pastForm(entry) {
  const isEdit = Boolean(entry.id);
  const v = pastDraft?.of === entry ? pastDraft.v : {
    destination: entry.destination || "",
    when: entry.when || "",
    days: entry.days ?? "",
    with: entry.with || "",
    rating: entry.rating || null,
    wouldReturn: entry.wouldReturn || "",
    loved: entry.loved || "",
    didntWork: entry.didntWork || "",
    notes: entry.notes || "",
  };
  pastDraft = { of: entry, v };
  const closeForm = () => { editingPast = null; pastDraft = null; renderTrips(); };

  const bind = (node, key, event = "input") => {
    node.value = v[key];
    node.addEventListener(event, () => { v[key] = node.value; });
    return node;
  };
  const field = (label, control) => el("label", { class: "field" }, el("span", { text: label }), control);

  const where = bind(el("input", { type: "text", placeholder: "Lisbon, or the Scottish Highlands" }), "destination");
  const when = bind(el("input", { type: "month", max: thisMonth() }), "when");
  const days = bind(el("input", { type: "number", min: 1, max: 365, placeholder: "e.g. 6" }), "days");
  const company = bind(
    el("select", {}, el("option", { value: "", text: "—" }),
      ...Object.entries(COMPANY_LABELS).map(([k, label]) => el("option", { value: k, text: label }))),
    "with", "change"
  );

  const rating = el("div", { class: "choices rating" });
  const paintRating = () => [...rating.children].forEach((b, i) => b.classList.toggle("on", v.rating !== null && i < v.rating));
  for (let n = 1; n <= 5; n++) {
    rating.append(el("button", {
      type: "button", text: "★", title: `${n} out of 5`,
      onclick: () => { v.rating = v.rating === n ? null : n; paintRating(); },
    }));
  }
  paintRating();

  const goBack = el("div", { class: "choices" });
  const paintReturn = () => { for (const b of goBack.children) b.classList.toggle("on", b.dataset.key === v.wouldReturn); };
  for (const [k, label] of Object.entries(RETURN_LABELS)) {
    goBack.append(el("button", {
      type: "button", text: label, "data-key": k,
      onclick: () => { v.wouldReturn = v.wouldReturn === k ? "" : k; paintReturn(); },
    }));
  }
  paintReturn();

  const status = el("span", { class: "muted" });
  const saveBtn = el("button", { class: "btn", text: isEdit ? "Save changes" : "Log it" });
  saveBtn.addEventListener("click", async () => {
    if (!v.destination.trim()) {
      status.textContent = "Where did you go?";
      return where.focus();
    }
    saveBtn.disabled = true;
    status.textContent = "";
    try {
      const { pastTrips } = await api("/past-trips", "POST", { ...v, id: entry.id, plannedTripId: entry.plannedTripId });
      state.pastTrips = pastTrips;
      closeForm();
    } catch (err) {
      saveBtn.disabled = false;
      status.textContent = err.message;
    }
  });

  const actions = el("div", { class: "row" },
    saveBtn,
    el("button", { class: "btn ghost", text: "Cancel", onclick: closeForm })
  );
  if (isEdit) {
    actions.append(el("button", {
      class: "btn danger",
      text: "Remove",
      onclick: async () => {
        const out = await api(`/past-trips/${encodeURIComponent(entry.id)}`, "DELETE");
        state.pastTrips = out.pastTrips;
        closeForm();
        if (out.undoable) offerUndo(out.name, "/past-trips/undelete");
      },
    }));
  }
  actions.append(status);

  const node = el("div", { class: "box past-form" },
    el("h3", { text: isEdit ? `Edit · ${entry.destination}` : entry.plannedTripId ? "How did it go?" : "Log a trip" }),
    entry.plannedTripId && el("p", { class: "muted", style: "margin-bottom:12px", text: "Linked to the trip you planned here, so it lands on the map where the plan did." }),
    field("Where did you go?", where),
    el("div", { class: "form-row" }, field("When", when), field("Days", days), field("Who with", company)),
    el("div", { class: "field-block" }, el("span", { text: "How was it?" }), rating),
    field("The best part", bind(el("textarea", { rows: 2, placeholder: "What made it worth it" }), "loved")),
    field("What didn't work", bind(el("textarea", { rows: 2, placeholder: "What you'd skip or change next time" }), "didntWork")),
    el("div", { class: "field-block" }, el("span", { text: "Would you go back?" }), goBack),
    field("Notes", bind(el("textarea", { rows: 2, placeholder: "Anything else worth remembering" }), "notes")),
    actions
  );
  setTimeout(() => { if (!isEdit) where.focus(); }, 0);
  return node;
}

/** Assign tripsTab from another module. */
export function setTripsTab(value) { tripsTab = value; }

/** Assign editingPast from another module. */
export function setEditingPast(value) { editingPast = value; }
