// Reading a calendar for the two things that decide a trip: what you are
// already away for, and what is left between.
import assert from "node:assert/strict";
import { parseIcs, awayBlocks, dayLoad, freeWindows, clashesWithAway, weekendsAhead, today, dayKey } from "../server/calendar.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const ICS = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:20270112
DTEND;VALUE=DATE:20270119
SUMMARY:Chamonix trip
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20270409
DTEND;VALUE=DATE:20270412
SUMMARY:Coachella — Weekend 1
END:VEVENT
BEGIN:VEVENT
DTSTART:20270122T193000Z
DTEND:20270122T203000Z
SUMMARY:A talk
END:VEVENT
BEGIN:VEVENT
DTSTART:20270204T180000Z
DTEND:20270204T194500Z
RRULE:FREQ=WEEKLY;BYDAY=WE
SUMMARY:Club night every other week
END:VEVENT
BEGIN:VEVENT
DTSTART:20270301T100000Z
SUMMARY:Cancelled thing
STATUS:CANCELLED
END:VEVENT
END:VCALENDAR`;

test("whole-day blocks are read, and their last day is the last day", () => {
  const events = parseIcs(ICS);
  const away = awayBlocks(events);
  assert.equal(away.length, 2, "only the whole-day ones are walls");

  const cham = away[0];
  assert.equal(cham.from, "2027-01-12");
  // An all-day DTEND is exclusive: 12th to 19th means you are back on the 19th.
  assert.equal(cham.to, "2027-01-18", "the exclusive end is not a day you are away");
  assert.equal(cham.days, 7);
  assert.equal(cham.what, "Chamonix trip");
});

test("a rhythm is not a wall", () => {
  // A weekly club night is exactly the thing you skip to go away. Treating it
  // as a wall would carpet the year and leave no window anywhere.
  const events = parseIcs(ICS);
  assert.ok(!events.some((e) => e.summary.startsWith("Club night")), "recurring events are left out");
  assert.ok(!events.some((e) => e.summary === "Cancelled thing"), "and so are cancelled ones");
});

test("timed events are counted, not treated as walls", () => {
  const load = dayLoad(parseIcs(ICS));
  assert.equal(load["2027-01-22"], 1, "the evening talk is weight on that day");
  const windows = freeWindows({ events: parseIcs(ICS), from: "2027-01-19", to: "2027-01-31" });
  assert.ok(windows.some((w) => w.from <= "2027-01-22" && w.to >= "2027-01-22"),
    "and does not break the window it sits in");
});

test("the windows are the runs between what you are away for", () => {
  const events = parseIcs(ICS);
  const windows = freeWindows({ events, from: "2027-01-01", to: "2027-01-31" });

  const before = windows.find((w) => w.from === "2027-01-01");
  assert.equal(before.to, "2027-01-11", "up to the day before you leave");
  assert.equal(before.days, 11);

  const after = windows.find((w) => w.from === "2027-01-19");
  assert.equal(after.to, "2027-01-31");
});

test("a gap too short to be a trip is not offered as one", () => {
  const events = [
    { start: "2027-02-01", end: "2027-02-10", allDay: true, summary: "A" },
    { start: "2027-02-13", end: "2027-02-20", allDay: true, summary: "B" },
  ];
  // Two days between two trips is laundry, not a window.
  const windows = freeWindows({ events, from: "2027-02-01", to: "2027-02-28", minDays: 4 });
  assert.ok(!windows.some((w) => w.from === "2027-02-11"), "the two-day gap is dropped");
  assert.ok(windows.some((w) => w.from === "2027-02-21"), "the week after is kept");
});

test("an empty calendar is one long window, not an error", () => {
  const windows = freeWindows({ events: [], from: "2027-03-01", to: "2027-03-31" });
  assert.equal(windows.length, 1);
  assert.equal(windows[0].days, 31);
});

test("proposed dates are checked against what is already booked", () => {
  const away = [{ from: "2027-01-12", to: "2027-01-18", what: "Chamonix trip" }];

  assert.equal(clashesWithAway("2027-01-19 to 2027-01-26", away), false, "the week after is fine");
  assert.equal(clashesWithAway("2027-01-04 to 2027-01-11", away), false, "so is the week before");
  assert.equal(clashesWithAway("2027-01-10 to 2027-01-14", away), true, "overlapping the start is not");
  assert.equal(clashesWithAway("2027-01-16 to 2027-01-22", away), true, "nor the end");
  assert.equal(clashesWithAway("2027-01-01 to 2027-01-31", away), true, "nor swallowing it whole");
  assert.equal(clashesWithAway("2027-01-14 to 2027-01-15", away), true, "nor sitting inside it");

  // The edges, which are the ones that get this wrong.
  assert.equal(clashesWithAway("2027-01-18 to 2027-01-25", away), true, "the last day away is still away");
  assert.equal(clashesWithAway("2027-01-05 to 2027-01-12", away), true, "and so is the first");

  // Anything unreadable is treated as a clash rather than waved through.
  assert.equal(clashesWithAway("sometime in January", away), true);
  assert.equal(clashesWithAway("2027-01-26 to 2027-01-19", away), true, "backwards is not a date range");
  assert.equal(clashesWithAway("", away), true);

  // With nothing booked, nothing can clash.
  assert.equal(clashesWithAway("2027-01-14 to 2027-01-15", []), false);
});

test("the weekends ahead start at the next Friday, today included", () => {
  // 2027-01-06 is a Wednesday, so the first weekend is the 8th.
  const mid = weekendsAhead({ from: "2027-01-06", count: 3 });
  assert.deepEqual(mid.map((w) => w.friday), ["2027-01-08", "2027-01-15", "2027-01-22"]);
  assert.equal(mid[0].saturday, "2027-01-09");
  assert.equal(mid[0].sunday, "2027-01-10");

  // On a Friday, this weekend still counts - there is a Friday evening left.
  const onFriday = weekendsAhead({ from: "2027-01-08", count: 2 });
  assert.equal(onFriday[0].friday, "2027-01-08");

  // On a Saturday it does not: offering a weekend that started yesterday is
  // worse than offering nothing.
  const onSaturday = weekendsAhead({ from: "2027-01-09", count: 2 });
  assert.equal(onSaturday[0].friday, "2027-01-15");
});

test("a weekend with one day taken out of it is not a weekend", () => {
  const away = [{ from: "2027-01-09", to: "2027-01-09", what: "A wedding" }];
  const [first, second] = weekendsAhead({ from: "2027-01-06", count: 2, away });

  assert.equal(first.free, false, "a Saturday gone does not leave a weekend, it leaves a Sunday");
  assert.deepEqual(first.busyOn, ["2027-01-09"], "and it says which day, rather than going quiet");
  assert.equal(second.free, true);
});

test("a week away swallows the weekends inside it, and only those", () => {
  const away = [{ from: "2027-01-04", to: "2027-01-18", what: "Chamonix trip" }];
  const weekends = weekendsAhead({ from: "2027-01-01", count: 4, away });

  // The 1st is a Friday and the block does not start until the 4th, so that
  // weekend survives it - the two inside are the ones that go.
  assert.deepEqual(
    weekends.filter((w) => w.free).map((w) => w.friday),
    ["2027-01-01", "2027-01-22"]
  );
  assert.deepEqual(weekends.filter((w) => !w.free).map((w) => w.friday), ["2027-01-08", "2027-01-15"]);
});

test("today is today where the person is, not in Greenwich", () => {
  // The bug this is here for: at half past six on a Friday evening in
  // California it is already Saturday in UTC, so the app skipped the weekend
  // somebody still had two days of.
  const fridayEvening = new Date("2027-01-08T18:30:00-08:00").getTime();
  const local = new Date(fridayEvening).toLocaleDateString("en-CA");
  assert.equal(today(fridayEvening), local, "it agrees with the machine's own clock");

  // And the weekend arithmetic follows it.
  const [first] = weekendsAhead({ from: today(fridayEvening), count: 1 });
  if (local === "2027-01-08") {
    assert.equal(first.friday, "2027-01-08", "the weekend in progress is still offered");
  }
});

test("date arithmetic stays out of time zones", () => {
  // Keys are plain calendar days. Adding one near a boundary must move one
  // day, whatever the machine thinks the hour is.
  const weekends = weekendsAhead({ from: "2027-03-10", count: 2 });
  assert.equal(weekends[0].friday, "2027-03-12");
  assert.equal(weekends[0].saturday, "2027-03-13");
  assert.equal(weekends[0].sunday, "2027-03-14"); // US clocks change this night
  assert.equal(weekends[1].friday, "2027-03-19");

  // Same for the key a timestamp maps to, which is anchored and not local.
  assert.equal(dayKey(Date.UTC(2027, 2, 14, 12)), "2027-03-14");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
