// When the sun is up, anywhere, on any date.
//
// A schedule that says "start before light" has to know when light is, and
// that is not a constant: a June day in Lofoten has no night in it and a
// December one has no day. Weather forecasts only reach a fortnight ahead,
// but a trip is usually planned months out, so this is computed rather than
// fetched - it is the same arithmetic the almanacs use and it is exact enough
// to plan a morning around.
//
// NOAA's solar position equations, in the form they publish. Everything is in
// UTC; turning that into a local clock needs the place's timezone, which the
// caller knows and this does not.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Days from the J2000.0 epoch to noon UTC on this date. */
function julianDay(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000 + 2440587.5;
}

/**
 * The sun's declination and the equation of time for a given day.
 *
 * Declination is how far north or south the sun is, which is what makes
 * summer days long. The equation of time is the gap between clock noon and
 * the sun actually being highest - up to about a quarter of an hour, and the
 * reason sunset creeps later before the solstice does.
 */
function solar(jd) {
  const n = jd - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360;          // mean longitude
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;  // mean anomaly
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const epsilon = (23.439 - 0.0000004 * n) * RAD;      // obliquity

  const declination = Math.asin(Math.sin(epsilon) * Math.sin(lambda));

  // Equation of time, in minutes.
  const y = Math.tan(epsilon / 2) ** 2;
  const Lr = L * RAD;
  const eqTime =
    4 * DEG * (y * Math.sin(2 * Lr)
      - 2 * 0.0167 * Math.sin(g)
      + 4 * 0.0167 * y * Math.sin(g) * Math.cos(2 * Lr)
      - 0.5 * y * y * Math.sin(4 * Lr)
      - 1.25 * 0.0167 * 0.0167 * Math.sin(2 * g));

  return { declination, eqTime };
}

/**
 * The hour angle at which the sun sits at a given altitude, or null.
 *
 * Null is the honest answer above the Arctic and Antarctic circles, where for
 * part of the year the sun does not reach the horizon at all - in either
 * direction. A schedule for Lofoten in June has to be able to say "it does
 * not get dark" rather than inventing a sunset.
 */
function hourAngle(lat, declination, altitude) {
  const cosH =
    (Math.sin(altitude * RAD) - Math.sin(lat * RAD) * Math.sin(declination)) /
    (Math.cos(lat * RAD) * Math.cos(declination));
  if (cosH > 1) return null;  // never rises
  if (cosH < -1) return null; // never sets
  return Math.acos(cosH) * DEG;
}

const clock = (minutes) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * Which day a time belongs to, relative to the date asked about.
 *
 * In Sydney the sun comes up before UTC midnight and goes down after it, so a
 * bare UTC clock reads as sunset preceding sunrise. Far enough west and the
 * same happens the other way. The caller is told, rather than left to work it
 * out from two strings that look wrong.
 */
const dayShift = (minutes) => Math.floor(minutes / 1440);

// The sun's centre is below the horizon at the moment it looks like it is on
// it, by about the width of the sun plus the bend in the air.
const HORIZON = -0.833;
const CIVIL = -6; // light enough to be out in without a torch

/**
 * Sunrise, sunset and the usable light around them, in UTC.
 *
 * `polar` says the sun never set or never rose, which is a fact about the
 * place and the date rather than a failure to compute one.
 */
export function daylight({ lat, lng, date, offsetMinutes = 0 }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;

  const jd = julianDay(date);
  const { declination, eqTime } = solar(jd);

  // Solar noon in minutes from midnight, corrected for longitude, the equation
  // of time, and whatever the place keeps its clocks at. With no offset given
  // these are UTC, which is what a caller comparing places wants; with one,
  // they are the times somebody standing there would read.
  const noon = 720 - 4 * lng - eqTime + offsetMinutes;

  const ha = hourAngle(lat, declination, HORIZON);
  const civil = hourAngle(lat, declination, CIVIL);

  if (ha === null) {
    // Which kind of polar day it is, decided by where the sun is at noon.
    const altAtNoon = Math.asin(
      Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination)
    ) * DEG;
    return {
      date,
      polar: altAtNoon > HORIZON ? "midnight sun" : "polar night",
      sunrise: null,
      sunset: null,
      firstLight: null,
      lastLight: null,
      hours: altAtNoon > HORIZON ? 24 : 0,
      noon: clock(noon),
    };
  }

  const rise = noon - 4 * ha;
  const set = noon + 4 * ha;

  return {
    date,
    polar: null,
    sunrise: clock(rise),
    sunset: clock(set),
    firstLight: civil === null ? null : clock(noon - 4 * civil),
    lastLight: civil === null ? null : clock(noon + 4 * civil),
    hours: Math.round((8 * ha / 60) * 10) / 10,
    noon: clock(noon),
    // Both ends can fall on the day before or after the one asked about, which
    // is a fact about the clock rather than a mistake.
    sunriseDay: dayShift(rise),
    sunsetDay: dayShift(set),
  };
}

/**
 * Minutes a place's clocks sit from UTC on a given date.
 *
 * Read per date from the place's time zone, because one offset for a whole
 * trip is an hour out on either side of a clock change. With no zone known -
 * the weather lookup failed, which is where the zone came from - it is worked
 * out from the longitude, which is the hour the sun keeps there and is rarely
 * more than an hour from the clocks. The alternative was UTC, presented as
 * local time: Honolulu had its sunrise at ten to four in the afternoon.
 */
export function offsetOn({ timezone, lng, date }) {
  if (timezone) {
    try {
      const name = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
        .formatToParts(new Date(`${date}T12:00:00Z`))
        .find((p) => p.type === "timeZoneName")?.value || "";
      const m = name.match(/GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/);
      if (m) return m[1] ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
    } catch { /* an unknown zone falls through to the longitude */ }
  }
  return Number.isFinite(lng) ? Math.round(lng / 15) * 60 : 0;
}

/** Light for each date of a run, which is what a schedule is laid against. */
export const daylightOver = (dates, { lat, lng }) =>
  dates.map((date) => daylight({ lat, lng, date })).filter(Boolean);

/**
 * The golden hours of a day: from sunrise until the sun is six degrees up,
 * and from when it is back down to six until sunset - the low, warm light
 * the photographs in these plans are planned around. Clock times where it is,
 * with `offsetMinutes`. Null for polar days and nights, or where the sun
 * never gets six degrees up.
 */
export function goldenHours({ lat, lng, date, offsetMinutes = 0 }) {
  const d = daylight({ lat, lng, date, offsetMinutes });
  if (!d || d.polar) return null;
  const { declination, eqTime } = solar(julianDay(date));
  const noon = 720 - 4 * lng - eqTime + offsetMinutes;
  const high = hourAngle(lat, declination, 6);
  if (high === null) return { sunrise: d.sunrise, sunset: d.sunset, allDay: true };
  return { sunrise: d.sunrise, sunset: d.sunset, morningEnds: clock(noon - 4 * high), eveningStarts: clock(noon + 4 * high), allDay: false };
}
