# Path Finder

A trip advisor that starts from what you listen to, watch and read rather than from a map.

<p align="center"><img src="docs/feed.png" alt="The Feed screen: a Hokkaido recommendation card with its taste tags, best months, length and budget, plus Plan this trip, Pinned and Not for me buttons, shown in offline mode with sample taste data" width="520"></p>

**[Instructions →](docs/INSTRUCTIONS.md)** · [System design](docs/SYSTEM-DESIGN.md) · [File structure](docs/FILE-STRUCTURE.md) · [Prompt log](docs/PROMPTS.md)

## What it is

Path Finder is a personal trip planner, scheduler and advisor. A short survey about your taste in music,
film, books and what you like to do becomes a travel profile. That profile drives an endless feed of
destinations, each argued from something specific you said. Before it plans a trip it interviews you
about why you want to go, then writes a full day-by-day itinerary with basecamps, bookings, money and
packing. Each plan teaches it something about you for the next one. Plans can then be laid onto real
dates, using the weather (a forecast up close, ten years of climate further out), daylight and your own
calendar. The server is plain Node (`node:http`, no framework) with a vanilla-JS single-page front end,
and every model call is a schema-constrained request to the Anthropic API. Without an API key it still
runs, in a clearly labelled offline mode. The same server runs two ways: locally in a browser, or inside
an Electron Mac app. Both are one person on one machine.

## Features

Screens: **Taste**, **Feed**, **Describe**, **Map**, **Trips**, **Profile**, **Settings**.

**Advising**
- **Taste survey to travel profile.** The profile has pace, solitude, physicality, novelty and more. It
  shows its working: which answer implied what.
- **Recommendation feed.** An endless feed plus a few "today's picks" each day. Pinning or dismissing a
  card steers the next batch, and places you've already been are skipped unless you said you'd go back.
  The places you pinned on the map yourself, with your notes on them, are its strongest signal and are
  never offered back. On a focused or hovered card, **B** adds it to the bucket list, **L** saves it for
  later and **X** turns it down.
- **A brief on every place you keep.** Adding a feed card to your bucket list writes a short, photographed
  brief on it in the background: why it suits you and what would make it wrong for you, three or four
  moments of what it would be like, when, how long, rough cost, getting there, and what to know, checked
  on the web. It reads like a magazine piece rather than a schedule. The Mac app saves each one as a PDF in
  Documents › Path Finder › Briefs; a browser opens it as a page to print.
- **Adaptive interview.** Up to two rounds, motive first. A half-finished interview can be reopened.
- **Full itinerary.** Each day gets morning, afternoon, evening, a meal and a fallback. The plan also
  covers basecamps, booking lead times, budget, packing and one deliberately uncomfortable thing.
- **Change one day.** Say what to change on any day of a plan and only that day is rewritten, with the
  rest left word for word. It says what the change leaves wrong elsewhere, and the old day can be put back.
- **Plan from a description.** The app opens on one question, "Where to next?", a box and three pictures
  from your feed. Write in your own words; the button appears once you do, with any part of a good brief
  still missing (where, why now, what would ruin it) as a click that starts a line for it. A picture puts
  its place into what you wrote. Anything left unsaid is listed as an assumption at the top of the plan.
- **A plan that thinks first, then gets a second read.** Before any day is written the plan states the one
  thing it has to get right, where your brief pulls against itself, and the generic trip it won't write. A
  second reader then rewrites up to four blocks that could be in anyone's trip, and says which and why.
- **Learnings cache.** Each itinerary adds learnings and constraints about you that go into every later
  prompt (the ones you keep, then the newest, 25 at most). You can forget, pin or remember individual
  entries, and **Tidy up** merges ones that say the same thing and drops ones a newer one contradicts,
  saying why, never touching the ones you keep; one click undoes it. Once more than 40 are remembered it
  tidies on its own after a plan (with a key), says so on the profile with **Undo**, and waits for ten more
  before doing it again.
- **"Which three to book next".** Picks the three places on your map most worth turning into trips next.
- **Trip "vibe" scoring.** Scores a trip on the profile's axes, plus how much of it is on water and how
  cold it is.

**Scheduling**
- **Dates and schedule.** Set a departure and the plan is laid onto real dates. Each day gets a start
  time chosen against first and last light, and the day's backup is used where the weather calls for it.
  Weather comes from Open-Meteo: a forecast within about a fortnight, otherwise a ten-year climate
  normal. The schedule always says which of the two it used.
- **Booking tracker.** Booking lines are parsed into deadlines ("six to nine months ahead"). You can tick
  them off, and you get pre-filled search links out to booking sites (no prices quoted).
- **Booking reminders.** Trips lists what has to be booked in the next month across every dated trip, with
  a count on its tab from a week out. The Mac app also sends a notification when a line is a month out, a
  week out, due and overdue, once each, and clicking one opens the trip. It can only do so while it is
  running; whatever came due meanwhile is said the next time it opens.
- **A date offered.** A plan with no date offers the earliest one its season can still be booked for, on the
  day the plan means, and one click takes it.
- **Next feasible season.** Works out the next time a trip can actually run once its booking lead times
  are counted.
- **Calendar in.** Paste a secret `.ics` subscription address from Google or Apple. Only whole-day
  blocks and how busy each day is are read from it.
- **Calendar out.** Download any dated trip as an `.ics` file. Its event IDs are stable, so downloading
  again updates the calendar instead of adding a second copy.
- **Year ahead and weekends.** "Year ahead" proposes trips for the coming months around fixed dates and
  holidays. "Weekends" suggests what fits in the next free weekend, by travel time from home.
- **Life constraints.** Home, passport, leave allowance and work pattern, stored exactly as you gave them
  (Settings → You and your time). With a passport named, the web check gives entry and visa rules for it
  rather than guessing from where you live, and older facts say they were checked before.
- **Crew.** Paste a group chat to see who is actually up for a trip, and when your calendar overlaps
  with what they said.
- **Course.** Orders your planned trips into a sensible route using beam search: a travelling-salesman
  problem with time windows.

**Map and records**
- **Map.** Leaflet with Natural Earth outlines served locally, plus monochrome OpenStreetMap tiles from
  zoom 7.
  - Shows pinned cards, trip routes, places you've been, events and hand-dropped pins.
  - Pins can be dragged and noted, and are coloured by region.
  - A vague pin ("a photo safari in Africa") can ask for three real suggestions.
  - Pasted lists are deduplicated against what is already on the map.
  - Wikipedia photos come with their credits.
- **Map reading, journey and route animations.** "Read my map", "Draw my journey" and "Draw the route".
  Mountain range spines give the map some relief.
- **Trip log.** A log of trips you've taken, with ratings, plus a **travel résumé** and charts under
  Trips → Taken.
- **Trips asks before it lists.** A dated trip whose last day has gone by asks how it went and opens the
  log already filled in (or takes its date back if you didn't go). A trip left mid-interview for over a
  week, or one whose plan was cut off by the app closing, offers Finish or Set aside. With two or more
  undated plans, **Which one next?** lists them by the earliest day each season can still be booked
  for, with that date one click away. Each date is fitted round your calendar, your dated trips and the
  other plans: moved up to three weeks, or a year if the calendar blocks the whole season, and it says why.
- **The plan as it's written.** While an itinerary is being written, the wait shows its brief, its title
  and each day's shape as soon as that day is finished, instead of a clock alone. Reloading, or opening the
  trip from the list, picks the wait up where it is rather than offering to build it again.
- **Deadlines that decide the season.** An undated plan whose offered date needs booking within a month is
  in Book soon and in the reminders ("Choose a date: …"). A dated trip whose permit window has already shut
  says it can't run then, and offers the next date it can.
- **Search everything, plans included.** ⌘K or / searches trips, places, notes, what it remembers and
  settings, and reads inside every plan: the days, the bases, what to book, the packing, your own notes and
  the answers to questions you asked of it. A match in a day opens the plan at that day.
- **Back and Forward, and an address for each trip.** Every screen and trip is a step in the window's
  history (`#/trips`, `#/trip/<id>`), so Back, ⌘[ and ⌘] in the Mac app, and a trackpad swipe move through
  them, and a reload on a trip comes back to it.
- **Side by side.** Trips → Show → Side by side lays the plans out in one table: days, when, cost, distance
  from home to the first base, bases, permits and what is left to book. Each heading sorts. Costs are each
  plan's own estimate converted to one currency (yours by default, or pick one) at the European Central
  Bank's daily reference rate; hover a cost for the plan's own words. The plan page shows the same figure
  under its budget. A Weather column gives the usual high and low, how many days in ten see rain and the
  usual sky at the first base over the plan's dates (or its offered dates), from ten years of records, asked
  for one plan at a time and kept on the plan. Rows on the list say when two plans share ground.
- **A plan of your own.** Tick off what to bring as it goes in the bag. Write a note on the plan or on any
  day (only you see notes: they stay out of shared links, and out of saved copies unless you pick "The page
  with my notes"). A day's note keeps the theme of the day it was written on; if a rebuild changes that
  day, the note is listed under the plan's note as from before the rebuild rather than put on another day.
  Ask a practical question ("can a hire car go on the ferry?") and get an answer from the web with its
  sources, kept on the plan and given to the plan when it is rebuilt or a day is changed. Make a copy to try
  another month, length or company without losing the original.
- **What a plan sits near.** Opening a plan lists your own pins within about two hours of a base, and any
  other plan that stays on the same ground (the two Lofoten plans both go through Bodø), with "Combine
  them into one plan": a new plan from both interviews, ready to build, the two left as they are. The route opens in
  Google Maps, or saves as a `.kml` file for My Maps or Google Earth with each base, its days, the route and
  your pins nearby.
- **Your usual kit, and copying what's left.** What you always bring is added to every plan's list and
  ticked per plan; "Copy what's left" puts the rest on the clipboard for Reminders or Notes.
- **Confirmations and questions across plans.** Paste a booking confirmation and the lines it covers are
  ticked with the reference and time beside them. "Ask across your plans" on Trips answers from the plans
  themselves ("which works in March without a permit?"). Both need a key.
- **After an update, what's new.** The first launch of a new build says what changed since the last, once.
  Settings → Your data says which build is running and when it was made.
- **Packing that thinks ahead.** Start your usual kit from what your plans keep asking for, and each plan
  adds what its weather calls for (rain on most days, cold nights, heat).
- **Light for photographs.** Each day of a plan with a date, or one offered, shows sunrise, sunset and the
  golden hours either end, where that day is spent.
- **Side by side, filtered.** A month, no permits, under a cost, within so many hours: answered from the
  plans, no key needed. Plans longer than the leave you gave in Settings are flagged.
- **In the Mac app.** "Listen to this plan" reads it aloud into an audio file with the Mac's own voice.
  "Jot down a place…" in the Dock menu, or ⌥⌘P anywhere, adds a place without opening the window.
- **Choosing, and dates to choose from.** "This or that" on Trips shows the undated plans two at a time
  until one is left, and the list follows your order. A plan offered a date also offers others its season
  allows, clear of your calendar. When time away in your calendar has ended, Trips asks whether you went.
- **More from the Mac app.** "Send to Reminders" puts a plan's bookings, due by their book-by dates, and
  what's left to bring onto a Reminders list that reaches your phone. "Use the key on the clipboard" in the
  Dock menu sets and checks an API key without opening Settings.
- **Trips you've taken, from your Timeline.** Trips → Taken → From Google Maps Timeline reads the phone's
  Timeline export or Takeout's Location History in the page, finds the stays away from home, names them
  from places you already have, and lists them to tick before any is logged.
- **A plan you already have.** Describe → "Already have a plan written somewhere?" brings a pasted plan in
  as it is, so the packing, notes, maps file and Side by side work on it. Needs a key.
- **On the trip, and from here.** A trip under way opens at today's day, marked. Each plan says how many
  hours its clocks are from yours. Side by side gives a rough journey time and what the next year's plans
  add up to in one currency.
- **Still open, ten days out.** A dated trip leaving in the next ten days lists at the top what is still
  open: bookings not marked booked, what to bring not ticked, and facts new since the last check.
- **Plans nobody has touched.** Trips offers to set aside plans not opened, rebuilt, dated or checked in two
  months, each ticked and untickable. Notes, ticks, questions and copies count as touching a plan. Set aside
  keeps everything; "Not now" asks again in two months, and is kept in the store, not per browser.
- **Facts checked again as a trip comes close.** With a key, a dated trip leaving in one to eight weeks has
  its web-checked facts looked up again unasked once they are a fortnight old (or were checked for another
  month or passport), at most once a week, and the plan lists what is new.
- **Work nobody is waiting for, at half price.** That check, and tidying what it remembers once the list
  passes 40 lines (now a few minutes after starting as well as after a plan), go through the Message
  Batches API, which costs half and answers within the day. What was sent is kept in the store by its batch
  id and collected every ten minutes, so quitting loses nothing; where no batch can be made, the call runs
  live as before. Spend records batched calls at their price, and Settings says what batching saved. What
  came back while the app was shut is collected as soon as it opens. A plan whose facts are out being
  checked says so.
- **A key that was turned away is said.** The key is tried when it is saved and when the app starts, by
  looking the model up, which costs nothing. A rejected key shows as "Key rejected" in the header and in
  Settings, and nothing is sent unasked until a new one is saved. Settings can try a turned-away key again
  without pasting it.
- **The Dock says what is due.** In the Mac app the icon carries the number of bookings overdue or due this
  week, and right-clicking it lists those trips, each opening its plan. Looked at every ten minutes and
  when the window comes forward.
- **Send to your phone.** In the Mac app, a trip's More menu makes the plan a PDF and opens the Mac's share
  menu on it: AirDrop, Messages, Mail. Shared links leave out entry and visa rules, which are written for
  your passport.
- **Exports.** Itineraries, place briefs and the résumé come out as a self-contained HTML document (photos and an SVG
  route map inside it) or as Markdown. The Mac app can also print to PDF. The whole store can be
  exported and imported as JSON, and a copy is kept each day for a week (Settings → Your data → Put this
  day back), and also in a folder you choose, such as iCloud Drive, without the key or calendar address.
  Every plan can be saved as one page. A calendar can be a file you choose rather than an address.
  Plans can be set aside for a while and come back on their own.
- **Spend tracking.** Records the tokens each model call used, and shows a running cost in Settings. A
  monthly limit can be set there; once reached, nothing more is sent until the next month.
- **The week, on Monday.** The Mac app says once a week what to book, which dates need choosing, and which
  plans have gone quiet; the Dock counts what is due.

**Running modes**
- **Local** (default). One user, a JSON file store, bound to loopback, with cross-origin writes refused.
  On macOS the API key can be moved into the Keychain.
- **Mac app.** Electron shell that runs the same server on a random loopback port.
- **Hosted and iOS: frozen.** Accounts with email sign-in, Postgres or SQLite stores, rate limits, the
  Fly.io deploy and the SwiftUI shell for iPhone were taken out on 2026-11-26, since only the Mac app was
  in use. They are kept whole on the `hosted-and-ios` branch, as of the commit before they were removed.

## Setup

Requirements: Node.js 22.13 or newer (developed on Node 24). Optional extra: Python 3 to redraw the icon.

```bash
git clone git@github.com:amalmehta/path-finder.git
cd path-finder
npm install
```

## Running

```bash
npm start
```

Then open http://localhost:4400 (set `PORT` to change it). `npm run dev` restarts on file changes.
`./run.sh` installs dependencies if they're missing, then starts the server.

Data goes to `data/store.json` and `data/photos/` (both gitignored). Set `PATH_FINDER_DATA_DIR` to put them
somewhere else.

Other entry points:

| Command | What it does |
|---|---|
| `npm run app` | Runs the Electron shell from source (data in `~/Library/Application Support/Path Finder/`). |
| `npm run package:mac` | Builds an ad-hoc-signed `dist/Path Finder-darwin-<arch>/Path Finder.app`. |
| `npm run install:mac` | Builds it and puts it in `~/Applications`, so the app you open isn't inside a checkout that may be cleaned up. Refuses while that copy is open. |
| `npm run demo` | Opens a copy of `samples/store.json` (a made-up traveller with two plans) on port 4500, with no key, so nothing spends and your own store is untouched. |
| `npm run icon` | Redraws the app icon (`python3 scripts/make-icon.py`). |
| `npm run typecheck` | Type-checks the plain JS with TypeScript (no build output). |
| `npm run e2e` | Drives the page in a hidden Electron window. |
| `npm run mac-check` | Opens the Mac app's own window for half a minute on a throwaway data folder: each screen light and dark, the header clear of the traffic lights, and "Save as PDF" to a file. Screenshots in `dist/mac-check/`. |

## Tests

```bash
npm test
```

This runs every `test/*.test.mjs` file, each in its own process and in name order (no test framework),
stopping at the first failure. GitHub Actions runs the same on every push to `main` and every pull request,
on Node 22.13 and 24, along with `npm run typecheck` (TypeScript checking the plain JS), `npm run e2e` (the
page driven in a hidden Electron window) and `npm audit`. They cover the following:
- Schemas, checked for keywords the structured-outputs API rejects.
- The API wrapper, run against a mock Messages endpoint.
- Date, season, daylight, calendar and `.ics` logic.
- Map geometry, photos and EXIF.
- Shared links and safe calendar fetching.
- An end-to-end flow from taste to itinerary, résumé and map against a mocked API.

Nothing calls the live Anthropic API. To run one file on its own: `node test/<name>.test.mjs`.

`npm run perf -- <folder with store.json>` opens the app in a hidden window on a copy of that store and
says how long it took to open, each tab's click-to-frame time and the longest task, and how long a plan
takes to open. On the Mac app's store (13 plans, 47 pins) on 29 November 2026: every tab within a
frame or two, Trips' first visit 30 ms (was 170), the map 57-66 ms a visit (was 127-226) and 0.14-0.32 s
the first time (was 0.5-1.7 s), a plan 59-72 ms (was 77-124).

`node scripts/live-check.mjs` is the exception, run by hand: one real trip from taste to schedule against the
live API, on a throwaway data folder, checking each answer is real and complete. It needs `ANTHROPIC_API_KEY`
(or `--key-from-mac-app` to use the key the Mac app keeps) and stops past `--budget` dollars (default 5). On
26 October 2026, with calls split across models (below), it passed every step for $0.75 in about six
minutes: the itinerary took 3.7 minutes and $0.45, the profile 56 seconds and the first feed batch 45. The
same run all on `claude-opus-5` a day earlier took about ten minutes and cost about $1.00 (the app then
reported $3.00, from a price list that had Opus 5 at three times its real price).

`node scripts/eval.mjs` plans three fixed trips (a Faroes shoestring week, Kyoto in November, and an open
brief) and scores each on what a script can judge: the place and length asked for, every day filled, places
where they belong on the map, the budget asked for, and facts checked with sources. `--save` keeps a run and
`--compare` flags anything that passed before and fails now. The baseline in `scripts/eval-baseline.json`
scored 24 of 24 on 26 October 2026, for $1.88.

Before writing an itinerary for a known place, the planner searches the web for entry and visa rules, permits
and their windows, seasonal closures, the official travel advisory and typical prices. Each fact it finds is
kept with the pages it came from, shown on the trip page, and given to the itinerary to prefer over what the
model remembers.

Which model a call uses depends on the job: `claude-opus-5-5` for anything that plans or judges,
`claude-sonnet-5-5` for interview rounds and looking up an event's dates, and `claude-haiku-5-5` for
placing a pin and filling in what you'd do on a card (`server/claude.js`, `TIERS`).

## Environment variables

None are needed to run locally. Names only:

| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Anthropic API key. Can also be saved in Settings or put in `.env`; without one the app runs offline. |
| `PORT` | HTTP port (default 4400). |
| `HOST` | Bind address (default loopback). |
| `PATH_FINDER_DATA_DIR` | Folder for `store.json` and cached photos. (`TRIP_DATA_DIR`, its old name, still works.) |
| `PATH_FINDER_NO_KEYCHAIN` | Set to `1` to stop the macOS Keychain being used for the API key. (Old name: `TRIP_NO_KEYCHAIN`.) |
| `PATH_FINDER_ARCH` | Architecture override for `npm run package:mac`. (Old name: `TRIP_ARCH`.) |
| `WEATHER_FORECAST_URL`, `WEATHER_ARCHIVE_URL` | Override the Open-Meteo endpoints (for example in tests). |
| `RATES_URL` | Override the ECB daily exchange-rate file (for example in tests). |
| `PATH_FINDER_SIGN_IDENTITY`, `PATH_FINDER_NOTARY_PROFILE` | A Developer ID certificate, and a `notarytool` keychain profile, for a Mac build that opens on other Macs. Ad hoc without them. |

## Known gaps

- **Live API runs are by hand.** `scripts/live-check.mjs` has run one trip end to end with real credentials,
  but it isn't in CI (it cost $0.75 on its last run), so the real model's answers are only checked when someone runs it.
  `scripts/eval.mjs` plans four fixed briefs and checks the mechanics and what each plan did with its
  brief (hard limits kept, stock phrasing, the second read); `--judge` adds a model's rating of eight
  blocks per plan as generic or specific. Its quality checks have not yet been run live.
- **Offline mode is deliberately thin.** It uses tag-matching over 30 built-in destinations, a fixed
  interview and an empty itinerary scaffold.
- **Interview caps at two rounds.** Anything left unsaid becomes an assumption to correct afterwards.
- **Unreadable stores are only backed up.** A `store.json` that won't parse is copied aside and the app
  says so; putting it back is a manual job.
- **The Mac app is ad-hoc signed by default.** It runs on the machine that built it. Named a Developer ID
  and a notarytool profile (above), the build signs and notarizes; that path has not been run here, for
  want of a certificate.
- **Map regions are approximate.** They are coordinate boxes, so pins near borders can be coloured
  wrongly. Mountain ranges are approximate spines.
- **Prices and costs can go stale.** Spend tracking uses a copied price list, and booking links hand
  off rather than quote prices.

## How it was built

How this was built and how it works, with diagrams: [docs/HOW-IT-WAS-BUILT.md](docs/HOW-IT-WAS-BUILT.md)
