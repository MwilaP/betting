import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "alphasport-verify-"));
const tmpDb = path.join(tmpRoot, "test.db");
const tmpCsvDir = path.join(tmpRoot, "kaggle");
fs.mkdirSync(tmpCsvDir, { recursive: true });

// Point server/db.js to isolated temp DB before importing backend modules
process.env.ALPHASPORT_DB_PATH = tmpDb;
delete process.env.API_FOOTBALL_KEY;

const { db } = await import("../server/db.js");
const { importKaggleDirectory, DEFAULT_KAGGLE_CUTOFF } = await import("../server/dataLayer/kaggleImporter.js");
const { getApiFootballStatus, syncFixturesForDate } = await import("../server/dataLayer/apiFootballSync.js");
const { importFootballDataUkCsvText } = await import("../server/dataLayer/footballDataUkImporter.js");
const { getDataHealthReport, runDataQualityAudit } = await import("../server/dataLayer/dataValidator.js");
const { getUnifiedFeatureVectors, computeTeamPeriodStats } = await import("../server/dataLayer/featureStore.js");
const { resolveTeam } = await import("../server/dataLayer/entityMapper.js");
const { evaluateStrategy } = await import("../server/strategyEngine.js");
const { gradeLeg, computePerformanceSummary } = await import("../server/settlement.js");

// Build realistic sample Kaggle dataset (16 historical matches across 2 clubs + 1 post-cutoff match + 1 duplicate)
fs.writeFileSync(
  path.join(tmpCsvDir, "competitions.csv"),
  [
    "competition_id,name,country_name,type,sub_type,is_major_national_league",
    "GB1,Premier League,England,domestic_league,first_tier,1",
  ].join("\n")
);

fs.writeFileSync(
  path.join(tmpCsvDir, "clubs.csv"),
  [
    "club_id,club_code,name,domestic_competition_id",
    "11,arsenal,Arsenal FC,GB1",
    "631,chelsea,Chelsea FC,GB1",
    "281,mancity,Manchester City,GB1",
    "985,manutd,Manchester United,GB1",
  ].join("\n")
);

fs.writeFileSync(
  path.join(tmpCsvDir, "players.csv"),
  [
    "player_id,name,position,country_of_citizenship,current_club_id,current_club_name,market_value_in_eur",
    "1001,Bukayo Saka,Right Winger,England,11,Arsenal FC,140000000",
    "1002,Cole Palmer,Attacking Midfield,England,631,Chelsea FC,90000000",
  ].join("\n")
);

fs.writeFileSync(
  path.join(tmpCsvDir, "player_valuations.csv"),
  [
    "player_id,date,market_value_in_eur",
    "1001,2026-06-10,145000000",
    "1001,2026-06-20,160000000", // post-cutoff -> must be ignored!
  ].join("\n")
);

const gameRows = [
  "game_id,competition_id,season,date,home_club_id,away_club_id,home_club_name,away_club_name,home_club_goals,away_club_goals,home_club_position,away_club_position,competition_type",
];
const baseDate = new Date("2025-10-01T00:00:00Z");
for (let i = 0; i < 42; i++) {
  const d = new Date(baseDate.getTime() + i * 5 * 86400000).toISOString().slice(0, 10);
  const swap = i % 2 === 1;
  const h = swap ? 631 : 11;
  const a = swap ? 11 : 631;
  const hn = swap ? "Chelsea FC" : "Arsenal FC";
  const an = swap ? "Arsenal FC" : "Chelsea FC";
  gameRows.push(`${5000 + i},GB1,2025,${d},${h},${a},${hn},${an},2,1,2,5,domestic_league`);
}
// Duplicate same-date match
gameRows.push(`5999,GB1,2025,2025-10-01,11,631,Arsenal FC,Chelsea FC,2,1,2,5,domestic_league`);
// Post-cutoff match (> 2026-06-12) -> must be skipped!
gameRows.push(`6001,GB1,2026,2026-06-20,11,631,Arsenal FC,Chelsea FC,3,0,1,4,domestic_league`);
fs.writeFileSync(path.join(tmpCsvDir, "games.csv"), gameRows.join("\n"));

fs.writeFileSync(
  path.join(tmpCsvDir, "game_events.csv"),
  [
    "game_event_id,date,game_id,minute,type,sub_type,club_id,player_id,description",
    "ev1,2025-10-01,5000,22,Goals,Left-footed shot,11,1001,Goal",
    "ev2,2025-10-01,5000,75,Goals,Header,11,1001,Goal",
    "ev3,2025-10-01,5000,40,Goals,Penalty,631,1002,Goal",
  ].join("\n")
);

fs.writeFileSync(
  path.join(tmpCsvDir, "appearances.csv"),
  [
    "appearance_id,game_id,player_id,player_club_id,player_name,date,yellow_cards,red_cards,goals,assists,minutes_played",
    "app1,5000,1001,11,Bukayo Saka,2025-10-01,1,0,2,0,90",
    "app2,5000,1002,631,Cole Palmer,2025-10-01,2,0,1,0,90",
  ].join("\n")
);

// Test 1: Kaggle multi-CSV import
const importReport = await importKaggleDirectory({ dirPath: tmpCsvDir, cutoffDate: DEFAULT_KAGGLE_CUTOFF });
assert.equal(importReport.counts.gamesImported, 42, "Should import 42 valid games before cutoff");
assert.equal(importReport.counts.skippedPostCutoff, 1, "Should skip 1 post-cutoff game");
assert.equal(importReport.counts.duplicatesSkipped, 1, "Should skip 1 duplicate game");
assert.equal(importReport.counts.htScoresDerived, 1, "Should derive 1H score from minute <= 45 events");

const saka = db.prepare("SELECT market_value_eur FROM players WHERE id = 'player:kaggle:1001'").get();
assert.equal(saka.market_value_eur, 145000000, "Must use pre-cutoff 2026-06-10 valuation, ignoring 2026-06-20");

const fix0Stats = db.prepare("SELECT * FROM fixture_stats WHERE fixture_id = 'fix:kaggle:5000' AND side = 'home'").get();
assert.equal(fix0Stats.yellow_cards, 1, "Should aggregate yellow cards from appearances");
assert.equal(fix0Stats.shots_on_target, null, "Unavailable shots_on_target must remain NULL (never 0)");
assert.equal(fix0Stats.corners, null, "Unavailable corners must remain NULL (never 0)");

// Test 2: Ambiguous entity resolution retains separate identity and logs warning
resolveTeam({ provider: "api_football", externalId: "33", name: "Manchester United Reserves", country: "England" });
const ambig = db
  .prepare("SELECT * FROM data_quality_issues WHERE issue_type = 'ambiguous_entity_mapping'")
  .all();
assert.ok(ambig.length >= 1, "Ambiguous team name should log data_quality_issues warning instead of mis-merging");

// Test 3: Strict min sample enforcement & NULL splits
const vectors = getUnifiedFeatureVectors();
assert.ok(vectors.length > 0, "Should produce unified chronological vectors");
const shallow = computeTeamPeriodStats([{ venue: "H", scored: 2, conceded: 1, oppTier: "top" }], 10, "H", "l10");
assert.equal(shallow, null, "L10 bucket with only 1 game must return NULL");

// Exact strategy evaluation over L10 rule should exclude early-history vectors with < 8 prior games
const evalRes = await evaluateStrategy({
  objective: "over_25",
  conditions: [{ target: "home", stat: "over_25_pct", period: "l10", op: ">=", value: 50 }],
});
assert.ok(evalRes.sampleCoverage.excludedInsufficientSample > 0, "Should report excluded early-history vectors");
assert.equal(evalRes.walkForward.mode, "chronological", "Should run balanced 4-quartile chronological WF");
assert.equal(evalRes.walkForward.folds.length, 3, "4 quartiles produce 3 OOS walk-forward folds");

// Test 4: API-Football graceful awaiting_api_key check
const afStatus = getApiFootballStatus();
assert.equal(afStatus.configured, false);
const syncRes = await syncFixturesForDate("2026-12-02");
assert.equal(syncRes.configured, false);

// Test 5: Settlement grading for DNB + Team Goals + Strategy ROI Breakdown
assert.equal(gradeLeg({ market: "Draw No Bet", pick: "DNB Home" }, { state: "finished", homeScore: 1, awayScore: 1 }), "push");
assert.equal(gradeLeg({ market: "Draw No Bet", pick: "DNB Home" }, { state: "finished", homeScore: 2, awayScore: 1 }), "won");
assert.equal(gradeLeg({ market: "Draw No Bet", pick: "DNB Away" }, { state: "finished", homeScore: 2, awayScore: 1 }), "lost");
assert.equal(gradeLeg({ market: "Team Goals", pick: "Home Over 1.5" }, { state: "finished", homeScore: 2, awayScore: 0 }), "won");
assert.equal(gradeLeg({ market: "Team Goals", pick: "Away Over 0.5" }, { state: "finished", homeScore: 2, awayScore: 0 }), "lost");

const perfSummary = computePerformanceSummary([
  {
    stake: 10,
    totalOdds: 2.0,
    potentialPayout: 20,
    status: "won",
    legs: [{ strategyId: "s1", strategyName: "Goals Hunter", market: "Over/Under", odds: 2.0, outcome: "won" }],
  },
  {
    stake: 10,
    totalOdds: 1.8,
    potentialPayout: 18,
    status: "lost",
    legs: [{ strategyId: "s1", strategyName: "Goals Hunter", market: "Over/Under", odds: 1.8, outcome: "lost" }],
  },
]);
assert.equal(perfSummary.strategyBreakdown.length, 1);
assert.equal(perfSummary.strategyBreakdown[0].hitRate, 50);
assert.equal(perfSummary.strategyBreakdown[0].unitRoi, 0);

// Test 5b: Football-Data.co.uk Shots / SOT / Corners / Fouls / Cards / HT import + AND/OR rules
const fdukRes = importFootballDataUkCsvText({
  csvText: [
    "Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,HTHG,HTAG,HS,AS,HST,AST,HF,AF,HC,AC,HY,AY,HR,AR,B365H,B365D,B365A,B365>2.5,B365<2.5",
    "E0,05/10/2025,Arsenal,Chelsea,3,1,2,0,16,8,7,3,10,12,8,4,2,3,0,0,1.75,3.8,4.5,1.65,2.2",
  ].join("\n"),
  leagueCode: "E0",
  leagueName: "Premier League",
  country: "England",
  seasonCode: "2526",
  cutoffDate: "2026-06-12",
});
assert.equal(fdukRes.imported, 1);
assert.equal(fdukRes.withStats, 1);

const orEval = await evaluateStrategy({
  objective: "over_25",
  conditions: [
    { combinator: "AND", target: "home", stat: "over_25_pct", period: "l5", op: ">=", value: 999 },
    { combinator: "OR", target: "home", stat: "over_25_pct", period: "l5", op: ">=", value: 40 },
  ],
});
assert.ok(orEval.backtest.sampleSize > 0, "OR branch should match even when first AND branch is impossible");

// Test 6: Health Report & Data Audit
runDataQualityAudit();
const health = getDataHealthReport();
const kaggleFin = db.prepare("SELECT COUNT(*) AS c FROM fixtures WHERE authoritative_source = 'kaggle'").get()?.c || 0;
assert.equal(kaggleFin, 42, "Should retain all 42 Kaggle fixtures in unified fixtures table");
assert.ok(health.counts.withMatchStats >= 1, "Football-Data.co.uk match stats must be recorded");
assert.ok(health.counts.finishedFixtures >= 43, "Unified fixtures must contain Kaggle + Football-Data.co.uk + synced fixtures");

// Clean up temp folder
try {
  db.close();
} catch {
  // ignore
}
fs.rmSync(tmpRoot, { recursive: true, force: true });

console.log("ALL DATA LAYER, STRATEGY RIGOR & SETTLEMENT VERIFICATION CHECKS PASSED!");
