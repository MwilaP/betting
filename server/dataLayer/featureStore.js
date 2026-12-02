import { db } from "../db.js";
import { normalizeName, resolveCompetition, resolveTeam, upsertCanonicalFixture } from "./entityMapper.js";

/**
 * Strict minimum prior matches required before a rolling window bucket is valid.
 * Eliminates the 87% small-sample masquerading bug where 2-game teams were treated as L10/L15.
 */
export const MIN_WINDOW_SAMPLES = {
  l3: 3,
  l5: 5,
  l10: 8,
  l15: 12,
  season: 6,
};

export const PERIODS = [
  { id: "l3", label: "Last 3 matches", short: "L3", n: 3 },
  { id: "l5", label: "Last 5 matches", short: "L5", n: 5 },
  { id: "l10", label: "Last 10 matches", short: "L10", n: 10 },
  { id: "l15", label: "Last 15 matches", short: "L15", n: 15 },
  { id: "season", label: "Season", short: "Season", n: 999 },
];

let cachedVectors = null;
let cachedTeamHist = null;
let generationToken = 0;

export function invalidateFeatureStore() {
  generationToken++;
  cachedVectors = null;
  cachedTeamHist = null;
}

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function pct(num, den) {
  if (!den) return 0;
  return Math.round((num / den) * 100);
}

/**
 * One-time automatic migration: ensure any rows already sitting in historical_matches
 * are mirrored into the canonical unified fixtures table without altering existing data.
 */
export function ensureUnifiedFixturesBootstrapped() {
  const fixCount = db.prepare("SELECT COUNT(*) AS c FROM fixtures WHERE status = 'finished'").get()?.c || 0;
  const histCount = db.prepare("SELECT COUNT(*) AS c FROM historical_matches").get()?.c || 0;
  if (histCount === 0 || fixCount >= histCount) return 0;

  const rows = db
    .prepare(
      "SELECT * FROM historical_matches WHERE home_score IS NOT NULL AND away_score IS NOT NULL ORDER BY match_date ASC"
    )
    .all();

  let migrated = 0;
  db.exec("BEGIN");
  try {
    for (const m of rows) {
      const src = m.source === "kaggle" ? "kaggle" : m.source === "csv" ? "csv" : "azazasport";
      const compCid = resolveCompetition({
        provider: src,
        externalId: String(m.league_id || m.league_name || "misc"),
        name: m.league_name || "League",
        country: m.country_name || "",
      });
      const homeCid = resolveTeam({
        provider: src,
        externalId: normalizeName(m.home_team) || m.home_team,
        name: m.home_team,
        country: m.country_name || "",
      });
      const awayCid = resolveTeam({
        provider: src,
        externalId: normalizeName(m.away_team) || m.away_team,
        name: m.away_team,
        country: m.country_name || "",
      });
      upsertCanonicalFixture({
        provider: src,
        externalId: String(m.id),
        matchDate: m.match_date,
        season: m.season || "",
        competitionId: compCid,
        competitionName: m.league_name || "",
        countryName: m.country_name || "",
        homeTeamId: homeCid,
        awayTeamId: awayCid,
        homeTeamName: m.home_team,
        awayTeamName: m.away_team,
        homeScore: m.home_score,
        awayScore: m.away_score,
        htHomeScore: m.ht_home_score,
        htAwayScore: m.ht_away_score,
        status: "finished",
        rawStatus: "FT",
      });
      migrated++;
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  }
  return migrated;
}

export function classifyOppTier(oppPpg, ownPpg, oppPos = null) {
  if (oppPos !== null && oppPos !== undefined) {
    const pos = Number(oppPos);
    if (Number.isFinite(pos) && pos > 0) {
      if (pos <= 6) return "top";
      if (pos >= 14) return "bottom";
      return "similar";
    }
  }
  if (oppPpg === null || oppPpg === undefined) return "similar";
  if (oppPpg >= 1.75) return "top";
  if (oppPpg <= 1.05) return "bottom";
  if (Math.abs(oppPpg - (ownPpg ?? 1.35)) <= 0.35) return "similar";
  return oppPpg > (ownPpg ?? 1.35) ? "top" : "bottom";
}

/**
 * Compute team rolling period stats WITHOUT silent fallbacks:
 * - Returns null if history length is below strict MIN_WINDOW_SAMPLES[windowKey].
 * - Returns null for venue splits when < 2 prior venue games exist.
 * - Returns null for opponent-tier splits when < 2 prior games in that tier exist.
 * - Returns null for extended stats (shots on target, corners, cards, 1H goals, player share)
 *   unless at least 3 non-null prior observations exist (NEVER defaults missing stats to 0).
 */
export function computeTeamPeriodStats(history, periodN, targetVenue, windowKey = "l10") {
  const minReq = MIN_WINDOW_SAMPLES[windowKey] ?? 3;
  if (!Array.isArray(history) || history.length < minReq) return null;

  const slice = history.slice(-periodN);
  const n = slice.length;
  if (n < minReq) return null;

  let pts = 0, wins = 0, draws = 0, losses = 0;
  let scored = 0, conceded = 0, totalGoals = 0;
  let o05 = 0, o15 = 0, o25 = 0, o35 = 0, u15 = 0, u25 = 0;
  let btts = 0, cs = 0, fts = 0;

  let vN = 0, vPts = 0, vWins = 0, vScored = 0, vConceded = 0, vO25 = 0, vBtts = 0;
  let topN = 0, topPts = 0, botN = 0, botPts = 0, simN = 0, simPts = 0;

  // Data-gated extended counters (never treat null as 0!)
  let htN = 0, htGoals = 0, htO05 = 0;
  let shN = 0, shSum = 0;
  let sotN = 0, sotSum = 0;
  let corN = 0, corSum = 0;
  let flN = 0, flSum = 0;
  let crdN = 0, crdSum = 0;
  let pgiN = 0, pgiSum = 0;

  const totalsArr = [];

  for (const g of slice) {
    const gp = g.scored > g.conceded ? 3 : g.scored === g.conceded ? 1 : 0;
    pts += gp;
    if (gp === 3) wins++;
    else if (gp === 1) draws++;
    else losses++;

    scored += g.scored;
    conceded += g.conceded;
    const tot = g.scored + g.conceded;
    totalGoals += tot;
    totalsArr.push(tot);

    if (tot >= 1) o05++;
    if (tot >= 2) o15++;
    if (tot >= 3) o25++;
    if (tot >= 4) o35++;
    if (tot <= 1) u15++;
    if (tot <= 2) u25++;
    if (g.scored > 0 && g.conceded > 0) btts++;
    if (g.conceded === 0) cs++;
    if (g.scored === 0) fts++;

    if (g.venue === targetVenue) {
      vN++;
      vPts += gp;
      if (gp === 3) vWins++;
      vScored += g.scored;
      vConceded += g.conceded;
      if (tot >= 3) vO25++;
      if (g.scored > 0 && g.conceded > 0) vBtts++;
    }

    if (g.oppTier === "top") {
      topN++;
      topPts += gp;
    } else if (g.oppTier === "bottom") {
      botN++;
      botPts += gp;
    } else if (g.oppTier === "similar") {
      simN++;
      simPts += gp;
    }

    if (g.htTotal !== null && g.htTotal !== undefined) {
      htN++;
      htGoals += g.htTotal;
      if (g.htTotal >= 1) htO05++;
    }
    if (g.shotsTotal !== null && g.shotsTotal !== undefined) {
      shN++;
      shSum += g.shotsTotal;
    }
    if (g.shotsOnTarget !== null && g.shotsOnTarget !== undefined) {
      sotN++;
      sotSum += g.shotsOnTarget;
    }
    if (g.corners !== null && g.corners !== undefined) {
      corN++;
      corSum += g.corners;
    }
    if (g.fouls !== null && g.fouls !== undefined) {
      flN++;
      flSum += g.fouls;
    }
    if (g.cards !== null && g.cards !== undefined) {
      crdN++;
      crdSum += g.cards;
    }
    if (g.topPlayerShare !== null && g.topPlayerShare !== undefined) {
      pgiN++;
      pgiSum += g.topPlayerShare;
    }
  }

  const meanTot = totalGoals / n;
  const variance = totalsArr.reduce((acc, v) => acc + (v - meanTot) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);

  let winStreak = 0;
  for (let i = slice.length - 1; i >= 0 && slice[i].scored > slice[i].conceded; i--) winStreak++;
  let lossStreak = 0;
  for (let i = slice.length - 1; i >= 0 && slice[i].scored < slice[i].conceded; i--) lossStreak++;
  let unbeatenStreak = 0;
  for (let i = slice.length - 1; i >= 0 && slice[i].scored >= slice[i].conceded; i--) unbeatenStreak++;

  const extMin = Math.min(3, minReq);

  return {
    sample: n,
    ppg: round2(pts / n),
    win_pct: pct(wins, n),
    draw_pct: pct(draws, n),
    loss_pct: pct(losses, n),
    avg_scored: round2(scored / n),
    avg_conceded: round2(conceded / n),
    avg_total_goals: round2(meanTot),
    over_05_pct: pct(o05, n),
    over_15_pct: pct(o15, n),
    over_25_pct: pct(o25, n),
    over_35_pct: pct(o35, n),
    under_15_pct: pct(u15, n),
    under_25_pct: pct(u25, n),
    btts_pct: pct(btts, n),
    clean_sheet_pct: pct(cs, n),
    failed_to_score_pct: pct(fts, n),

    // Strict venue splits — return NULL when < 2 venue matches exist
    venue_ppg: vN >= 2 ? round2(vPts / vN) : null,
    venue_win_pct: vN >= 2 ? pct(vWins, vN) : null,
    venue_avg_scored: vN >= 2 ? round2(vScored / vN) : null,
    venue_avg_conceded: vN >= 2 ? round2(vConceded / vN) : null,
    venue_over_25_pct: vN >= 2 ? pct(vO25, vN) : null,
    venue_btts_pct: vN >= 2 ? pct(vBtts, vN) : null,

    // Strict opponent-strength splits — return NULL when < 2 tier matches exist
    vs_top_ppg: topN >= 2 ? round2(topPts / topN) : null,
    vs_bottom_ppg: botN >= 2 ? round2(botPts / botN) : null,
    vs_similar_ppg: simN >= 2 ? round2(simPts / simN) : null,

    // Consistency & streaks
    goals_std_dev: round2(stdDev),
    scoring_consistency_pct: pct(n - fts, n),
    clean_sheet_consistency_pct: pct(cs, n),
    win_streak: winStreak,
    loss_streak: lossStreak,
    unbeaten_streak: unbeatenStreak,

    // Data-gated extended metrics (NULL when underlying source lacks coverage)
    avg_ht_goals: htN >= extMin ? round2(htGoals / htN) : null,
    ht_over_05_pct: htN >= extMin ? pct(htO05, htN) : null,
    avg_shots_total: shN >= extMin ? round2(shSum / shN) : null,
    avg_shots_on_target: sotN >= extMin ? round2(sotSum / sotN) : null,
    avg_corners: corN >= extMin ? round2(corSum / corN) : null,
    avg_fouls: flN >= extMin ? round2(flSum / flN) : null,
    avg_cards: crdN >= extMin ? round2(crdSum / crdN) : null,
    player_goal_involvement_pct: pgiN >= extMin ? Math.round(pgiSum / pgiN) : null,
  };
}

export function buildMatchFeatureVector(homeHist, awayHist) {
  const home = {};
  const away = {};
  const combined = {};

  for (const p of PERIODS) {
    const hs = computeTeamPeriodStats(homeHist, p.n, "H", p.id);
    const as = computeTeamPeriodStats(awayHist, p.n, "A", p.id);
    home[p.id] = hs;
    away[p.id] = as;

    if (hs && as) {
      const hAttack = hs.venue_avg_scored ?? hs.avg_scored;
      const hDef = hs.venue_avg_conceded ?? hs.avg_conceded;
      const aAttack = as.venue_avg_scored ?? as.avg_scored;
      const aDef = as.venue_avg_conceded ?? as.avg_conceded;
      const expectedGoalsBlend = round2(((hAttack + aDef) / 2 + (aAttack + hDef) / 2));

      const venuePpgDiff =
        hs.venue_ppg !== null && as.venue_ppg !== null ? round2(hs.venue_ppg - as.venue_ppg) : null;

      combined[p.id] = {
        combined_avg_goals: round2((hs.avg_total_goals + as.avg_total_goals) / 2),
        expected_goals_blend: expectedGoalsBlend,
        combined_btts_avg: Math.round((hs.btts_pct + as.btts_pct) / 2),
        combined_over_25_avg: Math.round((hs.over_25_pct + as.over_25_pct) / 2),
        combined_over_15_avg: Math.round((hs.over_15_pct + as.over_15_pct) / 2),
        combined_under_25_avg: Math.round((hs.under_25_pct + as.under_25_pct) / 2),
        ppg_diff: round2(hs.ppg - as.ppg),
        venue_ppg_diff: venuePpgDiff,
        home_attack_vs_away_def: round2((hs.avg_scored + as.avg_conceded) / 2),
        away_attack_vs_home_def: round2((as.avg_scored + hs.avg_conceded) / 2),
        combined_std_dev: round2((hs.goals_std_dev + as.goals_std_dev) / 2),
      };
    } else {
      combined[p.id] = null;
    }
  }

  return { home, away, combined };
}

function teamPpgBefore(hist) {
  const slice = hist.slice(-10);
  if (!slice.length) return 1.35;
  let pts = 0;
  for (const g of slice) pts += g.scored > g.conceded ? 3 : g.scored === g.conceded ? 1 : 0;
  return pts / slice.length;
}

/**
 * Load all finished canonical fixtures chronologically, join nullable fixture_stats
 * and player_appearances goal-involvement summaries, and build zero-leakage feature vectors.
 */
export function getUnifiedFeatureVectors() {
  ensureUnifiedFixturesBootstrapped();
  const count = db.prepare("SELECT COUNT(*) AS c FROM fixtures WHERE status = 'finished' AND home_score IS NOT NULL").get()?.c || 0;
  if (cachedVectors && cachedVectors.gen === generationToken && cachedVectors.count === count) {
    return cachedVectors.vectors;
  }

  const rows = db
    .prepare(`
      SELECT
        f.*,
        fs_h.shots_total AS h_shots,
        fs_h.shots_on_target AS h_sot,
        fs_h.corners AS h_corners,
        fs_h.fouls AS h_fouls,
        fs_h.yellow_cards AS h_yc,
        fs_h.red_cards AS h_rc,
        fs_a.shots_total AS a_shots,
        fs_a.shots_on_target AS a_sot,
        fs_a.corners AS a_corners,
        fs_a.fouls AS a_fouls,
        fs_a.yellow_cards AS a_yc,
        fs_a.red_cards AS a_rc
      FROM fixtures f
      LEFT JOIN fixture_stats fs_h ON fs_h.fixture_id = f.id AND fs_h.side = 'home'
      LEFT JOIN fixture_stats fs_a ON fs_a.fixture_id = f.id AND fs_a.side = 'away'
      WHERE f.status = 'finished' AND f.home_score IS NOT NULL AND f.away_score IS NOT NULL
      ORDER BY f.match_date ASC, f.id ASC
    `)
    .all();

  // Optional player goal-involvement lookup (max goals+assists share per fixture/team)
  const pAppRows = db
    .prepare(`
      SELECT fixture_id, team_id, MAX(goals + assists) AS top_contrib
      FROM player_appearances
      GROUP BY fixture_id, team_id
    `)
    .all();
  const topContribMap = new Map();
  for (const pa of pAppRows) {
    topContribMap.set(`${pa.fixture_id}|${pa.team_id}`, Number(pa.top_contrib) || 0);
  }

  const teamHistoryById = new Map();
  const teamHistoryByName = new Map();
  const latestPpgByTeamName = new Map();
  const vectors = [];

  for (const m of rows) {
    const hKey = m.home_team_id;
    const aKey = m.away_team_id;
    const hHist = teamHistoryById.get(hKey) || [];
    const aHist = teamHistoryById.get(aKey) || [];

    // Zero-leakage pre-match vector computed STRICTLY before appending m
    if (hHist.length >= 3 && aHist.length >= 3) {
      vectors.push({
        id: m.id,
        matchDate: m.match_date,
        season: m.season || "",
        leagueId: m.competition_id,
        leagueName: m.competition_name,
        homeTeam: m.home_team_name,
        awayTeam: m.away_team_name,
        homeScore: m.home_score,
        awayScore: m.away_score,
        homePriorGames: hHist.length,
        awayPriorGames: aHist.length,
        hasMatchStats: Boolean(m.has_match_stats),
        features: buildMatchFeatureVector(hHist, aHist),
      });
    }

    const hPpg = teamPpgBefore(hHist);
    const aPpg = teamPpgBefore(aHist);
    const htTotal =
      m.ht_home_score !== null && m.ht_away_score !== null
        ? Number(m.ht_home_score) + Number(m.ht_away_score)
        : null;

    const hCards =
      m.h_yc !== null && m.h_yc !== undefined ? Number(m.h_yc) + (Number(m.h_rc) || 0) : null;
    const aCards =
      m.a_yc !== null && m.a_yc !== undefined ? Number(m.a_yc) + (Number(m.a_rc) || 0) : null;

    const hTop = topContribMap.get(`${m.id}|${hKey}`);
    const aTop = topContribMap.get(`${m.id}|${aKey}`);
    const hShare =
      hTop !== undefined ? (m.home_score > 0 ? Math.min(100, Math.round((hTop / m.home_score) * 100)) : 0) : null;
    const aShare =
      aTop !== undefined ? (m.away_score > 0 ? Math.min(100, Math.round((aTop / m.away_score) * 100)) : 0) : null;

    const hRecord = {
      date: m.match_date,
      league: m.competition_name,
      opponent: m.away_team_name,
      venue: "H",
      scored: m.home_score,
      conceded: m.away_score,
      totalGoals: m.home_score + m.away_score,
      htTotal,
      htScored: m.ht_home_score,
      btts: m.home_score > 0 && m.away_score > 0,
      cleanSheet: m.away_score === 0,
      won: m.home_score > m.away_score,
      unbeaten: m.home_score >= m.away_score,
      shotsTotal: m.h_shots ?? null,
      shotsOnTarget: m.h_sot ?? null,
      corners: m.h_corners ?? null,
      fouls: m.h_fouls ?? null,
      cards: hCards,
      topPlayerShare: hShare,
      oppTier: classifyOppTier(aPpg, hPpg, m.away_position),
    };

    const aRecord = {
      date: m.match_date,
      league: m.competition_name,
      opponent: m.home_team_name,
      venue: "A",
      scored: m.away_score,
      conceded: m.home_score,
      totalGoals: m.home_score + m.away_score,
      htTotal,
      htScored: m.ht_away_score,
      btts: m.home_score > 0 && m.away_score > 0,
      cleanSheet: m.home_score === 0,
      won: m.away_score > m.home_score,
      unbeaten: m.away_score >= m.home_score,
      shotsTotal: m.a_shots ?? null,
      shotsOnTarget: m.a_sot ?? null,
      corners: m.a_corners ?? null,
      fouls: m.a_fouls ?? null,
      cards: aCards,
      topPlayerShare: aShare,
      oppTier: classifyOppTier(hPpg, aPpg, m.home_position),
    };

    hHist.push(hRecord);
    aHist.push(aRecord);
    if (hHist.length > 35) hHist.shift();
    if (aHist.length > 35) aHist.shift();

    teamHistoryById.set(hKey, hHist);
    teamHistoryById.set(aKey, aHist);
    const hn = normalizeName(m.home_team_name);
    const an = normalizeName(m.away_team_name);
    if (hn) {
      teamHistoryByName.set(hn, hHist);
      latestPpgByTeamName.set(hn, teamPpgBefore(hHist));
    }
    if (an) {
      teamHistoryByName.set(an, aHist);
      latestPpgByTeamName.set(an, teamPpgBefore(aHist));
    }
  }

  cachedVectors = { gen: generationToken, count, vectors };
  cachedTeamHist = { gen: generationToken, count, byId: teamHistoryById, byName: teamHistoryByName, ppgByName: latestPpgByTeamName };
  return vectors;
}

/**
 * Persist compact L5/L10 precomputed rolling summaries for recent fixtures so UI/health reporting
 * tracks materialized feature count cleanly.
 */
export function rebuildRollingFeaturesMaterialized(limitRecent = 2500) {
  const vectors = getUnifiedFeatureVectors();
  const slice = vectors.slice(-limitRecent);
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO team_rolling_features (
      fixture_id, team_id, side, match_date, window_key, sample_size, features_json, computed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(fixture_id, side, window_key) DO UPDATE SET
      sample_size = excluded.sample_size,
      features_json = excluded.features_json,
      computed_at = excluded.computed_at
  `);

  let written = 0;
  db.exec("BEGIN");
  try {
    for (const v of slice) {
      for (const wk of ["l5", "l10"]) {
        if (v.features.home?.[wk]) {
          stmt.run(v.id, v.homeTeam, "home", v.matchDate, wk, v.features.home[wk].sample, JSON.stringify(v.features.home[wk]), now);
          written++;
        }
        if (v.features.away?.[wk]) {
          stmt.run(v.id, v.awayTeam, "away", v.matchDate, wk, v.features.away[wk].sample, JSON.stringify(v.features.away[wk]), now);
          written++;
        }
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  }
  return written;
}

export function getLatestTeamHistoriesSnapshot() {
  getUnifiedFeatureVectors();
  return cachedTeamHist || { byId: new Map(), byName: new Map(), ppgByName: new Map() };
}
