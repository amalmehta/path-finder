// What the weather will be, or failing that what it usually is.
//
// Two different questions, and the honest answer depends on how far off the
// trip is. Inside a fortnight there is a real forecast. Beyond that there is
// not one, and anybody offering you a daily forecast for a trip in March is
// making it up - so past that line this asks a different question instead:
// what has this place actually been like on these dates, over the last ten
// years. Which of the two you got is always said, because planning around a
// forecast and planning around a climate are different activities.
//
// Open-Meteo, which needs no key and no account. A trip still schedules with
// none of this - the days just lose their weather reasoning - so every path
// here fails soft.

// Overridable so the tests can answer for themselves rather than reaching out
// over the network, the same way the Messages API base is pointed at a mock.
import { daysFrom, daysBetween, today } from "./days.js";

const FORECAST = process.env.WEATHER_FORECAST_URL || "https://api.open-meteo.com/v1/forecast";
const ARCHIVE = process.env.WEATHER_ARCHIVE_URL || "https://archive-api.open-meteo.com/v1/archive";

// How far ahead a daily forecast is worth having. Open-Meteo serves sixteen.
const FORECAST_DAYS = 16;
const YEARS_BACK = 10;
const TIMEOUT_MS = 15000;


const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`weather service answered ${res.status}`);
  return res.json();
};

/** The run of dates a trip covers. */
export const datesOf = (departure, nights) => daysFrom(departure, Math.max(1, Math.min(60, Number(nights) || 1)));

/**
 * A real daily forecast, for a trip close enough to have one.
 */
async function forecastFor({ lat, lng, dates }) {
  const data = await get(
    `${FORECAST}?latitude=${lat}&longitude=${lng}` +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max" +
      `&timezone=auto&start_date=${dates[0]}&end_date=${dates.at(-1)}`
  );
  const d = data.daily || {};
  const want = new Set(dates);

  return {
    kind: "forecast",
    offsetMinutes: Math.round((data.utc_offset_seconds || 0) / 60),
    timezone: data.timezone || null,
    days: (d.time || [])
      .map((date, i) => ({
        date,
        summary: describe(d.weather_code?.[i]),
        high: round(d.temperature_2m_max?.[i]),
        low: round(d.temperature_2m_min?.[i]),
        rainMm: round(d.precipitation_sum?.[i]),
        rainChance: round(d.precipitation_probability_max?.[i]),
        windKph: round(d.wind_speed_10m_max?.[i]),
      }))
      .filter((x) => want.has(x.date)),
  };
}

/**
 * What these dates have actually been like, over the last ten years.
 *
 * Not a forecast and never presented as one. The spread matters as much as
 * the average - "usually 9 but it has been 2 and it has been 17" is what you
 * pack for, and a mean on its own hides it.
 */
async function normalsFor({ lat, lng, dates }) {
  const thisYear = new Date().getUTCFullYear();
  const md = (date) => date.slice(5);

  // One request for the whole decade, not one per year. Ten concurrent calls
  // is what the free service means by "too many concurrent requests", and
  // getting rate-limited reads here as a place with no weather on record.
  const from = `${thisYear - YEARS_BACK}-01-01`;
  const to = `${thisYear - 1}-12-31`;
  const run = await get(
    `${ARCHIVE}?latitude=${lat}&longitude=${lng}` +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max" +
      `&timezone=auto&start_date=${from}&end_date=${to}`
  );

  const want = new Set(dates.map(md));
  const byDay = new Map([...want].map((k) => [k, []]));

  (run.daily?.time || []).forEach((date, i) => {
    const bucket = byDay.get(md(date));
    if (!bucket) return;
    bucket.push({
      high: run.daily.temperature_2m_max?.[i],
      low: run.daily.temperature_2m_min?.[i],
      rain: run.daily.precipitation_sum?.[i],
      wind: run.daily.wind_speed_10m_max?.[i],
      code: run.daily.weather_code?.[i],
    });
  });

  const offsetMinutes = Math.round((run.utc_offset_seconds || 0) / 60);
  const timezone = run.timezone || null;

  const days = dates.map((date) => {
    const rows = (byDay.get(md(date)) || []).filter((r) => Number.isFinite(r.high));
    if (!rows.length) return { date, summary: "no record", high: null, low: null };
    const highs = rows.map((r) => r.high);
    const lows = rows.map((r) => r.low);
    const wet = rows.filter((r) => (r.rain || 0) >= 1).length;
    return {
      date,
      summary: describe(mode(rows.map((r) => r.code))),
      high: round(mean(highs)),
      low: round(mean(lows)),
      highRange: [round(Math.min(...highs)), round(Math.max(...highs))],
      rainChance: Math.round((wet / rows.length) * 100),
      windKph: round(mean(rows.map((r) => r.wind).filter(Number.isFinite))),
      years: rows.length,
    };
  });

  return { kind: "normals", offsetMinutes, timezone, years: YEARS_BACK, days };
}

/**
 * The best available answer for these dates, and which kind it is.
 *
 * Returns null rather than throwing when there is no network or the service
 * is down: a schedule without weather is worse than one with it and much
 * better than no schedule.
 */
export async function conditionsFor({ lat, lng, dates, now = new Date() }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !dates?.length) return null;
  const ahead = daysBetween(today(now instanceof Date ? now.getTime() : now), dates.at(-1));

  try {
    return ahead <= FORECAST_DAYS
      ? await forecastFor({ lat, lng, dates })
      : await normalsFor({ lat, lng, dates });
  } catch (err) {
    console.warn(`[weather] ${err.message}`);
    return null;
  }
}

const round = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const mode = (xs) => {
  const seen = new Map();
  for (const x of xs) if (Number.isFinite(x)) seen.set(x, (seen.get(x) || 0) + 1);
  return [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
};

// WMO weather codes, in the words a person would use.
const CODES = {
  0: "clear", 1: "mostly clear", 2: "some cloud", 3: "overcast",
  45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
  56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain",
  66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "showers", 81: "showers", 82: "heavy showers",
  85: "snow showers", 86: "heavy snow showers",
  95: "thunderstorms", 96: "thunderstorms with hail", 99: "thunderstorms with hail",
};
export const describe = (code) => CODES[code] ?? "unsettled";

/**
 * A stretch of days in one line's worth of numbers: the usual high and low,
 * how many days in ten see rain, and the weather it most often is. Null when
 * nothing came back.
 */
export function summariseClimate(got, extra = {}) {
  const days = (got?.days || []).filter((d) => Number.isFinite(d.high));
  if (!days.length) return null;
  const avg = (xs) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  const words = mode(days.map((d) => d.summary).map((w, i, all) => all.indexOf(w)));
  return {
    kind: got.kind,
    high: avg(days.map((d) => d.high)),
    low: avg(days.map((d) => d.low).filter(Number.isFinite)),
    rainDays: Math.round(avg(days.map((d) => d.rainChance ?? (d.rain >= 1 ? 100 : 0)).filter(Number.isFinite)) / 10),
    summary: days[words]?.summary || days[0].summary,
    ...extra,
  };
}
