import { db } from "../db.js";
import { apiFootballFetch, getApiFootballStatus } from "./apiFootballSync.js";
import {
  normalizeName,
  resolveCompetition,
  resolveTeam,
  upsertCanonicalFixture,
} from "./entityMapper.js";
import { getLatestTeamHistoriesSnapshot } from "./featureStore.js";

const FEATURED_LEAGUE_IDS = new Set([
  "2",   // UEFA Champions League
  "3",   // UEFA Europa League
  "848", // UEFA Europa Conference League
  "39",  // Premier League
  "140", // La Liga
  "135", // Serie A
  "78",  // Bundesliga
  "61",  // Ligue 1
  "88",  // Eredivisie
  "94",  // Primeira Liga
  "40",  // Championship
  "253", // MLS
]);

const HIGH_TIER_LEAGUE_IDS = new Set([
  ...FEATURED_LEAGUE_IDS,
  "45",  // FA Cup
  "48",  // League Cup
  "143", // Copa del Rey
  "137", // Coppa Italia
  "81",  // DFB Pokal
  "66",  // Coupe de France
  "71",  // Serie A Brazil
  "128", // Liga Profesional Argentina
  "203", // Super Lig Turkey
  "144", // Jupiler Pro League
  "179", // Scottish Premiership
  "262", // Liga MX
  "307", // Saudi Pro League
]);

const LEAGUE_STAR_MAP = new Map([
  ...Array.from(FEATURED_LEAGUE_IDS, (id) => [id, 5]),
  ...Array.from(HIGH_TIER_LEAGUE_IDS, (id) => [id, FEATURED_LEAGUE_IDS.has(id) ? 5 : 4]),
]);

const oddsDayMemoryCache = new Map(); // dayStr -> { expiresAt, map: Map<fixtureId, oddsCmp> }
const fixtureOddsMemoryCache = new Map(); // fixtureId -> { expiresAt, oddsCmp }

export function isApiFootballLiveEnabled() {
  const key = String(process.env.API_FOOTBALL_KEY || "").trim();
  const pref = String(process.env.LIVE_DATA_PROVIDER || "api_football").trim().toLowerCase();
  return Boolean(key) && pref !== "azazasport";
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function leagueStars(leagueId) {
  return LEAGUE_STAR_MAP.get(String(leagueId || "")) || 3;
}

function mapFixtureStatus(shortStatus, longStatus = "", elapsed = null) {
  const s = String(shortStatus || "").trim().toUpperCase();
  if (["1H", "2H", "ET", "LIVE"].includes(s)) {
    return { live: "1", status: elapsed ? `${elapsed}'` : s, short: s };
  }
  if (s === "HT" || s === "BT") {
    return { live: "1", status: "Half Time", short: "HT" };
  }
  if (s === "P") {
    return { live: "1", status: "Pen", short: "PEN" };
  }
  if (["FT", "AET", "PEN"].includes(s)) {
    return { live: "0", status: "Finished", short: s };
  }
  if (["PST", "CANC", "ABD", "AWD", "WO", "SUSP", "INT"].includes(s)) {
    return { live: "0", status: longStatus || s, short: s };
  }
  return { live: "0", status: "", short: s || "NS" };
}

function parseOdd(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 1.01 ? Number(n.toFixed(2)) : null;
}

function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function poissonPmf(lambda, k) {
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / factorial(k);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function calcSideRates(history, venueChar, baseScored, baseConceded) {
  if (!Array.isArray(history) || history.length === 0) {
    return { atk: 1, def: 1, games: 0 };
  }
  const recent = history.slice(-15);
  const venueGames = recent.filter((g) => g.venue === venueChar);

  const avg = (arr, fn, prior, priorWeight) => {
    const sum = arr.reduce((acc, item) => acc + fn(item), 0);
    return (sum + prior * priorWeight) / (arr.length + priorWeight);
  };

  const ovScored = avg(recent, (g) => g.scored, baseScored, 3.5);
  const ovConceded = avg(recent, (g) => g.conceded, baseConceded, 3.5);

  let scoredRate = ovScored;
  let concededRate = ovConceded;
  if (venueGames.length >= 3) {
    const vScored = avg(venueGames, (g) => g.scored, ovScored, 2.5);
    const vConceded = avg(venueGames, (g) => g.conceded, ovConceded, 2.5);
    scoredRate = vScored * 0.55 + ovScored * 0.45;
    concededRate = vConceded * 0.55 + ovConceded * 0.45;
  }

  return {
    atk: clamp(scoredRate / baseScored, 0.55, 1.85),
    def: clamp(concededRate / baseConceded, 0.55, 1.85),
    games: recent.length,
  };
}

/**
 * Zero-API-cost local bivariate independent Poisson probability model
 * powered by our 93,979-match SQLite historical warehouse.
 */
export function computeLocalPoissonProbabilities(homeTeamName, awayTeamName, snap = null) {
  const BASE_H = 1.38;
  const BASE_A = 1.14;
  const store = snap || getLatestTeamHistoriesSnapshot();
  const byName = store?.byName || new Map();

  const hHist = byName.get(normalizeName(homeTeamName)) || [];
  const aHist = byName.get(normalizeName(awayTeamName)) || [];

  const hRates = calcSideRates(hHist, "H", BASE_H, BASE_A);
  const aRates = calcSideRates(aHist, "A", BASE_A, BASE_H);

  const lambdaH = clamp(BASE_H * hRates.atk * aRates.def, 0.45, 3.2);
  const lambdaA = clamp(BASE_A * aRates.atk * hRates.def, 0.45, 3.2);

  const MAX_G = 6;
  const pH = Array.from({ length: MAX_G + 1 }, (_, k) => poissonPmf(lambdaH, k));
  const pA = Array.from({ length: MAX_G + 1 }, (_, k) => poissonPmf(lambdaA, k));
  let totalMass = 0;

  let pHomeWin = 0;
  let pDraw = 0;
  let pAwayWin = 0;
  let pO05 = 0;
  let pO15 = 0;
  let pO25 = 0;
  let pO35 = 0;
  let pBtts = 0;

  for (let i = 0; i <= MAX_G; i++) {
    for (let j = 0; j <= MAX_G; j++) {
      const p = pH[i] * pA[j];
      totalMass += p;
      if (i > j) pHomeWin += p;
      else if (i === j) pDraw += p;
      else pAwayWin += p;
      const tot = i + j;
      if (tot >= 1) pO05 += p;
      if (tot >= 2) pO15 += p;
      if (tot >= 3) pO25 += p;
      if (tot >= 4) pO35 += p;
      if (i >= 1 && j >= 1) pBtts += p;
    }
  }

  const norm = totalMass > 0 ? 100 / totalMass : 100;
  const probHW = Math.round(pHomeWin * norm);
  const probD = Math.round(pDraw * norm);
  const probAW = Math.max(0, 100 - probHW - probD);
  const probO05 = Math.round(clamp(pO05 * norm, 1, 99));
  const probO15 = Math.round(clamp(pO15 * norm, 1, 99));
  const probO25 = Math.round(clamp(pO25 * norm, 1, 99));
  const probO35 = Math.round(clamp(pO35 * norm, 1, 99));
  const probBts = Math.round(clamp(pBtts * norm, 1, 99));

  return {
    prob_HW: String(probHW),
    prob_D: String(probD),
    prob_AW: String(probAW),
    prob_HW_D: String(Math.min(99, probHW + probD)),
    prob_HW_AW: String(Math.min(99, probHW + probAW)),
    prob_AW_D: String(Math.min(99, probD + probAW)),
    prob_O_0: String(probO05),
    prob_O_1: String(probO15),
    prob_O: String(probO25),
    prob_O_2: String(probO25),
    prob_O_3: String(probO35),
    prob_U: String(Math.max(1, 100 - probO25)),
    prob_U_2: String(Math.max(1, 100 - probO25)),
    prob_U_3: String(Math.max(1, 100 - probO35)),
    prob_bts: String(probBts),
    prob_ots: String(Math.max(1, 100 - probBts)),
    _lambdaH: Number(lambdaH.toFixed(2)),
    _lambdaA: Number(lambdaA.toFixed(2)),
    _sampleH: hRates.games,
    _sampleA: aRates.games,
  };
}

function attachModelProbsToOdds(oddsCmp, probs) {
  if (!oddsCmp || typeof oddsCmp !== "object") return {};
  const probMap = {
    odd_1: Number(probs.prob_HW),
    odd_x: Number(probs.prob_D),
    odd_2: Number(probs.prob_AW),
    odd_1x: Number(probs.prob_HW_D),
    odd_12: Number(probs.prob_HW_AW),
    odd_x2: Number(probs.prob_AW_D),
    bts_yes: Number(probs.prob_bts),
    bts_no: Number(probs.prob_ots),
    "o/u_over_+0.5": Number(probs.prob_O_0),
    "o/u_under_+0.5": Math.max(1, 100 - Number(probs.prob_O_0)),
    "o/u_over_+1.5": Number(probs.prob_O_1),
    "o/u_under_+1.5": Math.max(1, 100 - Number(probs.prob_O_1)),
    "o/u_over_+2.5": Number(probs.prob_O_2),
    "o/u_under_+2.5": Number(probs.prob_U_2),
    "o/u_over_+3.5": Number(probs.prob_O_3),
    "o/u_under_+3.5": Number(probs.prob_U_3),
  };

  const out = {};
  for (const [k, v] of Object.entries(oddsCmp)) {
    if (!v || !v.odd) continue;
    const p = probMap[k];
    out[k] = {
      odd: v.odd,
      prob: Number.isFinite(p) && p > 0 ? p : v.prob || 0,
    };
  }
  return out;
}

function pickBestTip(probs, oddsCmp) {
  const candidates = [
    { key: "odd_1", pct: Number(probs.prob_HW) || 0, minPct: 50 },
    { key: "odd_2", pct: Number(probs.prob_AW) || 0, minPct: 48 },
    { key: "o/u_over_+2.5", pct: Number(probs.prob_O_2) || 0, minPct: 55 },
    { key: "o/u_under_+2.5", pct: Number(probs.prob_U_2) || 0, minPct: 56 },
    { key: "bts_yes", pct: Number(probs.prob_bts) || 0, minPct: 57 },
    { key: "bts_no", pct: Number(probs.prob_ots) || 0, minPct: 57 },
    { key: "o/u_over_+1.5", pct: Number(probs.prob_O_1) || 0, minPct: 68 },
    { key: "odd_1x", pct: Number(probs.prob_HW_D) || 0, minPct: 68 },
    { key: "odd_x2", pct: Number(probs.prob_AW_D) || 0, minPct: 66 },
  ];

  // Prefer actionable 1X2 / O2.5 / BTTS signals when competitive; otherwise safest high-prob DC/O1.5
  let best = null;
  for (const c of candidates) {
    if (c.pct < c.minPct) continue;
    const hasRealOdd = Boolean(oddsCmp?.[c.key]?.odd);
    const score = c.pct + (hasRealOdd ? 1.5 : 0) - (c.key === "o/u_over_+1.5" || c.key === "odd_1x" || c.key === "odd_x2" ? 6 : 0);
    if (!best || score > best.score) best = { ...c, score };
  }

  if (!best) {
    const h = Number(probs.prob_HW) || 0;
    const d = Number(probs.prob_D) || 0;
    const a = Number(probs.prob_AW) || 0;
    if (h >= a && h >= d) best = { key: "odd_1", pct: h };
    else if (a >= h && a >= d) best = { key: "odd_2", pct: a };
    else best = { key: "odd_1x", pct: Math.min(99, h + d) };
  }

  const realOdd = oddsCmp?.[best.key]?.odd;
  const fairOdd = Number(clamp(100 / Math.max(12, best.pct), 1.08, 12).toFixed(2));
  return {
    code: best.key,
    pct: Math.round(clamp(best.pct, 10, 95)),
    odd: realOdd || fairOdd,
  };
}

function parseBookmakerBetsToOddsCmp(bookmakerEntry) {
  const bets = Array.isArray(bookmakerEntry?.bets) ? bookmakerEntry.bets : [];
  const out = {};
  const setOdd = (key, val) => {
    const n = parseOdd(val);
    if (n) out[key] = { odd: n, prob: 0 };
  };

  for (const bet of bets) {
    const id = Number(bet.id);
    const name = String(bet.name || "").toLowerCase();
    const vals = Array.isArray(bet.values) ? bet.values : [];

    if (id === 1 || name === "match winner") {
      for (const v of vals) {
        const lbl = String(v.value || "").toLowerCase();
        if (lbl === "home") setOdd("odd_1", v.odd);
        else if (lbl === "draw") setOdd("odd_x", v.odd);
        else if (lbl === "away") setOdd("odd_2", v.odd);
      }
    } else if (id === 12 || name === "double chance") {
      for (const v of vals) {
        const lbl = String(v.value || "").toLowerCase();
        if (lbl === "home/draw") setOdd("odd_1x", v.odd);
        else if (lbl === "home/away") setOdd("odd_12", v.odd);
        else if (lbl === "draw/away") setOdd("odd_x2", v.odd);
      }
    } else if (id === 5 || name === "goals over/under") {
      for (const v of vals) {
        const m = /^(over|under)\s+(\d+(?:\.\d+)?)$/i.exec(String(v.value || "").trim());
        if (!m) continue;
        const side = m[1].toLowerCase();
        const line = m[2];
        if (!["0.5", "1.5", "2.5", "3.5", "4.5"].includes(line)) continue;
        setOdd(`o/u_${side}_+${line}`, v.odd);
      }
    } else if (id === 8 || name === "both teams score") {
      for (const v of vals) {
        const lbl = String(v.value || "").toLowerCase();
        if (lbl === "yes") setOdd("bts_yes", v.odd);
        else if (lbl === "no") setOdd("bts_no", v.odd);
      }
    } else if (id === 10 || name === "draw no bet") {
      for (const v of vals) {
        const lbl = String(v.value || "").toLowerCase();
        if (lbl === "home") setOdd("dnb_1", v.odd);
        else if (lbl === "away") setOdd("dnb_2", v.odd);
      }
    }
  }
  return out;
}

function ingestOddsResponseIntoMap(list, targetMap) {
  for (const item of Array.isArray(list) ? list : []) {
    const fid = item?.fixture?.id;
    if (!fid) continue;
    const bms = Array.isArray(item.bookmakers) ? item.bookmakers : [];
    const chosen = bms.find((b) => Number(b.id) === 8) || bms[0];
    if (!chosen) continue;
    const parsed = parseBookmakerBetsToOddsCmp(chosen);
    if (Object.keys(parsed).length > 0) {
      const key = String(fid);
      targetMap.set(key, parsed);
      fixtureOddsMemoryCache.set(key, {
        expiresAt: Date.now() + 3 * 60 * 60 * 1000,
        oddsCmp: parsed,
      });
    }
  }
}

/**
 * Quota-protected bulk daily odds loader (Bet365 = bookmaker 8).
 * Fetches page 1 (3h SQLite cache). Only fetches page 2 when remaining daily quota > 35.
 */
export async function fetchDailyOddsMap(dayStr, forceRefresh = false) {
  if (!forceRefresh) {
    const mem = oddsDayMemoryCache.get(dayStr);
    if (mem && Date.now() < mem.expiresAt) return mem.map;
  }

  const map = new Map();
  try {
    const p1 = await apiFootballFetch(
      "odds",
      { date: dayStr, bookmaker: 8, page: 1 },
      { ttlMs: 3 * 60 * 60 * 1000, bypassCache: forceRefresh }
    );
    ingestOddsResponseIntoMap(p1.data?.response, map);

    const totalPages = Number(p1.data?.paging?.total) || 1;
    if (totalPages > 1) {
      const st = getApiFootballStatus();
      if (st.remainingToday > 35) {
        const p2 = await apiFootballFetch(
          "odds",
          { date: dayStr, bookmaker: 8, page: 2 },
          { ttlMs: 3 * 60 * 60 * 1000, bypassCache: forceRefresh }
        );
        ingestOddsResponseIntoMap(p2.data?.response, map);
      }
    }

    oddsDayMemoryCache.set(dayStr, {
      expiresAt: Date.now() + 60 * 60 * 1000,
      map,
    });
  } catch {
    // Graceful fallback: live fixtures still render cleanly with local Poisson probabilities
  }
  return map;
}

function getCachedOddsForFixture(fixtureId) {
  const key = String(fixtureId);
  const entry = fixtureOddsMemoryCache.get(key);
  if (entry && Date.now() < entry.expiresAt) return entry.oddsCmp;
  for (const dayEntry of oddsDayMemoryCache.values()) {
    if (dayEntry.map?.has(key)) return dayEntry.map.get(key);
  }
  return null;
}

function findCandidateTeamIdsByName(teamName) {
  const norm = normalizeName(teamName);
  if (!norm) return [];
  const rows = db.prepare("SELECT id FROM teams WHERE normalized_name = ?").all(norm);
  return rows.map((r) => r.id);
}

function formatFixtureRowAsH2hItem(r) {
  return {
    match_id: String(r.id),
    match_date: r.match_date || "",
    league_name: r.competition_name || "",
    match_hometeam_id: String(r.home_team_id || ""),
    match_awayteam_id: String(r.away_team_id || ""),
    match_hometeam_name: r.home_team_name || "",
    match_awayteam_name: r.away_team_name || "",
    match_hometeam_score: r.home_score !== null && r.home_score !== undefined ? String(r.home_score) : "",
    match_awayteam_score: r.away_score !== null && r.away_score !== undefined ? String(r.away_score) : "",
  };
}

/**
 * Zero-API-cost H2H & recent-form builder backed by our local SQLite fixtures warehouse.
 */
export function buildLocalH2hBlock(homeName, awayName) {
  try {
    const hIds = findCandidateTeamIdsByName(homeName);
    const aIds = findCandidateTeamIdsByName(awayName);

    const fetchTeamLast = (ids, fallbackName) => {
      if (ids.length > 0) {
        const ph = ids.map(() => "?").join(",");
        return db
          .prepare(`
            SELECT id, match_date, competition_name, home_team_id, away_team_id,
                   home_team_name, away_team_name, home_score, away_score
            FROM fixtures
            WHERE status = 'finished'
              AND home_score IS NOT NULL AND away_score IS NOT NULL
              AND (home_team_id IN (${ph}) OR away_team_id IN (${ph}))
            ORDER BY match_date DESC
            LIMIT 10
          `)
          .all(...ids, ...ids)
          .map(formatFixtureRowAsH2hItem);
      }
      const lower = String(fallbackName || "").trim().toLowerCase();
      if (!lower) return [];
      return db
        .prepare(`
          SELECT id, match_date, competition_name, home_team_id, away_team_id,
                 home_team_name, away_team_name, home_score, away_score
          FROM fixtures
          WHERE status = 'finished'
            AND home_score IS NOT NULL AND away_score IS NOT NULL
            AND (LOWER(home_team_name) = ? OR LOWER(away_team_name) = ?)
          ORDER BY match_date DESC
          LIMIT 10
        `)
        .all(lower, lower)
        .map(formatFixtureRowAsH2hItem);
    };

    let vsRows = [];
    if (hIds.length > 0 && aIds.length > 0) {
      const phH = hIds.map(() => "?").join(",");
      const phA = aIds.map(() => "?").join(",");
      vsRows = db
        .prepare(`
          SELECT id, match_date, competition_name, home_team_id, away_team_id,
                 home_team_name, away_team_name, home_score, away_score
          FROM fixtures
          WHERE status = 'finished'
            AND home_score IS NOT NULL AND away_score IS NOT NULL
            AND (
              (home_team_id IN (${phH}) AND away_team_id IN (${phA}))
              OR (home_team_id IN (${phA}) AND away_team_id IN (${phH}))
            )
          ORDER BY match_date DESC
          LIMIT 10
        `)
        .all(...hIds, ...aIds, ...aIds, ...hIds)
        .map(formatFixtureRowAsH2hItem);
    }

    return {
      firstTeam_lastResults: fetchTeamLast(hIds, homeName),
      secondTeam_lastResults: fetchTeamLast(aIds, awayName),
      firstTeam_VS_secondTeam: vsRows,
    };
  } catch {
    return {
      firstTeam_lastResults: [],
      secondTeam_lastResults: [],
      firstTeam_VS_secondTeam: [],
    };
  }
}

function mirrorApiFootballFixturesToCanonical(list) {
  if (!Array.isArray(list) || list.length === 0) return;
  try {
    db.exec("BEGIN");
    for (const item of list) {
      const fx = item?.fixture;
      const lg = item?.league;
      const tm = item?.teams;
      const gl = item?.goals;
      const sc = item?.score;
      if (!fx?.id || !tm?.home?.id || !tm?.away?.id) continue;

      const compCid = resolveCompetition({
        provider: "api_football",
        externalId: String(lg?.id || "misc"),
        name: lg?.name || "Football",
        country: lg?.country || "",
      });
      const homeCid = resolveTeam({
        provider: "api_football",
        externalId: String(tm.home.id),
        name: tm.home.name,
        country: lg?.country || "",
        logoUrl: tm.home.logo || "",
      });
      const awayCid = resolveTeam({
        provider: "api_football",
        externalId: String(tm.away.id),
        name: tm.away.name,
        country: lg?.country || "",
        logoUrl: tm.away.logo || "",
      });
      const st = mapFixtureStatus(fx.status?.short, fx.status?.long, fx.status?.elapsed);
      const fixStatus = st.live === "1" ? "live" : st.short === "FT" || st.short === "AET" || st.short === "PEN" ? "finished" : "upcoming";
      upsertCanonicalFixture({
        provider: "api_football",
        externalId: String(fx.id),
        matchDate: String(fx.date || "").slice(0, 10),
        kickoffTime: String(fx.date || "").slice(11, 16),
        season: lg?.season ? `${lg.season}/${Number(lg.season) + 1}` : "",
        competitionId: compCid,
        competitionName: lg?.name || "",
        countryName: lg?.country || "",
        homeTeamId: homeCid,
        awayTeamId: awayCid,
        homeTeamName: tm.home.name,
        awayTeamName: tm.away.name,
        homeScore: gl?.home ?? null,
        awayScore: gl?.away ?? null,
        htHomeScore: sc?.halftime?.home ?? null,
        htAwayScore: sc?.halftime?.away ?? null,
        status: fixStatus,
        rawStatus: fx.status?.short || "",
      });
    }
    db.exec("COMMIT");
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
  }
}

function mapApiFixtureToRaw(item, oddsRaw, snap) {
  const fx = item?.fixture || {};
  const lg = item?.league || {};
  const tm = item?.teams || {};
  const gl = item?.goals || {};
  const sc = item?.score || {};

  const homeName = tm.home?.name || "Home";
  const awayName = tm.away?.name || "Away";
  const probs = computeLocalPoissonProbabilities(homeName, awayName, snap);
  const oddsWithProbs = attachModelProbsToOdds(oddsRaw, probs);
  const tip = pickBestTip(probs, oddsWithProbs);
  const st = mapFixtureStatus(fx.status?.short, fx.status?.long, fx.status?.elapsed);
  const stars = leagueStars(lg.id);

  let baseWin = "";
  if (st.short === "FT" || st.short === "AET" || st.short === "PEN") {
    const hs = Number(gl.home);
    const as = Number(gl.away);
    if (Number.isFinite(hs) && Number.isFinite(as)) {
      const k = tip.code;
      if (k === "odd_1") baseWin = hs > as ? "1" : "0";
      else if (k === "odd_2") baseWin = as > hs ? "1" : "0";
      else if (k === "odd_x") baseWin = hs === as ? "1" : "0";
      else if (k === "odd_1x") baseWin = hs >= as ? "1" : "0";
      else if (k === "odd_x2") baseWin = as >= hs ? "1" : "0";
      else if (k === "odd_12") baseWin = hs !== as ? "1" : "0";
      else if (k === "bts_yes") baseWin = hs > 0 && as > 0 ? "1" : "0";
      else if (k === "bts_no") baseWin = hs === 0 || as === 0 ? "1" : "0";
      else if (k === "o/u_over_+1.5") baseWin = hs + as > 1.5 ? "1" : "0";
      else if (k === "o/u_over_+2.5") baseWin = hs + as > 2.5 ? "1" : "0";
      else if (k === "o/u_under_+2.5") baseWin = hs + as < 2.5 ? "1" : "0";
    }
  }

  return {
    match_id: String(fx.id),
    league_id: String(lg.id || "0"),
    league_name: lg.name || "Football",
    country_name: lg.country || "International",
    country_logo: lg.flag || "",
    league_logo: lg.logo || "",
    league_season: lg.season ? `${lg.season}/${Number(lg.season) + 1}` : "2026/2027",
    league_star: String(stars),
    team_home_badge: tm.home?.logo || "",
    team_away_badge: tm.away?.logo || "",
    match_date: String(fx.date || "").slice(0, 10) || todayUtc(),
    match_time: String(fx.date || "").slice(11, 16) || "00:00",
    match_hometeam_id: String(tm.home?.id || ""),
    match_awayteam_id: String(tm.away?.id || ""),
    match_hometeam_name: homeName,
    match_awayteam_name: awayName,
    match_hometeam_score: gl.home !== null && gl.home !== undefined ? String(gl.home) : "",
    match_awayteam_score: gl.away !== null && gl.away !== undefined ? String(gl.away) : "",
    match_hometeam_halftime_score:
      sc.halftime?.home !== null && sc.halftime?.home !== undefined ? String(sc.halftime.home) : "",
    match_awayteam_halftime_score:
      sc.halftime?.away !== null && sc.halftime?.away !== undefined ? String(sc.halftime.away) : "",
    match_live: st.live,
    match_status: st.status,
    match_status_short: st.short,
    star: stars >= 5 && tip.pct >= 72 ? "1" : "0",
    base_prediction: tip.code,
    base_percentage: String(tip.pct),
    base_odd: String(tip.odd),
    base_win: baseWin,
    probabilities: probs,
    odds_cmp: oddsWithProbs,
    _afSeason: lg.season || null,
    _afLeagueId: lg.id || null,
  };
}

function mapEventsToAzazaShape(item) {
  const homeId = String(item?.teams?.home?.id || "");
  const goalscorer = [];
  const cards = [];
  const substitutions = { home: [], away: [] };

  for (const ev of Array.isArray(item?.events) ? item.events : []) {
    const isHome = String(ev.team?.id || "") === homeId;
    const min = ev.time?.elapsed !== null && ev.time?.elapsed !== undefined
      ? ev.time?.extra
        ? `${ev.time.elapsed}+${ev.time.extra}`
        : String(ev.time.elapsed)
      : "";
    const type = String(ev.type || "").toLowerCase();
    const detail = String(ev.detail || "");
    const player = ev.player?.name || "";
    const assist = ev.assist?.name || "";

    if (type === "goal") {
      goalscorer.push({
        time: min,
        home_scorer: isHome ? player : "",
        home_assist: isHome ? assist : "",
        away_scorer: isHome ? "" : player,
        away_assist: isHome ? "" : assist,
        score: "",
        info: detail,
        score_info_time: "",
      });
    } else if (type === "card") {
      cards.push({
        time: min,
        home_fault: isHome ? player : "",
        away_fault: isHome ? "" : player,
        card: detail.toLowerCase() || "yellow card",
        info: ev.comments || "",
        score_info_time: "",
      });
    } else if (type === "subst") {
      substitutions[isHome ? "home" : "away"].push({
        time: min,
        substitution: `${player} | ${assist}`,
      });
    }
  }
  return { goalscorer, cards, substitutions };
}

function mapStatisticsToAzazaShape(item) {
  const arr = Array.isArray(item?.statistics) ? item.statistics : [];
  if (arr.length < 2) return [];
  const homeId = String(item?.teams?.home?.id || "");
  const homeBlock = arr.find((s) => String(s.team?.id || "") === homeId) || arr[0];
  const awayBlock = arr.find((s) => s !== homeBlock) || arr[1];
  const awayMap = new Map(
    (awayBlock?.statistics || []).map((s) => [String(s.type || ""), s.value])
  );
  return (homeBlock?.statistics || []).map((s) => ({
    type: String(s.type || ""),
    home: s.value === null || s.value === undefined ? "0" : String(s.value),
    away: awayMap.get(String(s.type || "")) === null || awayMap.get(String(s.type || "")) === undefined
      ? "0"
      : String(awayMap.get(String(s.type || ""))),
  }));
}

function mapLineupsToAzazaShape(item) {
  const arr = Array.isArray(item?.lineups) ? item.lineups : [];
  const homeId = String(item?.teams?.home?.id || "");
  const homeLu = arr.find((l) => String(l.team?.id || "") === homeId) || arr[0] || null;
  const awayLu = arr.find((l) => l !== homeLu) || arr[1] || null;
  const toList = (lu) =>
    Array.isArray(lu?.startXI)
      ? lu.startXI.map((p) => ({
          lineup_player: p.player?.name || "",
          lineup_number: p.player?.number || "",
          lineup_position: p.player?.pos || "",
        }))
      : [];
  return {
    homeFormation: homeLu?.formation || "TBD",
    awayFormation: awayLu?.formation || "TBD",
    lineup: {
      home: { starting_lineups: toList(homeLu) },
      away: { starting_lineups: toList(awayLu) },
    },
  };
}

function mapStandingsToAzazaShape(standingsPayload) {
  const leaguesArr = Array.isArray(standingsPayload?.response) ? standingsPayload.response : [];
  const rawStandings = leaguesArr[0]?.league?.standings;
  if (!Array.isArray(rawStandings)) return [];
  const rows = [];
  for (const group of rawStandings) {
    const list = Array.isArray(group) ? group : [group];
    for (const s of list) {
      if (!s?.team) continue;
      rows.push({
        team_id: String(s.team.id || ""),
        team_name: s.team.name || "",
        team_badge: s.team.logo || "",
        team_logo: s.team.logo || "",
        overall_league_position: String(s.rank || ""),
        overall_league_payed: String(s.all?.played ?? 0),
        overall_league_W: String(s.all?.win ?? 0),
        overall_league_D: String(s.all?.draw ?? 0),
        overall_league_L: String(s.all?.lose ?? 0),
        overall_league_GF: String(s.all?.goals?.for ?? 0),
        overall_league_GA: String(s.all?.goals?.against ?? 0),
        overall_league_PTS: String(s.points ?? 0),
        overall_promotion: String(s.description || ""),
        stage_name: s.group && s.group !== leaguesArr[0]?.league?.name ? String(s.group) : "",
        league_round: "",
        home_league_W: String(s.home?.win ?? 0),
        home_league_D: String(s.home?.draw ?? 0),
        home_league_L: String(s.home?.lose ?? 0),
        home_league_GF: String(s.home?.goals?.for ?? 0),
        home_league_GA: String(s.home?.goals?.against ?? 0),
        away_league_W: String(s.away?.win ?? 0),
        away_league_D: String(s.away?.draw ?? 0),
        away_league_L: String(s.away?.lose ?? 0),
        away_league_GF: String(s.away?.goals?.for ?? 0),
        away_league_GA: String(s.away?.goals?.against ?? 0),
        form: s.form || "",
      });
    }
  }
  return rows;
}

export async function fetchApiFootballGames(dayStr, forceRefresh = false, normalizeFn) {
  const today = todayUtc();
  const ttlMs =
    dayStr < today
      ? 12 * 60 * 60 * 1000
      : dayStr === today
        ? 15 * 60 * 1000
        : 3 * 60 * 60 * 1000;

  const [fxRes, oddsMap] = await Promise.all([
    apiFootballFetch("fixtures", { date: dayStr }, { ttlMs, bypassCache: forceRefresh }),
    dayStr >= today ? fetchDailyOddsMap(dayStr, forceRefresh) : Promise.resolve(new Map()),
  ]);

  const rawList = Array.isArray(fxRes.data?.response) ? fxRes.data.response : [];
  mirrorApiFootballFixturesToCanonical(rawList);

  const snap = getLatestTeamHistoriesSnapshot();
  const games = rawList
    .map((item) => {
      const fid = String(item?.fixture?.id || "");
      const oddsRaw = oddsMap.get(fid) || getCachedOddsForFixture(fid) || {};
      const raw = mapApiFixtureToRaw(item, oddsRaw, snap);
      return normalizeFn(raw, false);
    })
    .sort((a, b) => {
      if ((b.starRating || 0) !== (a.starRating || 0)) return (b.starRating || 0) - (a.starRating || 0);
      if (a.state === "live" && b.state !== "live") return -1;
      if (b.state === "live" && a.state !== "live") return 1;
      return String(a.kickoffTime || "").localeCompare(String(b.kickoffTime || ""));
    });

  return games;
}

/**
 * Odds-free lightweight fixture score fetcher (1 API call per date, 0 odds, 0 standings).
 * Past dates are cached for 24h and never re-fetched on manual sync to protect Free-tier quota.
 */
export async function fetchApiFootballFixturesOnly(dayStr, forceRefresh = false) {
  const today = todayUtc();
  const isPast = dayStr < today;
  const ttlMs = isPast
    ? 24 * 60 * 60 * 1000
    : dayStr === today
      ? 5 * 60 * 1000
      : 3 * 60 * 60 * 1000;

  const fxRes = await apiFootballFetch(
    "fixtures",
    { date: dayStr },
    { ttlMs, bypassCache: isPast ? false : Boolean(forceRefresh) }
  );

  const rawList = Array.isArray(fxRes.data?.response) ? fxRes.data.response : [];
  mirrorApiFootballFixturesToCanonical(rawList);

  return rawList
    .filter((item) => item?.fixture?.id)
    .map((item) => {
      const fx = item.fixture;
      const tm = item.teams || {};
      const gl = item.goals || {};
      const st = mapFixtureStatus(fx.status?.short, fx.status?.long, fx.status?.elapsed);
      const state =
        st.live === "1"
          ? "live"
          : ["FT", "AET", "PEN", "PST", "CANC", "ABD", "AWD", "WO"].includes(st.short)
            ? "finished"
            : "upcoming";
      const displayStatus =
        state === "live"
          ? /^half\s*time$/i.test(st.status)
            ? "LIVE HT"
            : `LIVE ${st.status}`.trim()
          : st.short || st.status || "UPCOMING";

      return {
        id: String(fx.id),
        afExternalId: String(fx.id),
        matchDate: String(fx.date || dayStr).slice(0, 10),
        homeTeam: tm.home?.name || "",
        awayTeam: tm.away?.name || "",
        homeScore: gl.home !== null && gl.home !== undefined ? Number(gl.home) : null,
        awayScore: gl.away !== null && gl.away !== undefined ? Number(gl.away) : null,
        state,
        status: displayStatus,
        rawStatus: fx.status?.long || fx.status?.short || "",
      };
    });
}

export async function fetchApiFootballRawGameDetail(matchId, forceRefresh = false, normalizeFn) {
  const fxRes = await apiFootballFetch(
    "fixtures",
    { id: String(matchId) },
    { ttlMs: 10 * 60 * 1000, bypassCache: forceRefresh }
  );
  const item = Array.isArray(fxRes.data?.response) ? fxRes.data.response[0] : null;
  if (!item) return null;

  const lgId = item.league?.id;
  const season = item.league?.season;
  const homeName = item.teams?.home?.name || "Home";
  const awayName = item.teams?.away?.name || "Away";

  // Standings cached 6h (one call per league+season across every fixture in that league).
  // API-Football Free plan restricts standings to seasons 2022–2024; skip 2025+ on Free tier to save quota.
  let standing = [];
  const afSt = getApiFootballStatus();
  const standingsAllowed = !(afSt.plan === "free" && Number(season) > 2024);
  if (lgId && season && standingsAllowed) {
    try {
      const stRes = await apiFootballFetch(
        "standings",
        { league: lgId, season },
        { ttlMs: 6 * 60 * 60 * 1000 }
      );
      standing = mapStandingsToAzazaShape(stRes.data);
    } catch {
      standing = [];
    }
  }

  // Odds: reuse cached bulk daily odds first; only fetch /odds?fixture= if missing & quota headroom > 20
  let oddsRaw = getCachedOddsForFixture(matchId);
  if (!oddsRaw || Object.keys(oddsRaw).length === 0) {
    const st = getApiFootballStatus();
    if (st.remainingToday > 20) {
      try {
        const oRes = await apiFootballFetch(
          "odds",
          { fixture: String(matchId), bookmaker: 8 },
          { ttlMs: 2 * 60 * 60 * 1000 }
        );
        const tmp = new Map();
        ingestOddsResponseIntoMap(oRes.data?.response, tmp);
        oddsRaw = tmp.get(String(matchId)) || {};
      } catch {
        oddsRaw = {};
      }
    } else {
      oddsRaw = {};
    }
  }

  const snap = getLatestTeamHistoriesSnapshot();
  const baseRaw = mapApiFixtureToRaw(item, oddsRaw, snap);
  const h2h = buildLocalH2hBlock(homeName, awayName);
  const ev = mapEventsToAzazaShape(item);
  const lu = mapLineupsToAzazaShape(item);
  const stats = mapStatisticsToAzazaShape(item);

  const raw = {
    ...baseRaw,
    match_hometeam_system: lu.homeFormation,
    match_awayteam_system: lu.awayFormation,
    lineup: lu.lineup,
    statistics: stats,
    goalscorer: ev.goalscorer,
    cards: ev.cards,
    substitutions: ev.substitutions,
    standing,
    h2h,
  };

  const match = normalizeFn(raw, true);
  return { raw, match };
}

export async function fetchApiFootballLeagues() {
  const res = await apiFootballFetch(
    "leagues",
    { current: "true" },
    { ttlMs: 24 * 60 * 60 * 1000 }
  );
  const list = Array.isArray(res.data?.response) ? res.data.response : [];
  return list
    .filter((item) => item?.league?.id)
    .map((item) => {
      const lg = item.league;
      const co = item.country || {};
      const sInfo = Array.isArray(item.seasons) ? item.seasons[0] : null;
      const idStr = String(lg.id);
      const stars = leagueStars(idStr);
      return {
        id: idStr,
        countryId: String(co.code || co.name || ""),
        countryName: co.name || "International",
        countryCode: (co.code || co.name || "INT").slice(0, 2).toUpperCase(),
        countryLogo: co.flag || "",
        leagueLogo: lg.logo || "",
        name: lg.name || "League",
        season: sInfo?.year ? `${sInfo.year}/${Number(sInfo.year) + 1}` : "2026/2027",
        starRating: stars,
        isFeatured: FEATURED_LEAGUE_IDS.has(idStr),
      };
    });
}
