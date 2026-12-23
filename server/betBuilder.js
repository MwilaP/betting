import { dateOffset, fetchUpstreamGames, fetchUpstreamRawGameDetail } from "./upstream.js";
import { isApiFootballLiveEnabled } from "./dataLayer/apiFootballProvider.js";
import { getLatestTeamHistoriesSnapshot } from "./dataLayer/featureStore.js";
import { normalizeName } from "./dataLayer/entityMapper.js";

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

/**
 * Parse a team's historical matches (up to 10 real games from azazasport.eu h2h.*_lastResults)
 * into clean per-match goal, half-time, BTTS, clean sheet, and result records.
 */
function parseTeamHistory(rawList, teamId, teamName) {
  const list = Array.isArray(rawList) ? rawList : [];
  const out = [];
  const cleanName = String(teamName || "").trim().toLowerCase();

  for (const m of list) {
    const hs = num(m.match_hometeam_score);
    const as = num(m.match_awayteam_score);
    if (hs === null || as === null) continue;

    const isHome =
      (teamId && String(m.match_hometeam_id) === String(teamId)) ||
      String(m.match_hometeam_name || "").trim().toLowerCase() === cleanName;

    const htH = num(m.match_hometeam_halftime_score);
    const htA = num(m.match_awayteam_halftime_score);
    const scored = isHome ? hs : as;
    const conceded = isHome ? as : hs;
    const htScored = htH !== null && htA !== null ? (isHome ? htH : htA) : null;
    const htTotal = htH !== null && htA !== null ? htH + htA : null;

    out.push({
      date: m.match_date || "",
      league: m.league_name || "",
      venue: isHome ? "H" : "A",
      opponent: isHome ? m.match_awayteam_name || "Opponent" : m.match_hometeam_name || "Opponent",
      score: `${hs}-${as}`,
      htScore: htH !== null && htA !== null ? `${htH}-${htA}` : null,
      scored,
      conceded,
      totalGoals: hs + as,
      htScored,
      htTotal,
      btts: hs > 0 && as > 0,
      cleanSheet: conceded === 0,
      won: scored > conceded,
      drawn: scored === conceded,
      unbeaten: scored >= conceded,
    });
  }

  return out;
}

function sliceHistory(history, windowSize, venueFilter) {
  let pool = history;
  if (venueFilter === "H" || venueFilter === "A") {
    const venueOnly = history.filter((m) => m.venue === venueFilter);
    if (venueOnly.length > 0) pool = venueOnly;
  }
  return pool.slice(0, windowSize);
}

function evaluateSeries(records, valueFn, hitFn) {
  const valid = records.filter((r) => valueFn(r) !== null && valueFn(r) !== undefined);
  const sampleSize = valid.length;
  if (sampleSize === 0) {
    return {
      sampleSize: 0,
      hits: 0,
      hitRate: 0,
      total: 0,
      avg: 0,
      min: 0,
      max: 0,
      formChips: [],
    };
  }

  let hits = 0;
  let total = 0;
  let min = Infinity;
  let max = -Infinity;

  const formChips = valid.map((r) => {
    const val = Number(valueFn(r));
    const hit = Boolean(hitFn(r, val));
    if (hit) hits++;
    total += val;
    if (val < min) min = val;
    if (val > max) max = val;
    return {
      value: val,
      hit,
      opponent: r.opponent,
      score: r.score,
      venue: r.venue,
      date: r.date,
    };
  });

  return {
    sampleSize,
    hits,
    hitRate: Math.round((hits / sampleSize) * 100),
    total,
    avg: round2(total / sampleSize),
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : 0,
    formChips,
  };
}

function deriveTrend(l3, l5, l10) {
  if (l3.sampleSize >= 3 && l10.sampleSize >= 5 && l3.hitRate >= l10.hitRate + 15) return "hot";
  if (l3.sampleSize >= 3 && l10.sampleSize >= 5 && l3.hitRate <= l10.hitRate - 15) return "cooling";
  if (l5.sampleSize >= 4 && l5.hitRate >= 75 && (l10.sampleSize < 6 || l10.hitRate >= 70)) return "consistent";
  return "steady";
}

function getOddFromCmp(oddsCmp, ...keys) {
  if (!oddsCmp || typeof oddsCmp !== "object") return null;
  for (const k of keys) {
    const o = oddsCmp[k];
    const v = Number(o?.odd);
    if (o && v > 1.01) {
      return { odd: round2(v), prob: pct(o.prob) };
    }
  }
  return null;
}

function buildEdge(aiProb, odd) {
  if (!odd || !(odd > 1.01)) return { impliedProb: null, valueEdge: null };
  const impliedProb = Math.round(100 / odd);
  return {
    impliedProb,
    valueEdge: aiProb > 0 ? aiProb - impliedProb : null,
  };
}

function resolveTeamMetricConfig(category, threshold, side, raw, match) {
  const oddsCmp = raw.odds_cmp || {};
  const probs = raw.prob || raw.probabilities || {};
  const isHome = side === "home";
  const thr = Math.max(1, Math.min(5, Number(threshold) || 1));

  switch (category) {
    case "goals_scored": {
      const o =
        thr === 1
          ? getOddFromCmp(oddsCmp, "o/u_over_+1.5", "o/u_over_1.5")
          : thr === 2
            ? getOddFromCmp(oddsCmp, "o/u_over_+2.5", "o/u_over_2.5")
            : getOddFromCmp(oddsCmp, "o/u_over_+3.5", "o/u_over_3.5");
      const aiProb =
        thr === 1
          ? pct(probs.prob_O_1) || match.confidence
          : thr === 2
            ? pct(probs.prob_O || probs.prob_O_2)
            : pct(probs.prob_O_3);
      return {
        label: `Team ${thr}+ Goals`,
        market: "Over/Under",
        pick: thr === 1 ? "Over 1.5" : thr === 2 ? "Over 2.5" : "Over 3.5",
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => r.scored,
        hitFn: (_r, v) => v >= thr,
      };
    }
    case "win": {
      const o = isHome ? getOddFromCmp(oddsCmp, "odd_1") : getOddFromCmp(oddsCmp, "odd_2");
      const aiProb = isHome ? pct(probs.prob_HW) || match.probHome : pct(probs.prob_AW) || match.probAway;
      return {
        label: isHome ? "Home Win (1)" : "Away Win (2)",
        market: "1X2",
        pick: isHome ? "1 (Home)" : "2 (Away)",
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => (r.won ? 1 : 0),
        hitFn: (r) => r.won,
      };
    }
    case "unbeaten": {
      const o = isHome ? getOddFromCmp(oddsCmp, "odd_1x") : getOddFromCmp(oddsCmp, "odd_x2");
      const aiProb = isHome
        ? pct(probs.prob_HW_D) || Math.min(99, match.probHome + match.probDraw)
        : pct(probs.prob_AW_D) || Math.min(99, match.probAway + match.probDraw);
      return {
        label: isHome ? "Win or Draw (1X)" : "Draw or Win (X2)",
        market: "Double Chance",
        pick: isHome ? "1X" : "X2",
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => (r.unbeaten ? 1 : 0),
        hitFn: (r) => r.unbeaten,
      };
    }
    case "ht_goals": {
      const o = getOddFromCmp(oddsCmp, "o/u_over_+1.5", "o/u_over_1.5");
      const aiProb = pct(probs.prob_O_1);
      return {
        label: `1st-Half ${thr}+ Goal${thr > 1 ? "s" : ""}`,
        market: "Over/Under",
        pick: "Over 1.5",
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => r.htScored,
        hitFn: (_r, v) => v >= thr,
      };
    }
    case "clean_sheet": {
      const o = getOddFromCmp(oddsCmp, "bts_no");
      const aiProb = pct(probs.prob_ots) || (probs.prob_bts ? Math.max(0, 100 - pct(probs.prob_bts)) : 0);
      return {
        label: "Clean Sheet (BTTS No)",
        market: "BTTS",
        pick: "BTTS No",
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => r.conceded,
        hitFn: (r) => r.cleanSheet,
      };
    }
    case "btts": {
      const o = getOddFromCmp(oddsCmp, "bts_yes");
      const aiProb = pct(probs.prob_bts);
      return {
        label: "BTTS Yes",
        market: "BTTS",
        pick: "BTTS Yes",
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => (r.btts ? 1 : 0),
        hitFn: (r) => r.btts,
      };
    }
    default:
      return resolveTeamMetricConfig("goals_scored", 1, side, raw, match);
  }
}

function resolveFixtureMetricConfig(category, threshold, raw) {
  const oddsCmp = raw.odds_cmp || {};
  const probs = raw.prob || raw.probabilities || {};

  switch (category) {
    case "match_goals_over": {
      const line = ["1.5", "2.5", "3.5"].includes(String(threshold)) ? String(threshold) : "2.5";
      const minGoals = Math.ceil(Number(line));
      const keyNum = line === "1.5" ? "1" : line === "2.5" ? "2" : "3";
      const o = getOddFromCmp(oddsCmp, `o/u_over_+${line}`, `o/u_over_${line}`);
      const aiProb =
        line === "2.5"
          ? pct(probs.prob_O || probs.prob_O_2)
          : pct(probs[`prob_O_${keyNum}`]);
      return {
        label: `Over ${line} Goals`,
        market: "Over/Under",
        pick: `Over ${line}`,
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => r.totalGoals,
        hitFn: (_r, v) => v >= minGoals,
      };
    }
    case "match_goals_under": {
      const line = ["2.5", "3.5", "4.5"].includes(String(threshold)) ? String(threshold) : "2.5";
      const maxGoals = Math.floor(Number(line));
      const keyNum = line === "2.5" ? "2" : line === "3.5" ? "3" : "4";
      const o = getOddFromCmp(oddsCmp, `o/u_under_+${line}`, `o/u_under_${line}`);
      const aiProb =
        line === "2.5"
          ? pct(probs.prob_U || probs.prob_U_2)
          : pct(probs[`prob_U_${keyNum}`]);
      return {
        label: `Under ${line} Goals`,
        market: "Over/Under",
        pick: `Under ${line}`,
        odd: o?.odd || null,
        aiProb: o?.prob || aiProb,
        valueFn: (r) => r.totalGoals,
        hitFn: (_r, v) => v <= maxGoals,
      };
    }
    case "btts_yes": {
      const o = getOddFromCmp(oddsCmp, "bts_yes");
      return {
        label: "BTTS Yes",
        market: "BTTS",
        pick: "BTTS Yes",
        odd: o?.odd || null,
        aiProb: o?.prob || pct(probs.prob_bts),
        valueFn: (r) => (r.btts ? 1 : 0),
        hitFn: (r) => r.btts,
      };
    }
    case "btts_no": {
      const o = getOddFromCmp(oddsCmp, "bts_no");
      return {
        label: "BTTS No",
        market: "BTTS",
        pick: "BTTS No",
        odd: o?.odd || null,
        aiProb: o?.prob || pct(probs.prob_ots) || (probs.prob_bts ? Math.max(0, 100 - pct(probs.prob_bts)) : 0),
        valueFn: (r) => (r.btts ? 0 : 1),
        hitFn: (r) => !r.btts,
      };
    }
    case "ht_goals_over": {
      const line = String(threshold) === "1.5" ? "1.5" : "0.5";
      const minHt = Math.ceil(Number(line));
      const o = getOddFromCmp(oddsCmp, "o/u_over_+1.5", "o/u_over_1.5");
      return {
        label: `1st-Half Over ${line}`,
        market: "Over/Under",
        pick: "Over 1.5",
        odd: o?.odd || null,
        aiProb: o?.prob || pct(probs.prob_O_1),
        valueFn: (r) => r.htTotal,
        hitFn: (_r, v) => v >= minHt,
      };
    }
    default:
      return resolveFixtureMetricConfig("match_goals_over", "2.5", raw);
  }
}

async function hydrateDetailsInBatches(matches, maxFixtures = 18) {
  const candidates = [...matches]
    .filter((m) => m.state !== "finished")
    .sort((a, b) => (b.starRating || 0) - (a.starRating || 0) || (b.confidence || 0) - (a.confidence || 0))
    .slice(0, maxFixtures);

  const hydrated = [];
  const batchSize = 6;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const slice = candidates.slice(i, i + batchSize);
    const results = await Promise.all(
      slice.map((m) => fetchUpstreamRawGameDetail(m.id).catch(() => null))
    );
    for (const r of results) {
      if (r && r.raw && r.match) hydrated.push(r);
    }
  }
  return hydrated;
}

/**
 * Statz-inspired Team & Fixture Stat Screener powered by real Last-3/5/10 history + AI Model Predictions.
 */
export async function runStatScreener(params = {}) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(params.day || "")) ? String(params.day) : dateOffset(0);
  const grain = params.grain === "fixture" ? "fixture" : "team";
  const category = String(params.category || (grain === "team" ? "goals_scored" : "match_goals_over"));
  const threshold = params.threshold ?? (grain === "team" ? 1 : "2.5");
  const windowSize = [3, 5, 10].includes(Number(params.window)) ? Number(params.window) : 5;
  const venue = params.venue === "split" ? "split" : "all";
  const minHitRate = Math.max(0, Math.min(100, Number(params.minHitRate) || 0));
  const minAiProb = Math.max(0, Math.min(100, Number(params.minAiProb) || 0));
  const minOdds = Math.max(1, Number(params.minOdds) || 1);
  const maxOdds = Math.min(100, Number(params.maxOdds) || 100);
  const onlyWithOdds = params.onlyWithOdds !== "0" && params.onlyWithOdds !== "false";
  const sortBy = String(params.sortBy || "hitRate");
  const leagueFilter = String(params.leagues || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  let games = await fetchUpstreamGames(day);
  if (leagueFilter.length > 0) {
    const lSet = new Set(leagueFilter);
    games = games.filter((g) => lSet.has(g.leagueId));
  }

  const hydratedMap = new Map();
  if (!isApiFootballLiveEnabled()) {
    for (const h of await hydrateDetailsInBatches(games, 18)) {
      hydratedMap.set(h.match.id, h);
    }
  }

  const snap = getLatestTeamHistoriesSnapshot();
  const dbHistByName = snap.byName || new Map();

  const normalizeDbHistDesc = (arr) =>
    [...(arr || [])]
      .reverse()
      .map((r) => ({
        date: r.date || "",
        league: r.league || "",
        venue: r.venue,
        opponent: r.opponent || "Opponent",
        score: `${r.scored}-${r.conceded}`,
        htScore: null,
        scored: r.scored,
        conceded: r.conceded,
        totalGoals: r.scored + r.conceded,
        htScored: null,
        htTotal: r.htTotal ?? null,
        btts: r.scored > 0 && r.conceded > 0,
        cleanSheet: r.conceded === 0,
        won: r.scored > r.conceded,
        drawn: r.scored === r.conceded,
        unbeaten: r.scored >= r.conceded,
      }));

  const synthesizeRawFromMatch = (m) => {
    const mk = m.markets || {};
    const odds_cmp = {};
    if (mk.x2?.home) odds_cmp.odd_1 = mk.x2.home;
    if (mk.x2?.draw) odds_cmp.odd_x = mk.x2.draw;
    if (mk.x2?.away) odds_cmp.odd_2 = mk.x2.away;
    if (mk.dc?.h1x) odds_cmp.odd_1x = mk.dc.h1x;
    if (mk.dc?.h12) odds_cmp.odd_12 = mk.dc.h12;
    if (mk.dc?.hx2) odds_cmp.odd_x2 = mk.dc.hx2;
    if (mk.btts?.yes) odds_cmp.bts_yes = mk.btts.yes;
    if (mk.btts?.no) odds_cmp.bts_no = mk.btts.no;
    for (const ln of ["0.5", "1.5", "2.5", "3.5", "4.5"]) {
      if (mk.ou?.[ln]?.over) odds_cmp[`o/u_over_+${ln}`] = mk.ou[ln].over;
      if (mk.ou?.[ln]?.under) odds_cmp[`o/u_under_+${ln}`] = mk.ou[ln].under;
    }
    return {
      odds_cmp,
      prob: {
        prob_HW: m.probHome,
        prob_D: m.probDraw,
        prob_AW: m.probAway,
        prob_HW_D: Math.min(99, (m.probHome || 0) + (m.probDraw || 0)),
        prob_AW_D: Math.min(99, (m.probAway || 0) + (m.probDraw || 0)),
        prob_bts: mk.btts?.yes?.prob || 0,
        prob_ots: mk.btts?.no?.prob || 0,
        prob_O_1: mk.ou?.["1.5"]?.over?.prob || 0,
        prob_O: mk.ou?.["2.5"]?.over?.prob || 0,
        prob_O_3: mk.ou?.["3.5"]?.over?.prob || 0,
        prob_U: mk.ou?.["2.5"]?.under?.prob || 0,
      },
    };
  };

  const upcomingGames = games.filter((g) => g.state !== "finished");
  const rows = [];
  let analyzedFixtures = 0;

  for (const match of upcomingGames) {
    const detItem = hydratedMap.get(match.id);
    const raw = detItem?.raw || synthesizeRawFromMatch(match);
    const homeHist = detItem
      ? parseTeamHistory(detItem.raw.h2h?.firstTeam_lastResults, detItem.raw.match_hometeam_id, match.homeTeam)
      : normalizeDbHistDesc(dbHistByName.get(normalizeName(match.homeTeam)));
    const awayHist = detItem
      ? parseTeamHistory(detItem.raw.h2h?.secondTeam_lastResults, detItem.raw.match_awayteam_id, match.awayTeam)
      : normalizeDbHistDesc(dbHistByName.get(normalizeName(match.awayTeam)));

    if (homeHist.length === 0 && awayHist.length === 0) continue;
    analyzedFixtures++;
    const dataSource = detItem ? "Live H2H" : "Unified DB";

    if (grain === "team") {
      const sides = [
        {
          side: "home",
          venueChar: "H",
          teamName: match.homeTeam,
          teamBadge: match.teamHomeBadge,
          opponentName: match.awayTeam,
          opponentBadge: match.teamAwayBadge,
          history: homeHist,
        },
        {
          side: "away",
          venueChar: "A",
          teamName: match.awayTeam,
          teamBadge: match.teamAwayBadge,
          opponentName: match.homeTeam,
          opponentBadge: match.teamHomeBadge,
          history: awayHist,
        },
      ];

      for (const s of sides) {
        const cfg = resolveTeamMetricConfig(category, threshold, s.side, raw, match);
        const vFilter = venue === "split" ? s.venueChar : "all";
        const activeStats = evaluateSeries(sliceHistory(s.history, windowSize, vFilter), cfg.valueFn, cfg.hitFn);
        if (activeStats.sampleSize === 0) continue;

        const l3 = evaluateSeries(sliceHistory(s.history, 3, vFilter), cfg.valueFn, cfg.hitFn);
        const l5 = evaluateSeries(sliceHistory(s.history, 5, vFilter), cfg.valueFn, cfg.hitFn);
        const l10 = evaluateSeries(sliceHistory(s.history, 10, vFilter), cfg.valueFn, cfg.hitFn);
        const trend = deriveTrend(l3, l5, l10);
        const { impliedProb, valueEdge } = buildEdge(cfg.aiProb, cfg.odd);

        rows.push({
          rowKey: `${match.id}-${s.side}-${category}-${threshold}`,
          grain: "team",
          matchId: match.id,
          leagueId: match.leagueId,
          leagueName: match.leagueName,
          leagueLogo: match.leagueLogo,
          countryName: match.countryName,
          matchDate: match.matchDate,
          kickoffTime: match.kickoffTime,
          state: match.state,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          homeBadge: match.teamHomeBadge,
          awayBadge: match.teamAwayBadge,
          teamName: s.teamName,
          teamBadge: s.teamBadge,
          opponentName: s.opponentName,
          opponentBadge: s.opponentBadge,
          venue: s.venueChar,
          statLabel: cfg.label,
          market: cfg.market,
          pick: cfg.pick,
          odd: cfg.odd,
          aiPick: match.aiPick,
          aiConfidence: match.confidence,
          aiProb: cfg.aiProb,
          impliedProb,
          valueEdge,
          sampleSize: activeStats.sampleSize,
          hits: activeStats.hits,
          hitRate: activeStats.hitRate,
          total: activeStats.total,
          avg: activeStats.avg,
          min: activeStats.min,
          max: activeStats.max,
          formChips: activeStats.formChips,
          l3HitRate: l3.hitRate,
          l5HitRate: l5.hitRate,
          l10HitRate: l10.hitRate,
          trend,
          dataSource,
        });
      }
    } else {
      // Fixture grain: combines both Home Team & Away Team recent match histories (2 × N sample)
      const cfg = resolveFixtureMetricConfig(category, threshold, raw);
      const hSlice = sliceHistory(homeHist, windowSize, venue === "split" ? "H" : "all");
      const aSlice = sliceHistory(awayHist, windowSize, venue === "split" ? "A" : "all");
      const combined = [...hSlice, ...aSlice];
      const activeStats = evaluateSeries(combined, cfg.valueFn, cfg.hitFn);
      if (activeStats.sampleSize === 0) continue;

      const homeSub = evaluateSeries(hSlice, cfg.valueFn, cfg.hitFn);
      const awaySub = evaluateSeries(aSlice, cfg.valueFn, cfg.hitFn);

      const l3 = evaluateSeries(
        [...sliceHistory(homeHist, 3, venue === "split" ? "H" : "all"), ...sliceHistory(awayHist, 3, venue === "split" ? "A" : "all")],
        cfg.valueFn,
        cfg.hitFn
      );
      const l5 = evaluateSeries(
        [...sliceHistory(homeHist, 5, venue === "split" ? "H" : "all"), ...sliceHistory(awayHist, 5, venue === "split" ? "A" : "all")],
        cfg.valueFn,
        cfg.hitFn
      );
      const l10 = evaluateSeries(
        [...sliceHistory(homeHist, 10, venue === "split" ? "H" : "all"), ...sliceHistory(awayHist, 10, venue === "split" ? "A" : "all")],
        cfg.valueFn,
        cfg.hitFn
      );
      const trend = deriveTrend(l3, l5, l10);
      const { impliedProb, valueEdge } = buildEdge(cfg.aiProb, cfg.odd);

      rows.push({
        rowKey: `${match.id}-fixture-${category}-${threshold}`,
        grain: "fixture",
        matchId: match.id,
        leagueId: match.leagueId,
        leagueName: match.leagueName,
        leagueLogo: match.leagueLogo,
        countryName: match.countryName,
        matchDate: match.matchDate,
        kickoffTime: match.kickoffTime,
        state: match.state,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeBadge: match.teamHomeBadge,
        awayBadge: match.teamAwayBadge,
        teamName: `${match.homeTeam} vs ${match.awayTeam}`,
        teamBadge: match.teamHomeBadge,
        opponentName: match.awayTeam,
        opponentBadge: match.teamAwayBadge,
        venue: "M",
        statLabel: cfg.label,
        market: cfg.market,
        pick: cfg.pick,
        odd: cfg.odd,
        aiPick: match.aiPick,
        aiConfidence: match.confidence,
        aiProb: cfg.aiProb,
        impliedProb,
        valueEdge,
        sampleSize: activeStats.sampleSize,
        hits: activeStats.hits,
        hitRate: activeStats.hitRate,
        total: activeStats.total,
        avg: activeStats.avg,
        min: activeStats.min,
        max: activeStats.max,
        homeHitRate: homeSub.hitRate,
        awayHitRate: awaySub.hitRate,
        formChips: homeSub.formChips.slice(0, 5),
        awayFormChips: awaySub.formChips.slice(0, 5),
        l3HitRate: l3.hitRate,
        l5HitRate: l5.hitRate,
        l10HitRate: l10.hitRate,
        trend,
        dataSource,
      });
    }
  }

  const filtered = rows.filter((r) => {
    if (r.hitRate < minHitRate) return false;
    if (minAiProb > 0 && (r.aiProb || 0) < minAiProb) return false;
    if (onlyWithOdds && !r.odd) return false;
    if (r.odd && (r.odd < minOdds || r.odd > maxOdds)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === "aiProb") return (b.aiProb || 0) - (a.aiProb || 0) || b.hitRate - a.hitRate;
    if (sortBy === "valueEdge") return (b.valueEdge ?? -999) - (a.valueEdge ?? -999) || b.hitRate - a.hitRate;
    if (sortBy === "avg") return b.avg - a.avg || b.hitRate - a.hitRate;
    if (sortBy === "odds") return (b.odd || 0) - (a.odd || 0) || b.hitRate - a.hitRate;
    return b.hitRate - a.hitRate || (b.aiProb || 0) - (a.aiProb || 0) || b.sampleSize - a.sampleSize;
  });

  return {
    day,
    grain,
    category,
    threshold,
    window: windowSize,
    venue,
    analyzedFixtures,
    totalFixturesForDay: games.filter((g) => g.state !== "finished").length,
    totalMatched: filtered.length,
    rows: filtered,
    unavailableCategories: [
      { id: "shots", label: "Shots", reason: "Historical per-match shot totals are not supplied by the current data feed." },
      { id: "sot", label: "Shots on Target", reason: "Historical shots on target are not supplied by the current data feed." },
      { id: "corners", label: "Corners", reason: "Historical corner counts are not supplied by the current data feed." },
      { id: "cards", label: "Cards", reason: "Historical yellow/red card counts are not supplied by the current data feed." },
      { id: "fouls", label: "Fouls", reason: "Historical foul counts are not supplied by the current data feed." },
    ],
  };
}

/**
 * Independent Home vs Away team analysis (Last 3 / 5 / 10 + Home/Away split)
 * and Intelligent Betting Thresholds comparison table for a single fixture.
 */
export async function buildMatchBetBuilder(matchId, params = {}) {
  const windowSize = [3, 5, 10].includes(Number(params.window)) ? Number(params.window) : 5;
  const venue = params.venue === "split" ? "split" : "all";
  const payload = await fetchUpstreamRawGameDetail(matchId);
  if (!payload) return null;

  const { raw, match } = payload;
  const homeHist = parseTeamHistory(raw.h2h?.firstTeam_lastResults, raw.match_hometeam_id, match.homeTeam);
  const awayHist = parseTeamHistory(raw.h2h?.secondTeam_lastResults, raw.match_awayteam_id, match.awayTeam);

  const summarizeTeam = (hist, venueChar) => {
    const vf = venue === "split" ? venueChar : "all";
    const s3 = sliceHistory(hist, 3, vf);
    const s5 = sliceHistory(hist, 5, vf);
    const s10 = sliceHistory(hist, 10, vf);
    const active = sliceHistory(hist, windowSize, vf);

    const buildWindowSummary = (arr) => {
      const scored = evaluateSeries(arr, (r) => r.scored, (_r, v) => v >= 1);
      const conceded = evaluateSeries(arr, (r) => r.conceded, (_r, v) => v >= 1);
      const total = evaluateSeries(arr, (r) => r.totalGoals, (_r, v) => v >= 3);
      const btts = evaluateSeries(arr, (r) => (r.btts ? 1 : 0), (r) => r.btts);
      const cs = evaluateSeries(arr, (r) => (r.cleanSheet ? 1 : 0), (r) => r.cleanSheet);
      const win = evaluateSeries(arr, (r) => (r.won ? 1 : 0), (r) => r.won);
      const unbeaten = evaluateSeries(arr, (r) => (r.unbeaten ? 1 : 0), (r) => r.unbeaten);
      return {
        played: arr.length,
        avgScored: scored.avg,
        minScored: scored.min,
        maxScored: scored.max,
        scored1PlusRate: scored.hitRate,
        avgConceded: conceded.avg,
        avgTotalGoals: total.avg,
        over25Rate: total.hitRate,
        bttsRate: btts.hitRate,
        cleanSheetRate: cs.hitRate,
        winRate: win.hitRate,
        unbeatenRate: unbeaten.hitRate,
      };
    };

    return {
      sampleSize: active.length,
      l3: buildWindowSummary(s3),
      l5: buildWindowSummary(s5),
      l10: buildWindowSummary(s10),
      active: buildWindowSummary(active),
      recentMatches: active.map((r) => ({
        date: r.date,
        venue: r.venue,
        opponent: r.opponent,
        score: r.score,
        htScore: r.htScore,
        scored: r.scored,
        conceded: r.conceded,
        totalGoals: r.totalGoals,
        result: r.won ? "W" : r.drawn ? "D" : "L",
      })),
    };
  };

  const hSlice = sliceHistory(homeHist, windowSize, venue === "split" ? "H" : "all");
  const aSlice = sliceHistory(awayHist, windowSize, venue === "split" ? "A" : "all");
  const combined = [...hSlice, ...aSlice];
  const oddsCmp = raw.odds_cmp || {};
  const probs = raw.prob || raw.probabilities || {};

  const makeThreshold = ({ id, group, label, market, pick, records, valueFn, hitFn, odd, aiProb }) => {
    const st = evaluateSeries(records, valueFn, hitFn);
    const { impliedProb, valueEdge } = buildEdge(aiProb, odd);
    return {
      id,
      group,
      label,
      market,
      pick,
      sampleSize: st.sampleSize,
      hits: st.hits,
      hitRate: st.hitRate,
      avg: st.avg,
      aiProb: pct(aiProb),
      odd,
      impliedProb,
      valueEdge,
    };
  };

  const thresholds = [
    makeThreshold({
      id: "ou_15",
      group: "Match Goals",
      label: "Over 1.5 Goals",
      market: "Over/Under",
      pick: "Over 1.5",
      records: combined,
      valueFn: (r) => r.totalGoals,
      hitFn: (_r, v) => v >= 2,
      odd: getOddFromCmp(oddsCmp, "o/u_over_+1.5", "o/u_over_1.5")?.odd || null,
      aiProb: probs.prob_O_1,
    }),
    makeThreshold({
      id: "ou_25",
      group: "Match Goals",
      label: "Over 2.5 Goals",
      market: "Over/Under",
      pick: "Over 2.5",
      records: combined,
      valueFn: (r) => r.totalGoals,
      hitFn: (_r, v) => v >= 3,
      odd: getOddFromCmp(oddsCmp, "o/u_over_+2.5", "o/u_over_2.5")?.odd || null,
      aiProb: probs.prob_O || probs.prob_O_2,
    }),
    makeThreshold({
      id: "ou_u25",
      group: "Match Goals",
      label: "Under 2.5 Goals",
      market: "Over/Under",
      pick: "Under 2.5",
      records: combined,
      valueFn: (r) => r.totalGoals,
      hitFn: (_r, v) => v <= 2,
      odd: getOddFromCmp(oddsCmp, "o/u_under_+2.5", "o/u_under_2.5")?.odd || null,
      aiProb: probs.prob_U || probs.prob_U_2,
    }),
    makeThreshold({
      id: "ou_35",
      group: "Match Goals",
      label: "Over 3.5 Goals",
      market: "Over/Under",
      pick: "Over 3.5",
      records: combined,
      valueFn: (r) => r.totalGoals,
      hitFn: (_r, v) => v >= 4,
      odd: getOddFromCmp(oddsCmp, "o/u_over_+3.5", "o/u_over_3.5")?.odd || null,
      aiProb: probs.prob_O_3,
    }),
    makeThreshold({
      id: "ou_u35",
      group: "Match Goals",
      label: "Under 3.5 Goals",
      market: "Over/Under",
      pick: "Under 3.5",
      records: combined,
      valueFn: (r) => r.totalGoals,
      hitFn: (_r, v) => v <= 3,
      odd: getOddFromCmp(oddsCmp, "o/u_under_+3.5", "o/u_under_3.5")?.odd || null,
      aiProb: probs.prob_U_3,
    }),
    makeThreshold({
      id: "btts_yes",
      group: "Both Teams To Score",
      label: "BTTS Yes",
      market: "BTTS",
      pick: "BTTS Yes",
      records: combined,
      valueFn: (r) => (r.btts ? 1 : 0),
      hitFn: (r) => r.btts,
      odd: getOddFromCmp(oddsCmp, "bts_yes")?.odd || null,
      aiProb: probs.prob_bts,
    }),
    makeThreshold({
      id: "btts_no",
      group: "Both Teams To Score",
      label: "BTTS No",
      market: "BTTS",
      pick: "BTTS No",
      records: combined,
      valueFn: (r) => (r.btts ? 0 : 1),
      hitFn: (r) => !r.btts,
      odd: getOddFromCmp(oddsCmp, "bts_no")?.odd || null,
      aiProb: probs.prob_ots,
    }),
    makeThreshold({
      id: "res_1",
      group: "Match Result & Double Chance",
      label: `${match.homeTeam} Win (1)`,
      market: "1X2",
      pick: "1 (Home)",
      records: hSlice,
      valueFn: (r) => (r.won ? 1 : 0),
      hitFn: (r) => r.won,
      odd: getOddFromCmp(oddsCmp, "odd_1")?.odd || null,
      aiProb: probs.prob_HW || match.probHome,
    }),
    makeThreshold({
      id: "res_2",
      group: "Match Result & Double Chance",
      label: `${match.awayTeam} Win (2)`,
      market: "1X2",
      pick: "2 (Away)",
      records: aSlice,
      valueFn: (r) => (r.won ? 1 : 0),
      hitFn: (r) => r.won,
      odd: getOddFromCmp(oddsCmp, "odd_2")?.odd || null,
      aiProb: probs.prob_AW || match.probAway,
    }),
    makeThreshold({
      id: "dc_1x",
      group: "Match Result & Double Chance",
      label: `${match.homeTeam} or Draw (1X)`,
      market: "Double Chance",
      pick: "1X",
      records: hSlice,
      valueFn: (r) => (r.unbeaten ? 1 : 0),
      hitFn: (r) => r.unbeaten,
      odd: getOddFromCmp(oddsCmp, "odd_1x")?.odd || null,
      aiProb: probs.prob_HW_D || Math.min(99, match.probHome + match.probDraw),
    }),
    makeThreshold({
      id: "dc_x2",
      group: "Match Result & Double Chance",
      label: `Draw or ${match.awayTeam} (X2)`,
      market: "Double Chance",
      pick: "X2",
      records: aSlice,
      valueFn: (r) => (r.unbeaten ? 1 : 0),
      hitFn: (r) => r.unbeaten,
      odd: getOddFromCmp(oddsCmp, "odd_x2")?.odd || null,
      aiProb: probs.prob_AW_D || Math.min(99, match.probAway + match.probDraw),
    }),
  ].filter((t) => t.sampleSize > 0 || t.odd);

  const priced = thresholds.filter((t) => t.odd && t.sampleSize >= 3);
  const mostConsistent = [...priced].sort((a, b) => b.hitRate - a.hitRate || b.aiProb - a.aiProb)[0] || null;
  const bestValue = [...priced].filter((t) => (t.valueEdge ?? 0) > 0).sort((a, b) => b.valueEdge - a.valueEdge)[0] || null;
  const strongestAi = [...priced].sort((a, b) => b.aiProb - a.aiProb || b.hitRate - a.hitRate)[0] || null;

  return {
    match: {
      id: match.id,
      leagueId: match.leagueId,
      leagueName: match.leagueName,
      countryName: match.countryName,
      matchDate: match.matchDate,
      kickoffTime: match.kickoffTime,
      state: match.state,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      teamHomeBadge: match.teamHomeBadge,
      teamAwayBadge: match.teamAwayBadge,
      aiPick: match.aiPick,
      aiMarket: match.aiMarket,
      aiOdds: match.aiOdds,
      confidence: match.confidence,
      probHome: match.probHome,
      probDraw: match.probDraw,
      probAway: match.probAway,
    },
    window: windowSize,
    venue,
    home: summarizeTeam(homeHist, "H"),
    away: summarizeTeam(awayHist, "A"),
    thresholds,
    recommendations: {
      mostConsistent,
      bestValue,
      strongestAi,
    },
  };
}
