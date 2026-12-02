import { dateOffset, fetchUpstreamGames } from "./upstream.js";
import { runStatScreener } from "./betBuilder.js";
import { generateLiveSignals } from "./strategyEngine.js";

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

function searchCombos(entries, n, minTotal, maxTotal, tries, maxOnePerLeague = false) {
  let best = null;
  for (let t = 0; t < tries; t++) {
    const sample = weightedSample(entries, n);
    if (sample.length < n) return null;
    if (maxOnePerLeague) {
      const seenLeagues = new Set(sample.map((s) => String(s.m.leagueId || s.m.leagueName || s.m.id)));
      if (seenLeagues.size < sample.length) continue;
    }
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

function finalizeLegs(legs) {
  const sorted = [...legs].sort((a, b) => `${a.matchDate} ${a.kickoffTime}`.localeCompare(`${b.matchDate} ${b.kickoffTime}`));
  const totalOdds = Number(sorted.reduce((acc, l) => acc * Number(l.odds || 1), 1).toFixed(2));
  const winProbability = Math.max(1, Math.min(99, Math.round(sorted.reduce((acc, l) => acc * ((Number(l.confidence) || 60) / 100), 1) * 100)));
  return { legs: sorted, totalOdds, winProbability };
}

export async function generateTicket(params = {}) {
  const sourceMode = ["strategies", "screener", "ai"].includes(params.sourceMode) ? params.sourceMode : "ai";
  const maxOnePerLeague = Boolean(params.maxOnePerLeague);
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

  // Mode 1: Approved Strategies Auto-Ticket
  if (sourceMode === "strategies") {
    const allSignals = (
      await Promise.all(dates.map((d) => generateLiveSignals({ userId: params.userId, day: d }).catch(() => ({ signals: [] }))))
    ).flatMap((r) => r.signals || []);

    const byMatch = new Map();
    for (const s of allSignals) {
      if (!s.marketContext?.odd || s.marketContext.odd < MIN_LEG_ODDS) continue;
      if (leagues.length && !leagues.includes(String(s.leagueId))) continue;
      if (type !== "all" && s.marketContext.market !== type) continue;
      const edge = (s.validation?.historicalHitRate || 50) - (s.marketContext.impliedProb || 50);
      const score = (s.confidenceScore || 50) + edge * 0.5;
      const prev = byMatch.get(String(s.matchId));
      if (!prev || score > prev.score) {
        byMatch.set(String(s.matchId), { sig: s, score });
      }
    }

    const entries = [...byMatch.values()].map(({ sig, score }) => ({
      m: {
        id: sig.matchId,
        leagueId: sig.leagueId || sig.leagueName,
        leagueName: sig.leagueName,
        countryName: sig.countryName || "",
        homeTeam: sig.homeTeam,
        awayTeam: sig.awayTeam,
        teamHomeBadge: sig.homeBadge,
        teamAwayBadge: sig.awayBadge,
        matchDate: sig.matchDate,
        kickoffTime: sig.kickoffTime,
      },
      cands: [
        {
          market: sig.marketContext.market,
          pick: sig.marketContext.pick,
          odds: sig.marketContext.odd,
          confidence: sig.confidenceScore,
          hitRate: sig.validation?.historicalHitRate,
          sampleSize: sig.validation?.historicalSample,
          robustnessStatus: sig.validation?.robustnessStatus,
          sourceType: "strategy",
          strategyId: sig.strategyId,
          strategyName: sig.strategyName,
        },
      ],
      weight: Math.max(10, score),
    }));

    const best = entries.length >= n ? searchCombos(entries, n, minTotal, maxTotal, 1800, maxOnePerLeague) : null;
    if (!best) {
      const err = new Error(
        entries.length === 0
          ? "No approved Strategy Signals with live odds matched your filters. Approve a strategy first or switch source mode."
          : `Only ${entries.length} qualifying Strategy Signal(s) fit your filters — reduce game count or widen odds range.`
      );
      err.status = 400;
      throw err;
    }

    return finalizeLegs(
      best.chosen.map(({ m, c }) => ({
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
        hitRate: c.hitRate,
        sampleSize: c.sampleSize,
        robustnessStatus: c.robustnessStatus,
        sourceType: "strategy",
        strategyId: c.strategyId,
        strategyName: c.strategyName,
        outcome: "pending",
      }))
    );
  }

  // Mode 2: High-Hit Stat Screener Auto-Ticket
  if (sourceMode === "screener") {
    const category = type === "BTTS" ? "btts_yes" : type === "1X2" ? "win" : "match_goals_over";
    const grain = type === "1X2" ? "team" : "fixture";
    const screenerRes = await Promise.all(
      dates.map((d) =>
        runStatScreener({
          day: d,
          grain,
          category,
          threshold: category === "match_goals_over" ? "2.5" : "1",
          window: 5,
          minHitRate: 60,
          onlyWithOdds: "1",
          sortBy: "hitRate",
          leagues: leagues.join(","),
        }).catch(() => ({ rows: [] }))
      )
    );
    const byMatch = new Map();
    for (const r of screenerRes.flatMap((x) => x.rows || [])) {
      if (!r.odd || r.odd < MIN_LEG_ODDS || r.sampleSize < 4) continue;
      const sc = r.hitRate + (r.valueEdge || 0) * 0.4;
      const prev = byMatch.get(String(r.matchId));
      if (!prev || sc > prev.score) byMatch.set(String(r.matchId), { row: r, score: sc });
    }
    const entries = [...byMatch.values()].map(({ row, score }) => ({
      m: {
        id: row.matchId,
        leagueId: row.leagueId,
        leagueName: row.leagueName,
        countryName: row.countryName,
        homeTeam: row.homeTeam,
        awayTeam: row.awayTeam,
        teamHomeBadge: row.homeBadge,
        teamAwayBadge: row.awayBadge,
        matchDate: row.matchDate,
        kickoffTime: row.kickoffTime,
      },
      cands: [
        {
          market: row.market,
          pick: row.pick,
          odds: row.odd,
          confidence: row.aiConfidence || row.hitRate,
          hitRate: row.hitRate,
          sampleSize: row.sampleSize,
        },
      ],
      weight: Math.max(10, score),
    }));

    const best = entries.length >= n ? searchCombos(entries, n, minTotal, maxTotal, 1800, maxOnePerLeague) : null;
    if (!best) {
      const err = new Error(NO_GAMES_MESSAGE);
      err.status = 400;
      throw err;
    }

    return finalizeLegs(
      best.chosen.map(({ m, c }) => ({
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
        hitRate: c.hitRate,
        sampleSize: c.sampleSize,
        sourceType: "screener",
        outcome: "pending",
      }))
    );
  }

  // Mode 3: AI Classic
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

  let best = strict.length >= n ? searchCombos(strict, n, minTotal, maxTotal, 1200, maxOnePerLeague) : null;
  if (!best && wide.length >= n) best = searchCombos(wide, n, minTotal, maxTotal, 2500, maxOnePerLeague);

  if (!best) {
    const err = new Error(NO_GAMES_MESSAGE);
    err.status = 400;
    throw err;
  }

  return finalizeLegs(
    best.chosen.map(({ m, c }) => ({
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
      sourceType: "ai",
      outcome: "pending",
    }))
  );
}
