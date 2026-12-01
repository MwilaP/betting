import { dateOffset, fetchUpstreamGames } from "./upstream.js";

const SUPPORTED = ["1X2", "Double Chance", "Over/Under", "BTTS"];
export const PREDICTION_TYPES = ["all", ...SUPPORTED];
const OU_LINES = ["1.5", "2.5", "3.5"];
const MIN_LEG_ODDS = 1.05;

export const NO_GAMES_MESSAGE =
  "No games according to your criteria were found. Please change criteria and try again!";

function optionList(m, type = "all") {
  const mk = m.markets || {};
  const out = [];
  const add = (market, pick, o) => {
    if (!o || !(o.odd >= MIN_LEG_ODDS)) return;
    if (type !== "all" && type !== market) return;
    out.push({
      market,
      pick,
      odds: o.odd,
      confidence: Math.max(1, Math.min(99, Number(o.prob) || 1)),
    });
  };
  add("1X2", "1 (Home)", mk.x2?.home);
  add("1X2", "X (Draw)", mk.x2?.draw);
  add("1X2", "2 (Away)", mk.x2?.away);
  add("Double Chance", "1X", mk.dc?.h1x);
  add("Double Chance", "12", mk.dc?.h12);
  add("Double Chance", "X2", mk.dc?.hx2);
  for (const line of OU_LINES) {
    add("Over/Under", `Over ${line}`, mk.ou?.[line]?.over);
    add("Over/Under", `Under ${line}`, mk.ou?.[line]?.under);
  }
  add("BTTS", "BTTS Yes", mk.btts?.yes);
  add("BTTS", "BTTS No", mk.btts?.no);
  return out;
}

// The APK's "All" prediction type uses each match's own AI base prediction.
function baseCandidate(m) {
  if (!SUPPORTED.includes(m.aiMarket) || !(m.aiOdds >= MIN_LEG_ODDS)) return null;
  let pick = m.aiPick;
  if (m.aiMarket === "Over/Under") pick = String(pick).replace(/ Goals$/, "");
  else if (m.aiMarket === "1X2") pick = pick.startsWith("1 ") ? "1 (Home)" : pick.startsWith("X ") ? "X (Draw)" : "2 (Away)";
  else if (m.aiMarket === "Double Chance") pick = String(pick).split(" ")[0];
  return { market: m.aiMarket, pick, odds: m.aiOdds, confidence: m.confidence };
}

function bestByProbability(list) {
  return [...list].sort((a, b) => b.confidence - a.confidence || b.odds - a.odds)[0] || null;
}

function weightedSample(items, n) {
  const pool = items.slice();
  const picked = [];
  while (picked.length < n && pool.length > 0) {
    const weights = pool.map((it) => Math.pow(it.weight, 2));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      r -= weights[idx];
      if (r <= 0) break;
    }
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

function searchCombos(entries, n, minTotal, maxTotal, tries) {
  let best = null;
  for (let t = 0; t < tries; t++) {
    const sample = weightedSample(entries, n);
    if (sample.length < n) return null;
    const chosen = sample.map((e) => {
      if (e.cands.length === 1) return { m: e.m, c: e.cands[0] };
      const w = e.cands.map((c) => c.confidence);
      const total = w.reduce((a, b) => a + b, 0);
      let r = Math.random() * total;
      let i = 0;
      for (; i < e.cands.length - 1; i++) {
        r -= w[i];
        if (r <= 0) break;
      }
      return { m: e.m, c: e.cands[i] };
    });
    const total = chosen.reduce((acc, x) => acc * x.c.odds, 1);
    if (total < minTotal || total > maxTotal) continue;
    const score = chosen.reduce((acc, x) => acc + x.c.confidence, 0) / n;
    if (!best || score > best.score) best = { chosen, score, total };
  }
  return best;
}

export async function generateTicket(params = {}) {
  const type = PREDICTION_TYPES.includes(params.predictionType) ? params.predictionType : "all";
  const n = Math.max(1, Math.min(10, Math.round(Number(params.numberOfGames) || 3)));
  const minTotal = Math.max(1, Number(params.minOdds) || 1);
  const maxTotal = Math.min(100000, Number(params.maxOdds) || 100000);
  const leagues = Array.isArray(params.leagues) ? params.leagues.map(String) : [];
  const dates = (Array.isArray(params.dates) && params.dates.length ? params.dates : [dateOffset(0)])
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)))
    .slice(0, 4);

  if (minTotal > maxTotal) {
    const err = new Error("Minimum total odds cannot be higher than the maximum.");
    err.status = 400;
    throw err;
  }

  const days = await Promise.all(dates.map((d) => fetchUpstreamGames(d)));
  let pool = days.flat().filter((m) => m.state === "upcoming");
  if (leagues.length) pool = pool.filter((m) => leagues.includes(m.leagueId));

  const strict = [];
  const wide = [];
  for (const m of pool) {
    const all = optionList(m, type);
    if (all.length === 0) continue;
    const primary = type === "all" ? baseCandidate(m) || bestByProbability(all) : bestByProbability(all);
    if (!primary) continue;
    strict.push({ m, cands: [primary], weight: primary.confidence });
    wide.push({ m, cands: all, weight: Math.max(...all.map((c) => c.confidence)) });
  }

  let best = strict.length >= n ? searchCombos(strict, n, minTotal, maxTotal, 1200) : null;
  if (!best && wide.length >= n) best = searchCombos(wide, n, minTotal, maxTotal, 2500);

  if (!best) {
    const err = new Error(NO_GAMES_MESSAGE);
    err.status = 400;
    throw err;
  }

  const legs = best.chosen
    .map(({ m, c }) => ({
      matchId: m.id,
      leagueId: m.leagueId,
      leagueName: m.leagueName,
      countryName: m.countryName,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      homeBadge: m.teamHomeBadge,
      awayBadge: m.teamAwayBadge,
      matchDate: m.matchDate,
      kickoffTime: m.kickoffTime,
      market: c.market,
      pick: c.pick,
      odds: c.odds,
      confidence: c.confidence,
      outcome: "pending",
    }))
    .sort((a, b) => `${a.matchDate} ${a.kickoffTime}`.localeCompare(`${b.matchDate} ${b.kickoffTime}`));

  const totalOdds = Number(legs.reduce((acc, l) => acc * l.odds, 1).toFixed(2));
  const winProbability = Math.max(1, Math.min(99, Math.round(legs.reduce((acc, l) => acc * (l.confidence / 100), 1) * 100)));
  return { legs, totalOdds, winProbability };
}
