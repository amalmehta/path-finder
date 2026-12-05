<!-- ProjectForge explainer at 2fc33a8 -->
# How path-finder was built

Path Finder is a trip planner for one traveller, run on their own Mac. It turns their taste in music, film and books, the places they pin on a map, and their own description of a trip into a feed of destinations, a short brief on each place they keep, and day-by-day plans. The one idea that makes it work: every model call must return JSON that fits a fixed schema, and the schema's field order makes the model say what the trip must get right before it writes any day. A second, separate call then checks the days against that.

## Build history

```mermaid
flowchart TD
    I["Idea: a trip planner that reads your taste"]
    M1["Taste to trip, on a map · 2026-09-18 to 09-29"]
    M2["Plans you live with · 2026-10-02 to 10-25"]
    M3["Facts checked on the web, deadlines said · 2026-10-26 to 11-02"]
    D["Author's choices: Describe as a brief with starting points, thinking in the brief, before writing and after, facts instead of an archetype, a brief for me deciding as a magazine feature, the night chart icon"]
    M4["A brief on every kept place · 2026-11-19 to 11-20"]
    M5["Hardened for hosting · 2026-11-22"]
    M6["Back to one person, split by area · 2026-11-26"]
    I --> M1 --> M2 --> M3 --> M4 --> M5 --> M6
    D --> M4
    D --> M5
```

- **Taste to trip, on a map (2026-09-18 to 09-29).** The first commit was a planner that reads your taste. Light and dark themes followed, then pasted lists of places, a map with pins coloured by part of the world, multiple-choice taste questions, planned routes drawn on the map, and trips the app suggested kept apart from trips you went looking for. The itinerary stopped spending its thinking budget on two questions.
- **Plans you live with (2026-10-02 to 10-25).** Places could be ticked off with a log of what you did there. A trip could be set aside instead of deleted. A pasted conversation could be read for who is actually up for a trip. Weekends from home, today's picks with a picture on every card, and a title for every trip arrived. Laying a plan onto real dates became its own module. A privacy page and terms said what is kept and who sees it.
- **Facts checked on the web, deadlines said (2026-10-26 to 11-02).** Plans were written with entry rules, permits, closures and prices checked on the web, each kept with its source, and a small live evaluation scored real plans. Exports listed those claims with numbered https links. Trips began to open with what has to be booked in the next month, because a deadline used to appear only inside its own plan and could pass with nothing said.
- **A brief on every kept place (2026-11-19 to 11-20).** The spec's meta-instructions were brought up to date. Putting a feed card on the bucket list now writes a short, photographed brief in the background, laid out as a magazine piece rather than a schedule. The Mac app files it as a PDF. A first version of this document was added.
- **Hardened for hosting (2026-11-22).** The icon kept the night chart but drew one clean arc at small sizes, because the four-leg route read as a stick figure at tab size. A Fly deploy could start and be health-checked. Sessions, sign-in links and rate limits were tightened. The page became kinder to keyboards, screen readers and Reduce Motion.
- **Back to one person, split by area (2026-11-26).** Hosted mode and the iOS wrapper were frozen on the `hosted-and-ios` branch, since they were carried for one person using the Mac app. The feed began reading the map. Trips began asking about past and unfinished trips. The app asks before quitting mid-plan. Learnings can be tidied. The eval checks plan quality. The page and the server were split into one file per screen and per area, with nothing behaving differently.

## Code map

```mermaid
flowchart TD
    UI["Screens"]
    DESC["Describe and brief helpers"]
    EL["Mac app shell"]
    IDX["Route table and startup"]
    HTTP["Request plumbing"]
    RT["Route handlers"]
    JOB["Background jobs"]
    CTX["Request context"]
    PS["Prompts and schemas"]
    CL["Model wrapper"]
    API["Anthropic API"]
    CR["Second read"]
    LRN["Learnings tidy"]
    PLAN["Planning maths"]
    ST["Store"]
    EL -->|"runs server, prints PDFs, notifies"| IDX
    UI --> DESC
    UI -->|"fetch /api, polls jobs"| HTTP
    DESC -->|"POST /api/trips/describe"| HTTP
    IDX -->|"one table of routes"| HTTP
    HTTP -->|"?async=1"| JOB
    HTTP --> CTX
    JOB --> CTX
    HTTP --> RT
    RT --> PS --> CL
    CTX -->|"signal and progress"| CL
    CL -->|"JSON against schema, web search"| API
    RT --> CR
    RT --> LRN
    RT --> PLAN
    RT <--> ST
```

| Part | File | What it does |
|---|---|---|
| Screens | `public/app.js`, `public/feed.js`, `public/trips.js`, `public/trip.js`, `public/map.js`, `public/profile.js` | Shared state, the `api` and `apiJob` client, navigation; one file per screen. |
| Describe and brief helpers | `public/describe.js`, `public/lib.js` | The Describe box, the missing-parts buttons, and `briefCoverage`, `startingPoints`, `briefWithPlace`. |
| Mac app shell | `electron/main.js` | Runs the server inside Electron, asks before quitting mid-plan, prints briefs to PDF through `keep-pdf`, sends notifications. |
| Route table and startup | `server/index.js` | Merges the five route groups, listens on 127.0.0.1, marks plans cut off by the last quit, clears unused photos after a minute. |
| Request plumbing | `server/http.js` | Route matching, the loopback and origin checks, static files and gzip, shared-link pages, starting jobs. |
| Route handlers | `server/routes/trips.js`, `profile.js`, `map.js`, `plans.js`, `settings.js` | The API by area; `buildItinerary` lives in `routes/trips.js`. |
| Background jobs | `server/jobs.js` | Runs slow routes after the request returns, with cancel and progress, kept 30 minutes. |
| Request context | `server/context.js` | Carries the time zone and the call's cancel signal through async code. |
| Prompts and schemas | `server/prompts.js`, `server/schemas.js` | Every prompt, and the JSON schema each answer must match. |
| Model wrapper | `server/claude.js` | `structured()` for schema-bound calls, `research()` for cited web search, model tiers, spend reporting. |
| Second read | `server/critique.js` | Folds the plan's brief into one object and applies at most four rewritten blocks. |
| Learnings tidy | `server/learnings.js` | Decides which of the model's merges and drops of remembered learnings to accept. |
| Planning maths | `server/course.js`, `server/vibe.js`, `server/season.js`, `server/bookings.js`, `server/daylight.js`, `server/weather.js` | Trip order, a trip's character as numbers, booking dates, sunrise and sunset, weather. |
| Store | `server/store.js` | One JSON file, debounced atomic writes, a corrupt file backed up rather than lost. |

## Concepts

```mermaid
flowchart TD
    SC["Schema-constrained output"]
    SO["Schema order as deliberation"]
    CQ["Bounded second read"]
    WS["Cited web search"]
    ALS["Async context"]
    JB["Cancellable background jobs"]
    AW["Atomic file write"]
    LG["Loopback and origin guard"]
    LM["Safe learnings merge"]
    HV["Great-circle distance"]
    VB["Trip character vector"]
    LT["Booking lead time and season"]
    BS["Beam search over trip order"]
    SOL["Solar position equations"]
    FNV["FNV-1a hash"]
    SC --> SO --> CQ
    SC --> LM
    WS --> SO
    ALS --> JB
    HV --> BS
    VB --> BS
    LT --> BS
```

**Schema-constrained output** — The API is given a JSON Schema in `output_config.format`, and its output is decoded so that it must fit. The caller gets an object, not prose to parse. The API refuses limit keywords such as `minimum` or `maxItems`, so limits are written into field descriptions and the server enforces them afterwards. The schema compiles to a decoding grammar with a size ceiling: at 67 properties the itinerary call was refused, so `test/schemas.test.mjs` holds every schema to a budget of 56 and rejects the unsupported keywords. Lives in `server/schemas.js`, `server/claude.js` (`structured`), `test/schemas.test.mjs`.

**Schema order as deliberation** — The model writes fields in schema order. `ITINERARY_SCHEMA` starts with the `BRIEF` fields `briefMustGetRight`, `briefTensions` and `briefNotThis`, so the model commits to what the plan must get right, where the request pulls against itself, and the generic guidebook trip it won't write, before any day exists to justify afterwards. They are three flat fields because wrapping them in one object would add a property past the budget. `foldBrief` gathers them into `plan.brief`, each trimmed to 300 characters, with at most three tensions. Lives in `server/schemas.js` (`BRIEF`), `server/critique.js` (`foldBrief`).

**Bounded second read** — After the plan is written, a separate call reads the days against the brief and the traveller's own words, and returns rewritten blocks. A block is one part of a day: morning, afternoon, evening or meal. `applyCritique` trusts nothing it can't check: it stops at `MAX_FIXES = 4`, drops a fix naming a day the plan lacks or a slot outside those four, drops a second fix to the same block, and drops one with an empty title or detail. It records each block's old title as `was`, so the screen can show what changed. `forgetDay` removes the record when a day is later rewritten by hand. Lives in `server/critique.js`, the call in `buildItinerary` in `server/routes/trips.js`.

**Cited web search** — `research()` runs the server-side `web_search_20250305` tool, limited to five searches. Citations and structured output can't be used together, so this call returns plain text. `factsFrom` joins the text runs back into whole lines and keeps a line only if it is at least 12 characters and cites a URL, removing duplicate sources. A long search can stop with `pause_turn`; the paused turn is sent back, for up to three rounds. `checkFacts` stamps the result with `checkedOn` and `forWhen`. Lives in `server/claude.js` (`research`, `factsFrom`), `server/trips.js` (`checkFacts`).

**Async context** — Node's `AsyncLocalStorage` carries a value through every `await` without passing it as an argument. The project keeps two: the person's time zone, which decides what "today" means, and the current call's `{ signal, progress }`. With these, `structured()` can be cancelled and report progress without any handler knowing about either. Lives in `server/context.js` (`withZone`, `withCall`, `currentCall`).

**Cancellable background jobs** — A route listed in `JOBBABLE` and called with `?async=1` answers `202` with a job id at once, and the work carries on in memory. Each job owns an `AbortController`, whose signal reaches the SDK call through `currentCall()`, so stopping a job also stops paying for its model call. Without `?async=1`, a closed tab aborts the call the same way. The page polls every two seconds, and `resumeJobs` picks running jobs up again after a reload. Lives in `server/jobs.js`, `server/http.js` (`JOBBABLE`, `answer`), `public/app.js` (`apiJob`, `waitForJob`, `resumeJobs`).

**Atomic file write** — The store is written to `store.json.tmp` with mode `0600` (owner only), then renamed over `store.json`. A rename is atomic: a crash leaves either the old file or the new one, never half of one. Writes are debounced by 150 ms, so a burst of changes costs one write. A file that won't parse is copied to a `store.corrupt.<time>.bak`, and the photo sweep is skipped while that is unresolved, since an empty store would make every photo look unused. Lives in `server/store.js` (`save`, `flush`, `load`), `server/index.js`.

**Loopback and origin guard** — The server holds an API key and spends money, and has no sign-in. It binds to 127.0.0.1, so other machines can't reach it. Two checks keep other websites out. A `Host` header that isn't localhost is refused, which defeats DNS rebinding (a hostile site pointing its own domain at 127.0.0.1). A write whose `Origin` differs from the host is refused, so another page can't post to it. Lives in `server/http.js` (`refuse`), `server/index.js` (`HOST`).

**Safe learnings merge** — Each plan adds learnings, which are short notes about the traveller that go into later prompts; only 25 fit in a prompt, so repeats crowd out the rest. Tidy up asks the model to merge them, answering with 1-based positions. `foldLearnings` ignores positions out of range, already used, or marked Always use (`pinned`). Every learning is kept, folded into a merged line, or dropped with a reason. The old list is kept for undo. With no key, `offlineTidy` folds only exact repeats. Lives in `server/learnings.js`, `server/routes/profile.js` (`POST /api/cache/tidy`), `test/learnings.test.mjs`.

**Great-circle distance** — The haversine formula gives the distance between two points on a sphere. The course uses it to score how far each leg flies.
$$d = 2R\,\arcsin\sqrt{\sin^2\tfrac{\Delta\varphi}{2} + \cos\varphi_1\cos\varphi_2\sin^2\tfrac{\Delta\lambda}{2}}, \quad R = 6371\text{ km}$$
Lives in `server/course.js` (`kmBetween`).

**Trip character vector** — Each trip is scored 0 to 100 on nine axes: pace, density, structure, sociality, physicality, risk, comfort, water and cold. Scores start at 50 and move by weighted regex cues over the trip's own text, such as "one base" pulling pace down by 18. No model is called, so this works without a key. Two trips are compared by mean absolute difference, so one axis that disagrees wildly can't swamp the rest; a missing axis counts as 50.
$$\text{vibe}(a,b) = \frac{1}{9 \cdot 100}\sum_{k=1}^{9} |a_k - b_k|$$
Lives in `server/vibe.js` (`VIBE_AXES`, `vibeOf`, `coldness`, `vibeDistance`).

**Booking lead time and season** — A plan's booking lines say how far ahead to book. `parseLead` reads that from the text, and `deadlineFor` counts back from a departure date. `nextFeasible` finds the earliest start in a trip's season whose booking deadline has not passed, optionally no earlier than a given date. `suggestDeparture` turns a season sentence into a date. Lives in `server/bookings.js`, `server/season.js`.

**Beam search over trip order** — Ordering planned trips is a travelling-salesman problem with time windows: visit each trip once, cheaply, and only when each can run. The search builds routes one stop at a time, keeps the 250 cheapest partial routes and drops the rest. That is a beam search: fast, but not guaranteed optimal. Visited trips are a bitmask, which caps the search at 31 trips; past that it falls back to date order rather than being quietly wrong. A trip can't start before you are home from the last one, which `nextFeasible` enforces through its `notBefore` date. Each leg costs, with 20015 km being half the planet's circumference:
$$c = 1.0\cdot\frac{\text{km}}{20015} + 0.75\cdot\text{vibe} + 0.5\cdot\min\!\left(1,\frac{\text{wait days}}{365}\right)$$
`explainCourse` replays the result to say which term decided it. Lives in `server/course.js` (`legCost`, `planCourse`, `explainCourse`).

**Solar position equations** — NOAA's formulas give the sun's declination and the equation of time for a date. The hour angle at which the sun crosses the horizon then gives sunrise and sunset. They are computed, not fetched, because trips are planned months ahead. When the cosine of the hour angle falls outside −1 to 1, `hourAngle` returns null. That is the honest answer above the polar circles, where the sun may not rise or set at all. Weather is separate: `conditionsFor` uses a forecast within 16 days and climate figures beyond that. Lives in `server/daylight.js` (`solar`, `hourAngle`, `daylight`), `server/weather.js`.

**FNV-1a hash** — A small, fast string hash. Start at 2166136261; for each character, XOR it in and multiply by 16777619. `startingPoints` hashes `slug|day` to order feed cards with photos, pinned ones first, so the three Describe pictures stay put within a day and change between days. Lives in `public/lib.js` (`startingPoints`).

## One input, start to finish

The input: someone types "A week walking in the Faroes in June, because I need a reset. It's wasted if there are crowds." into the Describe box. They leave "ask me questions first" unticked and press ⌘-Return.

1. **The box reads the brief as it is typed.** On each `input` event, `drawBriefParts` in `public/describe.js` waits for 25 characters, then calls `briefCoverage` in `public/lib.js`. Six regexes look for when, how long, where, the days, why now and what would ruin it. "June", "A week", "in the Faroes", "walking", "because" and "wasted" cover all six, so no buttons show. A missing part would appear as a button that adds its starter line from `BRIEF_STEMS`, such as "It's wasted if ".
2. **⌘-Return sends it.** The `keydown` listener in `public/describe.js` clicks `#d-go`. Its click handler checks for at least 10 characters, locks the box, the checkbox and the button, and calls `api("/trips/describe", "POST", …)` from `public/app.js`, which sends the browser's time zone as `x-time-zone`.
3. **The server lets it in.** `answer` in `server/http.js` runs `refuse`, which passes a loopback host with a matching origin. `match` finds `"POST /api/trips/describe"`, and `readBody` parses the JSON.
4. **The trip is saved before anything is generated.** The handler in `server/routes/trips.js` stores the text as the first interview answer, `qa[0]` with id `description`, with status `ready` and an empty destination. It calls `save()`. Saving first means a failed build can be retried from the trip.
5. **The plan starts as a job.** The click handler calls `apiJob("/trips/<id>/itinerary")` in `public/app.js`, which adds `?async=1`. `answer` in `server/http.js` finds the route in `JOBBABLE` and calls `startJob` in `server/jobs.js`, wrapping the handler in `withCall` and `withZone` from `server/context.js`. It answers `202` with the job.
6. **The page waits.** `waitForJob` in `public/app.js` asks `GET /api/jobs/:id` every two seconds. If the window closes, `resumeJobs` picks the job up on the next load.
7. **The trip is marked as being built.** `"POST /api/trips/:id/itinerary"` in `server/routes/trips.js` sets `trip.building` and calls `flush()`, so the mark is on disk at once. If the app quits now, `server/index.js` finds the mark on the next start and turns it into `buildCutOff`, which the Trips screen shows under Left half-started.
8. **Facts are skipped for now.** `buildItinerary` calls `checkFacts` only when the trip has a destination. A described trip starts with none, so this first check is skipped.
9. **The plan is written.** `structured()` in `server/claude.js` sends `ITINERARY_SYSTEM` and `itineraryPrompt` from `server/prompts.js`, with the taste, derived profile, learnings cache, past trips, other trips and the answers. It uses `ITINERARY_SCHEMA`, 64,000 max tokens and streaming. `"itinerary"` isn't in `TIER_OF`, so it runs on the main tier, `claude-opus-5-5`. The system prompt is marked for caching. Streamed length goes to the job as progress. The cost is reported through `onSpend` before the answer is judged. A refusal or a cut-off answer becomes a `ClaudeError`.
10. **The brief is folded.** `foldBrief` in `server/critique.js` moves the three `brief*` fields into `itinerary.brief`.
11. **The second read.** `structured()` runs again with `what: "critique"`, which maps to the light tier, `claude-sonnet-5-5`, at medium effort, with `CRITIQUE_SYSTEM`, `critiquePrompt` and `CRITIQUE_SCHEMA`. `applyCritique` swaps in up to four valid blocks and stores `{ verdict, fixes, at }` as `itinerary.review`. If this call fails, the first draft stands, unless the job was cancelled or hit the spend limit.
12. **Clean-up, then the late fact check.** `buildItinerary` copies the destination the plan chose, here the Faroes, onto the trip. It strips bad basecamp coordinates with `stripBadCoords` and fills in `tripLength` if it is missing. Now that there is a destination, it calls `checkFacts` in `server/trips.js`, which calls `research()` and keeps only cited lines through `factsFrom`.
13. **The plan teaches the next one.** Any old schedule is marked stale and the trip becomes `planned`. New learnings are added to `s.cache.learnings` with the destination as their source. Non-empty constraints overwrite `s.cache.constraints`. `save()` in `server/store.js` writes atomically 150 ms later. The `finally` in the route removes `trip.building`.
14. **The plan is shown.** The job turns `done`. Back in the click handler in `public/describe.js`, the box is cleared, `refresh()` reloads the state and `renderTrip()` in `public/trip.js` draws the plan. If the person had moved to another screen meanwhile, `readyElsewhere` tells them the itinerary is ready instead.

## Where this came from

Written from the spec, the decisions, git history and the code as of commit 2fc33a8.
