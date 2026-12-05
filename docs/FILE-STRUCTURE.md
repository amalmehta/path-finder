# File structure

[← README](../README.md) · [Instructions](INSTRUCTIONS.md) · [System design](SYSTEM-DESIGN.md)

```
server/
  index.js     assembles the route groups into one table and starts the server; startup checks
  http.js      the plumbing: routing, static files and gzip, the loopback guard, shared links, jobs
  kernel.js    small helpers every route uses: HttpError, Raw, clean, coordinates, months
  trips.js     what every part says about a trip: its title, summary, bookings, offered date, facts
  map.js       everything that belongs on the map, assembled from the store
  routes/      the API, by area (node:http, no framework):
    trips.js     /api/trips: interview, itinerary, a day changed, schedule, departure, share, export
    profile.js   taste, profile, feed, place briefs, what it remembers (incl. tidy), logged trips, résumé
    map.js       /api/map, pins, pasted places, home, events and photographs
    plans.js     weekends, the year ahead, crew, the order of trips, what to book next
    settings.js  state, the key, calendar, backups and import, spend, jobs, reminders
  recheck.js   the web check run again unasked for dated trips leaving in the next eight weeks
  learnings.js tidying what it remembers: which merges and drops of the model's answer are taken, and when to tidy unasked
  build.js     which build this is, and what changed in it, for Settings and What's new
  tidy.js      running a tidy, from the profile, or on its own after a plan and after starting
  later.js     work nobody is waiting for (the recheck, the tidy) sent as a batch at half price, kept by batch id and landed when back
  nearby.js    what a plan sits near: your pins in reach of a base, other plans on the same ground, and the plan as KML and Google Maps directions
  rates.js     the ECB's daily exchange rates, kept a day, for costs side by side
  partial.js   a plan read while it is still being written: its brief, title and finished days
  search.js    searching inside the plans: the days, bases, bookings and packing, with where each match is
  claude.js    Anthropic SDK wrapper — structured JSON calls, the model tiers, web research with sources, batches, trying the key, errors
  jobs.js      slow routes run as background jobs that outlive the request, and can be cancelled
  context.js   per-request context: the time zone, and the call's cancel signal
  prompts.js   every system and user prompt, in one place so the voice stays consistent
  schemas.js   JSON schemas passed as output_config.format, so responses are objects not prose
  critique.js  the second read of a plan: applies its rewritten blocks and records what changed
  store.js     atomic JSON persistence for taste, profile, feed, trips, pins and the learnings cache; a copy kept each day for a week in data/backups/
  share.js     shared trip links: tokens, the allow-listed view of a trip, and the read-only page
  offline.js   the no-key fallback: 30 tagged destinations with coordinates, and a keyword lexicon
  export.js    the downloadable itinerary, the brief on a kept place and the travel résumé, as self-contained documents
  resume.js    the résumé's counted stats, and its offline fallback
  places.js    parses a pasted list of places, whatever shape it arrives in, and place files (GeoJSON, KML, CSV) with coordinates
  photos.js    photographs of places from Wikipedia, cached on disk with their credits
  mapsvg.js    the route map drawn into the document, from the bundled world outlines
  keychain.js  the API key kept in the macOS Keychain rather than in store.json
  spend.js     what the calls have cost, priced per model (batched calls at half), and what batching saved
  booking.js   links out to the sites that know real prices (flights, stays, directions)
  bookings.js  reading a booking line: how far ahead it is due, and what kind of thing it is
  reminders.js which booking deadlines to tell you about, once per stage, and the count on the Dock icon
  schedule.js  a planned trip laid onto real dates
  season.js    the earliest date a plan's season can still be booked for, fitted round what is in the way
  days.js      plain calendar-day arithmetic on "YYYY-MM-DD" strings
  daylight.js  sunrise and sunset anywhere, on any date
  weather.js   a forecast up close, ten years of climate further out, and a stretch of it in one line
  calendar.js  what your calendar says about when you could travel
  fetchcal.js  fetching a pasted calendar address, guarded against reaching private hosts
  ics.js       calendar files out: a trip's days and deadlines as .ics
  overlap.js   where another person's free time and yours meet
  course.js    ordering trips into a route worth flying
  insight.js   the measured shape of the map, for "Read my map"
  regions.js   which part of the world a pin is in, from its coordinates
  coarse.js    spotting a pin named for a whole country, too coarse to be a destination
  similar.js   whether a place is already written down under another spelling
  ranges.js    the world's mountain ranges, roughly, for the map's relief layer
  vibe.js      what a trip feels like, as numbers on the profile's axes
  shell.js     the page the app opens on, with what its first paint needs already inside it
public/        single-page front end — vanilla ES modules, no build step
  app.js         state, the API client and jobs, navigation, theme and boot
  timeline.js    trips taken, read out of a Google Maps Timeline export in the page
  capture.html, capture.js  quick capture: one line, onto the bucket list, in the Mac app's small window
  feed.js        the feed: cards, reactions and their keys, briefs on kept cards, today's picks
  describe.js    Describe and the interview
  trips.js       the Trips list: what it asks first, planned, weekends, the year ahead, Taken and the log form
  trip.js        one trip: its plan, departure, bookings, exports, a day changed
  schedule.js    a plan laid onto real dates
  profile.js     the profile, what it remembers (with Tidy up) and the taste survey
  find.js        search, and the app's keyboard shortcuts
  notices.js     notices and what is read out to screen readers
  map.js         the map: pins, layers, popups, the map tools, places you've been, events, what to book next
  course.js      the journey and the course drawn on the map
  record.js      the charts and the travel résumé under Trips → Taken (inline SVG, no chart library)
  settings.js    Settings, the time-off questions and the calendar
  crew.js        what to say to each person, and the picture of who's free when
  photo-place.js placing a dropped photograph on the map
  pins.js        making a pin, and the inline yes/no it asks when one looks like a duplicate
  first-run.js   the Start here card
  boot.js        runs before first paint (theme, Mac-app class), as a file so CSP can refuse inline scripts
  mountains.js, massif.js, smoothzoom.js, dateline.js  the map's relief layer, zooming and dateline handling
  exif.js        reading a dropped photograph's GPS position
  dom.js, lib.js small helpers with their own tests; globals.d.ts types what the page uses unimported
  index.html, styles.css
data/          store.json, cached photos and the daily copies in backups/ live here (gitignored)
samples/       store.json: a made-up traveller with two plans, for npm run demo and the sample test
.github/       CI: tests, typecheck, e2e and npm audit on every push and pull request
test/          run with `npm test` (every test/*.test.mjs, via scripts/test.mjs)
electron/      the Mac app shell (main.js, preload.cjs for the page's bridge), self-check.mjs for npm run mac-check,
               and its icon: icon.icns, and icon.icon, the macOS 26 layered version
scripts/       package-mac.mjs builds the .app; make-icon.py redraws the icon (a chart on paper: an ochre dotted trail
               switching back across faint ink contours on warm off-white; one solid arc at tab size) for the Mac and the web
               e2e.mjs drives the page in a hidden Electron window (npm run e2e)
               mac-check.mjs opens the real Mac window and checks it, and the PDF save (npm run mac-check)
               demo.mjs starts the server on a copy of the sample store, with no key (npm run demo)
               test.mjs runs every test file
               pdf-smoke.mjs prints a plan to PDF as a check
               live-check.mjs and eval.mjs (with eval-baseline.json) run against the real API (by hand; they cost money)
dist/          the built app lands here (gitignored)
```

Runtime dependencies: `@anthropic-ai/sdk`, `leaflet`, `world-atlas` and `topojson-client`.

Hosting with accounts and the iOS wrapper were removed on 2026-11-26; they are kept on the `hosted-and-ios` branch.

Photographs come from each place's Wikipedia article — no API key, one request at a time, cached under
`data/photos` so a second download doesn't re-fetch. Flags, coats of arms, maps, stamps, satellite images
and old engravings are filtered out, and every photo keeps the credit and licence the document prints. Electron and `@electron/packager` are dev
dependencies, used only to build and run the Mac app.
