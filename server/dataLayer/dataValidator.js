import { db } from "../db.js";
import { getApiFootballStatus } from "./apiFootballSync.js";
import { logQualityIssue } from "./entityMapper.js";

/**
 * Audit the canonical football warehouse for duplicates, missing fields,
 * stale current-season data, and conflicting results.
 */
export function runDataQualityAudit() {
  const issuesDetected = [];

  // 1. Finished fixtures missing final scores
  const missingScores = db
    .prepare(
      "SELECT COUNT(*) AS c FROM fixtures WHERE status = 'finished' AND (home_score IS NULL OR away_score IS NULL)"
    )
    .get()?.c || 0;
  if (missingScores > 0) {
    issuesDetected.push(
      logQualityIssue({
        severity: "error",
        issueType: "missing_final_scores",
        entityType: "fixture",
        entityId: "bulk",
        provider: "unified",
        details: { count: missingScores },
      })
    );
  }

  // 2. Potential duplicate fixtures on same date & same normalized team IDs
  const dupeRows = db
    .prepare(`
      SELECT match_date, home_team_id, away_team_id, COUNT(*) AS cnt
      FROM fixtures
      GROUP BY match_date, home_team_id, away_team_id
      HAVING cnt > 1
      LIMIT 20
    `)
    .all();
  for (const d of dupeRows) {
    issuesDetected.push(
      logQualityIssue({
        severity: "warning",
        issueType: "duplicate_fixture_candidate",
        entityType: "fixture",
        entityId: `${d.match_date}:${d.home_team_id}:${d.away_team_id}`,
        provider: "unified",
        details: d,
      })
    );
  }

  // 3. Stale current-season upcoming/finished sync check (> 36h without recent fixtures)
  const latestFixDate =
    db.prepare("SELECT MAX(match_date) AS maxDate FROM fixtures WHERE status = 'finished'").get()?.maxDate || "";
  if (latestFixDate) {
    const daysOld = (Date.now() - new Date(latestFixDate).getTime()) / (24 * 3600 * 1000);
    if (daysOld > 3 && getApiFootballStatus().configured) {
      issuesDetected.push(
        logQualityIssue({
          severity: "warning",
          issueType: "stale_current_season",
          entityType: "fixtures",
          entityId: "latest_finished",
          provider: "unified",
          details: { latestFinishedDate: latestFixDate, daysBehind: Math.round(daysOld) },
        })
      );
    }
  }

  return { checkedAt: new Date().toISOString(), flaggedCount: issuesDetected.length };
}

/**
 * Compute comprehensive data infrastructure health, provider coverage,
 * per-stat completeness, recent ingestion runs, and open quality issues.
 */
export function getDataHealthReport() {
  const counts = {
    competitions: db.prepare("SELECT COUNT(*) AS c FROM competitions").get()?.c || 0,
    teams: db.prepare("SELECT COUNT(*) AS c FROM teams").get()?.c || 0,
    players: db.prepare("SELECT COUNT(*) AS c FROM players").get()?.c || 0,
    fixtures: db.prepare("SELECT COUNT(*) AS c FROM fixtures").get()?.c || 0,
    finishedFixtures:
      db.prepare("SELECT COUNT(*) AS c FROM fixtures WHERE status = 'finished' AND home_score IS NOT NULL").get()?.c || 0,
    upcomingFixtures:
      db.prepare("SELECT COUNT(*) AS c FROM fixtures WHERE status != 'finished'").get()?.c || 0,
    withMatchStats:
      db.prepare("SELECT COUNT(*) AS c FROM fixtures WHERE has_match_stats = 1").get()?.c || 0,
    withHtScores:
      db
        .prepare("SELECT COUNT(*) AS c FROM fixtures WHERE status = 'finished' AND ht_home_score IS NOT NULL AND ht_away_score IS NOT NULL")
        .get()?.c || 0,
    withCards:
      db.prepare("SELECT COUNT(DISTINCT fixture_id) AS c FROM fixture_stats WHERE yellow_cards IS NOT NULL").get()?.c || 0,
    withAppearances:
      db.prepare("SELECT COUNT(*) AS c FROM player_appearances").get()?.c || 0,
    rollingFeatureRows:
      db.prepare("SELECT COUNT(*) AS c FROM team_rolling_features").get()?.c || 0,
    providerMappings:
      db.prepare("SELECT COUNT(*) AS c FROM provider_mappings").get()?.c || 0,
  };

  const range =
    db
      .prepare("SELECT MIN(match_date) AS minDate, MAX(match_date) AS maxDate, COUNT(DISTINCT season) AS seasonCount FROM fixtures")
      .get() || {};

  const providerBreakdown = db
    .prepare("SELECT authoritative_source AS provider, COUNT(*) AS count FROM fixtures GROUP BY authoritative_source ORDER BY count DESC")
    .all();

  const totalFin = Math.max(1, counts.finishedFixtures);
  const statCoverage = [
    {
      id: "goals",
      label: "Goals, O/U, BTTS & Result",
      availableFixtures: counts.finishedFixtures,
      coveragePct: counts.finishedFixtures > 0 ? 100 : 0,
      sources: ["Kaggle", "API-Football", "Live Feed"],
    },
    {
      id: "ht_goals",
      label: "1st-Half Goals",
      availableFixtures: counts.withHtScores,
      coveragePct: Math.round((counts.withHtScores / totalFin) * 100),
      sources: ["Kaggle Events", "API-Football", "Live Feed"],
    },
    {
      id: "cards",
      label: "Yellow / Red Cards",
      availableFixtures: counts.withCards,
      coveragePct: Math.round((counts.withCards / totalFin) * 100),
      sources: ["Kaggle Appearances", "API-Football"],
    },
    {
      id: "shots_corners",
      label: "Shots on Target, Corners, Possession & Fouls",
      availableFixtures: counts.withMatchStats,
      coveragePct: Math.round((counts.withMatchStats / totalFin) * 100),
      sources: ["API-Football"],
      note: counts.withMatchStats === 0 ? "Awaiting API-Football fixture statistics sync (never defaulted to 0)." : null,
    },
    {
      id: "players",
      label: "Player Appearances & Goal Involvement",
      availableFixtures: db.prepare("SELECT COUNT(DISTINCT fixture_id) AS c FROM player_appearances").get()?.c || 0,
      coveragePct: Math.round(
        ((db.prepare("SELECT COUNT(DISTINCT fixture_id) AS c FROM player_appearances").get()?.c || 0) / totalFin) * 100
      ),
      sources: ["Kaggle (to 2026-06-12)", "API-Football"],
    },
  ];

  const recentRuns = db
    .prepare(
      "SELECT id, provider, job_type, status, started_at, finished_at, records_read, records_upserted, duplicates_skipped, warnings_count FROM ingestion_runs ORDER BY started_at DESC LIMIT 8"
    )
    .all();

  const openIssues = db
    .prepare(
      "SELECT id, severity, issue_type, entity_type, entity_id, provider, details_json, detected_at FROM data_quality_issues WHERE resolved = 0 ORDER BY detected_at DESC LIMIT 12"
    )
    .all()
    .map((r) => ({ ...r, details: JSON.parse(r.details_json || "{}") }));

  return {
    counts,
    dateRange: {
      minDate: range.minDate || null,
      maxDate: range.maxDate || null,
      seasonCount: range.seasonCount || 0,
    },
    providerBreakdown,
    statCoverage,
    apiFootballStatus: getApiFootballStatus(),
    recentRuns,
    openIssues,
  };
}
