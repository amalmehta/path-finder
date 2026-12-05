// Offline mode: everything the app does without an API key. Real but blunt -
// tag matching instead of reading, and a scaffolded itinerary instead of a
// written one. Responses from here are marked `offline: true` so the UI can say
// so plainly rather than passing scaffolding off as a plan.

const D = (slug, name, country, region, tags, oneLiner, months, length, band, signatureDay) => ({
  slug, name, country, region, vibeTags: tags, oneLiner, bestMonths: months,
  idealLength: length, budgetBand: band, signatureDay,
});

export const DESTINATIONS = [
  D("faroe-islands","The Faroe Islands","Denmark","North Atlantic",["stark","weather","solitude","hiking","fog"],"Eighteen basalt islands where the weather is the main event and the roads run through the mountains.",["June","July","August"],"6-8 days","moderate","A ferry to Mykines, six hours of puffins and horizontal rain, then nothing at all."),
  D("porto-portugal","Porto","Portugal","Northern Portugal",["tiles","riverine","cheap","melancholy","food"],"A tiled river city that never got rich enough to be tidied up.",["April","May","September","October"],"4-6 days","shoestring","Granite alleys down to the Douro, port lodges across the bridge, grilled sardines after dark."),
  D("hokkaido-japan","Hokkaido","Japan","Northern Japan",["snow","empty","onsen","seafood","quiet"],"Japan with the population turned down and the winter turned up.",["January","February","September"],"8-12 days","moderate","Powder in the morning, a steaming outdoor bath at dusk, crab and nothing else for dinner."),
  D("oaxaca-mexico","Oaxaca","Mexico","Southern Mexico",["food","craft","colour","markets","ritual"],"The best eating in the Americas, wrapped around a mountain valley of weaving villages.",["October","November","March"],"6-9 days","shoestring","Market breakfast, an afternoon in a dye workshop, mezcal with strangers on a rooftop."),
  D("georgia-caucasus","Tusheti and Kakheti","Georgia","Caucasus",["mountains","wine","remote","hospitality","rough-roads"],"Eight-thousand-year-old wine country under a road that closes half the year.",["June","July","September"],"8-10 days","shoestring","The Abano Pass in a borrowed 4x4, then amber wine poured by the person who buried it."),
  D("naoshima-japan","Naoshima and the Inland Sea","Japan","Setouchi",["art","islands","minimal","concrete","slow"],"A near-empty island archipelago rebuilt as one continuous museum.",["April","May","October"],"3-5 days","moderate","A concrete gallery lit only by a hole in the roof, then a ferry, then another island."),
  D("scottish-highlands","The Northwest Highlands","United Kingdom","Scotland",["stark","weather","solitude","whisky","light"],"Empty single-track roads through a landscape that people were cleared out of.",["May","June","September"],"7-10 days","moderate","Assynt in the rain, a bothy, and eighteen hours of northern summer light."),
  D("salento-colombia","Salento and the Coffee Axis","Colombia","Andes",["green","farms","altitude","palms","warm"],"Wax palms two hundred feet tall over the world's most overqualified coffee farms.",["January","February","July"],"5-7 days","shoestring","Cocora at dawn before the cloud closes in, then a farm that roasts what it grows."),
  D("lofoten-norway","Lofoten","Norway","Arctic Norway",["arctic","dramatic","fishing","light","cold"],"Granite spikes straight out of the sea, above the Arctic Circle.",["February","June","July","September"],"6-8 days","splurge","A rorbu on stilts, a summit before breakfast, and light that refuses to end."),
  D("kerala-india","Kerala Backwaters and Fort Kochi","India","South India",["humid","layered","food","water","colonial"],"Canal country behind a port city that has been trading with everyone for two thousand years.",["November","December","January"],"8-12 days","shoestring","A houseboat at walking pace, then Kathakali at night in Kochi."),
  D("tasmania-australia","Tasmania","Australia","Southern Ocean",["wilderness","cold","food","end-of-the-world","hiking"],"An island of temperate rainforest with a strange, excellent art museum bolted on.",["November","December","March"],"10-14 days","moderate","Cradle Mountain in the morning, MONA in the afternoon, a distillery in between."),
  D("basque-country","San Sebastian and Gipuzkoa","Spain","Basque Country",["food","coast","green","dense","proud"],"The highest concentration of serious cooking anywhere, on a green Atlantic coast.",["May","June","September"],"5-7 days","splurge","Pintxos bar to pintxos bar in the Parte Vieja, one plate each, no sitting down."),
  D("kyrgyzstan","Kyrgyzstan","Kyrgyzstan","Central Asia",["nomadic","alpine","cheap","horses","empty"],"Ninety percent mountains, summer yurt camps, and almost no infrastructure between them.",["June","July","August"],"10-14 days","shoestring","Three days on a horse to Song Kol, sleeping in a yurt with the family who owns the herd."),
  D("azores-portugal","São Miguel and Flores","Portugal","Azores",["volcanic","green","hot-springs","remote","misty"],"Volcanic islands in the mid-Atlantic where everything is either steaming or overgrown.",["May","June","September"],"7-9 days","moderate","A crater lake in fog, an iron-red thermal pool, and a stew cooked in the ground."),
  D("morocco-atlas","The High Atlas and Marrakech","Morocco","North Africa",["heat","colour","mountains","markets","berber"],"A loud red city with a four-thousand-metre mountain range an hour behind it.",["March","April","October"],"8-10 days","shoestring","Out of the souks by noon, into a Berber village by dusk, silent by nine."),
  D("patagonia-chile","Aysén and Carretera Austral","Chile","Patagonia",["wild","road-trip","glaciers","weather","remote"],"A gravel road through a thousand kilometres of fjord, ice and almost nobody.",["December","January","February"],"12-16 days","moderate","Marble caves at dawn, then six hours of driving with no phone signal."),
  D("puglia-italy","Puglia","Italy","Southern Italy",["sun","stone","olive","slow","sea"],"Whitewashed heel of Italy - olive groves, limestone towns, no rush at all.",["May","June","September","October"],"7-10 days","moderate","A morning in a stone town, an afternoon doing nothing, orecchiette made by hand at eight."),
  D("taipei-taiwan","Taipei and the East Coast","Taiwan","East Asia",["humid","night-markets","mountains","hot-springs","kind"],"A subtropical city with mountains at the end of every metro line.",["March","April","October","November"],"8-12 days","moderate","Beef noodles at midnight, Taroko Gorge by train the next morning."),
  D("newfoundland-canada","Newfoundland","Canada","North Atlantic",["fog","cliffs","music","isolated","hospitable"],"North America's furthest-east edge, with its own accent, its own time zone and icebergs.",["June","July","August"],"9-12 days","moderate","Fogo Island cliffs in the morning, a kitchen party you were not invited to by night."),
  D("slovenia-julian-alps","The Julian Alps and Soča Valley","Slovenia","Central Europe",["alpine","turquoise","compact","green","calm"],"Limestone Alps, an unreasonably turquoise river, all within two hours of each other.",["May","June","September"],"5-8 days","moderate","A gorge walk along the Soča, then a mountain hut dinner above Bovec."),
  D("jordan","Wadi Rum and the King's Highway","Jordan","Middle East",["desert","stone","silence","stars","ancient"],"A red sandstone desert and a two-thousand-year-old road running the length of the country.",["March","April","October","November"],"7-9 days","moderate","Petra through the back door at dawn, then a night in Rum with no light for miles."),
  D("hanoi-north-vietnam","Hanoi and Ha Giang","Vietnam","Southeast Asia",["dense","street-food","motorbike","mountains","noise"],"An overwhelming old city, with the country's best mountain loop eight hours north.",["October","November","March","April"],"10-14 days","shoestring","Bun cha on a plastic stool at eleven, then a night bus toward the Chinese border."),
  D("iceland-westfjords","The Westfjords","Iceland","North Atlantic",["empty","fjords","hot-springs","wind","raw"],"The part of Iceland the ring-road traffic never reaches.",["June","July","August"],"7-9 days","splurge","A road that is mostly gravel, a hot pot with nobody in it, and a bird cliff at midnight."),
  D("sicily-italy","Eastern Sicily","Italy","Mediterranean",["volcano","baroque","layered","food","chaotic"],"Greek, Arab, Norman and Baroque stacked on each other under an active volcano.",["April","May","October"],"8-11 days","moderate","Etna's lava fields in the morning, a Baroque town for the evening passeggiata."),
  D("bhutan","Bhutan","Bhutan","Himalaya",["monastic","strict","high","forested","deliberate"],"A Himalayan kingdom that caps how many people can come and charges you to think about it.",["March","April","October","November"],"9-12 days","splurge","The climb to Tiger's Nest before the cloud, and a valley of black-necked cranes after."),
  D("albania-riviera","The Albanian Alps and Riviera","Albania","Balkans",["undiscovered","rough","cheap","mountains","sea"],"Europe's last cheap coastline, with a genuinely wild mountain range behind it.",["June","September"],"8-12 days","shoestring","The Valbona to Theth pass on foot, then a bus down to an empty Ionian beach."),
  D("new-orleans-usa","New Orleans","USA","Gulf South",["music","humid","decayed","food","nocturnal"],"An American city that runs on a different clock and a different set of rules.",["February","March","October"],"4-6 days","moderate","A brass band on Frenchmen at midnight, and a shotgun-house breakfast at noon."),
  D("bergen-fjords","Bergen and the Western Fjords","Norway","Scandinavia",["rain","fjords","wooden","quiet","dramatic"],"The rainiest city in Europe, at the mouth of the deepest fjords.",["May","June","September"],"6-8 days","splurge","The Bergen Railway to a fjord village, and a wooden wharf in permanent drizzle."),
  D("uzbekistan-silk-road","Samarkand, Bukhara and Khiva","Uzbekistan","Central Asia",["tiled","ancient","desert","trade","blue"],"Three Silk Road cities of blue tile, three hours apart by fast train.",["April","May","September","October"],"9-12 days","shoestring","The Registan empty at seven in the morning, before the tour buses."),
  D("dolomites-italy","The Dolomites","Italy","Alps",["vertical","alpine","huts","pink-rock","engineered"],"Pale limestone towers with a hut system that lets you walk for a week without a tent.",["June","July","September"],"6-9 days","moderate","A via ferrata in the morning, a rifugio dinner, and alpenglow turning the rock pink."),
];

// Rough centres for the offline dataset, so the map works without a key.
export const COORDS = {
  "faroe-islands": [62.05, -6.9],
  "porto-portugal": [41.141, -8.611],
  "hokkaido-japan": [43.2, 142.8],
  "oaxaca-mexico": [17.061, -96.725],
  "georgia-caucasus": [42.0, 45.6],
  "naoshima-japan": [34.46, 133.99],
  "scottish-highlands": [58.1, -5.1],
  "salento-colombia": [4.637, -75.57],
  "lofoten-norway": [68.2, 13.9],
  "kerala-india": [9.6, 76.35],
  "tasmania-australia": [-42.0, 146.6],
  "basque-country": [43.318, -1.981],
  "kyrgyzstan": [41.6, 74.8],
  "azores-portugal": [37.78, -25.5],
  "morocco-atlas": [31.35, -7.95],
  "patagonia-chile": [-46.0, -72.5],
  "puglia-italy": [40.8, 17.2],
  "taipei-taiwan": [25.03, 121.56],
  "newfoundland-canada": [48.9, -55.3],
  "slovenia-julian-alps": [46.3, 13.7],
  "jordan": [30.0, 35.45],
  "hanoi-north-vietnam": [21.03, 105.85],
  "iceland-westfjords": [65.8, -22.8],
  "sicily-italy": [37.4, 15.0],
  "bhutan": [27.5, 90.0],
  "albania-riviera": [41.2, 19.8],
  "new-orleans-usa": [29.951, -90.071],
  "bergen-fjords": [60.39, 5.32],
  "uzbekistan-silk-road": [39.77, 64.42],
  "dolomites-italy": [46.43, 11.85],
};

/** @type {[RegExp, string[]][]} */
const LEXICON = [
  [/ambient|slowcore|drone|brian eno|grouper|stars of the lid|sigur|hania|arvo|nils frahm/i, ["solitude","quiet","fog","empty","slow","stark"]],
  [/punk|hardcore|techno|rave|hip.?hop|rap|dance|disco/i, ["dense","noise","nocturnal","music","chaotic"]],
  [/jazz|blues|soul|funk|brass/i, ["music","nocturnal","food","layered"]],
  [/folk|bluegrass|americana|country|celtic/i, ["remote","hospitable","isolated","music"]],
  [/tarkovsky|bergman|haneke|antonioni|malick|kieslowski|wong kar/i, ["slow","stark","light","melancholy","minimal"]],
  [/anime|miyazaki|ghibli|kurosawa|ozu|koreeda/i, ["quiet","green","onsen","snow","art"]],
  [/anthony bourdain|chef|cook|food|kitchen|ratatouille|jiro/i, ["food","markets","street-food","dense"]],
  [/herzog|documentar|planet earth|attenborough|nat geo/i, ["wild","wilderness","remote","empty","raw"]],
  [/sci.?fi|dune|blade runner|tarkovsky|solaris|ballard/i, ["stark","desert","minimal","volcanic"]],
  [/mystery|noir|crime|le carr|chandler|detective/i, ["rain","decayed","nocturnal","fog"]],
  [/hemingway|kerouac|steinbeck|road|travel writ|chatwin|theroux/i, ["road-trip","remote","rough","wild"]],
  [/murakami|calvino|borges|sebald|woolf|proust/i, ["slow","layered","melancholy","quiet","ancient"]],
  [/history|rome|empire|archaeolog|ancient|medieval/i, ["ancient","stone","tiled","layered","baroque"]],
  [/hike|climb|mountain|alpin|trail|run|cycle|surf/i, ["hiking","alpine","mountains","vertical","wild"]],
  [/architect|design|brutal|bauhaus|minimal/i, ["concrete","minimal","art","engineered","stone"]],
];

function tasteTags(taste) {
  const blob = [taste.music, taste.film, taste.books, taste.places]
    .flat().filter(Boolean).join(" | ") + " " + (taste.notes || "");
  const tags = new Map();
  for (const [re, ts] of LEXICON) {
    if (re.test(blob)) for (const t of ts) tags.set(t, (tags.get(t) || 0) + 1);
  }
  return tags;
}

// Which answer set off which keyword rule, so the offline profile can show its
// working the way the real one does: "Grouper (music)" rather than an
// anonymous tag. One line per rule, from the first answer that matched it.
function tasteSources(taste) {
  const answers = [
    ...["music", "film", "books", "places"].flatMap((kind) => (taste[kind] || []).filter(Boolean).map((from) => ({ from, fromKind: kind }))),
    ...(taste.notes ? [{ from: taste.notes, fromKind: "notes" }] : []),
  ];
  const sources = [];
  for (const [re, tags] of LEXICON) {
    const hit = answers.find((a) => re.test(a.from));
    if (!hit) continue;
    // Free-text notes can run to a paragraph; quote just the words that matched.
    const from = hit.fromKind === "notes" ? hit.from.match(re)[0] : hit.from;
    // One answer that sets off two rules is one line, not two.
    const same = sources.find((x) => x.from === from && x.fromKind === hit.fromKind);
    if (same) same.tags = [...new Set([...same.tags, ...tags])];
    else sources.push({ from, fromKind: hit.fromKind, tags });
  }
  return sources;
}

export function offlineProfile(taste) {
  const tags = tasteTags(taste);
  const top = [...tags.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  const has = (t) => tags.has(t);
  const axis = (key, label, lowLabel, highLabel, score, read) => ({ key, label, lowLabel, highLabel, score, read });
  return {
    offline: true,
    travelerType: top.length ? `${top[0]}-leaning traveller` : "Unread traveller",
    // The header says the app is offline; the profile needn't say it again.
    summary: "Matched from keywords in what you listed.",
    axes: [
      axis("pace","Pace","Slow","Packed", has("slow") || has("quiet") ? 25 : 60, ""),
      axis("solitude","Solitude","Crowds fine","Needs empty", has("solitude") || has("empty") ? 80 : 45, ""),
      axis("physicality","Physicality","Sedentary","Strenuous", has("hiking") || has("alpine") ? 80 : 40, ""),
      axis("food","Food focus","Incidental","Central", has("food") ? 85 : 45, ""),
      axis("novelty","Novelty","Familiar","Unfamiliar", has("remote") || has("undiscovered") ? 75 : 50, ""),
    ],
    translations: tasteSources(taste).slice(0, 5).map(({ from, fromKind, tags: implied }) => ({
      from, fromKind,
      implication: `Matched as a keyword, so it leans you toward places tagged ${implied.map((t) => `"${t}"`).join(", ")}.`,
    })),
    signatureMoves: [],
    avoid: [],
    openQuestions: [],
  };
}

export function offlineFeed({ taste, exclude, count }) {
  const tags = tasteTags(taste);
  const scored = DESTINATIONS
    .filter((d) => !exclude.includes(d.slug))
    .map((d) => {
      const hits = d.vibeTags.filter((t) => tags.has(t));
      const score = hits.reduce((n, t) => n + tags.get(t), 0);
      return { d, score, hits };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);

  return {
    offline: true,
    cards: scored.map(({ d, hits }, i) => ({
      slug: d.slug, name: d.name, country: d.country, region: d.region,
      lat: COORDS[d.slug][0], lng: COORDS[d.slug][1],
      oneLiner: d.oneLiner,
      whyYou: hits.length
        ? `Matches what you like: ${hits.map((h) => `"${h}"`).join(", ")}.`
        : "A wildcard, to round out the batch.",
      tasteHooks: hits, vibeTags: d.vibeTags, bestMonths: d.bestMonths,
      idealLength: d.idealLength, budgetBand: d.budgetBand,
      // A card that matched nothing is a stretch, even when it heads the batch.
      pitchAngle: !hits.length ? "stretch" : i === 0 ? "core" : "sleeper",
      signatureDay: d.signatureDay,
    })),
  };
}

// Whether `text` names `name` as a whole word, ignoring a leading "The".
function names(text, name) {
  const escaped = name.replace(/^The /, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

// Coordinates for a place the offline dataset knows by name - "Porto in spring" -
// so logged trips land on the map without a key. A country alone doesn't count:
// "Japan" shouldn't put a pin in Hokkaido.
export function datasetCoordsForName(text) {
  const d = DESTINATIONS.find((x) => names(text, x.name));
  return d ? { lat: COORDS[d.slug][0], lng: COORDS[d.slug][1] } : null;
}

// Offline stand-in for "choose a destination from this description": a place,
// country or region the text names wins; otherwise the best tag match against
// the description and taste together.
export function offlineDestinationFor({ text, taste }) {
  const named = DESTINATIONS.find((d) => [d.name, d.country, d.region].some((n) => names(text, n)));
  if (named) {
    return {
      destination: named.name,
      how: `Offline mode matched ${named.name} to a place you named. Add an API key for a plan that reads your description.`,
    };
  }
  const merged = { ...taste, notes: `${taste?.notes || ""} ${text}` };
  const [top] = offlineFeed({ taste: merged, exclude: [], count: 1 }).cards;
  return {
    destination: top.name,
    how: `Offline mode chose ${top.name} by keyword matching, not by reading your description. Add an API key for a real choice.`,
  };
}

const OFFLINE_QUESTIONS = [
  { id: "why-now", prompt: "Why this trip, why now? What is going on in your life that this is the answer to?", why: "Sets the entire emotional shape of the plan.", kind: "open", choices: [], placeholder: "I have not had two consecutive unscheduled days in a year." },
  { id: "end-state", prompt: "On the last morning, what do you want to be true that isn't true today?", why: "Decides what the trip is optimising for.", kind: "open", choices: [], placeholder: "That I remember what I actually like doing." },
  { id: "ruin-it", prompt: "What would ruin this trip for you?", why: "The hard constraint everything else routes around.", kind: "open", choices: [], placeholder: "Queues, and being on someone else's schedule." },
  { id: "who", prompt: "Who is coming, and how much do you have to negotiate with them?", why: "Changes pace, lodging and how much slack the days need.", kind: "open", choices: [], placeholder: "Just me." },
  { id: "length", prompt: "How many days can you actually take, door to door?", why: "Determines how many bases the trip can have.", kind: "open", choices: [], placeholder: "About nine." },
  { id: "budget", prompt: "What is the honest budget, excluding flights?", why: "Sets lodging tier and how much is booked ahead.", kind: "choice", choices: ["Shoestring", "Moderate", "Comfortable", "No real ceiling"], placeholder: "" },
];

export function offlineInterview({ round }) {
  if (round >= 3) return { offline: true, ready: true, readSoFar: "", questions: [] };
  const slice = OFFLINE_QUESTIONS.slice((round - 1) * 3, round * 3);
  return {
    offline: true,
    ready: slice.length === 0,
    readSoFar: round > 1 ? "Offline mode cannot read your answers back - it is asking a fixed set." : "",
    questions: slice,
  };
}

export function offlineItinerary({ destination, qa, assumptions = [] }) {
  const d = DESTINATIONS.find((x) => x.name === destination) || /** @type {Partial<typeof DESTINATIONS[number]>} */ ({});
  const days = Number((d.idealLength || "5-7 days").match(/\d+/)?.[0] || 5);
  const answers = qa.map((x) => x.answer).filter(Boolean);
  const stub = (title, detail) => ({ title, detail, why: "Offline scaffold - no reasoning behind this placement." });
  return {
    offline: true,
    title: `${destination}: an outline`,
    destination,
    headline: "A simple outline to fill in.",
    premise: answers.length
      ? `You said: ${answers.join(" / ").replace(/[.!?\s]+$/, "")}. `
      : "No interview answers recorded.",
    tripLength: days,
    season: (d.bestMonths || ["any"]).join(", "),
    assumptions,
    basecamps: [{
      name: destination, nights: days, whyHere: "Single base assumed offline.", lodgingStyle: `${d.budgetBand || "moderate"} tier`,
      ...(COORDS[d.slug] ? { lat: COORDS[d.slug][0], lng: COORDS[d.slug][1] } : {}),
    }],
    days: Array.from({ length: days }, (_, i) => ({
      day: i + 1,
      theme: i === 0 ? "Arrive and orient" : i === days - 1 ? "Last look" : "Open day",
      morning: stub("Open", d.signatureDay || "Unstructured."),
      afternoon: stub("Open", "Unstructured."),
      evening: stub("Open", "Unstructured."),
      meal: stub("Local", "Eat where the place is known for eating."),
      backup: "Rest, and do nothing. Covers weather or fatigue.",
      budgetNote: "Not estimated offline.",
    })),
    bookNow: [],
    budget: { band: d.budgetBand || "moderate", perDay: "not estimated", total: "not estimated", breakdown: [] },
    packing: ["Not generated offline."],
    pacingNote: "No pacing decisions were made offline.",
    oneStretch: "",
    tasteCallbacks: [],
    learnings: [],
    constraints: { budget: "", pace: "", tripLength: "", dietary: "", mobility: "", travelStyle: "" },
  };
}

// Offline suggestions for a line too vague to place. The dataset is thirty
// destinations, so this scores them on the words they share with what was
// written and is honest that it is picking from a short list rather than
// knowing anywhere.
export function offlineSuggestions({ text, exclude = [] }) {
  const words = String(text || "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 3 && !["trip", "tour", "want", "visit", "going", "somewhere", "place", "with"].includes(w));
  if (!words.length) return [];

  const taken = new Set(exclude.map((n) => String(n).toLowerCase()));
  const scored = DESTINATIONS.filter((d) => !taken.has(d.name.toLowerCase()))
    .map((d) => {
      const hay = [d.name, d.country, d.region, d.oneLiner, ...(d.vibeTags || [])].join(" ").toLowerCase();
      const hits = words.filter((w) => hay.includes(w));
      return { d, score: hits.length, hits };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return scored
    .map(({ d, hits }) => {
      const at = COORDS[d.slug]; // [lat, lng]
      if (!Array.isArray(at)) return null;
      const [lat, lng] = at;
      return {
        name: d.name,
        country: d.country,
        lat,
        lng,
        why: `Matched offline on ${hits.join(", ")}. ${d.oneLiner}`,
      };
    })
    .filter(Boolean);
}
