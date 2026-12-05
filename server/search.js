// Searching inside the plans.
//
// The page's search reads what it already holds, and the trip list it holds
// is a summary: a plan's headline and season, none of its days. So the words
// actually written in eleven plans - the places, the blocks, the bases, what
// to book - could not be found. This reads the plans where they are.

const SLOTS = [["morning", "morning"], ["afternoon", "afternoon"], ["evening", "evening"], ["meal", "food"]];

/** The plan's text, piece by piece, with where each piece is - and their own words on it. */
function pieces(it, trip = {}) {
  const out = [];
  const add = (where, text) => { if (text && typeof text === "string") out.push({ where, text }); };
  // Their notes and the answers to what they asked: written by them or for
  // them, and as likely to be what they are looking for as the plan itself.
  add("Your note", trip.myNotes?.plan);
  for (const [day, v] of Object.entries(trip.myNotes?.days || {})) add(`Day ${day}, your note`, typeof v === "string" ? v : v?.text);
  for (const q of trip.asked || []) {
    add("You asked", q.question);
    for (const f of q.answer || []) add("You asked", f.claim);
  }
  add("The plan", it.premise);
  add("The plan", it.headline);
  add("The brief", it.brief?.mustGetRight);
  for (const t of it.brief?.tensions || []) add("The brief", t);
  for (const a of it.assumptions || []) add("Decided for you", a);
  for (const b of it.basecamps || []) { add("Where you sleep", b.name); add("Where you sleep", b.whyHere); add("Where you sleep", b.lodgingStyle); }
  for (const d of it.days || []) {
    add(`Day ${d.day}`, d.theme);
    for (const [slot, label] of SLOTS) {
      add(`Day ${d.day}, ${label}`, d[slot]?.title);
      add(`Day ${d.day}, ${label}`, d[slot]?.detail);
    }
    add(`Day ${d.day}, if it falls apart`, d.backup);
  }
  for (const b of it.bookNow || []) { add("Book ahead", b.item); add("Book ahead", b.note); }
  for (const p of it.packing || []) add("Packing", p);
  for (const l of it.budget?.breakdown || []) add("Money", l);
  return out;
}

/** A few words either side of the match, so the line says why it matched. */
function snippet(text, at, len, room = 48) {
  const clean = text.replace(/\s+/g, " ");
  const from = Math.max(0, at - room);
  const to = Math.min(clean.length, at + len + room);
  return `${from > 0 ? "…" : ""}${clean.slice(from, to).trim()}${to < clean.length ? "…" : ""}`;
}

/**
 * Where `term` is written in the plans: one line per place it turns up, at
 * most `perTrip` from any one plan so one long plan doesn't fill the list.
 */
export function searchPlans(trips, term, { limit = 30, perTrip = 6 } = {}) {
  const q = String(term || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (q.length < 2) return [];
  const out = [];
  for (const t of trips || []) {
    if (!t.itinerary) continue;
    let here = 0;
    const said = new Set(); // one line per place in the plan: a block's title and detail are one block
    for (const { where, text } of pieces(t.itinerary, t)) {
      const flat = text.replace(/\s+/g, " ");
      const at = flat.toLowerCase().indexOf(q);
      if (at < 0 || said.has(where)) continue;
      said.add(where);
      out.push({ tripId: t.id, archived: Boolean(t.archivedAt), where, snippet: snippet(flat, at, q.length) });
      if (++here >= perTrip || out.length >= limit) break;
    }
    if (out.length >= limit) break;
  }
  return out;
}
