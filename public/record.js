// record: moved out of app.js, which it still shares state and helpers with.
import { el, $ } from "./dom.js";
import { plural } from "./lib.js";
import { api, banner, downloadLinks, renderDescribe, renderTrips, setEditingPast, setTripsTab, show, slot, state } from "./app.js";

// --- your travel, drawn ------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";
export const MONTHS_SHORT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

export function sel(tag, props = {}, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const kid of kids.flat()) if (kid) node.append(kid);
  return node;
}

const datedTrips = () => (state.pastTrips || []).filter((t) => t.when).sort((a, b) => a.when.localeCompare(b.when));
const monthIndex = (when) => Number(when.slice(0, 4)) * 12 + Number(when.slice(5, 7)) - 1;

function chartCard(title, note, svg) {
  return el("div", { class: "chart" }, el("h3", { text: title }), svg, note && el("p", { class: "muted", text: note }));
}

// Places accumulating over time: the line draws itself left to right.
function placesChart(trips) {
  const width = 460;
  const height = 150;
  const pad = { left: 30, right: 12, top: 14, bottom: 22 };
  const seen = new Set();
  const series = trips.map((t) => {
    seen.add(t.destination.trim().toLowerCase());
    return { when: t.when, count: seen.size };
  });

  const first = monthIndex(series[0].when);
  const span = Math.max(1, monthIndex(series.at(-1).when) - first);
  const total = series.at(-1).count;
  const x = (when) => pad.left + ((monthIndex(when) - first) / span) * (width - pad.left - pad.right);
  const y = (count) => height - pad.bottom - (count / total) * (height - pad.top - pad.bottom);

  const line = series.map((p, i) => `${i ? "L" : "M"}${x(p.when).toFixed(1)},${y(p.count).toFixed(1)}`).join("");
  const area = `${line}L${x(series.at(-1).when).toFixed(1)},${height - pad.bottom}L${x(series[0].when).toFixed(1)},${height - pad.bottom}Z`;

  return sel("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": `${total} places over time` },
    sel("path", { class: "chart-area", d: area }),
    sel("path", { class: "chart-line", d: line }),
    ...series.map((p, i) => sel("circle", { class: "chart-dot", cx: x(p.when).toFixed(1), cy: y(p.count).toFixed(1), r: 3, style: `animation-delay:${0.6 + i * 0.05}s` })),
    sel("text", { class: "chart-axis", x: pad.left, y: height - 6, text: series[0].when.slice(0, 4) }),
    sel("text", { class: "chart-axis end", x: width - pad.right, y: height - 6, text: series.at(-1).when.slice(0, 4) }),
    sel("text", { class: "chart-axis", x: 4, y: y(total) + 4, text: String(total) })
  );
}

// Trips per year: bars grow from the baseline.
function yearsChart(trips) {
  const width = 460;
  const height = 150;
  const bottom = height - 22;
  const counts = new Map();
  for (const t of trips) {
    const year = t.when.slice(0, 4);
    counts.set(year, (counts.get(year) || 0) + 1);
  }
  const years = [...counts.keys()].sort();
  const full = [];
  for (let y = Number(years[0]); y <= Number(years.at(-1)); y++) full.push(String(y));
  const most = Math.max(...counts.values());
  const slot = (width - 20) / full.length;

  return sel("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": "Trips per year" },
    ...full.flatMap((year, i) => {
      const value = counts.get(year) || 0;
      const barHeight = value ? Math.max(4, (value / most) * (bottom - 20)) : 0;
      return [
        value
          ? sel("rect", {
              class: "chart-bar", x: (10 + i * slot + slot * 0.18).toFixed(1), y: (bottom - barHeight).toFixed(1),
              width: (slot * 0.64).toFixed(1), height: barHeight.toFixed(1), rx: 3,
              style: `animation-delay:${i * 0.07}s`,
            })
          : null,
        full.length <= 12 || i % 2 === 0
          ? sel("text", { class: "chart-axis mid", x: (10 + i * slot + slot / 2).toFixed(1), y: height - 6, text: year.slice(2) })
          : null,
      ];
    })
  );
}

// Which months you actually go.
function monthsChart(trips) {
  const width = 460;
  const height = 120;
  const bottom = height - 20;
  const counts = new Array(12).fill(0);
  for (const t of trips) counts[Number(t.when.slice(5, 7)) - 1]++;
  const most = Math.max(...counts, 1);
  const slot = (width - 20) / 12;

  return sel("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": "Months you travel" },
    ...counts.flatMap((value, i) => [
      sel("rect", {
        class: value ? "chart-bar" : "chart-bar chart-bar-empty",
        x: (10 + i * slot + slot * 0.2).toFixed(1),
        y: (bottom - (value ? Math.max(4, (value / most) * (bottom - 16)) : 3)).toFixed(1),
        width: (slot * 0.6).toFixed(1),
        height: (value ? Math.max(4, (value / most) * (bottom - 16)) : 3).toFixed(1),
        rx: 3,
        style: `animation-delay:${i * 0.05}s`,
      }),
      sel("text", { class: "chart-axis mid", x: (10 + i * slot + slot / 2).toFixed(1), y: height - 5, text: MONTHS_SHORT[i] }),
    ])
  );
}

export function renderJourneyCharts(host) {
  host.append(el("h2", { text: "Your travel, drawn" }));
  const trips = datedTrips();
  const undated = (state.pastTrips || []).length - trips.length;

  if (trips.length < 2) {
    host.append(el("p", { class: "muted", text: (state.pastTrips || []).length
      ? "Add months to a couple of logged trips and this draws itself: places over time, trips per year, and the months you actually go."
      : "Log a few trips you've taken and this draws itself: places over time, trips per year, and the months you actually go." }));
    return;
  }

  const charts = el("div", { class: "charts" },
    chartCard("Places, adding up", `${trips.length} dated trips since ${trips[0].when.slice(0, 4)}`, placesChart(trips)),
    chartCard("Trips per year", null, yearsChart(trips)),
    chartCard("When you go", undated ? `${undated} logged trip${undated === 1 ? "" : "s"} without a month aren't counted here` : null, monthsChart(trips))
  );
  host.append(charts);

  // The line can only draw itself once the browser knows how long it is.
  requestAnimationFrame(() => {
    for (const path of charts.querySelectorAll("path.chart-line")) {
      path.style.setProperty("--line-length", path.getTotalLength());
    }
  });
}

// --- travel résumé ----------------------------------------------------------

function statRow(stats) {
  const row = el("div", { class: "stat-row" });
  const tile = (value, label) => {
    if (value) row.append(el("div", {}, el("b", { text: String(value) }), el("span", { text: label })));
  };
  tile(stats.trips, "trips");
  tile(stats.places, "places");
  tile(stats.days, "days away");
  tile(stats.years && `${stats.years.from}–${stats.years.to}`, "years");
  tile(stats.averageRating && `${stats.averageRating}/5`, "average");
  tile(stats.wouldReturn, "would repeat");
  return row;
}

export function renderResume(host) {
  host.append(el("h2", { text: "Travel résumé" }));
  const r = state.resume;

  if (!state.pastTrips.length) {
    host.append(el("div", { class: "row" },
      el("span", { class: "muted", text: "Built from the trips you've actually taken. Log one first." }),
      el("button", {
        class: "btn ghost", style: "font-size:12px;padding:3px 10px", text: "Log a trip",
        onclick: () => { setTripsTab("taken"); setEditingPast({}); renderTrips(); show("trips"); },
      })
    ));
    return;
  }

  const actions = el("div", { class: "row", style: "margin-bottom:20px" });
  const build = el("button", { class: r ? "btn ghost" : "btn", text: r ? "Rebuild" : "Build my travel résumé" });
  build.addEventListener("click", async () => {
    build.disabled = true;
    build.textContent = state.hasKey ? "Reading your record…" : "Counting…";
    try {
      const { resume } = await api("/resume", "POST");
      state.resume = resume;
      renderTrips();
    } catch (err) {
      build.disabled = false;
      build.textContent = r ? "Rebuild" : "Build my travel résumé";
      actions.append(banner(err.message, "error"));
    }
  });
  actions.append(build);
  if (r) actions.append(downloadLinks("/api/resume", "travel-resume"));
  host.append(actions);

  if (!r) return;
  // The résumé is a snapshot. Once the log has moved on, its numbers are wrong
  // until it is rebuilt, so say so rather than show them as current.
  const counted = r.stats?.trips;
  if (Number.isInteger(counted) && counted !== state.pastTrips.length) {
    host.append(banner(
      `Built from ${plural(counted, "logged trip", "logged trips")}; your log has ${state.pastTrips.length} now. Rebuild to count them all.`,
      "warn"
    ));
  }

  host.append(
    el("div", { class: "resume-headline", text: r.headline }),
    el("p", { class: "lede", text: r.summary }),
    statRow(r.stats || {})
  );

  const section = (title, items, keys) => {
    if (!(items || []).length) return;
    host.append(el("h3", { text: title, style: "margin-top:22px" }));
    for (const item of items) {
      host.append(el("div", { class: "kv" }, el("b", { text: item[keys[0]] }), el("span", { text: item[keys[1]] })));
    }
  };
  section("What you're good at", r.strengths, ["title", "evidence"]);
  section("Patterns in the record", r.patterns, ["pattern", "evidence"]);
  if (r.signatureTrip?.destination) {
    host.append(
      el("h3", { text: "Signature trip", style: "margin-top:22px" }),
      el("div", { class: "kv" }, el("b", { text: r.signatureTrip.destination }), el("span", { text: r.signatureTrip.why }))
    );
  }
  section("Edges you haven't pushed", r.growthEdges, ["title", "why"]);

  if ((r.nextMoves || []).length) {
    host.append(el("h3", { text: "What follows from this", style: "margin-top:22px" }));
    for (const move of r.nextMoves) {
      host.append(el("div", { class: "kv", style: "display:flex;gap:10px;align-items:baseline" },
        el("span", { style: "flex:1" }, el("b", { text: move.destination }), el("span", { text: move.why })),
        el("button", {
          class: "btn ghost", style: "font-size:11px;padding:2px 8px", text: "Plan it",
          onclick: () => {
            renderDescribe();
            show("describe");
            $("#d-text").value = `${move.destination}. ${move.why}`;
            $("#d-text").focus();
          },
        })
      ));
    }
  }
}

