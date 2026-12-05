// The travel résumé's numbers, counted from the record rather than written by a
// model. Claude gets these as facts and writes the prose around them.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const COMPANY = { solo: "alone", partner: "with a partner", friends: "with friends", family: "with family", work: "for work" };

const tally = (values) => {
  const counts = new Map();
  for (const value of values.filter(Boolean)) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
};

export function resumeStats(state) {
  const taken = state.pastTrips || [];
  const dated = taken.filter((t) => t.when);
  const rated = taken.filter((t) => Number.isInteger(t.rating));
  const withDays = taken.filter((t) => Number.isInteger(t.days));

  const years = dated.map((t) => t.when.slice(0, 4)).sort();
  const longest = withDays.slice().sort((a, b) => b.days - a.days)[0];

  return {
    trips: taken.length,
    places: new Set(taken.map((t) => t.destination.trim().toLowerCase())).size,
    days: withDays.reduce((sum, t) => sum + t.days, 0),
    years: years.length ? { from: years[0], to: years[years.length - 1] } : null,
    averageRating: rated.length ? Math.round((rated.reduce((sum, t) => sum + t.rating, 0) / rated.length) * 10) / 10 : null,
    longest: longest ? { destination: longest.destination, days: longest.days } : null,
    months: tally(dated.map((t) => MONTHS[Number(t.when.slice(5, 7)) - 1])).slice(0, 3).map(([month, count]) => ({ month, count })),
    company: tally(taken.map((t) => COMPANY[t.with])).map(([who, count]) => ({ with: who, count })),
    topRated: rated.slice().sort((a, b) => b.rating - a.rating).slice(0, 3).map((t) => ({ destination: t.destination, rating: t.rating, when: t.when })),
    wouldReturn: taken.filter((t) => t.wouldReturn === "yes").length,
    planned: (state.trips || []).filter((t) => t.itinerary).length,
  };
}

// Without a key there is no prose, only the arithmetic - and it says so.
export function offlineResume(stats) {
  const biggest = stats.company[0];
  const month = stats.months[0];
  return {
    offline: true,
    headline: stats.trips ? `${stats.places} place${stats.places === 1 ? "" : "s"}, ${stats.days} days away` : "Nothing logged yet",
    summary: "Counted from your trip log.",
    strengths: [
      biggest && { title: "How you travel", evidence: `Most often ${biggest.with}, on ${biggest.count} of ${stats.trips} logged trips.` },
      month && { title: "When you go", evidence: `${month.month} more than any other month.` },
      stats.longest && { title: "Longest run", evidence: `${stats.longest.destination}, ${stats.longest.days} days.` },
    ].filter(Boolean),
    patterns: stats.averageRating
      ? [{ pattern: `You rate your trips ${stats.averageRating}/5 on average.`, evidence: `${stats.wouldReturn} of ${stats.trips} are places you'd go back to.` }]
      : [],
    signatureTrip: stats.topRated[0]
      ? { destination: stats.topRated[0].destination, why: `Your highest rating so far: ${stats.topRated[0].rating}/5.` }
      : { destination: "", why: "" },
    growthEdges: [],
    nextMoves: [],
    stats,
  };
}
