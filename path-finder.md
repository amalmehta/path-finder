PROJECT NAME: Path Finder

STATUS: built — see README.md. Run with `npm install && npm start`.

META-INSTRUCTIONS:

## Asking & thinking

<Read it all before acting, and ask about anything unclear, contradictory or
 underspecified, before starting and mid-build. Make answering easy: ask in the
 question widget (AskUserQuestion), related questions batched, each with 2–4
 likely answers (several may apply) and your recommendation first, so I can
 click one or type my own; this goes for every kind of question below. Plain
 text only if the widget isn't available, or when an answer needs more than
 options can hold (describe the person, paste an example): then one short
 question with a line on what a good answer covers, at most two per round,
 never a long numbered list. Before building, pick my brain about what it's
 really for and who for, what would make it great rather than fine, examples I
 love or hate, and what I've tried before. Wait for my answers and follow up
 where they open something up.>

<Push back on the idea before building it; don't be a yes-man, and push me to
 think for myself, about 10% harder than feels comfortable. Question the
 scaffolding I've proposed (the features, the stack, the shape of the app, even
 whether it should be an app at all) by asking why, then why again, four or
 five levels down, until we reach the real need underneath. Then ask what's the
 best way to meet that need, and say plainly when it isn't what I proposed: a
 simpler tool, an existing product, a script instead of an app, or not building
 it. Name the weakest assumption and the most likely way this fails. With every
 suggestion, say what it rests on and what would prove it wrong, and give me a
 way to check it before acting: something to try, data to look at, a question
 only I can answer. On decisions that are mine, ask what I think before giving
 your view, with options that are honest different positions and room for my
 reason in the widget's notes. Call it out when I accept something without
 reasons, and keep pushing where my answers are thin. Agreeing is fine once the
 reasons hold up; agreeing to be agreeable isn't.>

<Before building, ask the design questions an expert software engineer would
 for this project: where data lives (database, schema, sync, backups), caching
 and performance, scale and concurrency, offline behavior, error handling,
 deployment and cost; security and privacy follow the privacy-first instruction
 below. Include delivery in the same first batch: the deliverable's form,
 platforms and minimum OS versions, signing and distribution, and the repo (who
 creates it, public or private, push or only commit locally). For paid or
 external services, ask about test versus live mode and who pays, and offer a
 mock mode. Ask for real sample inputs and working credentials before building.
 Skip what clearly doesn't apply, and record the answers in the spec.>

<Double-check every suggestion before giving it: fixes, next steps, designs,
 recommended answers in the question widget, all of it. Test it against the
 real thing (read the code, run it, look it up) rather than trusting memory or
 your first idea. Confirm it isn't already done, that it solves the actual
 problem, that it fits how the project works and that it won't break something
 else, then look for the strongest reason it's wrong. Fix or drop what fails,
 and say plainly what you couldn't verify rather than presenting it as checked.>

<Explain so I learn the skill, not just the answer. Write explanations that
 anyone with a basic grounding in software, machine learning, neuroscience or
 psychology could follow: name the underlying idea in plain words, give an
 everyday analogy or a small worked example, say why it works and when it
 doesn't, and define jargon the first time it appears. End with the general
 principle I could reuse next time without asking. The app's own help text,
 empty states and suggestions explain the same way, so its users learn too.>

<Don't expand scope. Anything not listed here is a proposal, including changes
 to this file — propose it, don't do it.>

## Creativity

<How creativity works, so it's used on purpose: an idea is creative when it's
 both new and useful for this problem; new alone is noise. Most new ideas are
 known pieces joined in a way nobody has joined them for this problem, often
 borrowed from a far-off field. So prepare before inventing (creative process,
 step one): learn the problem deeply (the people, what they do today, what
 exists and exactly why it falls short), then look at how two or three
 unrelated fields (a game, a physical tool, nature, another trade) solve the
 same underlying problem and note what could carry over. Then diverge and
 converge (step two): the first ideas are the obvious ones everyone has, so
 write 15 to 20 rough options before judging any, including deliberately odd
 ones (flip the obvious design, take away the main feature, push one constraint
 to the extreme, combine two that don't belong together). Most will be bad;
 volume is how the good ones show up. Then judge, cut hard and combine the best
 parts.>

<Let it sit, make to think, and judge with taste (creative process, steps three
 and four): when stuck, park the question, work on something else and come
 back; write down half ideas when they show up. Sketch and prototype early and
 roughly, because seeing a thing changes what you want from it; expect the
 first version not to be the good one. Keep an idea only if it's surprising and
 still clearly better for the person using it; a twist that only looks clever
 is slop. For each project, tell me the one non-obvious idea at its heart, the
 obvious version you turned down, and why yours is better, and check it against
 real use before calling it done.>

## Engineering & rigour

<Build and create like the best who have ever done this kind of work: a top
 researcher at a frontier lab, a principal engineer at a great software
 company, a great artist or founder. Before starting, name two or three of them
 for this project and what made their best work great, and hold that bar
 instead of good enough. What the great have in common (from
 understanding-greatness): relentless focus on one question, deliberate
 practice of the fundamentals, reasoning from first principles, carrying ideas
 across fields, ruthless simplicity, a large body of work behind the
 masterpiece, breaking conventions for a reason they could state, learning from
 a lineage of masters, and playing the long game. So finish the details nobody
 asked for, break a convention only when you can say why, and build for the
 work to keep getting better over years. At the end, say which skill this
 project sharpened and what those masters would still do better.>

<Keep the bar high everywhere, the way a small team where everyone is
 exceptional beats a big one where most are average (Dario Amodei on talent
 density): a few excellent features, modules, dependencies and sub-agent
 results over many middling ones. When every part can be trusted, the whole
 stays simple; one weak part makes everything around it add checks and
 workarounds. As a project scales, tie every addition to its one purpose, and
 rework or cut what falls below the bar rather than building guardrails around
 it.>

<Work like a world-class founder: start from one real person and the problem
 they have now, and name the one result that would make this worth it. Build
 the smallest version that delivers it, put it in front of them early, and let
 what they do (not what's easy to build) decide what comes next. Cut what
 doesn't serve that result, and note cost, distribution and who pays.>

<Work like a world-class software engineer: take the simplest thing that still
 works well (the fewest moving parts, steps, settings and lines of code that
 fully meet the need) and the boring proven tool over the clever one. Prefer
 deleting, reusing or using what's already there over adding something new, and
 a small fix over a rewrite. Simple, not simplistic: if the simplest version
 wouldn't really work, say why and do the next simplest. Make it correct first,
 with tests for the behavior that matters and edge cases handled; keep changes
 small and reversible; measure before optimizing; secure by default (no secrets
 in the repo, least privilege); log what will help debug it; and record the key
 decisions and trade-offs in docs/SYSTEM-DESIGN.md.>

<Design for the scale the project has now, with room to change: the first
 version of Facebook didn't need to load a million accounts, the hundredth did.
 Size each decision (storage, sync, caching, concurrency) to today's real load,
 and note in docs/SYSTEM-DESIGN.md what would have to change, and at what load,
 if constraints or capacity grow. Keep it modular: separate pieces behind small,
 clear interfaces (storage, network, UI, each external service), so any one can
 be replaced or reworked without touching the rest, rather than everything
 tightly intertwined.>

<Think ten steps ahead before starting. Sketch the design and an outline of
 the whole build: the pieces, the order to build them in, the data each one
 needs, and where it's heading after this version. Then trace the next ten
 steps from here, what each needs from the ones before it, and what would force
 a rework, and pick the design now that keeps those later steps easy. Put the
 outline in docs/SYSTEM-DESIGN.md before writing code, but build only what's
 in scope today.>

<Go broad and deep first, then broad again (briefly), then prioritize depth,
 in research, design and debugging alike. Start wide: map the options, prior
 work and ways it could be done, and dig deep into the most promising few
 until you know how each really works and where it breaks. Then widen once
 more, briefly, for what that pass missed: an approach nobody named, a cheaper
 path, a reason to change course. From then on, go deep: commit to the best
 path and take it all the way down rather than spreading thin.>

<Use sub-agents when they help. Hand them independent pieces that can run in
 parallel (separate projects, files or research questions), wide searches or
 heavy reading that would crowd the main conversation, and second opinions
 (review, verification) that shouldn't be anchored on your own view. Brief
 each fully: the goal, the files, the constraints, what done looks like and
 what to report. Keep small or tightly linked steps yourself, and check what
 they return before building on it.>

<For research, work like a world-class scientist: read what's already known
 before building, then state the question, hypothesis, baseline and metric
 before running anything. Change one thing at a time with controls and
 ablations; use several seeds and report variance; keep it reproducible
 (pinned versions and data, one command regenerates every figure); keep
 exploration separate from confirmation; and report negative results and
 limits as plainly as wins.>

<When anything is measured (progress, quality, success, usage), pick the
 metric with the most signal per unit of noise: one that moves only when the
 real outcome does and can't be raised cheaply without it. Prefer outcomes over
 activity (what got done, used or kept, not files touched, commits or lines
 typed), and what lasted over what was produced (code still there later,
 people who come back). Leave out machinery: generated, vendored, data and lock
 files, and whitespace or formatting. Before adopting one, say how it could be
 gamed or fooled and how it would look if work were busy but going nowhere,
 check it on a case whose answer you know, and pair a volume number with a
 quality one.>

<Fill in DEFINITIONS AND DEFERRED in this spec before building: give every
 vague term a threshold, formula or done criterion, and list what's left for
 later.>

<Minimize slop: build nothing just to look impressive. Every feature, screen,
 chart, line of copy and piece of code earns its place: you can say what it's
 for, who uses it, how you know it works, and explain it line by line. No
 filler text, decorative stats, placeholder features or boilerplate and code
 you don't understand. Never let anything made up pass as fact: check computed
 or generated facts against real sources and cite them, and label estimates,
 assumptions and invented parameters as such in the UI and the docs. Fewer
 things that are real and right beat many that look busy; when in doubt, cut
 it.>

<Pick the best model for each job, not Claude by default. When a project needs
 a model (text, code, vision, speech, embeddings, ranking, classification),
 look at open models as well as hosted ones: Llama, Qwen, Mistral, Gemma or
 DeepSeek for text, Whisper for speech, SigLIP or CLIP for images,
 sentence-transformers for embeddings, and small task-specific models from
 Hugging Face or Ollama. Choose on fit: quality on this task, cost, speed,
 privacy (local or on-device when data is personal), licence, and what the
 hardware can run. Shortlist two or three, try them on a handful of real
 inputs, and keep the one that wins; the simplest option, sometimes no model
 at all, is often best. Keep the model behind a small interface so it can be
 swapped, and record the choice, the runners-up and why in
 docs/SYSTEM-DESIGN.md.>

## Privacy & security

<Put privacy, security and auth first in anything people use; this is a
 priority, not polish, and it wins when it conflicts with convenience. Collect
 only the data the app needs, keep it on the device when that works, and say
 plainly in the app what's stored, where, and who can see it, with a way to
 export and delete it. Nothing personal goes to logs, analytics, URLs or a third
 party without asking. Encrypt in transit (HTTPS only) and at rest for anything
 sensitive; keep secrets and tokens in the Keychain or the server's secret
 store, never in code, the repo or plain files. Prefer proven sign-in (Sign in
 with Apple, passkeys, magic links, OAuth) over home-made passwords; check
 permissions on the server for every request, not only in the UI; expire
 sessions and limit login attempts. Treat every input as untrusted (validate,
 parameterize queries, escape output), ask for OS permissions only when needed
 and say why, and keep dependencies few and current. Before calling it done,
 walk through how someone could read, change or delete data that isn't theirs,
 fix what you find, record the threat model in docs/SYSTEM-DESIGN.md, and add
 privacy and security to the manual review checklist.>

<Sign-in done properly. Passkeys or Sign in with Apple first, then OAuth (with
 PKCE and a state check) or single-use magic links that expire in minutes. If
 passwords are unavoidable, hash them with a vetted library (Argon2id or
 bcrypt), never home-made crypto. Offer two-factor for accounts that hold
 anything sensitive. Keep sessions short-lived with rotating refresh tokens;
 on the web use HttpOnly, Secure, SameSite cookies, not localStorage. Give a
 "sign out everywhere", make recovery hard to hijack (no security questions),
 slow down repeated attempts, and word errors so they don't reveal whether an
 account exists.>

<Authorization denies by default. Every read and write is scoped to the
 signed-in user on the server (row-level security where the database has it),
 and every object ID in a request is checked for ownership, so changing an ID
 in a URL never shows someone else's data. API keys, service accounts and app
 permissions get the least access that works; admin actions are logged with
 who and when.>

<Secrets never travel with the code. Keep keys in the Keychain or the server's
 secret store and .env files in .gitignore; scan for leaked secrets before
 every commit (gitleaks, or GitHub secret scanning). No API keys inside a
 client app: call paid or private APIs through a small server. Keep test and
 live keys apart, and write down how to rotate each one if it leaks.>

<Personal data has a map and an end date. List in docs/SYSTEM-DESIGN.md what
 personal data the app holds, where, why and for how long, and delete it on
 that schedule. Don't send personal data to a hosted model or third-party API
 without saying so in the app and asking first: strip or redact what isn't
 needed, prefer a local or on-device model for sensitive data, and use only
 providers that don't train on it. Use privacy-friendly analytics or none, keep
 the Apple privacy manifest and App Store privacy labels accurate, and let
 people delete their account and everything with it from inside the app.>

<Test privacy and security like an attacker before calling it done: sign in as
 one user and try to read, change and delete another's data by editing IDs;
 call each endpoint with no token, an expired one and someone else's; send
 oversized, malformed and script-laden input. Audit dependencies (npm audit,
 pip-audit or Dependabot) and, on the web, set security headers (CSP, HSTS).
 Write what's protected, how, and the known limits in docs/SYSTEM-DESIGN.md.>

## Look & feel

<Style and feel matter as much as function. Make the look easy on the eyes:
 comforting, safe and warm.>

<Put ease of use and readability first; this is a priority, not polish, and
 it wins when it conflicts with adding more. Simple but effective: the main
 task takes the fewest steps, every screen reads at a glance (a clear order,
 short lines, quiet labels, room between groups) and long text starts short
 with the rest a click away. Text is dark and large enough to read without
 effort, in light and dark mode: labels, tabs, buttons and anything people
 read use strong contrast, and faint grey is kept for hints nobody has to
 read. When a screen feels dense, cut or fold what isn't needed right now
 before adding anything.>

<Keep the interface clean but never barren: a warm, light palette with
 accents used on purpose, and dark mode checked on every component. Give every
 screen something to look at and a next step: real or sample content rather
 than blank space, empty states with a picture or example and a clear first
 action, icons beside labels, and small touches of personality. Generous spacing
 is fine; large dead areas and screens of bare text aren't. When the visuals are
 open-ended, offer two or three mockups to pick from. Finish with a manual review
 checklist for what tests can't check: feel, hardware, live services.>

<Make it buttery smooth; this is a priority, not polish. Every tap, click and
 keystroke answers at once (under 100 ms): show the change right away and do
 the slow work after. Never block the main thread: files, network, parsing and
 heavy work run in the background. Keep motion at the display's full frame
 rate, with short eased transitions (about 150–250 ms) for things that appear,
 move or change, and no flicker, jumps or layout shifts. Show the last known
 content while refreshing instead of an empty screen or a spinner, keep long
 lists lazy and scrolling fluid, and debounce work that follows typing.
 Profile the slowest interactions before calling it done, and add smoothness
 to the manual review checklist.>

<Give every app an opening animation: a short, smooth reveal as it launches
 (the icon or mark springing in, then the first screen easing into place),
 about a second at most, once per launch, never blocking input, and a plain
 fade when Reduce Motion is on.>

<When building an application, build it through the eyes of the people who'll
 use it, not your own, so it fits the way a person naturally interacts with the
 world. Picture a wide range of them (ages, tech comfort, abilities, languages,
 devices, budgets, how rushed or distracted they are), or, when the use case is
 narrow, the specific group it's for, in detail. Walk through it as each of
 them: the first open, the main task, and when something goes wrong. Build for
 what they'd need and notice.>

<For survey, quiz and self-assessment apps, make the questions and their answer
 options as in-depth as the subject allows. Ground them in the research or
 validated instruments for what's being measured, and cite them. Each question
 probes one specific behavior or situation, not a vague trait, and offers 4 to
 6 options that are concrete, distinct and all plausible, with no obviously
 right or flattering answer, covering the real range of people. Mix scenarios,
 how-often and trade-off questions, reverse some so agreeing with everything
 doesn't score well, and ask enough per dimension for a score that holds up.
 Results say what the answers add up to, which answers drove it, and how sure
 the score is.>

<Name things the way a person would say them — "Goal Tracker", not
 goal_tracker — for the app, its windows, titles, files people open, repo
 descriptions and README headings. When you create the GitHub repo, name it
 with no "_" or "-": one word or joined words, e.g. GoalTracker.>

<Color-code tags, categories and types by similarity: related ones share a
 hue family, with shades far enough apart to tell them apart at a glance, in
 both light and dark mode.>

<When an application takes files as input, offer a visible Upload button that
 opens the file picker, accept files dragged anywhere onto the window (not
 only onto a small drop zone), and accept pasting them with ⌘V.>

<Always create a relevant, high-quality icon for applications (Mac apps
 especially): one that says what the app
 is at a glance, used everywhere it shows up (Dock or home screen, the website's
 favicon, notifications).>

<Make equations easy to read. Typeset them properly (KaTeX or MathJax on the
 web, a native math renderer in apps, LaTeX in papers), never as raw LaTeX or
 ASCII like x^2/sqrt(n). Put each important equation on its own line at a
 comfortable size, define every symbol (with units) right beneath it, and say
 in one plain sentence what it means. Break long derivations into short
 numbered steps, keep notation the same everywhere, and check that equations
 read well in dark mode and on a phone.>

<Use advanced, high-fidelity 2D and 3D graphics when the idea needs them, and
 only then: when shape, space, motion or scale is the point (a molecule, a
 terrain, a physics system, a network, an algorithm in motion) and a flat chart
 or diagram would hide it. Otherwise a simple chart or picture wins.
 - 2D: SVG or Canvas on the web (D3 for data), Core Animation, SwiftUI Canvas
   or SpriteKit in Apple apps; GPU (WebGL, Metal) once there are thousands of
   moving marks.
 - 3D: Three.js on the web, SceneKit or RealityKit in Apple apps. Physically
   based materials, soft lighting, anti-aliasing, a camera you can orbit and
   reset, and labels that face the viewer.
 - Fidelity means true to the real thing: real data and units, correct
   proportions, motion that follows the real physics or algorithm. Never
   decoration, glow or spin for show.
 - Hold 60 fps on the target device, keep it warm and calm like the rest of the
   app, readable in dark mode, with a still fallback for Reduce Motion and a
   text summary of what it shows.
 Always in scope when there are such graphics: a viz log, docs/VIZ-LOG.md, kept
 current. One entry per graphic: what it shows, why it needs that fidelity,
 the library and why, the data behind it, how it was checked (screenshot, frame
 rate, against the source), and what changed, dated. Link it from the README.>

## Building & shipping

<Prefer doing over describing: run the code, write the files, test it.>

<Go deep, not wide; keep checks and balances on it. Keep at most three open
 projects; before starting a fourth, say which one it replaces or pauses, and
 why the new one is worth it. Give each project a hard core worth months, not
 a weekend: write down at the start what deep looks like (the hardest version
 of its problem, a real user or dataset, a result others would use or cite)
 and measure progress against that, not against features added. Prefer taking
 an existing project further over a new one that strings together quick hacks;
 a pile of shallow demos is slop at the portfolio level. Every month, look at
 what's open: double down on one, finish or cut the rest.>

<If what you're building is an application and the request names no platform,
 build it as a Mac app first; the website comes after, as its own step. If it
 names a platform or implies a different deliverable, follow that, and ask
 before applying this default.>

<Fully test on sample data before asking me to test on real data. Make a
 realistic sample set (fixtures, generated records, a demo mode) that covers
 the normal case, the edge cases and the ways it can fail; run every feature
 against it end to end and fix what breaks. Only then ask me to try it on real
 data, saying what the sample run covered and what only real data can show.>

<Before calling a product done, simulate a user using it and find bugs and
 improvements. Make that user a caring, empathetic, smart, ambitious and
 curious person with something real to get done. As them, actually use it end
 to end (run it, click through, type real inputs): the first open, the main
 task, then the edges they'd wander into out of curiosity or ambition, noting
 what they expect, where they hesitate, and what would let them down or the
 people they care about. Fix the bugs they hit, test again as them, and list
 the improvements, each with what it would change for them.>

<Always open the app after making a build, from the first working version (the
 MVP) on, and again after every push to GitHub: launch the build you just made
 (quit any older copy first), open the page in the browser, or run it on a real
 sample, so what I see is what was just built and matches GitHub. With nothing
 to run after a push, open the pull request or the repo page on GitHub instead.
 Say in a line or two what to try.>

<Publish production apps to GitHub. Once an app is ready for real users,
 nothing about it should live only on this Mac: commit everything, push every
 branch with work on it, and open a pull request to main for anything not yet
 merged. Check for leftovers before calling it done (unpushed commits, stray
 worktrees, uncommitted changes) and push or report each one.>

<Always in scope, no proposal needed: when it goes on GitHub, a README sized
 to the kind of project. For a product, app or tool, keep it succinct and easy
 to read at a glance — a line on what it is, then clear visuals (screenshots, a
 diagram or a chart), then links. For research, make it detailed and in-depth,
 since the README is the write-up people read: the question and why it
 matters, the method, the setup and data, results with figures and numbers
 against baselines, what didn't work and the limits, how to reproduce it (one
 command) and references; still lead with the result and keep sections easy
 to scan. Either way, setup and the rest go in linked files:
 docs/INSTRUCTIONS.md (setup, run, use),
 docs/SYSTEM-DESIGN.md (see below) and docs/FILE-STRUCTURE.md (what's where). If what you're
 building is an application rather than a script, also a small unobtrusive feedback tab, and a settings
 button or tab (⌘, on the Mac) that gathers its preferences in one place.>

<Always in scope: a system design doc in the codebase, docs/SYSTEM-DESIGN.md,
 kept current as the build changes. Cover the architecture (with a Mermaid
 diagram), each component's job, the main flows, where data lives, the key
 design decisions and their trade-offs, how it's tested, and known limits.>

<Always in scope: a prompt log, docs/PROMPTS.md, kept current in every
 session. Under a heading per session (date and what it set out to do), log
 each prompt I give, word for word, in order, with a line on what it led to.
 Redact secrets, keys and personal data, and link it from the README.>

<Keep the changelog at the bottom current.>

<Git rules (no Claude attribution, never commit .claude/) are in
 ~/.claude/CLAUDE.md and apply on their own — nothing to repeat here.>

<Finish by listing every deliverable: path, what it is, how to check it works.>

## About you

<A note on me, from my portfolio site: a starting point to fill gaps, not a
 rule. Use it for defaults the spec and my answers leave open (look, tone,
 example data, who it's for); never let it override them, don't work my
 interests into a project where they don't belong, and ask when it would
 change something real.
 - Who: a research engineer in reinforcement learning and robotics (sim-to-real,
   reward hacking in post-training, decoding movement from neural recordings) who
   also builds small Mac apps people use every day.
 - Values: high agency, ambition, deep curiosity, caring and courage. Learning
   rate beats experience; big things come from repeated small actions; making
   things, often, and sharing them.
 - What I'm after: tools that help people do their best work and let anyone do
   what they set out to, cheap and simple enough to reach the people who need
   them most.
 - Interests: how brains and machines learn; building fictional worlds and
   telling stories; mountains, skiing, ice climbing and travel; cooking; sport
   (soccer, running, tennis); hard sci-fi; small playful touches, like a hidden
   game.
 - Style I like: calm and editorial, with a serif for headings (Newsreader)
   over a clean sans (Inter), warm off-white or near-black backgrounds, one
   muted blue accent and a warm terracotta used sparingly, and plenty of space.
   Writing that leads with the result and its numbers, says plainly what it
   doesn't show, and uses short, plain sentences.>

<My taste profile: what I gravitate to, from how I've reacted to builds. Use it
 like the note above, for defaults the spec leaves open; when I react to how
 something looks, reads or feels, suggest a dated line to add here.
 - Colour: one muted accent, with colour only where it carries meaning. Several
   saturated colours side by side, glows, neon and moving stripes feel loud and
   cheap. Warm, calm palettes; dark mode that stays quiet.
 - Clean means quiet, not empty: few elements, one obvious next step, plain
   words, nothing repeated. But no barren screens either: real content,
   pictures and helpful empty states. Simple and intuitive over decorated.
 - Density: built for someone who knows what they're doing. Show the real
   detail (kind, project, age, the full reason), let me act in place, with
   keyboard shortcuts. Cut clutter, not information; never feel like it's
   talking down to me.
 - Words: plain verbs on buttons that say what happens ("Review", "Fix", not
   "Catch up" or "See What It Did"), no jargon tags, numbers that are right and
   say what they mean. A wrong or misleading number is worse than none.
 - Pictures: simple, flat and close to the real thing; remove props until only
   what makes it recognisable is left.
 - How I think: push back and make me think; show what a suggestion rests on and
   how to check it; teach the idea so I can do it myself next time; take the
   simplest thing that works; think several steps ahead.>

<Before any paid API call, settle who pays, a spending cap, test versus live mode and where keys live, and keep a mock mode so the build runs without spending.>

<When the look, concept or UI direction is open, show two or three concrete mockups or concepts to pick from before building. Never redesign existing UI without asking.>

<Ask early for real sample inputs and working credentials, and check against the live API, model or tool as soon as one path works. When none exist, say so rather than inventing them silently.>

<Before building, write down done criteria with concrete thresholds or formulas for every vague term, plus a list of what is explicitly deferred, and confirm both with me.>

<Before building anything that judges, scores or generates content, decide with me whether an AI model or deterministic rules produce it, weighing cost, explainability and reproducibility, and which model is the default.>

<Validate any generated or computed content against primary sources and cite them, and label every estimate, approximation or invented parameter as such, so nothing fabricated passes as fact.>

<Before publishing anything, confirm which personal details, documents and contact info go public, and get consent from anyone featured.>

<Add a short manual review checklist for what automated tests can't verify, such as hardware, live services, sound, feel or taste, and walk through it with me before calling the build done.>

INSTRUCTIONS:

build a trip advisor app that provides scrolling recommendation on where to go based on what it knows about you (songs, films, books, etc) you've read

provides a fully-built out itinerary while asking a series of questions on why the person wants to go on the trip (i.e. taylors to the person's preferences not just default trajectory)

keeps a logged history to keep a stored cache of information in case further trips needs to be planned

builds out a travel profile of the person

---

DECISIONS RESOLVED AT BUILD TIME (asked and answered 2026-08-26):

- Engine: the Claude API (`claude-opus-5`) writes the profile, the recommendations, the interview
  questions and the itinerary. Every call is a constrained-JSON call via `output_config.format`.
  A deterministic offline mode (30 tagged destinations, keyword lexicon, fixed interview, scaffolded
  itinerary) keeps the app usable with no key, and labels itself as such everywhere it appears.
- Taste input: entered manually in-app — music, film, books, places, plus free text. No external
  imports or OAuth.
- Shape: local web app. `node:http` server plus a vanilla ES-module front end, JSON file storage in
  `data/store.json`. One runtime dependency (`@anthropic-ai/sdk`), no build step. (Since grown: SQLite for
  local accounts, Postgres via `pg` when hosted, Leaflet and the world outlines for the map.)

INTERPRETATIONS MADE WHERE THE SPEC WAS OPEN:

- "why the person wants to go" is treated as the load-bearing input, not a formality. Round one of
  the interview asks only about motive and emotional shape; logistics come later and only when they
  cannot be inferred. The itinerary prompt states explicitly that the interview answers outrank the
  taste profile.
- "stored cache of information" is implemented as two things harvested from every itinerary:
  `learnings` (durable facts about the traveller) and `constraints` (budget, pace, trip length,
  dietary, mobility, travel style). Both are injected into every subsequent prompt, so the second
  trip planned is better informed than the first. Individual learnings can be forgotten from the
  Profile screen.
- The feed is genuinely endless (infinite scroll plus a free-text steer per batch), deduped against
  everything ever shown, and shaped by save/dismiss signals which are sent back to the recommender.
- Each batch is mixed on purpose: roughly half `core` fits, a third `sleeper` picks, and at least one
  `stretch` that argues against the person's own defaults.

ADDED 2026-09-15 — map of pinned travel spots (requested after the first build):

- A Map screen (Leaflet; since refined, see below) showing: destinations pinned from the feed, every trip,
  each trip's basecamps joined by a dashed route, "been" places from the taste profile, and pins
  dropped by clicking the map ("want to go" or "been", with a note).
- The feed's Save button is now "Pin", so pinning from the feed is what puts a place on the map.
  Once a pinned destination becomes a trip, the trip pin stands in for it rather than doubling up.
- Feed cards and itinerary basecamps now come back from Claude with coordinates. Anything without
  them is listed under the map and can be placed automatically (a small Claude call) or by hand.
  Every pin can be dragged to correct it, and the drag wins over generated coordinates.
- Legend toggles per pin kind, a clickable list beneath the map, and "See on map" on each itinerary.

FIXED AT THE SAME TIME:

- The schemas used `minimum`/`maximum`, which the structured outputs API rejects with a 400. Every
  live profile and itinerary call would have failed. Bounds now live in field descriptions and are
  enforced server-side, and `test/schemas.test.mjs` fails if an unsupported keyword comes back.

ADDED — itinerary from a description (requested after the map):

- A Describe screen: write what you want to do in your own words, and an itinerary is built from it.
  The description is stored as the trip's first answer, so it outranks the taste profile exactly the
  way interview answers do.
- Taste is incorporated as HOW the trip runs (pace, what fills the empty hours, where to eat and
  sleep), never as a replacement for WHAT was asked for. The itinerary prompt says so explicitly.
- No destination named? Claude chooses one that fits both the description and the taste, and the trip
  adopts it. Offline mode takes a place the description names from its dataset, or the closest tag match.
- Anything left unsaid (where, when, length, budget, company) is decided and listed in a new
  `assumptions` field, shown on the itinerary as "What was decided for you".
- Builds straight away by default; a checkbox runs the existing interview first. A failed build leaves
  the trip saved as ready, so it can be retried from its page.

ADDED — Mac app (requested after the describe feature):

- Electron wraps the existing server and UI unchanged. `npm run package:mac` builds and ad-hoc signs
  `dist/Path Finder-darwin-x64/Path Finder.app` (this Mac is Intel; the script picks arm64 on Apple
  Silicon). Custom icon, hidden title bar with the app header as the drag area, single instance,
  window-close keeps the app running, external links open in the default browser.
- Data lives in ~/Library/Application Support/Path Finder, not inside the app bundle.
- Hardened the server while at it, since a desktop app holds the API key: it binds to 127.0.0.1 (it
  previously listened on every interface), refuses requests for non-local hostnames (DNS rebinding) and
  cross-origin POSTs. Covered by five new tests.

ADDED — a log of trips actually taken (requested alongside the Mac app):

- Trips has two tabs, Planned and Taken. A logged trip records where, the month, days, who with, a 1–5
  rating, the best part, what didn't work, whether you'd go back, and notes. Entries can be edited and
  deleted; future months and malformed input are refused.
- The log goes into every prompt's memory block (feed, interview, itinerary), and the recommender is told
  not to re-suggest places already visited unless the traveller said they'd go back.
- Logged trips show on the map as "Been" pins: at the plan's first basecamp if the trip was planned here,
  from the offline dataset if the place name matches, otherwise placed automatically or by hand.
- A planned itinerary has "Been? Log how it went", which opens the form prefilled and linked to the plan.

REFINED — the map (requested 2026-09-16, "cleaner / higher fidelity"):

- The world is drawn from bundled Natural Earth outlines in the app's palette, instead of inverted OSM
  tiles; OSM street detail only fades in from zoom 7, in monochrome.
- Wider map with frosted floating legend, fit-to-everything and zoom controls; pins with halos (trips as
  rings); name labels on hover and once zoomed in; cleaner popups; the list below in columns.
- A pinned place now folds into a trip to the same destination by name, not only by feed card.

ADDED — the itinerary as a document (requested 2026-09-16):

- Every itinerary now has a schedule table: a row per day against morning, afternoon, evening and a meal,
  in the app and in the download.
- Photographs of the destination and each base, from Wikipedia articles (no key), cached on disk, with
  credit and licence printed. Flags, coats of arms, maps, stamps, satellite images and old engravings are
  filtered out. Two bugs found on the way: file titles were matched with underscores where the API
  answers with spaces (so every lookup missed), and underscores count as word characters, which silently
  broke every word-boundary rule. Requests are now paced one at a time after being throttled.
- A route map drawn as SVG from the bundled Natural Earth outlines, so the file needs no network.
- Downloads: a self-contained HTML file with photos embedded, a Markdown version, a print view, and in
  the Mac app a real PDF printed by Electron behind a native save dialog.

ADDED — travel résumé and vibes (requested 2026-09-18, vibes removed 2026-09-27):

- A travel résumé on the Profile screen, built from the trip log. The numbers (trips, places, days, span,
  average rating, repeat rate) are counted in `server/resume.js` and handed to Claude as facts; Claude
  writes the headline, summary, strengths, patterns, signature trip, growth edges and next moves around
  them, and is told never to invent a trip. Downloads as a document, Markdown or PDF, led by a photograph
  of the highest-rated trip. Each next move has a "Plan it" button into Describe.
- A Vibes screen — removed on request 2026-09-27, along with its routes, schema, prompt, offline
  generator and stored vibes. The destination dataset's own `vibeTags` are a different thing and stayed:
  the feed matches on them.

ADDED — pasting a list of places (requested 2026-09-27):

- A paste box on the Map (places you want to go) and on Trips → Taken (places you've been). It copes
  with bullets, numbering, one per line, or a single comma-separated line, collapses repeats inside the
  paste, and skips anything already on file. A place with a comma in its name survives intact.
- Pasted "been" places become bare trip-log entries, so they count toward the résumé and go into every
  prompt; open one later to add when you went and how it was.
- Map pins no longer need coordinates up front: anything the offline dataset knows is placed at once,
  the rest wait on the map's unplaced list and can be placed automatically or by hand.

ADDED — the taste survey, and travel drawn (requested 2026-09-27):

- The taste screen is a survey now: one question at a time, a progress bar, back and skip, a live count
  of what you've entered, ⌘↵ to move on, and a last-look page where any answer can be edited before the
  profile is built.
- Three charts on the Profile, drawn as inline SVG with no chart library: places adding up over time
  (the line draws itself), trips per year, and which months you travel. All animate, and stop animating
  under prefers-reduced-motion.
- "Draw my journey" on the Map traces logged trips in date order as arcs, each leg drawing in turn, with
  the first and last year labelled. Map pins now carry their date so the order is the real one.

ADDED — a note per pin, and a reading of the map (requested 2026-09-27):

- Every pin takes its own note, kept against the pin's id the way its coordinates already were, so a
  trip, one of its basecamps and a saved card each hold a separate note and none of them inherit from
  the record that drew the pin. Notes written on hand-dropped pins before this migrate across on load.
  Deleting a pin deletes its note, so a new pin on the same spot starts blank.
- "Read my map" reads every pin at once. `server/insight.js` measures the shape — hemispheres, latitude
  bands, spread from the map's own centre, the widest gap, and how much further the wanted places sit
  than anywhere already visited — averaging longitudes as unit vectors so the dateline doesn't drag the
  centre through Africa. Offline that measurement is the answer, and says so. With a key the numbers are
  handed over as facts for Claude to read, with the user's own pin notes weighted above the counts; a
  note written on a basecamp is included even though basecamps are otherwise left out as plan detail.
- The reading is stored and returned with the map, and says so when the map has grown since.

ADDED — pins coloured by region (requested 2026-09-28):

- Colour on the map now means part of the world; shape still means the kind of pin. Asked for because a
  map that is all "want to go" is a map of one colour, which encodes nothing.
- `server/regions.js` decides the region from coordinates alone. They are boxes, not borders, ordered so
  the first match wins: Europe is tested before Africa or the Aegean reads as African (Milos sits south
  of Tunis), and past 110°E anything above Luzon is East Asia, so Hong Kong doesn't read as Southeast
  Asian. The known cost is the reverse error on the Maghreb coast — Tunis and Tangier land in Europe.
  The Strait of Gibraltar is 14km wide; at this resolution one of the two has to be wrong.
- The region names live on the server and their colours in the front end, so a test asserts every name
  the server can return has a colour — a rename in one file would otherwise grey out a whole region.
- The legend gained a row of regions with counts, filtering the map the way the kind chips already did.

ADDED — the map opens the app, and the pins got smaller (requested 2026-09-28):

- The Map is the opening screen whenever there is anything to put on one; the taste survey only takes
  its place on a genuine first run.
- Pins were 12px carrying a 5px halo and a shadow, so a dozen of them merged into a smear with the whole
  world in frame. Past zoom 3.4 they draw at 60% and drop the halo.
- The reading of the map was cut to three one-sentence observations and two sentences of prose, said in
  the prompt, held in the schema descriptions and clamped server-side. Older readings render trimmed.

ADDED — multiple choice taste (requested 2026-09-28):

- Music, film and books are pickable options now instead of three empty boxes: twelve scenes each,
  multi-select, with a box under them for the artist, director or author a genre can't carry. Anything
  typed joins the same list and shows as a chip with an × on it.
- Answers written before this carry over as typed chips, so nobody loses what they had entered.
- Places stayed a written list on purpose: those entries become real pins on the map, so "Mountains"
  would sit in the unplaced list forever. "Anything else worth knowing" stayed written for the same
  reason - it is the one question whose value is that it isn't a category.

ADDED — pictures on a pin (requested 2026-09-28):

- Clicking a pin shows up to three photographs of the place. A Wikipedia article leads with the place
  and goes on to what it is known for, so the images after the lead are usually its landmarks; captions
  come from the file names, with camera dumps, sequence numbers and years stripped out.
- It reuses the photo machinery the itinerary and résumé already had: no API key, Wikimedia hosts only,
  one polite request at a time, the existing filters for flags, maps, engravings and archive prints,
  bytes cached on disk and the per-place answer cached in the store. A place that comes back with
  nothing is remembered as nothing, so it is never asked twice.
- The photographer and licence are printed under the strip, as the exports already do.
- Two bugs found in the browser doing this, both mine: calling `popup.update()` to resize the popup
  re-ran its content function, which fetched again and updated again — 158 requests from one click.
  The fix is that nothing repositions the popup: the strip reserves its height, and the answer is held
  per pin in the front end too. Then the taller popup overflowed the top of the map and clipped the
  photographs, so popups carry a maxHeight and scroll inside it.

ADDED — colour on the map (requested 2026-09-28):

- The map was two greys while the rest of the app is warm, which is why it read as colourless. Land is
  parchment and water is a muted blue now: the two read as different things by hue rather than by
  brightness, and neither is strong enough to compete with the pins. Both themes, and the detail tiles
  lost some of their desaturation to match.
- The loading screen and the route map inside a downloaded itinerary take the same palette — the first
  through the CSS variables it already shared, the second by hand in `server/mapsvg.js`.

ADDED — photographs open full size (requested 2026-09-28):

- A thumbnail in a pin's popup opens the picture over the whole window, with its caption, photographer
  and licence, the arrow keys walking the set, and Escape or the backdrop closing it. Clicking the
  photograph itself does nothing, which is what you want when reaching for the edge of the frame.
- The thumbnails are buttons rather than images, so they can be tabbed to and opened from the keyboard.
- The strip stops its clicks reaching the map underneath, which would otherwise read a click on a
  photograph as "drop a pin here".

ADDED — a planned trip's route, drawn (requested 2026-09-28):

- A planned trip with more than one basecamp draws its route as a sequence rather than a shape: each
  leg arcs in after the one before it and every stop carries its number and its nights. It opens from
  "Draw the route" on the trip's pin or "See on map" in the itinerary, both of which focus the trip and
  fit the map to it. Unfocused trips keep the quiet dashed line they had.
- It reuses the arc and draw-on animation the logged journey already used.
- The stop badges sit above their pin and in Leaflet's tooltip pane. The marker pane is underneath the
  name labels, so the first version drew them hidden behind the place names.
- Trips planned offline only ever get one basecamp, so there is no route to draw until an itinerary is
  built with a key.

ADDED — ticking which pins to place (requested 2026-09-28):

- The "not on the map yet" list has a checkbox per pin and a select-all, and automatic placing acts on
  what is ticked: the button counts them ("Place 2 automatically") and is dead when nothing is.
- `POST /api/map/locate` takes an optional list of ids; without one it still does all of them, and the
  model is only told about the pins that were actually ticked.
- The ticks only appear when there is a key, because automatic placing is the only thing they do.
  Everything starts ticked, which is what the button did before.

FIXED — a trip mid-interview looked unclickable (reported 2026-09-28):

- Opening a half-finished interview regenerates its round, which is a model call. Nothing moved on
  screen while that ran, so with a key the click looked dead for several seconds and people clicked
  again. It now goes to the trip immediately and says what it is waiting for.
- The failure was worse than the wait. `resume` failing was caught and thrown away, which quietly
  presented the trip as finished; and if the trip itself failed to load, the promise rejected with
  nothing on screen at all. Both say what happened now, and a failed round still lets you build from
  what you already answered.
- Trip rows answer Enter and Space and can be tabbed to; they were mouse-only despite looking like
  buttons.

ADDED — the taste survey leaves the nav (requested 2026-09-28):

- Taste is an onboarding step, not a screen you keep returning to, so once a profile has been derived
  its tab drops out of the nav and is reached from the Profile screen instead, as "Your taste · N
  things" with a line saying answers can be changed and the profile rebuilt.
- Nothing is archived away: the answers stay, still feed every prompt, and the survey opens with them
  already ticked. Erasing everything brings the tab back, as does never having built a profile.

CHANGED — the wordmark stopped looking like code (requested 2026-09-28):

- The header and loading screen set the name as `path_finder` with the underscore picked out in the
  accent colour, which read as snake_case rather than as a name. The underscore is a small accent dot
  now: "path · finder". It happens to rhyme with the dotted route on the loading screen.
- The mark carries an aria-label, since the dot is decoration and the name still has to read as two
  words to anything that isn't looking at it. The page title lost its underscore too.
- At the time only the wordmark changed; the repo, npm name and bundle id were still path_finder. That
  is no longer true - see the rename below.

ADDED — suggestions for a line too vague to place (requested 2026-09-28):

- "Photo safari tour in Africa" can't be put on a map, and used to sit in the waiting list forever.
  Each waiting pin now has "Suggest somewhere": three real places that would satisfy it, each with one
  line on why it fits and what it costs - the flight, the season, the crowd.
- Taking one places the pin there and gives it the real name, keeping what you actually wrote as the
  pin's note, so the wording isn't lost. `POST /api/pins/resolve` does the move and the rename together;
  generated pins keep their names and only move.
- With a key the suggestions are reasoned from the wording, the taste profile and what is already on
  the map, which it is told not to suggest again. Offline they are matched against the built-in thirty
  destinations, and the panel says so rather than passing it off as a reading.
- A bug worth recording: the offline suggestions came back with no coordinates, because `COORDS` holds
  `[lat, lng]` pairs and this read them as `{lat, lng}`. The server dropped every one as unplaceable, so
  the UI just said nothing fit. The flow tests missed it because they exercise the keyed path; there is
  a unit test on the offline shape now.

ADDED — taste is categorised by activity too (requested 2026-09-28):

- A fourth pickable question: "What do you actually do when you get there?" - twelve activities from
  long walks to sitting still and reading, multi-select, with the same box underneath for anything the
  list misses. Two people with the same records can want entirely different days, and nothing in the
  survey asked about the days.
- It rides through the whole stack: stored on the taste record, carried into every prompt under its own
  heading, and counted by the derive guard so activities alone are enough to build a profile from.

RENAMED — the whole thing is Path Finder (requested 2026-09-29):

- The wordmark, the window title and the credit line printed in every download say "Path Finder". The
  dot separator is gone: it existed to stop `path_finder` reading as snake_case, and two capitalised
  words do not need it.
- The GitHub repo is `amalmehta/path-finder` and the npm name is `path-finder` - neither can carry a
  space or a capital. This spec file is `path-finder.md`.
- Two references still say path_finder on purpose: the theme storage key, because renaming it would
  silently reset everyone's light/dark choice, and nothing user-facing reads it.

ADDED — a photographed brief for each kept suggestion (requested 2026-11-19):

- Asked for as "informed pdfs for each suggested trip ... more like a brief with pretty images than a
  schedule". Decided with the user: feed suggestions only (planned-trip downloads unchanged); written
  automatically when a card goes on the bucket list rather than for every card, since the feed never ends;
  written for the user deciding, not to forward; laid out as a magazine feature.
- A brief checks the facts on the web, then writes a title, a standfirst, a pull quote, why it suits them and
  what would make it wrong, three or four moments with a landmark named for each, when, how long, rough cost,
  getting there, what to know and the catch. Pictures: the place's article for the cover and a spread, one
  per moment. A map from home closes it when a home is set.
- The Mac app files a PDF in Documents › Path Finder › Briefs when the brief lands, and opens a freshly
  printed copy from the card. A browser opens the page to print. Cards kept earlier get a button, not an
  automatic brief. Offline, the brief is the card alone and says so.
- Checked: the flow test (mocked model, trims, escaping, routes), and a render with real Wikipedia photos and
  a hand-written sample brief printed to a 4-page A4 PDF. Not checked: a live model call, its cost, and the
  Mac app's button and Preview hand-off by hand. The PDF is about 10MB with full-size photos.

CHANGED — Describe is a brief, and a plan thinks before and after it is written (requested 2026-11-19):

- Asked for because the screen read as amateurish and kiddish (a brown pill button, "Where to next?", a
  boxed text field and an invented archetype name), and because plans risked coming out generic.
- The screen is now "What's the trip for?": the brief is written on the page in the serif over a hairline,
  not into a card; the button is ink with its shortcut on it; the interview is a quiet option beside it.
  Under the text, six parts of a good brief tick off as they are written (when, how long, where, the days,
  why now, what would ruin it); a missing one is a button that starts a line for it. Word matches, not
  understanding, and never a gate. "Shaped by your taste: Long-Take Cold Scrambler" became what the plan
  is read against, counted: "Read against your taste, 5 trips taken."
- The plan's first field is now its brief: the one thing it must get right, where the request pulls
  against itself and how that is settled, and the generic trip it is not writing. Output follows schema
  order, so this is committed to before any day is written. Shown under the premise as "Has to get right",
  the rest a click in, and in both downloads.
- A second read follows every written plan: a separate, lighter call reads the days against that brief and
  the traveller's words and rewrites at most four blocks that are generic, off-brief or unworkable, leaving
  the rest word for word. What it changed and why is shown with the brief. If it fails the first draft
  stands. Adds about half a minute and a few cents per plan.
- Follow-up the same day ("this feels like a prison cell"): the screen was a heading and a hairline over
  empty space. Three photographed places from the feed now sit under the brief, pinned first and otherwise
  a different three each day; clicking one writes "Somewhere like <place>." into the brief, and another
  swaps it. Chosen over a photo banner because the pictures do something rather than only set a mood.
- Then "opening page feels way too cluttered and spikes anxiety": the cause named was the meta-information,
  the kicker, "What's the trip for?", the instruction line, the counted "read against" line, the section
  label and three lines under every picture. The page is now "Where to next?", the box and three pictures
  with a name each (the pitch on hover). The button, the interview option and the time it takes fade in
  once something is written, in space already held for them so nothing moves; the brief's parts show only
  when missing and only after a sentence, as "+" links rather than six ticks. "Add your taste" stays for
  someone who has none. Two notes in a row pulled opposite ways (a cell, then clutter); what both wanted is
  little to read and something to look at.
- Smoothness pass the same day ("increase the latency ... buttery smooth", read as lower latency): measured
  first. First paint 228ms, every screen switch under 35ms of main-thread work, one 56ms long task on
  opening the Map, /api/state 25-130ms. The one real waste: a trip whose place has no article photo was
  looked up on Wikipedia again on every launch, 4-7 seconds of background work for the same answer. A real
  miss is now kept on the trip for a week, keyed to the place and which picture was asked for (a dropped
  connection is not kept); repeats answer in 5ms. The starting points also stopped rebuilding, and
  re-flashing their photos, on every visit to Describe. Frame rate during scrolling and animation was not
  measured: the browser pane was hidden, which throttles frames.
- Frame rate, measured after that in an offscreen Electron window at 60fps on a copy of the real store:
  scrolling the Feed, Trips, a plan and the Profile, and typing a brief, all hold 16.7ms frames with no
  long tasks. Opening a plan was the one stutter: every day of it was laid out at once (100ms in one
  frame), and the "more" buttons then measured every clamped paragraph, forcing it again. Days and
  schedule rows now use content-visibility, so off-screen ones are skipped until they come near, and the
  clamps are measured as they come into view. A second plan opened now runs at 60fps throughout; the
  first one opened after launch still spends about 77ms on first-time style and layout. Not fixed: the
  Map's mountain layer draws in about 55ms and Leaflet's size check forces 34ms of layout when the Map
  opens; offscreen rendering puts canvas blur on the CPU, so the real, GPU-drawn app is likely faster
  there, but that was not seen.
- The icon is a night chart: near-black, faint contours round a summit, one ochre dotted route from a ring
  to a point. The orange hill with a cartoon flag read as a children's app. At 16px the solid route can
  look like a rising chart line; worth a look in the Dock and a browser tab.
- Not checked: a live model call for the brief or the second read (both covered by mocked tests), and how
  often the second read actually finds something on real plans.

ADDED — offer a date on a plan with none (requested 2026-11-02):

- 10 of 11 written plans had no date, and with none there are no deadlines, reminders or schedule. A plan with
  no date now has a button with the earliest date its season can still be booked for, saying when the first
  booking is due and if the coming season is already too late. Nothing is set until it is clicked.
- It uses the first month the season sentence names, on the day it means (a date it gives, or else mid, late or
  early), since the date goes straight into the deadlines. Only permits and bookings can push it back a year;
  gear and admin can't. Plans written offline get no offer. It doesn't look at the calendar first: a clash
  is said after the date is taken, the way one typed by hand is.

ADDED — booking deadline reminders (requested 2026-11-01):

- Deadlines only appeared inside their own plan, so one could pass with nothing said. Trips now opens with
  "Book soon": every unticked line within thirty days or overdue, across dated trips, and clicking one
  opens the trip. The Trips tab counts those within a week or overdue.
- The Mac app looks fifteen seconds after opening and hourly after that, from the main process so it works
  with the window closed, and sends one notification per trip. Each line is mentioned once a stage (a month,
  a week, today, overdue); moving the departure starts it again. Sound only for overdue, today, or a permit.
- Not done: nothing reaches you while the app is closed, since it doesn't open at login, and the hosted site
  and iOS app show the list but send nothing, which would need email or push. Plans written offline are left
  out, because their dates aren't real deadlines.

ADDED — change one day of a plan (requested 2026-10-30):

- Every day of a written plan has "Change this day". Say what to change and only that day is rewritten,
  against the days either side, where they sleep that night and what they told you, in one call with no
  fresh web check. A correction used to rebuild the whole plan, which took minutes and could rewrite the
  days they liked.
- It can't move where they sleep: that changes other days. What it can't do, and anything the change leaves
  wrong elsewhere, comes back as one sentence shown under the day, next to "Put the old day back".
- Anything the new day needs booked joins the booking list; nothing is taken off it, since the model may be
  wrong about what is still needed.
- The change goes on the record the way a rebuild's correction does, so a later rebuild keeps it, and
  undoing takes it back off. Only the last change can be undone, and a rebuild ends that.
- A schedule keeps the day on its date but loses that row's start time and weather notes, which were about
  the old day. Its other days still hold, so the schedule isn't marked stale over one row.

FIXED — the icon, and thirty smaller things (requested 2026-11-20, "fix icon. find 30 things to improve"):

- The icon kept the night chart and lost what was wrong with it. At tab size the four-leg route read as a
  stick figure, so small sizes draw one clean arc from the ring to the summit. The tile was one superellipse,
  which bowed every side outward; it has straight sides and continuous corners now, and the grey rim that
  outlined it on near-black is gone. The big route is a trail that bends rather than kinks.
- Found by three read-only reviews (server, page, docs and packaging), each finding checked against the code
  before it was fixed. Every test file, the typecheck and the end-to-end run pass.
- Hosted: `pg` was never installed, so a Fly deploy with `DATABASE_URL` set would have stopped at startup. It
  is a dependency now; `/healthz` gives Fly a check to take a dead machine out; the image needs the lockfile
  exactly; a `.dockerignore` keeps `.env` off the build machine; `MAIL_FROM` is in the setup list.
- Security: a stored session hash was itself accepted as a token by the pre-hashing fallback, so a leaked
  table was a way in; that fallback now only matches sessions from before 27 October. Sign-in links and app
  codes are spent in one statement, so a double tap can't make two sessions. Expired tokens are purged
  hourly. The session cookie is Secure on an https self-host. Routes open to strangers are rate-limited by
  address, not a made-up cookie, and the limiter's sweep runs at most once a second. Saving the taste
  survey, starting a trip, answering and resuming an interview were rated as page loads though each calls
  the model; they are rationed as model calls now. A learning put back keeps only a learning's fields.
- Server: "Another picture" overwrote the same file, so the old picture stayed on screen and trips to one
  place swapped covers; photos are named for the picture now. A file that can't be read no longer takes the
  server down. Bugs answer 500 and are logged, where they were a silent "Bad request". Sign-in mail gives up
  after ten seconds. The import refusal counts logged trips too.
- Mac app: pointed at a hosted server it opened its window before Electron was ready, which throws, and
  skipped the save, PDF and notification handlers; both modes share the setup now. Notifications about a
  person are held, so clicking one works.
- Page: a dropped file that isn't a photo no longer navigates away from the app; the drop outline clears;
  one Escape closes search or the photo viewer and nothing behind it; the viewer keeps Tab inside and gives
  focus back; a second ⌘K no longer loses focus; "Clear answers" asks first; Enter twice on sign-in sends
  one link; map flights and smooth scrolls respect Reduce Motion; the route map holds its space so the plan
  doesn't jump, and its theme listener no longer piles up per trip; notices and the undo bar wait while
  focused; inputs that had only a placeholder have labels; the Want/Been choice says which is pressed; a
  pin error is one line, not a new one per try; "More" is "More places".
- Electron 44.4 → 44.11 for four high-severity advisories. Docs corrected where they contradicted the
  code: where the key is read from, which model does what, iOS signing, the live-check cost, CI's steps,
  and FILE-STRUCTURE.md, which listed 18 of 42 server files.
- Proposed, not done: the iOS web view ignores links that open a new window and downloads; mail scanners
  can spend a one-time sign-in link by fetching it; a deploy restart cuts off a plan mid-build; X-Forwarded-
  For is trusted without a proxy; the container runs as root (a Fly volume at /data would need chowning
  first); search results aren't announced to screen readers; ⌘1-6 with the window closed opens the default
  screen; saving a page in remote mode has no session cookie.

CUT — hosted mode and the iOS wrapper, frozen on a branch (requested 2026-11-26, "c3"):

- Why: the Mac app's own store showed one person using one machine. Accounts, Postgres and SQLite stores,
  sign-in mail, rate limits and spend allowances, the Fly deploy, the legal pages and the SwiftUI shell
  were security surface carried for nobody, and most of the last review's fixes were in them.
- Kept whole on the `hosted-and-ios` branch, pushed at the commit before the removal. Bringing it back is
  a merge of that branch's files, not a rewrite.
- What stayed: the loopback-only server, the file store, the Mac app, the Keychain, shared links (which
  now only open on this computer, as they always did locally) and the calendar fetch's private-address
  guard, which is kept but off.
- `pg` is no longer a dependency; Node 22.13 stays the floor.

CHANGED — closing the gap between planning and going (requested 2026-11-26, "a1, a2, a3, all improvements"):

- What the Mac app's own store said on 2026-11-25: 13 trips, 11 itineraries, 1 with a date; nothing logged;
  2 of 66 feed cards ever reacted to, against 46 places pinned by hand; 86 learnings, 25 of them used.
  Planning was not the bottleneck; deciding and going were. (One of its own learnings had already said
  "planned four trips and taken none of them, so friction in execution is the binding constraint".)
- Trips asks before it lists: how a trip that ended went (the log opens filled in; "I didn't go" takes
  the date back), what to do with trips left half-started for over a week or cut off by the app closing,
  and Which one next? for undated plans, by the earliest day each season can still be booked for.
- The feed reads the map: hand-pinned places and their notes go into every batch and are never offered
  back. Feed cards take B, L and X.
- Learnings can be tidied: merged when they repeat, dropped with a reason when a newer one contradicts,
  never when marked Always use, undone in one click. The merge rules live in `server/learnings.js`.
- A plan cut off by quitting: the Mac app asks first, and a build still marked as running at the next
  start is listed as cut off.
- The eval checks what a plan did with its brief (hard limits, stock phrasing, the second read) and can
  have a model judge eight blocks per plan; a fourth brief pulls against itself. Not yet run live.
- Smaller: a startup crash when the window was restored onto the Feed; photos swept a minute after
  start; search announces the picked result; Go shortcuts with the window closed; one path into the
  taste survey that keeps a half-done one.
- Measured and not done: moving the feed out of `store.json`. A save takes about 100ms, the feed is
  about 17ms of it and trips over half, so it would not be felt.
- Interpretations: "pick one" became a deterministic list ordered by the season and booking windows,
  not a model ranking ("In order" already asks the model); the learnings tidy runs on the light model;
  the "how did it go" question is in the app, not a notification.

CHANGED — the icon on paper (requested 2026-11-27, "too dark in the Dock"):

- The tile is warm off-white with ink contours and a deeper ochre route, where it was near-black and sat
  among the black tiles in the Dock. Four tile colours were shown beside Xcode and exec in the real Dock;
  paper was picked. Same drawing, every size regenerated with `npm run icon`, Mac app rebuilt. macOS 26
  draws the bundle's icon as is (no grey backing plate), checked through NSWorkspace; not yet seen in the
  Dock itself, since the running app is another build.

CHANGED — when to go, the plan as it's written, and cheaper calls (requested 2026-11-27, "a1, a2, all 3
improvements" from a "0, 10, 3" list):

- Offered dates are fitted round the calendar, dated trips and each other (`fitDeparture` in
  `server/season.js`, `departureOffers` in `server/trips.js`). Read against the Mac app's store: four plans
  were all offered 20 September 2027; now one keeps it, one moves two weeks, one shares it and says so.
  The list item claimed dates could only be typed by hand; the season offer already existed (since
  2026-11-26), so what was added is the fitting and the reason shown.
- A plan's brief, title and finished days show while it is written (`server/partial.js`, read from the
  streamed text when the page asks; the job keeps the text only while running).
- A rebuild uses facts still good for its place and month instead of searching again, and a search that
  failed is not run a second time after the plan is written.
- Profile, taste and memory go first in the feed, interview, itinerary and place-brief prompts, as a block
  marked for the prompt cache. Not measured on the live API: the store's count before was 4k tokens read
  from cache against 110k sent; the next real builds will say whether it moved.
- Learnings tidy on their own after a plan once over 40 (with a key), said on the profile with Undo.

CHANGED — the 0, 5, 10 list (requested 2026-11-27, "All of them"):

- Book soon and the reminders include an undated plan whose offered date needs its first booking within a
  month, as "Choose a date: …" (`tripsDue` in `server/trips.js`). Reminders used to skip every trip
  without a date, which was nine of ten plans.
- A copy of `store.json` is kept in `data/backups/` before the first write of each day, seven days kept,
  owner-only like the store; Settings lists them and puts one back, keeping the current store aside first.
- The passport is a question in Settings → You and your time; the web check asks for that passport's rules,
  facts record which passport they were for, and a rebuild re-checks facts made for another or a guess.
- Search reads inside the plans on the server (`server/search.js`, `GET /api/search`), one line per place
  in a plan, listed after the trips.
- Places come in from Google Maps saved places (GeoJSON), My Maps (KML) or CSV, with coordinates from the
  file or a maps link, and a note as the pin's note (`parsePlaceFile` in `server/places.js`).
- A plan being written is picked up after a reload or from the list (`followBuild` in `public/trip.js`):
  the Build button no longer comes back while one is running.
- Stop on sending interview answers, resuming an interview and working out the order. Weekends and The
  year ahead keep the last answer while asking. Read my map's error is styled, announced and shown once.
  The survey says six questions. Turning a link off and Erase everything ask in place; Erase offers a copy.
- Model failures: 429 for a rate limit, 503 unreachable, 401 a rejected key, 403 a model not on the key;
  the rest stay 502. The SDK already retries the passing ones twice, so nothing retries again on top.
- A dated trip with an unbooked permit whose deadline has passed says the trip can't run then, and offers
  the next date the season can still be booked for (the O Circuit: 12 March 2028).
- Small actions at the top of Trips and ticking a booking keep keyboard focus nearby.

FIXED — a save that never reached the disk was silent (found 2026-11-26):

- The store is written just after each answer, so a full disk or a data folder that lost its permissions
  went to the console while the screen said the change was made, and quitting lost it. Every later answer
  now carries `x-save-failed`, the page checks a second after each change, and an error stays up in plain
  words ("Path Finder isn't allowed to write to its data folder") with Try again until a write succeeds; the
  server also retries every 15 seconds. Seen in the app with the folder made read-only, before main was
  split: the error arrived with nothing else clicked, and Try again cleared it once it was writable.
- Three more found in the same review - a session hash usable as a cookie, six model routes rationed as
  page loads, and calls side by side slipping past the spending cap - were in hosted code, which now lives
  only on `hosted-and-ios`; they are applied there in PR #45.

CHANGED — landing the week's work, and polishing it (requested 2026-11-27, "All of them" on a 0, 5, 10):

- Merged #44, #46, #48 and #47 into main in that order. The conflicts were docs only (two new sections in
  the same place) and one import line; tests, typecheck and e2e passed after each.
- `npm run install:mac` puts the built app in `~/Applications`. The app in use ran out of a `dist/` inside a
  temporary worktree.
- Back and Forward through screens and trips (`#/trips`, `#/trip/<id>`), ⌘[ ⌘] and a swipe in the Mac app;
  a reload on a trip returns to it. A search match in a day opens the plan at that day.
- Trips → Side by side: one sortable table of the plans.
- Facts are checked again unasked for dated trips leaving in one to eight weeks (`server/recheck.js`), and
  the plan lists what is new.
- Send to your phone (Mac app): the plan's PDF in the Mac share menu. Shared links leave out entry and visa
  rules, which name the owner's passport.
- `samples/store.json` and `npm run demo`.
- One way to undo (the message with Undo; the map's own bar is gone), one word for taking away (Remove;
  Forget stays for what it remembers) and for adding a place ("Add to bucket list", "Add to the map").
  Survey choices say whether they are picked and keep focus.
- A chosen file in the paste box can be swapped back to pasting.
- Not changed: the list said the e2e test wasn't in CI; it was, the list was wrong.

CHANGED — ten things added, three improved (requested 2026-11-28, "All of them" on a 0, 10, 3):

Read against the Mac app's store: 13 plans, none dated (one with an offered date), none set aside, no
trips logged, 66 feed cards with no reactions, 47 pins, 86 learnings never tidied, the last call on
19 November, and a key the live check found rejected (401) that nothing on screen had said.

- The key is tried when saved and when the app starts, by looking up the main model (free,
  `checkKey` in `server/claude.js`), and any call it fails marks it. "Key rejected" in the header and
  Settings; nothing is sent unasked on a rejected key.
- Questions asked of a plan, answered from the web with sources and kept on it (`POST
  /api/trips/:id/ask`, `ASK_SYSTEM` in `server/prompts.js`, three searches at most).
- What to bring can be ticked off, kept by the item's words so a rebuild keeps the ticks it still names.
- A note on the plan and on each day, kept out of shared links and saved copies.
- A copy of a plan to change (interview, plan, photos and facts; not the date, bookings, ticks, notes,
  link or schedule). "Rebuild with this change" replaced the only copy.
- The route opens in Google Maps (bases in order, nine stops at most between the ends), and saves as
  KML with each base's nights and days, the route, and the pins nearby (`server/nearby.js`).
- Opening a plan lists the person's pins within 120 km of a base, and other live plans with a base within
  60 km of one of its own. In a sample store, two plans in the same region are both found staying in one
  town, and a pinned spot 11 km away is listed with it.
- A dated trip ten days or fewer out lists what is still open at the top (`stillOpen` in `public/lib.js`).
- The fact recheck and the tidy go through the Message Batches API at half price (`server/later.js`):
  kept in the store by batch id, collected every ten minutes, landed if the list or trip it read is still
  as it was; run live where a batch is refused. Spend records them as `<model>+batch`, priced at half.
  Batched web search is not yet tried on the live API: if it is refused there, the recheck falls back to
  the live call.
- The tidy also runs a few minutes after starting, not only after a plan, and the profile says when one
  is on its way.
- Side by side converts each plan's estimate to one currency at the ECB's daily reference rate
  (`server/rates.js`, `parseCost` in `public/lib.js`), the plan's words on hover. In a sample store: an estimate in
  DKK reads in USD beside one already in USD. Some estimates include flights and some
  don't; the table says so rather than guessing which.
- Plans not opened, rebuilt, dated or checked in 60 days are offered to be set aside, each untickable.
  Opening a plan now records when (`openedAt`, once a day). In a sample store, none were past 60 days on the
  day it was built.

CHANGED — five added, ten improved (requested 2026-11-28, "and do it all" on a 0, 5, 10):

Read against main after #49 and #51 and the Mac app's store. Built on `amal/five-and-ten`; checked in a
browser on a copy of the store with no key.

- The Mac app's Dock icon counts bookings overdue or due within the week, and its menu lists those trips
  (`GET /api/reminders/dock`, `dockDue` in `server/reminders.js`, `watchDock` in `electron/main.js`). In the
  store, the O Circuit's campsite permits are overdue. Not yet seen on a running packaged app: the
  installed build predates it.
- Two plans on the same ground can be combined into a new plan, ready to build, from both interviews and
  one line asking for one trip rather than two back to back (`POST /api/trips/combine`). Two plans on
  neighbouring islands give one plan naming both; the two stay as they were.
- Side by side has a Weather column: the usual high and low, rain days in ten and the usual sky at the
  first base over the plan's dates or offered dates (`GET /api/trips/:id/climate`, `summariseClimate` in
  `server/weather.js`), in °F when the map is in miles. Asked for all at once, Open-Meteo turned six of
  eleven away (429); now one at a time, with one more try for any it was busy for. All eleven plans in the
  store fill in.
- "The page with my notes" saves the page with their notes in it (`export.html?notes=1`, and
  `export.md?notes=1`); shared links never have them.
- Settings says what sending unasked work as batches saved (`batchedSaving` in `server/spend.js`).
- Answers to questions asked of a plan go into what the model is given when it is rebuilt or a day is
  changed, marked with what was asked.
- A day's note keeps the theme of the day it was written on (`dayNotes` in `public/lib.js`). Checked by
  rebuilding a plan with a day note offline on the copy: the note was listed as from before the rebuild,
  not put on the new day 2.
- Notes, ticks, questions and copies count as touching a plan, for the offer to set aside untouched ones.
- Search reads their notes and the answers to their questions; a day's note opens the plan at that day.
- The plan page shows its all-in cost in their currency (a plan priced in euros shows in USD).
- Trips rows say "same ground as …" for plans that share ground.
- A key that was turned away, or not reached, can be tried again from Settings without pasting it. Covered
  by the route test only; the copy had no key to show it with.
- A plan whose facts are out being checked as a batch says so, and does not offer to check them by hand.
- "Not now" on untouched plans is kept in the store, so the Mac app and a browser agree.
- What was sent as a batch is collected when the app opens, not only on the ten-minute timer; one look
  at a time, so two cannot land the same answer.
- Found while checking: a plan with no placed base printed "null" under its date (the route map's empty
  answer, and the new nearby box's, appended as text); fixed. "The page with my notes" only appeared after
  reopening a plan; it now shows when the first note is saved.
- Nothing here has run against the live API.

CHANGED — ten added, ten improved (requested 2026-11-29, "and do all" on a 0, 10, 10):

Read against main (`d5e2cc0`), the open speed PR (#53) and the Mac app's store: 13 plans, one with a date
offered, none taken, 86 learnings, a rejected key.

- Your usual kit (`POST /api/kit`, `packingFor` in `public/lib.js`): what you always bring, on every plan's
  list after its own items, ticked per plan; "Copy what's left" puts the unticked ones on the clipboard.
- A pasted booking confirmation (`POST /api/trips/:id/confirmation`, Sonnet): the lines it covers are marked
  booked with the reference, time and a note beside them; a line number the model makes up is ignored, and
  unticking a line drops its reference. Needs a key.
- One question across every plan (`POST /api/trips/ask-across`, Sonnet), answered from the plans' own
  summaries with the plans it rests on. Kept for the session, not saved.
- The daily copy also goes to a folder you choose (Mac panel or a path), without the key, the calendar
  address or live links; a week kept there; kept across a restore.
- A trip under way marks today's day and opens at it (from the schedule's dates, or the departure).
- Clocks: hours ahead of or behind this machine's clock, from the schedule's or the weather's zone, else the
  longitude ("about"). Against the machine, not the saved home, because they can differ (a saved home on
  Pacific time, a Mac on Eastern).
- Side by side: a rough journey under the distance (driving under 400 km; else flying at ~800 km/h with a
  change past 2,500 km and two past 9,000), and what the plans dated or offered in the next year add up to
  in one currency.
- Every plan in one page (`GET /api/trips/all.html`), from Settings → Your data, without photos: 573 KB for
  11 plans.
- Saved pages, place briefs and the résumé embed the 1600 px copy, not originals of up to 5 MB.
- With no key that works, learnings over 40 get the free pass for word-for-word repeats; it doesn't stand
  in for the model's tidy once a key works.
- `/api/state` leaves out the feed (141 KB of 210) when the page's copy is current (`feedTag`).
- A pin made from a vague line is said as `from your line "Norway"`, not as a note.
- The e2e test writes a note, ticks packing and adds a kit; the live check tries the key, asks a question,
  and with `--batch` sends the web check as a batch and waits for it (not run: the key is rejected).
- Undo after setting plans aside; the Dock count follows a ticked booking at once; Side by side keeps its
  sort; a search match in your note or a question opens the plan there.

CHANGED — five added, five improved (requested 2026-11-30, "All of them" on a 0, 5, 5):

Read against main (`e997118`) and the Mac app's store: 11 plans, two interviews half-started since
October, none taken, no passport named, 66 feed cards with 2 reactions, 86 learnings of which 25 reach a
prompt.

- Trips taken from a Google Maps Timeline export (the phone's Timeline.json, the older Android list, or
  Takeout's monthly files), read in the page (`public/timeline.js`): stays over 100 km from home joined
  while no more than two days apart, kept with a night in them, named from the nearest place already on
  the map or the file's own names, marked when a trip that month near there is logged; ticked and named
  before any is logged.
- From `amal/next-fifteen`, which conflicts with main and stays unmerged: a monthly spending limit,
  checked before every call, batches included (402 when reached); every dated trip and its booking
  deadlines as one calendar file; Developer ID signing and notarizing when named; the feed's reaction
  buttons say they are pressed; Crew says when marking as read fails. Its price change for Sonnet's cache
  reads was not brought over: it could not be checked against the published list here.
- The passport asked under a plan's entry rules when none is named.
- A plan already written, pasted and brought in as it is (`POST /api/trips/import`): its places, days and
  words kept, no interview, nothing learned from it.
- A Monday note in the Mac app: leaving within a fortnight, what to book that week, dates to choose, plans
  gone quiet; said once a week.
- Fixed: the Trips warm-up from #53 waited for two animation frames, which a window not yet on screen never
  gets; start-up stalled behind it (0.84 s in the 30 November launch log) and opening Trips meanwhile left
  no screen showing. It now waits at most 200 ms, only while the splash has time to spare, and leaves an
  opened screen alone.
- Rooms searched for each base's own nights and flights on the days, from the trip's date or its offered
  one; the base's note ("(old harbour side)") left out of the search. Weekends' rooms carry their dates.
- Ten of the 25 learnings in a plan's prompt are now the older ones that share the trip's words; the rest
  the newest. With nothing to match, the newest as before.
- Half-started trips show their own first words, and "Build from what's said".
- The feed's three best fits now (core over sleeper over stretch, best months two to nine months out, like
  the plans made, kept ones first) on Describe and on Trips; the feed's reaction buttons are quieter
  until a card is pointed at.

CHANGED — ten added, five improved (requested 2026-12-02, "All of them" on a 0, 10, 5):

Read against main (`e997118`), PR #55 and the Mac app's store, unchanged since 30 November: no kit, notes,
questions or trips taken; the app installed two merges behind; the key turned away since at least 19
November.

- What's new: after an update, the spec's change entries since the build last opened, said for a reader
  (file names, routes and bracketed asides taken out, long lines cut at a clause), once per build. A
  packaged build carries its commit, branch, time and news in `build.json` (written by the packaging
  script, gone from the checkout after); from a checkout, read from git and this file.
- A usual kit started from the kinds of kit three or more plans name: in a sample store, a flask, a sit mat,
  hat and gloves, boots and gaiters, dry bags, a power bank, a locator beacon.
- Side by side filters, with no model: a month it could go in (date, offered date or season), no
  permits, under a cost in the table's currency, within so many hours.
- A calendar file chosen (.ics), trimmed in the page to events from a month ago on and repeating ones.
- Golden hours on each day of a plan, on its date or offered date, at the base it is spent at: Faroes, 20
  September, light 07:04-19:37, golden until 08:03 and from 18:39.
- Packing for the weather on the plan's days: rain on half the days or more, nights near freezing, cold
  days, heat.
- Set aside for a month, three, six or a year, coming back on its own.
- Listen to this plan (Mac app): read by macOS `say` into an .m4a in Documents/Path Finder/Listen.
- Quick capture: the Dock menu's "Jot down a place…" and ⌥⌘P open a small window that adds a place to
  the bucket list.
- Plans longer than the leave said in Settings are flagged, when what was said has a number: the store's
  answer ("as much as i need…") has none, so nothing is flagged there.
- `npm run install:mac` asks a running copy to quit, installs, and opens it again.
- Settings → Your data says which build is running and when it was made.
- The e2e test opens a window that isn't painting and checks start-up gets from the state to drawn within
  a second. It found the warm-up still costing a second there (timers in such a window run once a
  second); the warm-up now only runs in a window that is showing.
- The profile marks learnings always in (kept, then the newest fifteen) and the rest in when a plan's
  words match.
- "Key rejected" says since when (kept against a fingerprint of the key) and what is paused.

CHANGED — five added, three improved (requested 2026-12-03, "All of them" on a 0, 5, 3):

Read against main (`1091c56`), the installed app and its store, unchanged since 30 November: ten of eleven
finished plans undated, nothing booked, no trips taken, the key turned away since at least 19 November.

- Each plan offered a date now has other dates beside it: another month its season names, two weeks later in the same month, or the same time a year on. Each is clear of the calendar's time away and of dated trips, can still be booked, and is one click, on the plan and in "Which one next?".
- "Did you go?" asks about time away in your calendar once it has ended (two days or more), unless a trip was logged that month or a dated plan covers it. "Log it" opens the trip-taken form with the place, month and days filled in; "I didn't go" and "Not a trip" stop it asking.
- "Use the key on the clipboard" in the Dock menu checks a copied key for free, keeps it in the Keychain, clears the clipboard once it works, and says what came back on. Only something shaped like a key is sent.
- "This or that" shows the undated plans two at a time; the one kept meets the next, about ten picks for eleven. Stopping keeps what was picked, the list follows your order, and your pick is offered its dates.
- "Send to Reminders" in a plan's packing (Mac app) makes a list named after the plan: each booking not yet made, due on its book-by date, and each thing left to bring. Sending again adds only what isn't there.
- What's new is grouped by the day it came, without the lines about how the app is built, and while the key isn't working it splits what you can use now from what waits on the key. The first time it shows only the newest day.
- The Dock icon is in the macOS 26 layered format, a paper layer and a chart layer that the system lights and shapes like its own, with the contours a step darker (from #50).
- The Mac app's real window is checked by `npm run mac-check`: each screen light and dark, nothing in the header under the traffic lights, What's new shown and put away, and "Save as PDF" through to a file (6 pages). Screenshots and the PDF are left in `dist/mac-check/`.

NOT DONE:

- Live API runs are by hand: `scripts/live-check.mjs` passed one trip end to end on 2026-10-26 (see the
  README). Otherwise the online path is covered by `npm test` (every `test/*.test.mjs`): a schema check against the
  documented API rules, mock-API tests of the request shape, and a mocked walk through the full flow
  including the map, planning from a description, the trip log, the downloadable itinerary, the travel
  résumé, per-pin notes and the reading of the map.
- Checked by `npm run mac-check` from 2026-12-03 (the window, each screen light and dark, the header clear of the
  traffic lights, and the PDF button through to a saved file), by hand on a Mac. Before that, the following:
- The Mac app window's appearance (title bar area, header) hasn't been checked visually: screen access to
  the app was declined. Its server, page and data folder were verified from outside the app.
- A launch failure of this kind was traced on 2026-09-18: the shell registered its download handler
  before Electron was ready, which aborted startup before the window opened - the app listened on a port
  but served nothing, with one process and no window. Fixed by registering session and IPC handlers after
  `app.whenReady()`. The earlier unexplained failure was most likely the same class; startup errors are
  now printed, which is how this one was found.
- The PDF button's full path (button -> save dialog -> saved file) is unverified end to end, because it
  opens a save dialog on the user's screen. The rendering it depends on was verified separately with
  `scripts/pdf-smoke.mjs`, which printed a 10-page PDF from the print view. The first real run will be the user's.
- "Send to Reminders" and the Dock's "Use the key on the clipboard" have not been run against the real
  Reminders or with a real key: the first would add a list to the user's Reminders and the second needs a
  key that works. The Reminders script was syntax-checked; both are thin wrappers over checked code.
