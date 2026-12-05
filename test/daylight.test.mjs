// When the sun is up, anywhere, on any date.
//
// Checked against times you can look up, because the point of computing this
// rather than fetching it is that a trip is usually planned further ahead
// than any forecast reaches - and a number nobody can check is not worth
// putting in a schedule.
import assert from "node:assert/strict";
import { daylight, daylightOver, offsetOn } from "../server/daylight.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const near = (got, want, slack, what) => {
  const d = Math.abs(mins(got) - mins(want));
  assert.ok(d <= slack, `${what}: ${got} is ${d} minutes from ${want}`);
};

test("London at the equinox has twelve hours, give or take", () => {
  const d = daylight({ lat: 51.5074, lng: -0.1278, date: "2027-03-20" });
  near(d.sunrise, "06:02", 6, "sunrise");
  near(d.sunset, "18:12", 6, "sunset");
  assert.ok(Math.abs(d.hours - 12) < 0.3, `about twelve hours, got ${d.hours}`);
});

test("London at midsummer has sixteen and a half", () => {
  // 04:43 to 21:21 British Summer Time, which is 03:43 to 20:21 UTC.
  const d = daylight({ lat: 51.5074, lng: -0.1278, date: "2027-06-21" });
  near(d.sunrise, "03:43", 6, "sunrise");
  near(d.sunset, "20:21", 6, "sunset");
  assert.ok(d.hours > 16 && d.hours < 17, `got ${d.hours}`);
});

test("the tropics barely move across the year", () => {
  // Quito is on the equator: twelve hours in March and twelve in December.
  const march = daylight({ lat: -0.18, lng: -78.47, date: "2027-03-20" });
  const december = daylight({ lat: -0.18, lng: -78.47, date: "2027-12-21" });
  assert.ok(Math.abs(march.hours - december.hours) < 0.3, "the day length hardly changes");
  near(march.sunrise, "11:18", 8, "sunrise in UTC, which is 06:18 local");
});

test("the far north is honest about having no sunset", () => {
  // The whole reason this returns something rather than a time: in Lofoten in
  // June there is no sunrise to name, and a schedule has to be able to say so.
  const summer = daylight({ lat: 68.2, lng: 14.5, date: "2027-06-21" });
  assert.equal(summer.polar, "midnight sun");
  assert.equal(summer.sunrise, null);
  assert.equal(summer.sunset, null);
  assert.equal(summer.hours, 24);

  const winter = daylight({ lat: 68.2, lng: 14.5, date: "2027-12-21" });
  assert.equal(winter.polar, "polar night");
  assert.equal(winter.hours, 0);
});

test("just below the circle still has a short day, not a polar one", () => {
  // Tórshavn in December: a real sunrise, about five hours apart.
  const d = daylight({ lat: 62.0, lng: -6.77, date: "2027-12-21" });
  assert.equal(d.polar, null, "not polar");
  assert.ok(d.hours > 4 && d.hours < 6, `a short day, got ${d.hours}`);
  assert.ok(d.sunrise < d.sunset);
});

test("the southern hemisphere has its summer in December", () => {
  const sydney = (date) => daylight({ lat: -33.87, lng: 151.21, date }).hours;
  assert.ok(sydney("2027-12-21") > sydney("2027-06-21"), "December is the long one");
  assert.ok(sydney("2027-12-21") > 14);
  assert.ok(sydney("2027-06-21") < 10.5);
});

test("usable light is wider than the sun being up", () => {
  // Twilight is when you walk out to a dawn start, so it is the number a
  // schedule actually needs.
  const d = daylight({ lat: 51.5074, lng: -0.1278, date: "2027-03-20" });
  assert.ok(d.firstLight < d.sunrise, "light before the sun");
  assert.ok(d.lastLight > d.sunset, "and after it");
});

test("solar noon sits between sunrise and sunset, once the day is accounted for", () => {
  const at = (d, which) => Number(d[which].slice(0, 2)) * 60 + Number(d[which].slice(3)) + d[`${which}Day`] * 1440;
  for (const [lat, lng, date] of [[51.5, -0.1, "2027-03-20"], [-33.9, 151.2, "2027-09-10"], [61.5, -6.8, "2027-05-02"]]) {
    const d = daylight({ lat, lng, date });
    const noon = Number(d.noon.slice(0, 2)) * 60 + Number(d.noon.slice(3));
    assert.ok(at(d, "sunrise") < noon && noon < at(d, "sunset"), `${lat},${lng} on ${date}`);
  }
});

test("a place far east has its sunrise on the UTC day before", () => {
  // Sydney's sun is up before UTC midnight. Read as bare UTC clocks that
  // looks like sunset coming first, which is why the day is reported too.
  const d = daylight({ lat: -33.87, lng: 151.21, date: "2027-09-10" });
  assert.equal(d.sunriseDay, -1, "the day before, in UTC");
  assert.equal(d.sunsetDay, 0);
});

test("given the place's own offset, the times are the ones you would read there", () => {
  // Sydney in September keeps UTC+10, so sunrise is a little before six.
  const d = daylight({ lat: -33.87, lng: 151.21, date: "2027-09-10", offsetMinutes: 600 });
  assert.equal(d.sunriseDay, 0, "no longer straddling midnight");
  assert.ok(d.sunrise > "05:30" && d.sunrise < "06:30", `got ${d.sunrise}`);
  assert.ok(d.sunset > "17:30" && d.sunset < "18:30", `got ${d.sunset}`);
});

test("nonsense in gives nothing out, rather than a wrong time", () => {
  assert.equal(daylight({ lat: 51, lng: 0, date: "not-a-date" }), null);
  assert.equal(daylight({ lat: undefined, lng: 0, date: "2027-03-20" }), null);
  assert.equal(daylight({ lat: 51, lng: NaN, date: "2027-03-20" }), null);
  assert.equal(daylight({}), null);
});

test("a run of dates comes back as a run, with the bad ones dropped", () => {
  const out = daylightOver(["2027-06-01", "nope", "2027-06-03"], { lat: 51.5, lng: -0.1 });
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((d) => d.date), ["2027-06-01", "2027-06-03"]);
});

test("the clock offset is read per date, across a clock change", () => {
  assert.equal(offsetOn({ timezone: "Europe/London", date: "2027-01-15" }), 0);
  assert.equal(offsetOn({ timezone: "Europe/London", date: "2027-07-15" }), 60, "summer time");
  assert.equal(offsetOn({ timezone: "Asia/Kolkata", date: "2027-07-15" }), 330, "half hours too");
  assert.equal(offsetOn({ timezone: "America/St_Johns", date: "2027-01-15" }), -210);
});

test("with no zone known, the longitude gives the clock rather than UTC", () => {
  // The weather lookup is where the zone comes from; when it failed, Honolulu
  // got its sunrise at ten to four in the afternoon.
  const off = offsetOn({ timezone: null, lng: -157.8, date: "2027-06-21" });
  const rise = daylight({ lat: 21.3, lng: -157.8, date: "2027-06-21", offsetMinutes: off }).sunrise;
  const hour = Number(rise.slice(0, 2));
  assert.ok(hour >= 4 && hour <= 7, `a morning sunrise, not ${rise}`);
  assert.equal(offsetOn({ timezone: "Not/AZone", lng: 0, date: "2027-06-21" }), 0, "a zone that is not one falls back");
});

console.log(failures ? `\n${failures} failing\n` : "\ndaylight: all good\n");
process.exit(failures ? 1 : 0);
