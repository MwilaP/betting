import crypto from "node:crypto";
import { db } from "./db.js";
import { dateOffset, fetchUpstreamGames, fetchUpstreamRawGameDetail } from "./upstream.js";
import {
  MIN_WINDOW_SAMPLES,
  PERIODS,
  buildMatchFeatureVector,
  classifyOppTier,
  computeTeamPeriodStats,
  getLatestTeamHistoriesSnapshot,
  getUnifiedFeatureVectors,
  invalidateFeatureStore,
} from "./dataLayer/featureStore.js";
import { normalizeName } from "./dataLayer/entityMapper.js";
import { getDataHealthReport } from "./dataLayer/dataValidator.js";
import { isApiFootballLiveEnabled } from "./dataLayer/apiFootballProvider.js";

export const OBJECTIVES = [
  // Match Result
  {
    id: "home_win",
    group: "Match Result",
    label: "Home Win (1)",
    shortLabel: "HOME WIN (1)",
    market: "1X2",
    pick: "1 (Home)",
    oddKey: "odd_1",
    probKey: "prob_HW",
    evaluate: (hs, as) => hs > as,
  },
  {
    id: "draw",
    group: "Match Result",
    label: "Draw (X)",
    shortLabel: "DRAW (X)",
    market: "1X2",
    pick: "X (Draw)",
    oddKey: "odd_x",
    probKey: "prob_D",
    evaluate: (hs, as) => hs === as,
  },
  {
    id: "away_win",
    group: "Match Result",
    label: "Away Win (2)",
    shortLabel: "AWAY WIN (2)",
    market: "1X2",
    pick: "2 (Away)",
    oddKey: "odd_2",
    probKey: "prob_AW",
    evaluate: (hs, as) => as > hs,
  },
  {
    id: "double_chance_1x",
    group: "Match Result",
    label: "Double Chance 1X",
    shortLabel: "DOUBLE CHANCE 1X",
    market: "Double Chance",
    pick: "1X",
    oddKey: "odd_1x",
    probKey: "prob_HW_D",
    evaluate: (hs, as) => hs >= as,
  },
  {
    id: "double_chance_x2",
    group: "Match Result",
    label: "Double Chance X2",
    shortLabel: "DOUBLE CHANCE X2",
    market: "Double Chance",
    pick: "X2",
    oddKey: "odd_x2",
    probKey: "prob_AW_D",
    evaluate: (hs, as) => as >= hs,
  },
  {
    id: "dnb_home",
    group: "Match Result",
    label: "Draw No Bet — Home",
    shortLabel: "DNB HOME",
    market: "Draw No Bet",
    pick: "DNB Home",
    oddKey: "wi_1",
    probKey: "prob_w1",
    evaluate: (hs, as) => (hs === as ? null : hs > as),
  },
  {
    id: "dnb_away",
    group: "Match Result",
    label: "Draw No Bet — Away",
    shortLabel: "DNB AWAY",
    market: "Draw No Bet",
    pick: "DNB Away",
    oddKey: "wi_2",
    probKey: "prob_w2",
    evaluate: (hs, as) => (hs === as ? null : as > hs),
  },

  // Goals
  {
    id: "over_05",
    group: "Goals",
    label: "Over 0.5 Goals",
    shortLabel: "OVER 0.5 GOALS",
    market: "Over/Under",
    pick: "Over 0.5",
    oddKey: "o/u_over_+0.5",
    probKey: "prob_O_0",
    evaluate: (hs, as) => hs + as >= 1,
  },
  {
    id: "over_15",
    group: "Goals",
    label: "Over 1.5 Goals",
    shortLabel: "OVER 1.5 GOALS",
    market: "Over/Under",
    pick: "Over 1.5",
    oddKey: "o/u_over_+1.5",
    probKey: "prob_O_1",
    evaluate: (hs, as) => hs + as >= 2,
  },
  {
    id: "over_25",
    group: "Goals",
    label: "Over 2.5 Goals",
    shortLabel: "OVER 2.5 GOALS",
    market: "Over/Under",
    pick: "Over 2.5",
    oddKey: "o/u_over_+2.5",
    probKey: "prob_O",
    evaluate: (hs, as) => hs + as >= 3,
  },
  {
    id: "over_35",
    group: "Goals",
    label: "Over 3.5 Goals",
    shortLabel: "OVER 3.5 GOALS",
    market: "Over/Under",
    pick: "Over 3.5",
    oddKey: "o/u_over_+3.5",
    probKey: "prob_O_3",
    evaluate: (hs, as) => hs + as >= 4,
  },
  {
    id: "under_15",
    group: "Goals",
    label: "Under 1.5 Goals",
    shortLabel: "UNDER 1.5 GOALS",
    market: "Over/Under",
    pick: "Under 1.5",
    oddKey: "o/u_under_+1.5",
    probKey: "prob_U_1",
    evaluate: (hs, as) => hs + as <= 1,
  },
  {
    id: "under_25",
    group: "Goals",
    label: "Under 2.5 Goals",
    shortLabel: "UNDER 2.5 GOALS",
    market: "Over/Under",
    pick: "Under 2.5",
    oddKey: "o/u_under_+2.5",
    probKey: "prob_U",
    evaluate: (hs, as) => hs + as <= 2,
  },
  {
    id: "under_35",
    group: "Goals",
    label: "Under 3.5 Goals",
    shortLabel: "UNDER 3.5 GOALS",
    market: "Over/Under",
    pick: "Under 3.5",
    oddKey: "o/u_under_+3.5",
    probKey: "prob_U_3",
    evaluate: (hs, as) => hs + as <= 3,
  },

  // BTTS
  {
    id: "btts_yes",
    group: "BTTS",
    label: "BTTS Yes",
    shortLabel: "BTTS YES",
    market: "BTTS",
    pick: "BTTS Yes",
    oddKey: "bts_yes",
    probKey: "prob_bts",
    evaluate: (hs, as) => hs > 0 && as > 0,
  },
  {
    id: "btts_no",
    group: "BTTS",
    label: "BTTS No",
    shortLabel: "BTTS NO",
    market: "BTTS",
    pick: "BTTS No",
    oddKey: "bts_no",
    probKey: "prob_ots",
    evaluate: (hs, as) => hs === 0 || as === 0,
  },

  // Team Goals
  {
    id: "home_over_05",
    group: "Team Goals",
    label: "Home Team Over 0.5",
    shortLabel: "HOME OVER 0.5",
    market: "Team Goals",
    pick: "Home Over 0.5",
    oddKey: null,
    probKey: null,
    evaluate: (hs) => hs >= 1,
  },
  {
    id: "home_over_15",
    group: "Team Goals",
    label: "Home Team Over 1.5",
    shortLabel: "HOME OVER 1.5",
    market: "Team Goals",
    pick: "Home Over 1.5",
    oddKey: null,
    probKey: null,
    evaluate: (hs) => hs >= 2,
  },
  {
    id: "away_over_05",
    group: "Team Goals",
    label: "Away Team Over 0.5",
    shortLabel: "AWAY OVER 0.5",
    market: "Team Goals",
    pick: "Away Over 0.5",
    oddKey: null,
    probKey: null,
    evaluate: (_hs, as) => as >= 1,
  },
  {
    id: "away_over_15",
    group: "Team Goals",
    label: "Away Team Over 1.5",
    shortLabel: "AWAY OVER 1.5",
    market: "Team Goals",
    pick: "Away Over 1.5",
    oddKey: null,
    probKey: null,
    evaluate: (_hs, as) => as >= 2,
  },
];

export const STAT_CATALOG = {
  team: [
    // Form
    { id: "ppg", group: "Form", label: "Points Per Game (PPG)", kind: "decimal", unit: "pts", defaultVal: 1.8, step: 0.1, min: 0, max: 3 },
    { id: "win_pct", group: "Form", label: "Win %", kind: "pct", unit: "%", defaultVal: 55, step: 5, min: 0, max: 100 },
    { id: "draw_pct", group: "Form", label: "Draw %", kind: "pct", unit: "%", defaultVal: 30, step: 5, min: 0, max: 100 },
    { id: "loss_pct", group: "Form", label: "Loss %", kind: "pct", unit: "%", defaultVal: 40, step: 5, min: 0, max: 100 },

    // Goals
    { id: "avg_scored", group: "Goals", label: "Average Goals Scored", kind: "decimal", unit: "", defaultVal: 1.5, step: 0.1, min: 0, max: 5 },
    { id: "avg_conceded", group: "Goals", label: "Average Goals Conceded", kind: "decimal", unit: "", defaultVal: 1.3, step: 0.1, min: 0, max: 5 },
    { id: "avg_total_goals", group: "Goals", label: "Average Match Goals", kind: "decimal", unit: "", defaultVal: 2.7, step: 0.1, min: 0, max: 7 },
    { id: "over_05_pct", group: "Goals", label: "Over 0.5 %", kind: "pct", unit: "%", defaultVal: 85, step: 5, min: 0, max: 100 },
    { id: "over_15_pct", group: "Goals", label: "Over 1.5 %", kind: "pct", unit: "%", defaultVal: 70, step: 5, min: 0, max: 100 },
    { id: "over_25_pct", group: "Goals", label: "Over 2.5 %", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "over_35_pct", group: "Goals", label: "Over 3.5 %", kind: "pct", unit: "%", defaultVal: 40, step: 5, min: 0, max: 100 },
    { id: "under_15_pct", group: "Goals", label: "Under 1.5 %", kind: "pct", unit: "%", defaultVal: 40, step: 5, min: 0, max: 100 },
    { id: "under_25_pct", group: "Goals", label: "Under 2.5 %", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "btts_pct", group: "Goals", label: "BTTS %", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "clean_sheet_pct", group: "Goals", label: "Clean Sheets %", kind: "pct", unit: "%", defaultVal: 40, step: 5, min: 0, max: 100 },
    { id: "failed_to_score_pct", group: "Goals", label: "Failed to Score %", kind: "pct", unit: "%", defaultVal: 30, step: 5, min: 0, max: 100 },

    // Home / Away venue splits
    { id: "venue_ppg", group: "Home / Away Split", label: "Venue PPG (Home/Away)", kind: "decimal", unit: "pts", defaultVal: 1.8, step: 0.1, min: 0, max: 3 },
    { id: "venue_win_pct", group: "Home / Away Split", label: "Venue Win %", kind: "pct", unit: "%", defaultVal: 55, step: 5, min: 0, max: 100 },
    { id: "venue_avg_scored", group: "Home / Away Split", label: "Venue Goals Scored", kind: "decimal", unit: "", defaultVal: 1.6, step: 0.1, min: 0, max: 5 },
    { id: "venue_avg_conceded", group: "Home / Away Split", label: "Venue Goals Conceded", kind: "decimal", unit: "", defaultVal: 1.2, step: 0.1, min: 0, max: 5 },
    { id: "venue_over_25_pct", group: "Home / Away Split", label: "Venue Over 2.5 %", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "venue_btts_pct", group: "Home / Away Split", label: "Venue BTTS %", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },

    // Opponent Strength
    { id: "vs_top_ppg", group: "Opponent Strength", label: "PPG vs Top Teams", kind: "decimal", unit: "pts", defaultVal: 1.3, step: 0.1, min: 0, max: 3 },
    { id: "vs_bottom_ppg", group: "Opponent Strength", label: "PPG vs Bottom Teams", kind: "decimal", unit: "pts", defaultVal: 2.0, step: 0.1, min: 0, max: 3 },
    { id: "vs_similar_ppg", group: "Opponent Strength", label: "PPG vs Similar Ranked", kind: "decimal", unit: "pts", defaultVal: 1.5, step: 0.1, min: 0, max: 3 },

    // Consistency & Streaks
    { id: "goals_std_dev", group: "Consistency & Streaks", label: "Goals Std Deviation", kind: "decimal", unit: "", defaultVal: 1.2, step: 0.1, min: 0, max: 4 },
    { id: "scoring_consistency_pct", group: "Consistency & Streaks", label: "Goal-Scoring Consistency %", kind: "pct", unit: "%", defaultVal: 75, step: 5, min: 0, max: 100 },
    { id: "clean_sheet_consistency_pct", group: "Consistency & Streaks", label: "Clean-Sheet Consistency %", kind: "pct", unit: "%", defaultVal: 40, step: 5, min: 0, max: 100 },
    { id: "win_streak", group: "Consistency & Streaks", label: "Current Win Streak", kind: "int", unit: "g", defaultVal: 2, step: 1, min: 0, max: 15 },
    { id: "loss_streak", group: "Consistency & Streaks", label: "Current Losing Streak", kind: "int", unit: "g", defaultVal: 2, step: 1, min: 0, max: 15 },
    { id: "unbeaten_streak", group: "Consistency & Streaks", label: "Current Unbeaten Streak", kind: "int", unit: "g", defaultVal: 3, step: 1, min: 0, max: 20 },

    // Data-Gated Extended Metrics (Kaggle + Football-Data.co.uk)
    { id: "avg_ht_goals", group: "Extended (Data-Gated)", label: "1st-Half Match Goals Avg", kind: "decimal", unit: "", defaultVal: 1.2, step: 0.1, min: 0, max: 4 },
    { id: "ht_over_05_pct", group: "Extended (Data-Gated)", label: "1st-Half Over 0.5 %", kind: "pct", unit: "%", defaultVal: 70, step: 5, min: 0, max: 100 },
    { id: "avg_shots_total", group: "Extended (Data-Gated)", label: "Total Shots Avg (Football-Data)", kind: "decimal", unit: "", defaultVal: 13.0, step: 0.5, min: 0, max: 35 },
    { id: "avg_shots_on_target", group: "Extended (Data-Gated)", label: "Shots on Target Avg (Football-Data)", kind: "decimal", unit: "", defaultVal: 4.5, step: 0.3, min: 0, max: 15 },
    { id: "avg_corners", group: "Extended (Data-Gated)", label: "Corners Avg (Football-Data)", kind: "decimal", unit: "", defaultVal: 5.0, step: 0.5, min: 0, max: 15 },
    { id: "avg_fouls", group: "Extended (Data-Gated)", label: "Fouls Avg (Football-Data)", kind: "decimal", unit: "", defaultVal: 11.5, step: 0.5, min: 0, max: 30 },
    { id: "avg_cards", group: "Extended (Data-Gated)", label: "Team Cards Avg (Football-Data + Kaggle)", kind: "decimal", unit: "", defaultVal: 2.0, step: 0.2, min: 0, max: 8 },
    { id: "player_goal_involvement_pct", group: "Extended (Data-Gated)", label: "Top Player Goal Share % (Kaggle)", kind: "pct", unit: "%", defaultVal: 40, step: 5, min: 0, max: 100 },
  ],
  combined: [
    { id: "combined_avg_goals", group: "Combined Match", label: "Combined Average Goals", kind: "decimal", unit: "", defaultVal: 2.7, step: 0.1, min: 0, max: 7 },
    { id: "expected_goals_blend", group: "Combined Match", label: "Attack/Defense xGoals Blend", kind: "decimal", unit: "", defaultVal: 2.7, step: 0.1, min: 0, max: 7 },
    { id: "combined_over_25_avg", group: "Combined Match", label: "Combined Over 2.5 % Avg", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "combined_over_15_avg", group: "Combined Match", label: "Combined Over 1.5 % Avg", kind: "pct", unit: "%", defaultVal: 75, step: 5, min: 0, max: 100 },
    { id: "combined_under_25_avg", group: "Combined Match", label: "Combined Under 2.5 % Avg", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "combined_btts_avg", group: "Combined Match", label: "Combined BTTS % Avg", kind: "pct", unit: "%", defaultVal: 60, step: 5, min: 0, max: 100 },
    { id: "ppg_diff", group: "Combined Match", label: "PPG Difference (Home - Away)", kind: "decimal", unit: "pts", defaultVal: 0.6, step: 0.1, min: -3, max: 3 },
    { id: "venue_ppg_diff", group: "Combined Match", label: "Venue PPG Diff (Home - Away)", kind: "decimal", unit: "pts", defaultVal: 0.7, step: 0.1, min: -3, max: 3 },
    { id: "home_attack_vs_away_def", group: "Combined Match", label: "Home Attack + Away Conceded Avg", kind: "decimal", unit: "", defaultVal: 1.5, step: 0.1, min: 0, max: 5 },
    { id: "away_attack_vs_home_def", group: "Combined Match", label: "Away Attack + Home Conceded Avg", kind: "decimal", unit: "", defaultVal: 1.3, step: 0.1, min: 0, max: 5 },
    { id: "combined_std_dev", group: "Combined Match", label: "Combined Goals Std Dev", kind: "decimal", unit: "", defaultVal: 1.3, step: 0.1, min: 0, max: 4 },
  ],
};

export const STRATEGY_TEMPLATES = [
  {
    id: "goals_hunter",
    name: "Goals Hunter",
    description: "Find matches where both teams have strong goal-scoring and Over 2.5 profiles.",
    objective: "over_25",
    conditions: [
      { target: "home", stat: "over_25_pct", period: "l10", op: ">=", value: 60 },
      { target: "away", stat: "over_25_pct", period: "l10", op: ">=", value: 60 },
      { target: "combined", stat: "combined_avg_goals", period: "l10", op: ">=", value: 2.7 },
    ],
  },
  {
    id: "btts_hunter",
    name: "BTTS Hunter",
    description: "Find matches where both sides consistently score and concede.",
    objective: "btts_yes",
    conditions: [
      { target: "home", stat: "btts_pct", period: "l10", op: ">=", value: 60 },
      { target: "away", stat: "btts_pct", period: "l10", op: ">=", value: 60 },
      { target: "combined", stat: "combined_avg_goals", period: "l10", op: ">=", value: 2.5 },
    ],
  },
  {
    id: "home_strength",
    name: "Home Strength",
    description: "Find strong home teams playing weaker away opposition.",
    objective: "home_win",
    conditions: [
      { target: "home", stat: "ppg", period: "l10", op: ">=", value: 1.8 },
      { target: "away", stat: "ppg", period: "l10", op: "<=", value: 1.2 },
      { target: "combined", stat: "ppg_diff", period: "l10", op: ">=", value: 0.6 },
    ],
  },
  {
    id: "away_strength",
    name: "Away Strength",
    description: "Find strong away teams visiting vulnerable home sides.",
    objective: "away_win",
    conditions: [
      { target: "away", stat: "ppg", period: "l10", op: ">=", value: 1.7 },
      { target: "home", stat: "ppg", period: "l10", op: "<=", value: 1.2 },
      { target: "combined", stat: "ppg_diff", period: "l10", op: "<=", value: -0.5 },
    ],
  },
  {
    id: "unders_fortress",
    name: "Unders Fortress",
    description: "Find matches where both teams historically produce low-scoring contests.",
    objective: "under_25",
    conditions: [
      { target: "home", stat: "under_25_pct", period: "l10", op: ">=", value: 60 },
      { target: "away", stat: "under_25_pct", period: "l10", op: ">=", value: 60 },
      { target: "combined", stat: "combined_avg_goals", period: "l10", op: "<=", value: 2.3 },
    ],
  },
  {
    id: "high_confidence",
    name: "High Confidence",
    description: "Multi-factor high-consistency scoring profile targeting Over 1.5 Goals.",
    objective: "over_15",
    conditions: [
      { target: "home", stat: "over_15_pct", period: "l10", op: ">=", value: 75 },
      { target: "away", stat: "over_15_pct", period: "l10", op: ">=", value: 75 },
      { target: "home", stat: "scoring_consistency_pct", period: "l10", op: ">=", value: 75 },
      { target: "combined", stat: "combined_avg_goals", period: "l10", op: ">=", value: 2.6 },
    ],
  },
];

const OBJECTIVE_MAP = new Map(OBJECTIVES.map((o) => [o.id, o]));
const TEAM_STAT_MAP = new Map(STAT_CATALOG.team.map((s) => [s.id, s]));
const COMBINED_STAT_MAP = new Map(STAT_CATALOG.combined.map((s) => [s.id, s]));

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function pct(num, den) {
  if (!den) return 0;
  return Math.round((num / den) * 100);
}

function normTeamKey(name) {
  return String(name || "").trim().toLowerCase();
}

function intOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function deriveSeason(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ""));
  if (!m) return "2026/2027";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return mo >= 7 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
}

function statMetaFor(target, statId) {
  if (target === "combined") return COMBINED_STAT_MAP.get(statId) || COMBINED_STAT_MAP.get("combined_avg_goals");
  return TEAM_STAT_MAP.get(statId) || TEAM_STAT_MAP.get("over_25_pct");
}

// ---------- HISTORICAL DATABASE SYNC & KAGGLE CSV IMPORTER ----------

const UPSTREAM_BASE =
  process.env.UPSTREAM_API_BASE ||
  "https://www.azazasport.eu/clients/main/apps/ai1/appApi.php";

function invalidateFeatureCache() {
  invalidateFeatureStore();
}

function teamPpgBefore(hist) {
  const slice = (hist || []).slice(-10);
  if (!slice.length) return 1.35;
  let pts = 0;
  for (const g of slice) pts += g.scored > g.conceded ? 3 : g.scored === g.conceded ? 1 : 0;
  return pts / slice.length;
}

function upsertMatchesTx(rows) {
  if (!rows.length) return 0;
  const stmt = db.prepare(`
    INSERT INTO historical_matches (
      id, match_date, season, league_id, league_name, country_name,
      home_team, away_team, home_score, away_score, ht_home_score, ht_away_score,
      source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      match_date = excluded.match_date,
      season = excluded.season,
      league_id = excluded.league_id,
      league_name = excluded.league_name,
      country_name = excluded.country_name,
      home_team = excluded.home_team,
      away_team = excluded.away_team,
      home_score = excluded.home_score,
      away_score = excluded.away_score,
      ht_home_score = excluded.ht_home_score,
      ht_away_score = excluded.ht_away_score,
      imported_at = excluded.imported_at
  `);

  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    for (const r of rows) {
      stmt.run(
        r.id,
        r.matchDate,
        r.season || deriveSeason(r.matchDate),
        r.leagueId || "",
        r.leagueName || "",
        r.countryName || "",
        r.homeTeam,
        r.awayTeam,
        r.homeScore,
        r.awayScore,
        r.htHomeScore,
        r.htAwayScore,
        r.source || "upstream",
        now
      );
    }
    db.exec("COMMIT");
    return rows.length;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  }
}

async function fetchJsonSafe(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function extractRawFinishedGame(g, source = "upstream") {
  const hs = intOrNull(g.match_hometeam_score);
  const as = intOrNull(g.match_awayteam_score);
  if (hs === null || as === null) return null;
  const status = String(g.match_status || "").trim().toLowerCase();
  if (g.match_live === "1") return null;
  if (status && !/finish|ft|after|aet|pen/.test(status)) return null;
  if (!g.match_date || !g.match_hometeam_name || !g.match_awayteam_name) return null;

  return {
    id: String(g.match_id || `${g.match_date}:${g.match_hometeam_name}:${g.match_awayteam_name}`),
    matchDate: String(g.match_date).slice(0, 10),
    season: deriveSeason(g.match_date),
    leagueId: String(g.league_id || ""),
    leagueName: String(g.league_name || "Football"),
    countryName: String(g.country_name || ""),
    homeTeam: String(g.match_hometeam_name).trim(),
    awayTeam: String(g.match_awayteam_name).trim(),
    homeScore: hs,
    awayScore: as,
    htHomeScore: intOrNull(g.match_hometeam_halftime_score),
    htAwayScore: intOrNull(g.match_awayteam_halftime_score),
    source,
  };
}

export async function syncHistoricalDatabase(force = false) {
  const existing = db.prepare("SELECT COUNT(*) AS c FROM historical_matches").get()?.c || 0;
  if (existing >= 1500 && !force) {
    return getDatasetSummary();
  }

  if (isApiFootballLiveEnabled()) {
    if (force) {
      await fetchUpstreamGames(dateOffset(-1), "", true).catch(() => []);
      invalidateFeatureCache();
    }
    return getDatasetSummary();
  }

  const collected = new Map();
  const dayAnchors = [dateOffset(0), dateOffset(-15)];

  const listPayloads = await Promise.all(
    dayAnchors.map((d) =>
      fetchJsonSafe(`${UPSTREAM_BASE}?app=GLOBAL1&fn=getGamesList&day=${encodeURIComponent(d)}&daysBefore=14&daysAfter=0`).catch(
        () => ({ games: [] })
      )
    )
  );

  for (const data of listPayloads) {
    for (const g of Array.isArray(data.games) ? data.games : []) {
      const rec = extractRawFinishedGame(g, "upstream");
      if (rec) collected.set(rec.id, rec);
    }
  }

  // Also harvest 10-match rolling histories of today's upcoming fixtures so live signal evaluation & DB depth are rich
  try {
    const todayGames = await fetchUpstreamGames(dateOffset(0));
    const sampleIds = todayGames
      .filter((m) => m.state !== "finished")
      .slice(0, 18)
      .map((m) => m.id);
    for (let i = 0; i < sampleIds.length; i += 6) {
      const batch = await Promise.all(
        sampleIds.slice(i, i + 6).map((id) => fetchUpstreamRawGameDetail(id).catch(() => null))
      );
      for (const item of batch) {
        const h2h = item?.raw?.h2h;
        if (!h2h) continue;
        for (const arr of [h2h.firstTeam_lastResults, h2h.secondTeam_lastResults, h2h.firstTeam_VS_secondTeam]) {
          for (const hg of Array.isArray(arr) ? arr : []) {
            const rec = extractRawFinishedGame(hg, "upstream-h2h");
            if (rec) collected.set(rec.id, rec);
          }
        }
      }
    }
  } catch {
    // non-fatal; list sync already provides 3,800+ matches
  }

  if (collected.size > 0) {
    upsertMatchesTx([...collected.values()]);
    invalidateFeatureCache();
  }

  return getDatasetSummary();
}

function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && csvText[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

function normalizeCsvDate(raw) {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const slash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (!slash) return null;
  const d = slash[1].padStart(2, "0");
  const m = slash[2].padStart(2, "0");
  const yRaw = slash[3];
  const y = yRaw.length === 2 ? (Number(yRaw) >= 70 ? `19${yRaw}` : `20${yRaw}`) : yRaw;
  return `${y}-${m}-${d}`;
}

export function importHistoricalCsv(csvText) {
  const parsed = parseCsvRows(String(csvText || ""));
  if (parsed.length < 2) {
    const err = new Error("CSV must contain a header row and at least one match row.");
    err.status = 400;
    throw err;
  }

  const headers = parsed[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ""));
  const findCol = (...names) => headers.findIndex((h) => names.includes(h));

  const idxDate = findCol("date", "matchdate", "match_date");
  const idxHome = findCol("hometeam", "home_team", "home", "hometeamname", "team1");
  const idxAway = findCol("awayteam", "away_team", "away", "awayteamname", "team2");
  const idxFthg = findCol("fthg", "home_score", "homescore", "home_goals", "homegoals", "hg");
  const idxFtag = findCol("ftag", "away_score", "awayscore", "away_goals", "awaygoals", "ag");
  const idxHthg = findCol("hthg", "ht_home_score", "ht_hg");
  const idxHtag = findCol("htag", "ht_away_score", "ht_ag");
  const idxLeague = findCol("div", "league", "league_name", "leaguename", "competition");
  const idxSeason = findCol("season");

  if (idxDate < 0 || idxHome < 0 || idxAway < 0 || idxFthg < 0 || idxFtag < 0) {
    const err = new Error(
      "Could not detect required CSV columns (Date, HomeTeam, AwayTeam, FTHG/home_score, FTAG/away_score)."
    );
    err.status = 400;
    throw err;
  }

  const toInsert = [];
  let skipped = 0;

  for (let r = 1; r < parsed.length; r++) {
    const cols = parsed[r];
    const matchDate = normalizeCsvDate(cols[idxDate]);
    const homeTeam = String(cols[idxHome] || "").trim();
    const awayTeam = String(cols[idxAway] || "").trim();
    const homeScore = intOrNull(cols[idxFthg]);
    const awayScore = intOrNull(cols[idxFtag]);

    if (!matchDate || !homeTeam || !awayTeam || homeScore === null || awayScore === null) {
      skipped++;
      continue;
    }

    const leagueName = idxLeague >= 0 ? String(cols[idxLeague] || "CSV League").trim() : "CSV League";
    const season = idxSeason >= 0 && cols[idxSeason] ? String(cols[idxSeason]).trim() : deriveSeason(matchDate);
    const idSeed = `csv:${matchDate}:${homeTeam.toLowerCase()}:${awayTeam.toLowerCase()}`;
    const id = `csv_${crypto.createHash("sha1").update(idSeed).digest("hex").slice(0, 16)}`;

    toInsert.push({
      id,
      matchDate,
      season,
      leagueId: leagueName.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      leagueName,
      countryName: "",
      homeTeam,
      awayTeam,
      homeScore,
      awayScore,
      htHomeScore: idxHthg >= 0 ? intOrNull(cols[idxHthg]) : null,
      htAwayScore: idxHtag >= 0 ? intOrNull(cols[idxHtag]) : null,
      source: "csv",
    });
  }

  if (toInsert.length === 0) {
    const err = new Error("No valid completed match rows found in CSV.");
    err.status = 400;
    throw err;
  }

  upsertMatchesTx(toInsert);
  invalidateFeatureCache();

  return {
    imported: toInsert.length,
    skipped,
    dataset: getDatasetSummary(),
  };
}

export function getDatasetSummary() {
  const vectors = getUnifiedFeatureVectors();
  const health = getDataHealthReport();
  const minD = health.dateRange.minDate;
  const maxD = health.dateRange.maxDate;
  return {
    totalMatches: health.counts.finishedFixtures || 0,
    leagueCount: health.counts.competitions || 0,
    seasonCount: health.dateRange.seasonCount || 0,
    teamCount: health.counts.teams || 0,
    minDate: minD,
    maxDate: maxD,
    featureVectorCount: vectors.length,
  };
}

function getHistoricalFeatureVectors() {
  return getUnifiedFeatureVectors();
}

// ---------- CONDITION EVALUATION & STRATEGY BACKTEST ----------

function readFeatureValue(features, cond) {
  const period = cond.period || "l10";
  const bucket =
    cond.target === "home"
      ? features.home?.[period]
      : cond.target === "away"
        ? features.away?.[period]
        : features.combined?.[period];
  if (!bucket) return null;
  const val = bucket[cond.stat];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function compareOp(actual, op, targetVal) {
  if (actual === null || actual === undefined) return false;
  switch (op) {
    case ">=":
      return actual >= targetVal;
    case ">":
      return actual > targetVal;
    case "<=":
      return actual <= targetVal;
    case "<":
      return actual < targetVal;
    default:
      return actual >= targetVal;
  }
}

function sanitizeConditions(conditions = []) {
  if (!Array.isArray(conditions)) return [];
  return conditions
    .filter((c) => c && c.stat)
    .map((c, idx) => ({
      combinator: idx === 0 ? "AND" : c.combinator === "OR" ? "OR" : "AND",
      target: ["home", "away", "combined"].includes(c.target) ? c.target : "home",
      stat: String(c.stat),
      period: PERIODS.some((p) => p.id === c.period) ? c.period : "l10",
      op: [">=", ">", "<=", "<"].includes(c.op) ? c.op : ">=",
      value: Number(c.value) || 0,
    }));
}

/**
 * Split flat conditions into OR-separated AND-groups:
 * [A, AND B, OR C, AND D] -> [[A, B], [C, D]] meaning (A && B) || (C && D).
 */
export function splitIntoOrGroups(conditions = []) {
  const groups = [];
  let current = [];
  for (let i = 0; i < conditions.length; i++) {
    const c = conditions[i];
    if (i > 0 && c.combinator === "OR" && current.length > 0) {
      groups.push(current);
      current = [c];
    } else {
      current.push(c);
    }
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

function runSubsetMetrics(subset, objectiveObj) {
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let curLoss = 0;
  let maxLosingStreak = 0;
  let curWin = 0;
  let longestWinStreak = 0;
  const leagues = new Set();

  for (const v of subset) {
    const res = objectiveObj.evaluate(v.homeScore, v.awayScore);
    if (v.leagueName) leagues.add(v.leagueName);
    if (res === null) {
      pushes++;
      continue;
    }
    if (res) {
      wins++;
      curWin++;
      if (curWin > longestWinStreak) longestWinStreak = curWin;
      curLoss = 0;
    } else {
      losses++;
      curLoss++;
      if (curLoss > maxLosingStreak) maxLosingStreak = curLoss;
      curWin = 0;
    }
  }

  const resolved = wins + losses;
  return {
    sampleSize: resolved,
    matchedTotal: subset.length,
    wins,
    losses,
    pushes,
    hitRate: resolved > 0 ? round2((wins / resolved) * 100) : 0,
    leagueCount: leagues.size,
    maxLosingStreak,
    longestWinStreak,
  };
}

function matchesConditions(features, conditions) {
  const groups = splitIntoOrGroups(conditions);
  if (!groups.length) return true;
  return groups.some((grp) =>
    grp.every((c) => {
      const v = readFeatureValue(features, c);
      return compareOp(v, c.op, c.value);
    })
  );
}

function getMatchedOrBranch(features, conditions) {
  const groups = splitIntoOrGroups(conditions);
  return (
    groups.find((grp) =>
      grp.every((c) => {
        const v = readFeatureValue(features, c);
        return compareOp(v, c.op, c.value);
      })
    ) || conditions
  );
}

// ---------- COMPONENT 5A: FIRST-CLASS ROBUSTNESS TESTING ----------

function runRobustnessTest(vectors, objectiveObj, conditions) {
  if (conditions.length === 0) {
    return {
      status: "WARNING",
      passed: false,
      summary: "Add at least one condition to test threshold stability.",
      checks: [],
    };
  }

  const baseMatched = vectors.filter((v) => matchesConditions(v.features, conditions));
  const baseMetrics = runSubsetMetrics(baseMatched, objectiveObj);
  const centerHitRate = baseMetrics.hitRate;
  const centerSample = baseMetrics.sampleSize;

  const checks = [];
  let worstDrop = 0;
  let maxStdDev = 0;
  let lowNeighborSample = false;

  for (let idx = 0; idx < conditions.length; idx++) {
    const cond = conditions[idx];
    const meta = statMetaFor(cond.target, cond.stat);
    const kind = meta?.kind || "decimal";

    const offsets =
      kind === "pct"
        ? [-6, -4, -2, -1, 0, 1, 2, 4, 6]
        : kind === "int"
          ? [-2, -1, 0, 1, 2]
          : [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4];

    const curve = [];
    for (const off of offsets) {
      let testVal = Number((cond.value + off).toFixed(2));
      if (kind === "pct") testVal = Math.max(0, Math.min(100, Math.round(testVal)));
      else if (kind === "int") testVal = Math.max(0, Math.round(testVal));
      else if (meta && typeof meta.min === "number") testVal = Math.max(meta.min, Math.min(meta.max ?? 99, testVal));

      const modConds = conditions.map((c, j) => (j === idx ? { ...c, value: testVal } : c));
      const subset = vectors.filter((v) => matchesConditions(v.features, modConds));
      const m = runSubsetMetrics(subset, objectiveObj);

      curve.push({
        offset: off,
        value: testVal,
        isCenter: off === 0,
        hitRate: m.hitRate,
        sampleSize: m.sampleSize,
      });
    }

    const validRates = curve.filter((pt) => pt.sampleSize >= 5).map((pt) => pt.hitRate);
    const mean = validRates.length ? validRates.reduce((a, b) => a + b, 0) / validRates.length : centerHitRate;
    const stdDev = validRates.length
      ? round2(Math.sqrt(validRates.reduce((a, r) => a + (r - mean) ** 2, 0) / validRates.length))
      : 0;

    // Detect sharp cliffs at adjacent +/-1 or +/-2 steps
    const immediateNeighbors = curve.filter((pt) => !pt.isCenter && Math.abs(pt.offset) <= (kind === "pct" ? 2 : 0.2));
    let localDrop = 0;
    for (const nb of immediateNeighbors) {
      if (nb.sampleSize >= 5) {
        const drop = centerHitRate - nb.hitRate;
        if (drop > localDrop) localDrop = round2(drop);
      }
      if (centerSample >= 10 && nb.sampleSize < Math.max(3, centerSample * 0.45)) {
        lowNeighborSample = true;
      }
    }

    if (localDrop > worstDrop) worstDrop = localDrop;
    if (stdDev > maxStdDev) maxStdDev = stdDev;

    let condStatus = "PASSED";
    if (centerSample < 8 || localDrop > 9 || stdDev > 7.5) condStatus = "WARNING";
    else if (localDrop > 5 || stdDev > 4.5) condStatus = "CAUTION";

    checks.push({
      conditionIndex: idx,
      label: `${cond.target.toUpperCase()} ${meta?.label || cond.stat} (${cond.period.toUpperCase()}) ${cond.op} ${cond.value}${meta?.unit || ""}`,
      status: condStatus,
      maxNeighborDrop: localDrop,
      neighborStdDev: stdDev,
      curve,
    });
  }

  let status = "PASSED";
  let summary = "Hit rate stays stable across neighboring thresholds — no magic-number cliff detected.";

  if (centerSample < 10) {
    status = "WARNING";
    summary = `Small sample (${centerSample} matches). Broaden thresholds or import historical seasons before trusting results.`;
  } else if (worstDrop > 9 || maxStdDev > 7.5 || lowNeighborSample) {
    status = "WARNING";
    summary = `Overfitting warning: changing a threshold slightly causes a ${worstDrop.toFixed(1)}% hit-rate drop (magic-number spike).`;
  } else if (worstDrop > 5 || maxStdDev > 4.5) {
    status = "CAUTION";
    summary = `Moderate sensitivity around selected thresholds (max adjacent drop ${worstDrop.toFixed(1)}%).`;
  }

  return {
    status,
    passed: status === "PASSED",
    worstDrop,
    maxStdDev,
    summary,
    checks,
  };
}

// ---------- COMPONENT 5B: WALK-FORWARD TESTING (ROLLING OOS FOLDS) ----------

function runWalkForwardTest(vectors, objectiveObj, conditions, baselineRate) {
  if (vectors.length < 40) {
    return {
      mode: "chronological",
      passed: false,
      avgOosHitRate: 0,
      avgDegradation: 0,
      totalOosSample: 0,
      summary: "Need at least 40 historical feature vectors to execute walk-forward folds.",
      folds: [],
    };
  }

  // Require >= 4 seasons that EACH contain >= 100 eligible vectors before using season-by-season mode
  const substantialSeasons = [...new Set(vectors.map((v) => v.season).filter(Boolean))]
    .sort()
    .map((s) => ({ label: s, items: vectors.filter((v) => v.season === s) }))
    .filter((b) => b.items.length >= 100);

  let buckets = [];
  let mode = "chronological";

  if (substantialSeasons.length >= 4) {
    mode = "season-by-season";
    buckets = substantialSeasons;
  } else {
    const chunk = Math.floor(vectors.length / 4);
    for (let i = 0; i < 4; i++) {
      const slice = i === 3 ? vectors.slice(i * chunk) : vectors.slice(i * chunk, (i + 1) * chunk);
      const startD = slice[0]?.matchDate || "";
      const endD = slice[slice.length - 1]?.matchDate || "";
      buckets.push({
        label: startD === endD ? startD : `${startD}..${endD}`,
        items: slice,
      });
    }
  }

  const folds = [];
  for (let i = 1; i < buckets.length; i++) {
    const trainItems = buckets.slice(0, i).flatMap((b) => b.items);
    const testItems = buckets[i].items;

    const trainMatches = trainItems.filter((v) => matchesConditions(v.features, conditions));
    const testMatches = testItems.filter((v) => matchesConditions(v.features, conditions));
    const trainM = runSubsetMetrics(trainMatches, objectiveObj);
    const testM = runSubsetMetrics(testMatches, objectiveObj);

    const degradation =
      trainM.sampleSize > 0 && testM.sampleSize > 0
        ? round2(trainM.hitRate - testM.hitRate)
        : 0;

    folds.push({
      fold: i,
      trainPeriod: `${buckets[0].label.split("..")[0]} → ${buckets[i - 1].label.split("..").pop()}`,
      testPeriod: buckets[i].label,
      trainSample: trainM.sampleSize,
      trainHitRate: trainM.hitRate,
      testSample: testM.sampleSize,
      testHitRate: testM.hitRate,
      degradation,
    });
  }

  const activeFolds = folds.filter((f) => f.testSample > 0);
  const totalOosWins = activeFolds.reduce((acc, f) => acc + Math.round((f.testHitRate / 100) * f.testSample), 0);
  const totalOosSample = activeFolds.reduce((acc, f) => acc + f.testSample, 0);
  const avgOosHitRate = totalOosSample > 0 ? round2((totalOosWins / totalOosSample) * 100) : 0;
  const avgDegradation = activeFolds.length
    ? round2(activeFolds.reduce((acc, f) => acc + f.degradation, 0) / activeFolds.length)
    : 0;

  const passed =
    totalOosSample >= 10 &&
    avgOosHitRate >= baselineRate &&
    avgDegradation <= 9;

  return {
    mode,
    passed,
    avgOosHitRate,
    avgDegradation,
    totalOosSample,
    summary: passed
      ? `Out-of-sample walk-forward achieved ${avgOosHitRate}% across ${totalOosSample} unseen matches.`
      : totalOosSample < 10
        ? `Only ${totalOosSample} unseen out-of-sample matches triggered the rules.`
        : `Out-of-sample hit rate (${avgOosHitRate}%) slipped below target/baseline (${baselineRate}%).`,
    folds,
  };
}

// ---------- COMPONENT 5C: COMPOSITE STRATEGY SCORE (ANTI-OVERFIT RANKING) ----------

function computeCompositeScore({ backtest, baselineRate, robustness, walkForward, recentHitRate }) {
  const n = backtest.sampleSize;
  const lift = round2(backtest.hitRate - baselineRate);

  const sampleScore = Math.min(20, Math.round(20 * (1 - Math.exp(-n / 75))));

  const liftCredit = Math.max(0, Math.min(18, Math.round(8 + lift * 0.65)));
  const rawCredit = backtest.hitRate >= 65 ? 7 : backtest.hitRate >= 55 ? 5 : 3;
  const hitLiftScore = n > 0 ? Math.min(25, liftCredit + rawCredit) : 0;

  const robustnessScore =
    robustness.status === "PASSED" ? 20 : robustness.status === "CAUTION" ? 12 : 3;

  const walkForwardScore = walkForward.passed
    ? walkForward.avgDegradation <= 4
      ? 15
      : 12
    : walkForward.totalOosSample >= 8 && walkForward.avgOosHitRate >= baselineRate - 2
      ? 8
      : 2;

  const leaguePts = Math.min(5, Math.round((backtest.leagueCount / 8) * 5));
  const recencyPts = recentHitRate >= baselineRate + 3 ? 5 : recentHitRate >= baselineRate - 2 ? 3 : 1;
  const coverageRecencyScore = n > 0 ? Math.min(10, leaguePts + recencyPts) : 0;

  const dd = backtest.maxLosingStreak;
  const drawdownScore = n === 0 ? 0 : dd <= 2 ? 10 : dd <= 4 ? 8 : dd <= 6 ? 5 : 2;

  const total = Math.max(
    0,
    Math.min(
      100,
      sampleScore +
        hitLiftScore +
        robustnessScore +
        walkForwardScore +
        coverageRecencyScore +
        drawdownScore
    )
  );

  let verdict = "WEAK";
  if (robustness.status === "WARNING" && n >= 10) verdict = "OVERFIT RISK";
  else if (total >= 70 && robustness.status !== "WARNING") verdict = "STRONG";
  else if (total >= 50) verdict = "MODERATE";

  return {
    total,
    verdict,
    breakdown: [
      { key: "sample", label: "Sample Size", score: sampleScore, max: 20 },
      { key: "lift", label: "Hit Rate & Lift", score: hitLiftScore, max: 25 },
      { key: "robustness", label: "Robustness Stability", score: robustnessScore, max: 20 },
      { key: "walkForward", label: "Walk-Forward OOS", score: walkForwardScore, max: 15 },
      { key: "coverage", label: "Leagues & Recency", score: coverageRecencyScore, max: 10 },
      { key: "drawdown", label: "Drawdown Control", score: drawdownScore, max: 10 },
    ],
  };
}

export async function evaluateStrategy({ objective = "over_25", conditions = [] }) {
  await syncHistoricalDatabase(false);
  const vectors = getHistoricalFeatureVectors();
  const objectiveObj = OBJECTIVE_MAP.get(objective) || OBJECTIVE_MAP.get("over_25");
  const cleanConds = sanitizeConditions(conditions);

  const baselineMetrics = runSubsetMetrics(vectors, objectiveObj);
  const baselineRate = baselineMetrics.hitRate;

  const matched = cleanConds.length
    ? vectors.filter((v) => matchesConditions(v.features, cleanConds))
    : vectors;
  const orGroups = splitIntoOrGroups(cleanConds);
  const eligibleVectors = cleanConds.length
    ? vectors.filter((v) =>
        orGroups.some((grp) => grp.every((c) => readFeatureValue(v.features, c) !== null))
      ).length
    : vectors.length;
  const backtest = runSubsetMetrics(matched, objectiveObj);
  const lift = round2(backtest.hitRate - baselineRate);

  const recentCut = Math.max(1, Math.floor(matched.length * 0.7));
  const recentSlice = matched.slice(recentCut);
  const recentMetrics = runSubsetMetrics(recentSlice, objectiveObj);

  const robustness = runRobustnessTest(vectors, objectiveObj, cleanConds);
  const walkForward = runWalkForwardTest(vectors, objectiveObj, cleanConds, baselineRate);
  const score = computeCompositeScore({
    backtest,
    baselineRate,
    robustness,
    walkForward,
    recentHitRate: recentMetrics.hitRate,
  });

  const sampleMatches = matched
    .slice(-12)
    .reverse()
    .map((m) => {
      const res = objectiveObj.evaluate(m.homeScore, m.awayScore);
      return {
        id: m.id,
        matchDate: m.matchDate,
        leagueName: m.leagueName,
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        score: `${m.homeScore} - ${m.awayScore}`,
        outcome: res === null ? "PUSH" : res ? "HIT" : "MISS",
      };
    });

  return {
    objective: objectiveObj.id,
    objectiveLabel: objectiveObj.label,
    conditions: cleanConds,
    totalDatasetVectors: vectors.length,
    sampleCoverage: {
      eligibleVectors,
      totalVectors: vectors.length,
      excludedInsufficientSample: Math.max(0, vectors.length - eligibleVectors),
      minWindowSamples: MIN_WINDOW_SAMPLES,
    },
    baselineRate,
    backtest: {
      ...backtest,
      lift,
      recentHitRate: recentMetrics.hitRate,
      recentSampleSize: recentMetrics.sampleSize,
    },
    robustness,
    walkForward,
    score,
    sampleMatches,
  };
}

// ---------- COMPONENT 4: AUTOMATIC STRATEGY DISCOVERY ENGINE ----------

function buildDiscoveryCandidates(objectiveId, period = "l10") {
  const p = PERIODS.some((x) => x.id === period) ? period : "l10";
  const cands = [];
  const pushSet = (target, stat, op, values) => {
    for (const value of values) cands.push({ target, stat, period: p, op, value });
  };

  if (["over_15", "over_25", "over_35", "over_05", "home_over_05", "home_over_15", "away_over_05", "away_over_15"].includes(objectiveId)) {
    pushSet("home", "over_25_pct", ">=", [55, 60, 65, 70]);
    pushSet("away", "over_25_pct", ">=", [55, 60, 65, 70]);
    pushSet("home", "over_15_pct", ">=", [70, 75, 80]);
    pushSet("away", "over_15_pct", ">=", [70, 75, 80]);
    pushSet("home", "btts_pct", ">=", [55, 60, 65]);
    pushSet("away", "btts_pct", ">=", [55, 60, 65]);
    pushSet("home", "avg_scored", ">=", [1.4, 1.6, 1.8]);
    pushSet("away", "avg_scored", ">=", [1.3, 1.5, 1.7]);
    pushSet("home", "scoring_consistency_pct", ">=", [70, 80]);
    pushSet("away", "scoring_consistency_pct", ">=", [70, 80]);
    pushSet("combined", "combined_avg_goals", ">=", [2.5, 2.7, 2.9, 3.1]);
    pushSet("combined", "expected_goals_blend", ">=", [2.6, 2.8, 3.0]);
    pushSet("combined", "combined_btts_avg", ">=", [55, 60, 65]);
  } else if (["under_15", "under_25", "under_35"].includes(objectiveId)) {
    pushSet("home", "under_25_pct", ">=", [55, 60, 65, 70]);
    pushSet("away", "under_25_pct", ">=", [55, 60, 65, 70]);
    pushSet("home", "clean_sheet_pct", ">=", [35, 45, 55]);
    pushSet("away", "clean_sheet_pct", ">=", [35, 45, 55]);
    pushSet("home", "failed_to_score_pct", ">=", [30, 40]);
    pushSet("away", "failed_to_score_pct", ">=", [30, 40]);
    pushSet("combined", "combined_avg_goals", "<=", [2.4, 2.2, 2.0]);
    pushSet("combined", "expected_goals_blend", "<=", [2.3, 2.1]);
  } else if (objectiveId === "btts_yes") {
    pushSet("home", "btts_pct", ">=", [55, 60, 65, 70]);
    pushSet("away", "btts_pct", ">=", [55, 60, 65, 70]);
    pushSet("home", "scoring_consistency_pct", ">=", [70, 75, 80]);
    pushSet("away", "scoring_consistency_pct", ">=", [70, 75, 80]);
    pushSet("home", "avg_conceded", ">=", [1.1, 1.3]);
    pushSet("away", "avg_conceded", ">=", [1.1, 1.3]);
    pushSet("combined", "combined_avg_goals", ">=", [2.5, 2.7, 2.9]);
    pushSet("combined", "combined_btts_avg", ">=", [58, 63, 68]);
  } else if (objectiveId === "btts_no") {
    pushSet("home", "btts_pct", "<=", [45, 40, 35]);
    pushSet("away", "btts_pct", "<=", [45, 40, 35]);
    pushSet("home", "clean_sheet_pct", ">=", [40, 50]);
    pushSet("away", "clean_sheet_pct", ">=", [40, 50]);
    pushSet("combined", "combined_avg_goals", "<=", [2.4, 2.2]);
  } else if (["away_win", "double_chance_x2", "dnb_away"].includes(objectiveId)) {
    pushSet("away", "ppg", ">=", [1.6, 1.8, 2.0]);
    pushSet("home", "ppg", "<=", [1.3, 1.1, 0.9]);
    pushSet("away", "win_pct", ">=", [50, 60]);
    pushSet("away", "venue_ppg", ">=", [1.5, 1.8]);
    pushSet("combined", "ppg_diff", "<=", [-0.4, -0.6, -0.8]);
    pushSet("combined", "venue_ppg_diff", "<=", [-0.5, -0.8]);
  } else {
    // home_win, draw, double_chance_1x, dnb_home
    pushSet("home", "ppg", ">=", [1.6, 1.8, 2.0, 2.2]);
    pushSet("away", "ppg", "<=", [1.3, 1.1, 0.9]);
    pushSet("home", "win_pct", ">=", [50, 60, 70]);
    pushSet("home", "venue_ppg", ">=", [1.6, 1.9]);
    pushSet("home", "scoring_consistency_pct", ">=", [70, 80]);
    pushSet("combined", "ppg_diff", ">=", [0.4, 0.6, 0.8, 1.0]);
    pushSet("combined", "venue_ppg_diff", ">=", [0.5, 0.8]);
  }

  return cands;
}

function summarizeConditionLabel(c) {
  const meta = statMetaFor(c.target, c.stat);
  const tLabel = c.target === "home" ? "Home" : c.target === "away" ? "Away" : "Combined";
  return `${tLabel} ${c.period.toUpperCase()} ${meta?.label || c.stat} ${c.op} ${c.value}${meta?.unit || ""}`;
}

export async function discoverStrategies({ objective = "over_25", minSample = 35, period = "l10" }) {
  await syncHistoricalDatabase(false);
  const vectors = getHistoricalFeatureVectors();
  const objectiveObj = OBJECTIVE_MAP.get(objective) || OBJECTIVE_MAP.get("over_25");
  const baseline = runSubsetMetrics(vectors, objectiveObj).hitRate;
  const effMinSample = Math.max(15, Math.min(300, Number(minSample) || 35));

  const pool = buildDiscoveryCandidates(objectiveObj.id, period);

  // Evaluate Depth-1 single conditions
  const evaluatedSingles = [];
  for (const cand of pool) {
    const sub = vectors.filter((v) => compareOp(readFeatureValue(v.features, cand), cand.op, cand.value));
    const m = runSubsetMetrics(sub, objectiveObj);
    if (m.sampleSize < effMinSample) continue;
    const lift = m.hitRate - baseline;
    evaluatedSingles.push({
      conditions: [cand],
      subset: sub,
      metrics: m,
      lift,
      heuristic: lift * Math.log10(Math.max(10, m.sampleSize)),
    });
  }

  evaluatedSingles.sort((a, b) => b.heuristic - a.heuristic);

  const uniqueKeys = new Set();
  const discoveredPool = [];

  const registerCandidate = (entry) => {
    const key = entry.conditions
      .map((c) => `${c.target}:${c.stat}:${c.op}:${c.value}`)
      .sort()
      .join("|");
    if (uniqueKeys.has(key)) return;
    uniqueKeys.add(key);
    discoveredPool.push(entry);
  };

  for (const s of evaluatedSingles.slice(0, 6)) registerCandidate(s);

  // Beam search Depth 2 -> Depth 3 -> Depth 4
  let frontier = evaluatedSingles.slice(0, 8);
  const topAddOns = evaluatedSingles.slice(0, 14).map((x) => x.conditions[0]);

  for (let depth = 2; depth <= 4; depth++) {
    const nextFrontier = [];
    for (const parent of frontier) {
      for (const addCond of topAddOns) {
        if (
          parent.conditions.some(
            (pc) => pc.target === addCond.target && pc.stat === addCond.stat
          )
        ) {
          continue;
        }
        const sub = parent.subset.filter((v) =>
          compareOp(readFeatureValue(v.features, addCond), addCond.op, addCond.value)
        );
        const m = runSubsetMetrics(sub, objectiveObj);
        if (m.sampleSize < effMinSample) continue;
        const lift = m.hitRate - baseline;
        if (lift <= parent.lift + 0.5) continue;

        const nextConds = [...parent.conditions, addCond];
        const entry = {
          conditions: nextConds,
          subset: sub,
          metrics: m,
          lift,
          heuristic: lift * Math.log10(Math.max(10, m.sampleSize)) + depth * 0.8,
        };
        registerCandidate(entry);
        nextFrontier.push(entry);
      }
    }
    nextFrontier.sort((a, b) => b.heuristic - a.heuristic);
    frontier = nextFrontier.slice(0, 8);
    if (frontier.length === 0) break;
  }

  // Fallback if tight filters produced too few candidates: include top single-condition matches
  const finalists = [...discoveredPool]
    .sort((a, b) => b.heuristic - a.heuristic)
    .slice(0, 14);

  const ranked = [];
  for (let i = 0; i < finalists.length; i++) {
    const f = finalists[i];
    const robustness = runRobustnessTest(vectors, objectiveObj, f.conditions);
    const walkForward = runWalkForwardTest(vectors, objectiveObj, f.conditions, baseline);
    const score = computeCompositeScore({
      backtest: f.metrics,
      baselineRate: baseline,
      robustness,
      walkForward,
      recentHitRate: runSubsetMetrics(
        f.subset.slice(Math.max(1, Math.floor(f.subset.length * 0.7))),
        objectiveObj
      ).hitRate,
    });

    ranked.push({
      id: `disc_${i + 1}`,
      name: `${objectiveObj.label} · ${f.conditions.length}-Factor Rule`,
      objective: objectiveObj.id,
      objectiveLabel: objectiveObj.label,
      conditions: f.conditions,
      ruleSummary: f.conditions.map(summarizeConditionLabel).join(" AND "),
      backtest: {
        ...f.metrics,
        lift: round2(f.metrics.hitRate - baseline),
      },
      baselineRate: baseline,
      robustnessStatus: robustness.status,
      robustnessPassed: robustness.passed,
      walkForwardPassed: walkForward.passed,
      avgOosHitRate: walkForward.avgOosHitRate,
      score: score.total,
      verdict: score.verdict,
    });
  }

  // Critical anti-overfitting rule: Rank by Composite Strategy Score (never raw win %)
  ranked.sort((a, b) => b.score - a.score || b.backtest.sampleSize - a.backtest.sampleSize);

  return {
    objective: objectiveObj.id,
    objectiveLabel: objectiveObj.label,
    baselineRate: baseline,
    totalDatasetVectors: vectors.length,
    minSample: effMinSample,
    strategies: ranked.slice(0, 8),
  };
}

// ---------- LIVE FEATURE GENERATOR & STATISTICAL SIGNAL RUNNER ----------

function resolveMarketOddFromGame(game, raw, obj) {
  const rawOdd = obj.oddKey ? Number(raw?.odds_cmp?.[obj.oddKey]?.odd) : null;
  if (rawOdd && rawOdd > 1.01) return round2(rawOdd);

  const mk = game?.markets || {};
  switch (obj.id) {
    case "home_win":
      return mk.x2?.home?.odd || null;
    case "draw":
      return mk.x2?.draw?.odd || null;
    case "away_win":
      return mk.x2?.away?.odd || null;
    case "double_chance_1x":
      return mk.dc?.h1x?.odd || null;
    case "double_chance_x2":
      return mk.dc?.hx2?.odd || null;
    case "over_05":
      return mk.ou?.["0.5"]?.over?.odd || null;
    case "over_15":
      return mk.ou?.["1.5"]?.over?.odd || null;
    case "over_25":
      return mk.ou?.["2.5"]?.over?.odd || null;
    case "over_35":
      return mk.ou?.["3.5"]?.over?.odd || null;
    case "under_15":
      return mk.ou?.["1.5"]?.under?.odd || null;
    case "under_25":
      return mk.ou?.["2.5"]?.under?.odd || null;
    case "under_35":
      return mk.ou?.["3.5"]?.under?.odd || null;
    case "btts_yes":
      return mk.btts?.yes?.odd || null;
    case "btts_no":
      return mk.btts?.no?.odd || null;
    default:
      return null;
  }
}

function mergeUpstreamLastResults(dbHist, rawResults, teamId, teamName, ppgByName) {
  const cleanName = normalizeName(teamName);
  const ownPpg = ppgByName?.get(cleanName) ?? teamPpgBefore(dbHist);
  const byDateScore = new Map();
  for (const r of dbHist || []) {
    byDateScore.set(`${r.date}:${r.scored}-${r.conceded}`, r);
  }

  for (const m of Array.isArray(rawResults) ? rawResults : []) {
    const hs = intOrNull(m.match_hometeam_score);
    const as = intOrNull(m.match_awayteam_score);
    if (hs === null || as === null || !m.match_date) continue;
    const isHome =
      (teamId && String(m.match_hometeam_id) === String(teamId)) ||
      normalizeName(m.match_hometeam_name) === cleanName;
    const scored = isHome ? hs : as;
    const conceded = isHome ? as : hs;
    const oppName = isHome ? m.match_awayteam_name : m.match_hometeam_name;
    const oppPpg = ppgByName?.get(normalizeName(oppName)) ?? 1.35;
    const htH = intOrNull(m.match_hometeam_halftime_score);
    const htA = intOrNull(m.match_awayteam_halftime_score);
    const key = `${m.match_date}:${scored}-${conceded}`;
    if (!byDateScore.has(key)) {
      byDateScore.set(key, {
        date: m.match_date,
        venue: isHome ? "H" : "A",
        scored,
        conceded,
        totalGoals: scored + conceded,
        htTotal: htH !== null && htA !== null ? htH + htA : null,
        shotsOnTarget: null,
        corners: null,
        cards: null,
        topPlayerShare: null,
        oppTier: classifyOppTier(oppPpg, ownPpg),
      });
    }
  }

  return [...byDateScore.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function generateLiveSignals({ userId, day, strategyId, objective, conditions }) {
  await syncHistoricalDatabase(false);
  const snap = getLatestTeamHistoriesSnapshot();
  const dbHistMap = snap.byName;
  const ppgByName = snap.ppgByName;

  const targetDay = /^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) ? String(day) : dateOffset(0);
  // Evaluate ALL non-finished fixtures for the target day (no arbitrary 22-match cap!)
  const games = (await fetchUpstreamGames(targetDay)).filter((g) => g.state !== "finished");

  let strategiesToRun = [];
  if (strategyId) {
    const saved = db
      .prepare("SELECT * FROM user_strategies WHERE id = ? AND user_id = ?")
      .get(String(strategyId), String(userId));
    if (saved) {
      strategiesToRun = [
        {
          id: saved.id,
          name: saved.name,
          objective: saved.objective,
          conditions: JSON.parse(saved.conditions_json || "[]"),
          evaluation: JSON.parse(saved.evaluation_json || "{}"),
        },
      ];
    }
  } else if (Array.isArray(conditions) && conditions.length > 0 && objective) {
    const evalRes = await evaluateStrategy({ objective, conditions });
    strategiesToRun = [
      {
        id: "draft",
        name: "Current Strategy Draft",
        objective: evalRes.objective,
        conditions: evalRes.conditions,
        evaluation: evalRes,
      },
    ];
  } else {
    const approved = db
      .prepare(
        "SELECT * FROM user_strategies WHERE user_id = ? AND is_approved = 1 ORDER BY updated_at DESC"
      )
      .all(String(userId));
    strategiesToRun = approved.map((row) => ({
      id: row.id,
      name: row.name,
      objective: row.objective,
      conditions: JSON.parse(row.conditions_json || "[]"),
      evaluation: JSON.parse(row.evaluation_json || "{}"),
    }));
  }

  if (strategiesToRun.length === 0) {
    return {
      day: targetDay,
      totalFixtures: games.length,
      evaluatedMatches: 0,
      signals: [],
      message: "No approved strategies found yet. Backtest & approve a strategy or evaluate your draft.",
    };
  }

  // Unified DB-first hydration: compute features immediately from SQLite histories,
  // and only call upstream match detail for a bounded batch when a team lacks >= 5 DB games
  // (skipped when API-Football Free tier is active to preserve the 100 req/day quota).
  const rawDetailById = new Map();
  if (!isApiFootballLiveEnabled()) {
    const needHydration = [];
    for (const m of games) {
      const hDb = dbHistMap.get(normalizeName(m.homeTeam)) || [];
      const aDb = dbHistMap.get(normalizeName(m.awayTeam)) || [];
      if (hDb.length < 5 || aDb.length < 5) needHydration.push(m);
    }
    const toHydrate = needHydration
      .sort((a, b) => (b.starRating || 0) - (a.starRating || 0) || (b.confidence || 0) - (a.confidence || 0))
      .slice(0, 24);

    for (let i = 0; i < toHydrate.length; i += 6) {
      const slice = toHydrate.slice(i, i + 6);
      const batch = await Promise.all(
        slice.map((m) => fetchUpstreamRawGameDetail(m.id).catch(() => null))
      );
      for (let j = 0; j < slice.length; j++) {
        if (batch[j]?.raw) rawDetailById.set(slice[j].id, batch[j].raw);
      }
    }
  }

  const hydratedMatches = [];
  for (const m of games) {
    const det = rawDetailById.get(m.id) || null;
    const hDb = dbHistMap.get(normalizeName(m.homeTeam)) || [];
    const aDb = dbHistMap.get(normalizeName(m.awayTeam)) || [];
    const homeMerged = det
      ? mergeUpstreamLastResults(hDb, det.h2h?.firstTeam_lastResults, det.match_hometeam_id, m.homeTeam, ppgByName)
      : hDb;
    const awayMerged = det
      ? mergeUpstreamLastResults(aDb, det.h2h?.secondTeam_lastResults, det.match_awayteam_id, m.awayTeam, ppgByName)
      : aDb;
    if (homeMerged.length < 3 || awayMerged.length < 3) continue;

    hydratedMatches.push({
      match: m,
      raw: det,
      homePriorGames: homeMerged.length,
      awayPriorGames: awayMerged.length,
      sourceLabel: hDb.length >= 5 && aDb.length >= 5 ? "Unified DB" : "DB + Live H2H",
      features: buildMatchFeatureVector(homeMerged, awayMerged),
    });
  }

  const signals = [];

  for (const strat of strategiesToRun) {
    const obj = OBJECTIVE_MAP.get(strat.objective) || OBJECTIVE_MAP.get("over_25");
    const conds = sanitizeConditions(strat.conditions);
    if (!conds.length) continue;

    const evalMeta = strat.evaluation?.score
      ? strat.evaluation
      : await evaluateStrategy({ objective: obj.id, conditions: conds });

    for (const item of hydratedMatches) {
      if (!matchesConditions(item.features, conds)) continue;

      const matchedBranch = getMatchedOrBranch(item.features, conds);
      const supportingFactors = matchedBranch.map((c) => {
        const meta = statMetaFor(c.target, c.stat);
        const actual = readFeatureValue(item.features, c);
        const tLabel = c.target === "home" ? "Home" : c.target === "away" ? "Away" : "Combined";
        return {
          label: `${tLabel} ${meta?.label || c.stat} (${c.period.toUpperCase()})`,
          actualValue: `${actual}${meta?.unit || ""}`,
          rule: `${c.op} ${c.value}${meta?.unit || ""}`,
        };
      });

      const scoreTotal = evalMeta.score?.total || 50;
      const robustStatus = evalMeta.robustness?.status || "CAUTION";
      const wfPassed = Boolean(evalMeta.walkForward?.passed);
      const signalStrength =
        scoreTotal >= 68 && robustStatus !== "WARNING"
          ? "STRONG"
          : scoreTotal >= 48
            ? "MODERATE"
            : "WATCH";

      const marketOdd = resolveMarketOddFromGame(item.match, item.raw, obj);

      signals.push({
        signalId: `${strat.id}:${item.match.id}`,
        strategyId: strat.id,
        strategyName: strat.name,
        matchId: item.match.id,
        leagueId: item.match.leagueId,
        countryName: item.match.countryName,
        homeTeam: item.match.homeTeam,
        awayTeam: item.match.awayTeam,
        homeBadge: item.match.teamHomeBadge,
        awayBadge: item.match.teamAwayBadge,
        leagueName: item.match.leagueName,
        leagueLogo: item.match.leagueLogo,
        matchDate: item.match.matchDate,
        kickoffTime: item.match.kickoffTime,
        state: item.match.state,
        objective: obj.id,
        objectiveLabel: obj.label,
        objectiveBanner: obj.shortLabel,
        signalStrength,
        confidenceScore: scoreTotal,
        supportingFactors,
        dataCompleteness: {
          homePriorGames: item.homePriorGames,
          awayPriorGames: item.awayPriorGames,
          source: item.sourceLabel,
        },
        validation: {
          robustnessStatus: robustStatus,
          walkForwardPassed: wfPassed,
          historicalSample: evalMeta.backtest?.sampleSize || 0,
          historicalHitRate: evalMeta.backtest?.hitRate || 0,
          baselineRate: evalMeta.baselineRate || 0,
          lift: evalMeta.backtest?.lift || 0,
        },
        marketContext: marketOdd
          ? {
              market: obj.market,
              pick: obj.pick,
              odd: marketOdd,
              impliedProb: Math.round(100 / marketOdd),
            }
          : null,
      });
    }
  }

  signals.sort((a, b) => b.confidenceScore - a.confidenceScore || a.kickoffTime.localeCompare(b.kickoffTime));

  return {
    day: targetDay,
    totalFixtures: games.length,
    evaluatedMatches: hydratedMatches.length,
    strategiesEvaluated: strategiesToRun.length,
    signals,
  };
}

// ---------- SAVED USER STRATEGIES CRUD ----------

function mapStrategyRow(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || "",
    objective: row.objective,
    conditions: JSON.parse(row.conditions_json || "[]"),
    evaluation: JSON.parse(row.evaluation_json || "{}"),
    isApproved: Boolean(row.is_approved),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listUserStrategies(userId) {
  const rows = db
    .prepare("SELECT * FROM user_strategies WHERE user_id = ? ORDER BY updated_at DESC")
    .all(String(userId));
  return rows.map(mapStrategyRow);
}

export async function saveUserStrategy(userId, payload = {}) {
  const name = String(payload.name || "").trim();
  if (name.length < 2) {
    const err = new Error("Strategy name must be at least 2 characters.");
    err.status = 400;
    throw err;
  }
  const cleanConds = sanitizeConditions(payload.conditions);
  if (cleanConds.length === 0) {
    const err = new Error("Add at least one statistical condition before saving.");
    err.status = 400;
    throw err;
  }

  const evalRes = await evaluateStrategy({
    objective: payload.objective || "over_25",
    conditions: cleanConds,
  });

  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  db.prepare(`
    INSERT INTO user_strategies (
      id, user_id, name, description, objective, conditions_json, evaluation_json,
      is_approved, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(userId),
    name,
    String(payload.description || "").trim(),
    evalRes.objective,
    JSON.stringify(cleanConds),
    JSON.stringify(evalRes),
    payload.isApproved ? 1 : 0,
    now,
    now
  );

  const saved = db.prepare("SELECT * FROM user_strategies WHERE id = ?").get(id);
  return mapStrategyRow(saved);
}

export async function updateUserStrategy(userId, strategyId, patch = {}) {
  const cur = db
    .prepare("SELECT * FROM user_strategies WHERE id = ? AND user_id = ?")
    .get(String(strategyId), String(userId));
  if (!cur) {
    const err = new Error("Strategy not found.");
    err.status = 404;
    throw err;
  }

  const nextName = patch.name !== undefined ? String(patch.name).trim() : cur.name;
  const nextDesc = patch.description !== undefined ? String(patch.description).trim() : cur.description;
  const nextApproved = patch.isApproved !== undefined ? (patch.isApproved ? 1 : 0) : cur.is_approved;
  const nextObj = patch.objective !== undefined ? String(patch.objective) : cur.objective;
  const nextConds =
    patch.conditions !== undefined
      ? sanitizeConditions(patch.conditions)
      : JSON.parse(cur.conditions_json || "[]");

  let nextEval = JSON.parse(cur.evaluation_json || "{}");
  if (patch.conditions !== undefined || patch.objective !== undefined) {
    nextEval = await evaluateStrategy({ objective: nextObj, conditions: nextConds });
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE user_strategies
    SET name = ?, description = ?, objective = ?, conditions_json = ?, evaluation_json = ?,
        is_approved = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    nextName,
    nextDesc,
    nextObj,
    JSON.stringify(nextConds),
    JSON.stringify(nextEval),
    nextApproved,
    now,
    String(strategyId),
    String(userId)
  );

  const updated = db.prepare("SELECT * FROM user_strategies WHERE id = ?").get(String(strategyId));
  return mapStrategyRow(updated);
}

export function deleteUserStrategy(userId, strategyId) {
  const res = db
    .prepare("DELETE FROM user_strategies WHERE id = ? AND user_id = ?")
    .run(String(strategyId), String(userId));
  return res.changes > 0;
}
