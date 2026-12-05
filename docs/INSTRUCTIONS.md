# Instructions

[← README](../README.md) · [System design](SYSTEM-DESIGN.md) · [File structure](FILE-STRUCTURE.md)

## What it does

It does thirteen things:

1. **Reads your taste.** A short survey, one question at a time. Music, film and books are multiple
   choice — pick what fits, and type in the artist, director or author that a genre can't carry, which
   joins the same answer as a chip you can take back out. What you actually do when you get there is
   its own question — walking, diving, wildlife, sitting still — because two people who love the same
   records can want completely different days. Places that stuck and anything else worth
   knowing are written out, and it ends on a page where you can change any answer. Once the profile is
   built the survey leaves the nav — it's onboarding, not somewhere you keep going back to — and lives
   behind "Your taste" on the Profile screen. It derives a travel
   profile — pace, solitude, physicality, novelty appetite — and shows its working: which record
   implied what about how you want to move through a place.
2. **Scrolls you recommendations.** An endless feed of destinations argued from your taste, not from
   popularity. Each card names the specific thing of yours it draws on. Pin and dismiss signals feed
   straight back into the next batch, and so do the places you pinned on the map by hand, with your
   notes on them, which are never suggested back. Click a card (or point at it) and press **B** to add
   it to the bucket list, **L** to save it for later or **X** to turn it down; focus moves to the next.
3. **Interviews you before it plans anything.** Up to two adaptive rounds, starting with motive
   rather than logistics — what the trip is *for*, what you're leaving behind, what would ruin it.
   A trip taken to decompress and a trip taken to shake off a rut go to the same city and should look
   nothing alike, so the interview outranks the profile when the itinerary gets written.
4. **Writes the full itinerary.** Day by day with morning / afternoon / evening / meal / fallback,
   basecamps and why them, what to book and how far ahead, real money, packing specific to this trip,
   one deliberately uncomfortable thing, and where your taste literally shows up in the plan.
5. **Plans from a description.** On the Describe screen, write what you want to do in your own words.
   The itinerary is built around it, with your taste deciding how the days run — pace, what fills the
   empty hours, where you eat and sleep — but never overriding what you asked for. Name a place or
   don't; if you don't, one is chosen to fit both your description and your taste. Anything you left
   unsaid is decided for you and listed at the top of the plan, so you can correct it. Tick "Interview me
   first" to be asked a few questions before it is written.

   The screen starts as only the question, the box and three pictures. Once you write, the button and
   "Interview me first" fade in, and once there is a sentence, any of six parts of a good brief that are
   still missing (when, how long, where, the days, why now, what would ruin it) show as small "+" links.
   They are word matches, not understanding, so they are generous; nothing is refused for leaving one out.
   Click one and a line is started for it ("It's wasted if "). Why it's there: a vague brief is the main reason a plan comes out generic. "Ten days in Japan" can
   only be answered with the trip everyone takes; "it's wasted if every day is a queue" rules most of it out.

   Below are three places from your feed, a photograph and a name each (hover for the pitch): pinned ones
   first, then a different three each day, never ones you dismissed. Clicking one puts "Somewhere like <place>." into the
   brief, and clicking another swaps it, so you can start from a picture and write the why around it.

   A written plan opens with **Has to get right**: the one thing the plan committed to before writing any
   day. Click it for where your brief pulled against itself and how that was settled, the generic version
   it chose not to write, and what the second read changed. The second read is a separate, cheaper model
   call that goes over the finished plan against that brief and rewrites up to four blocks that are
   generic, off-brief or unworkable, leaving the rest word for word. If it fails, the plan stands as first
   written. It adds about half a minute to a build.
6. **Takes a pasted list.** On the Map, paste places you want to go; on Trips → Taken, paste places
   you've been. Bullets, numbering, one per line or a single comma-separated line all work, repeats are
   dropped, and anywhere the built-in list knows goes straight onto the map. **Choose a file** takes
   Google Maps saved places (the `.json` from Takeout), a My Maps layer (`.kml`), or a sheet (`.csv`) with
   a name or title column; places with coordinates (in the file, or in a maps link) land where they are,
   and a note in the file becomes the pin's note.
7. **Keeps a log of trips you've taken.** On Trips → Taken, record where you went, when, for how long,
   who with, a 1–5 rating, the best part, what didn't work and whether you'd go back. The log goes into
   every recommendation and itinerary, and the feed stops re-suggesting places you've been unless you
   said you'd return. A planned itinerary has "Been? Log how it went" to log it against the plan, and
   once a dated trip's last day has passed, the top of Trips asks **How did it go?** with the log already
   filled in, or **I didn't go**, which takes the date back off.
8. **Hands you the itinerary as a file.** Every plan has a schedule table (a row per day against
   morning, afternoon, evening and a meal), photographs of the destination and each place you sleep, and
   a route map drawn from the same world outlines the app's map uses. Download it as one self-contained
   file with the pictures inside it, as plain Markdown, or — in the Mac app — print it straight to PDF.
   **Add to calendar**, next to Share and PDF on the trip's page, downloads an `.ics` file that opens in
   Apple Calendar, Google Calendar, Outlook or anything else that reads the format. It holds one
   all-day event for the whole trip, one all-day event per day (on its scheduled date, or counted from
   the departure if there's no schedule yet), and an hour-long event for anything the schedule gave a
   clock time. Each carries the trip's title, the place and the base you sleep at that night, the day's
   plan, and any note you wrote on the trip's pin. Clock times are read in *your* time zone — the one
   your browser reports, the same one that decides what "today" is — and written in UTC, so the server's
   own zone never comes into it. Every event's ID comes from the trip and the date, so downloading
   again and re-importing updates the events already in your calendar instead of duplicating them.
   Events are marked free, not busy. A trip with no departure date and no schedule shows the button
   switched off, with "needs a date" beside it.
9. **Builds a travel résumé.** Under Trips → Taken: the counted record — trips, places, days away, the
   years you span, your average rating, how often you'd go back — and, written around those numbers, what
   you're good at, the patterns in your record, your signature trip, edges you haven't pushed and what
   follows from them. It downloads like an itinerary, led by a photograph of your highest-rated trip.
10. **Reads your map as one picture.** "Read my map" on the Map screen takes every pin at once and says
   what the shape of it means: the balance of been against want, which hemisphere and latitudes you lean
   to, how far your wanted places sit from anywhere you've actually been, the widest gap on it, and what
   the map avoids. The geometry is measured either way, so it works without an API key; with one the
   measurements get read rather than recited, and the notes you wrote on pins carry the most weight.
11. **Draws your travel.** On your Profile: places adding up over time, trips per year, and the months
   you actually go — each chart drawing itself as it appears. On the Map, "Draw my journey" traces your
   logged trips in date order, leg by leg, from your first year to your last. A planned trip has its
   own route: "Draw the route" on its pin, or "See on map" from the itinerary, zooms to the trip and
   walks its basecamps in order — each leg arcing in after the one before it, every stop numbered with
   the nights you'd spend there.
12. **Maps what you've pinned.** Destinations pinned from the feed, every trip (with a dashed route
   between its basecamps), places you've been (from your trip log and taste profile), and pins you drop yourself by
   clicking the map. Drag any pin to correct it. Anything without coordinates is listed underneath,
   and can be placed automatically or by hand. Anything too vague to place — "a photo safari in Africa"
   — can ask for suggestions instead: three real places that would satisfy it, each with a reason and
   its cost. Taking one pins it there and gives it the real name, keeping what you wrote as its note. Every pin takes a note of its own — a trip, one of its
   basecamps and a saved card all keep separate notes, held against the pin rather than the record that
   drew it, so a note survives the map being rebuilt. Pins are coloured by part of the world — Europe,
   East Asia, Southeast Asia, Oceania, Latin America and the rest — with the shape still saying what
   kind of pin it is, and the legend filters by either. Clicking a pin shows photographs of what the
   place is known for, pulled from its Wikipedia article with the photographer and licence printed
   under them — no API key, fetched once per place and then kept. Click one to open it full size, with
   the arrow keys walking the rest and Escape closing it.
13. **Shares a trip as a read-only link.** **Share link**, at the top of a planned trip, makes an
   address like `https://…/s/9fK2…` that anyone can open without the app or an account. The page shows
   the trip's title, its dates (from the schedule if there is one, otherwise counted from the departure),
   the places you sleep, the day-by-day plan with each day's fallback, and the notes on the trip's pin and
   its basecamps. It never shows your taste profile, learnings or constraints, the interview, budget,
   bookings, packing, other trips, or any note you've marked private — tick **Private — not on a shared
   link** under a note on the trip or one of its basecamps. Nobody can change anything through the link.
   Asking again gives back the same link; there is one per trip. **Turn off link** asks first, the same
   way deleting a log or erasing everything does, because it can't be undone: from that moment the
   address answers "Not found", and sharing again makes a different address. **Settings → Shared links**
   lists every link that is on, with a **Turn off** for each. Links don't survive a restore, an import or
   **Erase everything**, and they're left out of exports and backups. Running on a laptop (`npm start` or
   the Mac app), the server only answers this computer, so a link only opens here — and in the Mac app,
   only until it restarts on a new port. Sending one to someone else needed the hosted version, which is
   kept on the `hosted-and-ios` branch.
14. **Writes a brief on every place you keep.** Put a feed card on your bucket list and a brief on that
   place is written in the background, about a minute with a key: the facts are checked on the web first
   (entry, permits, closures, prices), then a short piece is written around them, with the cover and a
   spread of pictures from the place's Wikipedia article and one picture for each moment it describes. It
   says why the place suits you and what would make it the wrong trip, three or four moments of what being
   there is like, when to go, how long, a rough cost (an estimate, labelled as one), how you'd get there and
   what to know before deciding. With a home set in Settings it ends with a map from there. In the Mac app
   the PDF is saved to **Documents › Path Finder › Briefs** as soon as it's written, and **Open brief (PDF)**
   on the card opens it in Preview, printing it again first so it's always current. In a browser, **Read the
   brief** opens it as a page to print or save. **Save as a file** keeps one self-contained HTML copy with
   the pictures inside it. Cards kept before briefs existed get a **Write the brief** button rather than
   one each automatically, so nothing is spent without you asking. Each brief costs a web search and one
   model call (not yet measured on the live API). Without a key, the brief is made from the card alone and
   says so.

Everything is logged. Each itinerary yields durable **learnings** and **constraints** about you, which
are cached and fed into every future prompt — so the second trip you plan here is better informed than
the first. Only 25 go into a prompt (the ones you mark **Always use**, then the newest), so on your
Profile **Tidy up** merges the ones that say the same thing into one line and drops any a newer one
contradicts, listing what it dropped and why. It never touches the ones you keep, and **Undo** in the
message puts the list back exactly. With a key, once more than 40 are remembered, the same tidy runs on
its own after a plan is written; the profile then says when, how many became how many, and offers
**Undo**. It runs again only after ten more have come in, and not at all after an undo until then.

**The top of Trips** asks about what is waiting on you, one line each and only when it applies: a trip
that has ended and wasn't logged, trips left half-started (mid-interview for over a week, or cut off
because the app closed while the plan was being written — **Finish it** or **Set aside**), and, once
two or more plans have no date, **Which one next?**: each undated plan with its length, budget and
season and the earliest day its season can still be booked for, soonest first, with **Leave …** to
take that date. The date is fitted round what is already there: time away in your calendar, the trips
that have dates, and the dates offered to the other plans. It moves a week at a time, up to three, and a
year only when your calendar blocks the whole season; two plans whose seasons can't be parted keep the
same date and say so. The line under each says what it moved to miss, or that it's clear in your
calendar. The trip's own page offers the same date with the same reason.

**While a plan is written** (five or six minutes with a key) the wait shows what is finished: the line the
plan has to get right, its title, and each day's theme and blocks as soon as that whole day is written.
The second read may still rewrite a block after that, and it says so once every day is in.

## Running it

```bash
npm install && npm start
```

Then open http://localhost:4400. Set `PORT` to use a different port.

### API key

Recommendations and itineraries are written by `claude-opus-5-5`; interview rounds, the second read of a
finished plan and looking up an event's dates by `claude-sonnet-5-5`; pin placement and what you'd do on a
card by `claude-haiku-5-5`. Provide a key any of these ways, checked in this order:

1. Saved in the app under **Settings**. On a Mac it goes to the macOS Keychain; elsewhere (or with
   `PATH_FINDER_NO_KEYCHAIN=1`) it lands in `data/store.json`, which is gitignored.
2. `export ANTHROPIC_API_KEY=sk-ant-…`
3. A `.env` file in the project root containing `ANTHROPIC_API_KEY=sk-ant-…`

**Without a key it still runs**, in offline mode: destinations are tag-matched against a built-in list
of 30 (each with coordinates, so the map works), the interview is a fixed script, and the itinerary
comes out as an empty scaffold. The UI says so on every screen that's affected — it never passes
scaffolding off as a plan.

### The map

Leaflet and the world outlines are served from `node_modules`, so there's no CDN. The world is drawn
from Natural Earth country outlines (public domain, via `world-atlas`) in the app's own colours, so the
map looks the same offline. Street-level OpenStreetMap tiles fade in only from zoom 7, turned monochrome
to match; those need an internet connection and are meant for light use, which a personal planner is.

Where a pin's position comes from, highest priority first: a drag by hand, the coordinates Claude
returned with the destination or basecamp, the offline dataset, and last, the "Place them
automatically" call. Coordinates of (0, 0) are treated as "couldn't place this".

## Mac app

```bash
npm run package:mac
```

Builds `dist/Path Finder-darwin-x64/Path Finder.app` for this Mac's architecture (arm64 on Apple
Silicon) and ad-hoc signs it. Open it from Finder, or drag it into Applications.

- The app runs the same server inside itself, on a random port bound to 127.0.0.1, and shows it in a
  native window. Closing the window leaves the app running, Mac-style; click the Dock icon to reopen it.
- Its data lives in `~/Library/Application Support/Path Finder/data/store.json`, separate from the
  `data/` folder `npm start` uses. Settings shows the exact path.
- Apps opened from Finder don't see shell environment variables, so add your API key in Settings.
- Quitting while a plan or brief is being written asks first: the work stops with the app. A plan
  cut off anyway is listed at the top of Trips the next time it opens.
- **Go** menu shortcuts (⌘1–5, ⌘K, ⌘,) work with the window closed: it opens on the screen asked for.
- The build never includes `data/`, tests, or a `.env` file.
- It's signed ad hoc: enough to run on this Mac, not to hand to other people. That needs an Apple
  Developer ID and notarisation.
- `npm run app` runs the shell straight from source, for development. It shares the app's data folder,
  and only one copy of either runs at a time.
- The packager's warning about a missing `.icon` file is harmless: it also looks for macOS 26's newer
  icon format, and uses the `.icns`.

The server only answers requests addressed to localhost and refuses cross-origin changes, so other
websites open in your browser can't reach it or spend your API credits. That applies to `npm start` too.

## Tests

```bash
npm test
```

`test/schemas.test.mjs` walks every schema the app sends and fails on JSON Schema keywords the
structured outputs API rejects with a 400 — `minimum`, `maximum`, `maxLength`, `maxItems` and so on.
The mock-API tests can't catch that, because a mock accepts any schema. It also checks the offline
dataset's coordinates.

`test/claude.test.mjs` runs the API wrapper against a mock Messages endpoint and asserts the outgoing
request shape (model, schema, cached system prompt, refusal fallbacks), the streaming and
non-streaming response paths, refusal handling, and the graceful drop of the fallbacks beta if an
account doesn't have it.

`test/ics.test.mjs` pins the calendar file: RFC 5545 escaping (backslash, semicolon, comma, every
kind of line break, stray control characters), folding at 75 octets without splitting a character,
timed events landing on the right UTC moment for several zones either side of a daylight-saving
change, all-day dates not moving with the zone, undated and impossibly-dated trips giving no file, and
event IDs staying the same across downloads made at different times and in different zones.

`test/share.test.mjs` covers shared links. It plants a marked secret in every private corner of a store — taste, profile, learnings,
constraints, interview answers, budget, bookings, another trip, a note marked private — and fails if any
of it reaches the shared page. It also checks that a guessed, malformed, revoked or deleted-trip link gets the
same plain 404 down to the headers, that turning a link off works before the response comes back, that
exports and backups never carry a token, and that a token written into an imported store opens nothing.

`test/flow.test.mjs` walks the whole product — taste → profile → feed → interview → itinerary →
cache → map, plus planning from a description, the trip log, the downloadable itinerary, the travel
résumé and the reading of the map — against a mocked API. It asserts that each stage receives the
context it should, and that the map folds pinned destinations into their trips, places what it can,
refuses junk coordinates, lets hand-dropped pins be moved and removed, and keeps a separate note
against every pin — including two pins that stand for the same destination.

These run against a mock API. One real trip end to end is `scripts/live-check.mjs`, run by hand (see the
README's Tests section for its last result).

## Notes

- Model output is rendered with `textContent` throughout, never `innerHTML`. Map pin markup contains
  only constants; names and notes go into popups built as DOM nodes.
- The store writes atomically (temp file plus rename) and flushes on exit, so an interrupt can't
  truncate your history.
- Your key is only ever sent to the Anthropic API.
- A shared link's page is built from a list of what may go out, not of what may not, so anything added to
  a trip later stays off it until it's added there on purpose. The page runs no script and loads nothing.
