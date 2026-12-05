# System design

How Path Finder is put together. Back to the [README](../README.md) · [Instructions](INSTRUCTIONS.md) · [File structure](FILE-STRUCTURE.md)

## Overview

Path Finder is a small Node server and a single-page front end. The server turns your taste in music, film and
books into a travel profile, a feed of destinations, a short interview and a full itinerary, each as one
schema-constrained call to the Anthropic API, and keeps everything in one JSON file. Without a key the same
routes fall back to an offline dataset. A Mac app runs the same server inside Electron.

```mermaid
flowchart LR
    subgraph Front["Front end (public/)"]
        UI[Screens: Taste, Feed, Describe,<br/>Map, Trips, Profile, Settings]
    end
    subgraph Server["Node server (server/)"]
        R[Router + loopback guard<br/>http.js, routes/]
        PR[Prompts + schemas]
        C[API wrapper<br/>claude.js]
        O[Offline fallback<br/>offline.js]
        H[Helpers: bookings, season,<br/>insight, regions, résumé]
        X[Export: document, Markdown,<br/>route map SVG]
        PH[Photos]
        S[Store<br/>store.js]
    end
    UI -->|fetch /api/*| R
    R --> PR --> C -->|structured JSON| A[Anthropic API]
    R -->|no key| O
    R --> H
    R --> X
    R --> PH -->|lead images| W[Wikipedia / Wikimedia]
    R <--> S --> D[(data/store.json<br/>data/photos)]
    UI -->|Leaflet + world outlines<br/>from node_modules| R
    E[Electron shell] -->|runs server on 127.0.0.1,<br/>random port| R
```

## Components

| Part | What it does | Where |
|---|---|---|
| **Router** | `node:http` with a route table; serves `public/` and vendored map libraries, refuses non-loopback hosts and cross-origin writes, maps errors to JSON. | `server/http.js`, `server/routes/` |
| **API wrapper** | One structured call: cached system prompt, who the traveller is (profile, taste, what is remembered) as a cached first block ahead of the question, JSON schema output, streaming for long responses, friendly error codes, refusal and truncation handling, optional refusal-fallback beta that switches itself off if rejected. Resolves the key from the macOS Keychain (where Settings saves it on a Mac), then the store, then the environment, then `.env`. | `server/claude.js` |
| **Prompts and schemas** | Every system and user prompt, and the schema each response must match (profile, feed, interview, itinerary, résumé, map reading and more). | `server/prompts.js`, `server/schemas.js` |
| **Offline fallback** | 30 tagged destinations with coordinates, a keyword lexicon, a fixed interview and an empty itinerary scaffold. | `server/offline.js` |
| **Store** | Loads, migrates and saves the single JSON document; debounced atomic writes, flushed on exit; a corrupt file is backed up, not lost. | `server/store.js` |
| **Planning helpers** | Booking lead times, the next season a trip can still run, trip ordering, map geometry and regions, country-level pin detection, pasted-list parsing, résumé stats. | `server/bookings.js`, `season.js`, `insight.js`, `regions.js`, `coarse.js`, `places.js`, `resume.js` |
| **Shared links** | A random token per trip opens a read-only page at `/s/<token>`, with no session. The page is built from an allow-list of fields (title, dates, places, day plan, non-private trip notes) and runs no script. | `server/share.js`, `/s/` handling in `server/index.js` |
| **Export and photos** | Self-contained itinerary, place-brief and résumé documents, Markdown, an SVG route map from bundled outlines, and Wikipedia photos with credits, cached on disk. | `server/export.js`, `mapsvg.js`, `photos.js` |
| **Front end** | Vanilla ES modules, no build step; Leaflet map, inline SVG charts; model text rendered with `textContent`. | `public/` |
| **Mac app** | Electron shell: single instance, server on a random loopback port, data in Application Support, print to PDF (a save dialog for plans; place briefs straight into Documents/Path Finder/Briefs). | `electron/main.js`, `electron/preload.cjs`, `scripts/package-mac.mjs` |

## Main flows

**Plan a trip from a feed card**

```mermaid
sequenceDiagram
    actor You
    participant UI as Front end
    participant Srv as Server
    participant API as Anthropic API
    participant Store as store.json
    You->>UI: Plan this trip
    UI->>Srv: POST /api/trips
    Srv->>API: interview round (taste, profile, past trips, learnings)
    API-->>Srv: questions
    Srv-->>You: questions
    You->>UI: answers
    UI->>Srv: POST /api/trips/:id/answers
    Srv->>API: second round, then ready
    UI->>Srv: POST /api/trips/:id/itinerary
    Srv->>API: itinerary (streamed, answers outrank profile)
    API-->>Srv: days, basecamps, bookings, learnings, constraints
    Srv->>Store: save trip, add learnings and constraints to cache
    Srv-->>You: itinerary
```

**Taste to feed.** Saving taste derives the profile (and clears the old feed). Each feed request sends the
profile, cached learnings, logged trips, pin and dismiss signals and the last 120 seen slugs; new cards are
deduplicated against all history before they're stored.

**Describe a trip.** Free text is stored as the first interview answer, so it outranks the profile; with no
place named, the itinerary picks one and lists its assumptions at the top. While it is typed,
`briefCoverage` in `public/lib.js` matches it against six parts of a good brief and the screen shows what is
missing. It is a word match on purpose: free, instant, and only ever a prompt, never a gate. Under it,
`startingPoints` picks three feed cards with photos (pinned first, then a hash of slug and day, so the set
is stable within a day and changes between days); `briefWithPlace` puts one into the brief, replacing any
place put there before.

**Brief, plan, second read.** The itinerary schema's first three fields are the brief (`briefMustGetRight`,
`briefTensions`, `briefNotThis`), flat rather than one object because the wrapper would push the schema past
the 56-property grammar budget; `foldBrief` gathers them into `brief`. Output follows schema order, so the model commits to what the plan must get right, and to the
generic trip it is not writing, before any day exists to rationalise afterwards. A second call
(`what: "critique"`, light tier, medium effort, `CRITIQUE_SCHEMA`) then reads the finished days against that
brief and the traveller's own words and returns at most four rewritten blocks. `server/critique.js` applies
them in place, dropping any fix that names a day or slot the plan lacks or touches a block twice, and keeps
`{ verdict, fixes: [{ day, slot, problem, was }] }` on the plan as `review`. A failed second read is logged
and the first draft stands; a cancel or spend limit still stops the job. A day rewritten later by hand drops
its entry from `review`.

**Long plans.** A plan's days (`.day`) and schedule rows (`.sched-day`) use `content-visibility: auto`
with a remembered intrinsic size, so opening a plan lays out only what is on screen. Anything that
measures inside them must do so lazily: `settleClamps` hands each clamped paragraph to an
IntersectionObserver rather than reading every `scrollHeight` at once, which would force the skipped days
to lay out anyway.

**Cover photos.** The trips list asks for a cover for each planned trip without one. A place with no
article photo is remembered on the trip as `coverMiss` (`{ key: "<destination>|<coverSkip>", at }`) for a
week, so it isn't asked again on every launch; a lookup that failed on the network is not remembered.

Trade-off: a second call costs about half a minute and a few cents per plan. Asking one call to write and
then critique itself was the cheaper option, but a model reviewing its own text in the same pass tends to
approve it; a separate reader with a narrow brief (what fails, at most four, leave the rest alone) is the
smallest version that actually changes anything. The cap stops it becoming a second full rewrite.

**Share a trip.**

```mermaid
sequenceDiagram
    actor Owner
    actor Guest
    participant Srv as Server
    participant Store as Store
    Owner->>Srv: POST /api/trips/:id/share
    Srv->>Store: trip.share = { token, createdAt }
    Srv-->>Owner: /s/<token>
    Guest->>Srv: GET /s/<token>
    Srv->>Store: find the trip with this token
    Srv-->>Guest: page built from the allow-list
    Owner->>Srv: DELETE /api/trips/:id/share (after confirming)
    Srv->>Store: trip.share = null
    Guest->>Srv: GET /s/<token>
    Srv-->>Guest: 404 "Not found"
```

The token is 32 random bytes as base64url (43 characters). Anything not shaped like one is turned away before a
lookup. The trip is found by comparing hashes of the token against each trip's, in constant time. Every answer at `/s/` — the page and the 404 alike — is `no-store`,
`no-referrer` and `noindex`. A guessed, malformed, revoked or deleted-trip token gets the same plain-text
`404 Not found`, which says nothing about whether a trip exists.

**Map.** `/api/map` merges pinned feed cards, trip basecamps, logged and hand-dropped places. Coordinates come from a
hand drag, then the model's, then the offline dataset, then an on-demand placement call; (0, 0) means unplaced.

**A brief on a kept card**

Adding a card to the bucket list (`POST /api/feed/signal`, action `saved`) makes the page start
`POST /api/feed/:slug/brief?async=1` as a job. The job checks the facts with the same web search a plan uses,
writes the brief against `PLACE_BRIEF_SCHEMA`, then fetches pictures: the place's Wikipedia article for the
cover and up to three for the spread, and one for each moment the brief names in `photoOf`. All of it is kept
on the card as `placeBrief`. `GET /api/feed/:slug/preview.html` renders it with app photo URLs (for printing);
`export.html` embeds them. When the job finishes the Mac app prints the preview to
`~/Documents/Path Finder/Briefs/<place> brief.pdf` through the `keep-pdf` bridge, which takes only a file name.
A job still running after a reload is picked up again by its card.

## Data and storage

| Data | Where | Notes |
|---|---|---|
| Everything | `data/store.json` | Taste, profile, feed, signals, trips, logged trips, pins, notes, résumé and the learnings cache; gitignored. `PATH_FINDER_DATA_DIR` overrides the folder. |
| Shared links | `trip.share` in the store | Hidden-note flags live in `privateNotes`, keyed by pin id like `notes`. Exports and backups strip tokens; restore, import and erase end every link. |
| API key | The macOS Keychain, else `settings.apiKey` in the store, or environment, or `.env` | Only ever sent to the Anthropic API. |
| Place briefs | `feed.cards[].placeBrief` in the store; PDFs in `~/Documents/Path Finder/Briefs/` (Mac app) | Kept with the card, so a profile rebuild keeps them for kept cards. The PDF is a copy, printed again on every open. |
| Photos | `data/photos/` | Fetched from Wikipedia with credit and licence; each file named for the picture, so "Another picture" and two trips to one place never overwrite each other. |
| Mac app data | `~/Library/Application Support/Path Finder/data/` | Separate from the `npm start` folder. |
| Map assets | `node_modules` (Leaflet, world outlines) | Served locally; street tiles from zoom 7 need a connection. |

## Design decisions

- **Structured outputs everywhere.** Every model call returns JSON against a schema, so there's no prose to parse;
  the API rejects bound keywords, so numbers are clamped in code and a test guards the schemas.
- **A learnings cache.** Each itinerary adds learnings and constraints that go into every later prompt; the
  cost is prompts that grow over time.
- **Offline mode that says so.** No key still gives a working app with a tagged dataset; scaffolds are labelled,
  never presented as plans.
- **No framework, no build step.** `node:http` and plain modules keep runtime dependencies to a handful; the router and the
  page's modules are hand-rolled.
- **One JSON file, atomic writes.** Easy to inspect and back up; not built for concurrent writers, so the Mac app
  allows a single instance.
- **Loopback only, origin-checked.** The server holds a key and spends credits, so other machines and other
  websites can't reach it.
- **Medium effort for interview rounds.** Questions come back faster; itineraries keep high effort.
- **Shared pages are allow-listed, not filtered.** `share.js` copies named fields into a fresh object, so a field
  added to a trip later stays private by default. The cost is that a new field worth sharing has to be added there
  by hand.
- **A shared link is the whole permission.** There's no guest account. Anyone holding the address can read the
  plan until it's turned off, which is why turning it off is immediate and confirmed, and why every miss looks
  the same.
- **Briefs are written when a card is kept, not for every card.** The feed never ends and most cards are
  turned down in a second, so a researched brief for each would be paid for and never read. Keeping a card is
  the signal of real interest. The cost is that a card you are only curious about gets no brief until it is
  kept, or until **Write the brief** is clicked.
- **A brief names its own pictures.** A place's Wikipedia article often leads with something off-topic (the
  Faroes card's picture was a cannon), so the brief names a landmark for each moment and those are looked up
  one by one. Captions from file names are left off the spread; every picture is credited at the foot.
- **Photos from Wikipedia, not a photo service.** No key needed and credits are kept; flags, maps and emblems
  are filtered out, at the cost of some places having no good picture.

## Testing

`npm test` runs plain Node scripts: schemas checked for keywords the API refuses, offline coordinates, the API
wrapper against a mock endpoint (request shape, streaming, refusals, dropping the fallback beta), booking
lead-time parsing, season and next-feasible-date logic, route-map framing, photo filtering, shared links (creating,
viewing, revoking, identical 404s and a planted-secret leak check), and an end-to-end
flow from taste to itinerary, résumé and map against a mocked API. None of it runs against the live API.

## Limits

- Place briefs have only run against a mocked model. The real cost and how good the writing is are unmeasured,
  and a brief PDF is about 10MB, because the Wikipedia photographs are embedded at full size.

- Interviews stop after two rounds; anything still unsaid becomes an assumption you correct afterwards.
- Online features need an API key and spend credits; offline plans are scaffolds.
- One local user and one store file; there's no sync between the dev server and the Mac app.
- The Mac app is ad-hoc signed, so it runs on this Mac but can't be shared without notarisation.
- On a laptop the server only answers loopback, so a shared link only opens on the same computer (and, in the Mac
  app, only until its random port changes). Sharing with someone else needed the hosted deployment, which is
  now kept only on the `hosted-and-ios` branch.
- A shared page has no photos or map: the photo routes need a session.
- Regions are coordinate boxes, so pins near borders may be coloured approximately.
