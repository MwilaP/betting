import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "../db.js";
import { resolveCompetition, resolveTeam, upsertCanonicalFixture } from "./entityMapper.js";
import { parseCsvLine } from "./kaggleImporter.js";

export const FDUK_LEAGUES = [
  { code: "E0", name: "Premier League", country: "England", tier: 1 },
  { code: "E1", name: "Championship", country: "England", tier: 2 },
  { code: "SP1", name: "La Liga", country: "Spain", tier: 1 },
  { code: "SP2", name: "Segunda Division", country: "Spain", tier: 2 },
  { code: "I1", name: "Serie A", country: "Italy", tier: 1 },
  { code: "I2", name: "Serie B", country: "Italy", tier: 2 },
  { code: "D1", name: "Bundesliga", country: "Germany", tier: 1 },
  { code: "D2", name: "2. Bundesliga", country: "Germany", tier: 2 },
  { code: "F1", name: "Ligue 1", country: "France", tier: 1 },
  { code: "F2", name: "Ligue 2", country: "France", tier: 2 },
  { code: "N1", name: "Eredivisie", country: "Netherlands", tier: 1 },
  { code: "P1", name: "Primeira Liga", country: "Portugal", tier: 1 },
  { code: "B1", name: "Pro League", country: "Belgium", tier: 1 },
  { code: "SC0", name: "Scottish Premiership", country: "Scotland", tier: 1 },
  { code: "T1", name: "Super Lig", country: "Turkey", tier: 1 },
];

export const FDUK_SEASONS = ["2021", "2122", "2223", "2324", "2425", "2526"];

function formatFdukSeason(code) {
  const s = String(code);
  return `20${s.slice(0, 2)}/20${s.slice(2, 4)}`;
}

function normalizeFdukDate(raw) {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (!m) return "";
  const dd = m[1].padStart(2, "0");
  const mm = m[2].padStart(2, "0");
  const yyRaw = m[3];
  const yyyy = yyRaw.length === 2 ? (Number(yyRaw) >= 70 ? `19${yyRaw}` : `20${yyRaw}`) : yyRaw;
  return `${yyyy}-${mm}-${dd}`;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function intOrNull(v) {
  const n = numOrNull(v);
  return n === null ? null : Math.trunc(n);
}

/**
 * Parse and ingest one Football-Data.co.uk CSV text buffer into canonical fixtures,
 * fixture_stats (Shots, SOT, Corners, Fouls, Yellow/Red Cards), and historical_matches.
 */
export function importFootballDataUkCsvText({
  csvText,
  leagueCode,
  leagueName,
  country,
  tier = 1,
  seasonCode,
  cutoffDate = "2026-06-12",
}) {
  const lines = String(csvText || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "");
  if (lines.length < 2) return { read: 0, imported: 0, withStats: 0, skippedPostCutoff: 0 };

  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const idx = new Map(headers.map((h, i) => [h, i]));
  const get = (cols, name) => {
    const i = idx.get(name);
    return i !== undefined && cols[i] !== undefined ? cols[i].trim() : "";
  };

  const seasonLabel = formatFdukSeason(seasonCode);
  const compCid = resolveCompetition({
    provider: "football_data_uk",
    externalId: `${leagueCode}`,
    name: leagueName,
    country,
    competitionType: "domestic_league",
    tier,
  });

  const statStmt = db.prepare(`
    INSERT INTO fixture_stats (
      fixture_id, team_id, side, shots_total, shots_on_target, shots_off_target,
      blocked_shots, corners, possession_pct, fouls, yellow_cards, red_cards, xg, source, updated_at
    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, ?, NULL, 'football_data_uk', ?)
    ON CONFLICT(fixture_id, side) DO UPDATE SET
      shots_total = COALESCE(excluded.shots_total, fixture_stats.shots_total),
      shots_on_target = COALESCE(excluded.shots_on_target, fixture_stats.shots_on_target),
      corners = COALESCE(excluded.corners, fixture_stats.corners),
      fouls = COALESCE(excluded.fouls, fixture_stats.fouls),
      yellow_cards = COALESCE(excluded.yellow_cards, fixture_stats.yellow_cards),
      red_cards = COALESCE(excluded.red_cards, fixture_stats.red_cards),
      source = 'football_data_uk',
      updated_at = excluded.updated_at
  `);

  const histStmt = db.prepare(`
    INSERT INTO historical_matches (
      id, match_date, season, league_id, league_name, country_name,
      home_team, away_team, home_score, away_score, ht_home_score, ht_away_score,
      source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'football_data_uk', ?)
    ON CONFLICT(id) DO UPDATE SET
      ht_home_score = COALESCE(excluded.ht_home_score, historical_matches.ht_home_score),
      ht_away_score = COALESCE(excluded.ht_away_score, historical_matches.ht_away_score),
      imported_at = excluded.imported_at
  `);

  const teamMemo = new Map();
  const resolveTeamMemo = (teamName) => {
    if (teamMemo.has(teamName)) return teamMemo.get(teamName);
    const cid = resolveTeam({
      provider: "football_data_uk",
      externalId: `${country}:${teamName}`,
      name: teamName,
      country,
    });
    teamMemo.set(teamName, cid);
    return cid;
  };

  let read = 0;
  let imported = 0;
  let withStats = 0;
  let skippedPostCutoff = 0;
  const now = new Date().toISOString();

  db.exec("BEGIN");
  try {
    for (let r = 1; r < lines.length; r++) {
      const cols = parseCsvLine(lines[r]);
      read++;
      const d = normalizeFdukDate(get(cols, "Date"));
      const homeName = get(cols, "HomeTeam") || get(cols, "Home");
      const awayName = get(cols, "AwayTeam") || get(cols, "Away");
      const hs = intOrNull(get(cols, "FTHG") || get(cols, "HG"));
      const as = intOrNull(get(cols, "FTAG") || get(cols, "AG"));

      if (!d || !homeName || !awayName || hs === null || as === null) continue;
      if (cutoffDate && d > cutoffDate) {
        skippedPostCutoff++;
        continue;
      }

      const htH = intOrNull(get(cols, "HTHG"));
      const htA = intOrNull(get(cols, "HTAG"));
      const hsShots = intOrNull(get(cols, "HS"));
      const asShots = intOrNull(get(cols, "AS"));
      const hSot = intOrNull(get(cols, "HST"));
      const aSot = intOrNull(get(cols, "AST"));
      const hCor = intOrNull(get(cols, "HC"));
      const aCor = intOrNull(get(cols, "AC"));
      const hFouls = intOrNull(get(cols, "HF"));
      const aFouls = intOrNull(get(cols, "AF"));
      const hYc = intOrNull(get(cols, "HY"));
      const aYc = intOrNull(get(cols, "AY"));
      const hRc = intOrNull(get(cols, "HR"));
      const aRc = intOrNull(get(cols, "AR"));

      const hasDetailedStats =
        hSot !== null || aSot !== null || hCor !== null || aCor !== null || hsShots !== null;

      const oddH = numOrNull(get(cols, "B365H") || get(cols, "AvgH"));
      const oddD = numOrNull(get(cols, "B365D") || get(cols, "AvgD"));
      const oddA = numOrNull(get(cols, "B365A") || get(cols, "AvgA"));
      const oddO25 = numOrNull(get(cols, "B365>2.5") || get(cols, "Avg>2.5"));
      const oddU25 = numOrNull(get(cols, "B365<2.5") || get(cols, "Avg<2.5"));
      const hasOdds = Boolean(oddH || oddO25);
      const oddsObj = hasOdds
        ? {
            ...(oddH && oddD && oddA ? { x2: { home: { odd: oddH }, draw: { odd: oddD }, away: { odd: oddA } } } : {}),
            ...(oddO25 || oddU25 ? { ou: { "2.5": { ...(oddO25 ? { over: { odd: oddO25 } } : {}), ...(oddU25 ? { under: { odd: oddU25 } } : {}) } } } : {}),
          }
        : null;

      const homeCid = resolveTeamMemo(homeName);
      const awayCid = resolveTeamMemo(awayName);
      const extFixId = `${leagueCode}:${d}:${homeName}:${awayName}`;

      const canonicalFixId = upsertCanonicalFixture({
        provider: "football_data_uk",
        externalId: extFixId,
        matchDate: d,
        kickoffTime: get(cols, "Time"),
        season: seasonLabel,
        competitionId: compCid,
        competitionName: leagueName,
        countryName: country,
        homeTeamId: homeCid,
        awayTeamId: awayCid,
        homeTeamName: homeName,
        awayTeamName: awayName,
        homeScore: hs,
        awayScore: as,
        htHomeScore: htH,
        htAwayScore: htA,
        status: "finished",
        rawStatus: "FT",
        hasMatchStats: hasDetailedStats ? 1 : 0,
        hasOdds: hasOdds ? 1 : 0,
        oddsObj,
      });

      if (hasDetailedStats || hYc !== null || hFouls !== null) {
        statStmt.run(canonicalFixId, homeCid, "home", hsShots, hSot, hCor, hFouls, hYc, hRc, now);
        statStmt.run(canonicalFixId, awayCid, "away", asShots, aSot, aCor, aFouls, aYc, aRc, now);
        if (hasDetailedStats) withStats++;
      }

      histStmt.run(
        canonicalFixId,
        d,
        seasonLabel,
        compCid,
        leagueName,
        country,
        homeName,
        awayName,
        hs,
        as,
        htH,
        htA,
        now
      );
      imported++;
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

  return { read, imported, withStats, skippedPostCutoff };
}

/**
 * Download (with local disk cache) & import Football-Data.co.uk CSVs across selected seasons and leagues.
 */
export async function downloadAndImportFootballDataUk({
  seasons = FDUK_SEASONS,
  leagues = FDUK_LEAGUES,
  cutoffDate = "2026-06-12",
  cacheDir = "",
  forceDownload = false,
  onCompleted = null,
} = {}) {
  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO ingestion_runs (id, provider, job_type, status, started_at)
    VALUES (?, 'football_data_uk', 'fduk_batch_sync', 'running', ?)
  `).run(runId, startedAt);

  if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });

  const tasks = [];
  for (const s of seasons) {
    for (const l of leagues) tasks.push({ seasonCode: s, ...l });
  }

  let filesFetched = 0;
  let totalRead = 0;
  let totalImported = 0;
  let totalWithStats = 0;
  let totalSkippedPostCutoff = 0;
  const failedFiles = [];

  try {
    // Download CSVs in controlled batches of 6
    for (let i = 0; i < tasks.length; i += 6) {
      const batch = tasks.slice(i, i + 6);
      const texts = await Promise.all(
        batch.map(async (t) => {
          const cachedFile = cacheDir ? path.join(cacheDir, `${t.seasonCode}_${t.code}.csv`) : "";
          if (cachedFile && !forceDownload && fs.existsSync(cachedFile) && fs.statSync(cachedFile).size > 200) {
            return { task: t, text: fs.readFileSync(cachedFile, "utf8") };
          }
          const url = `https://www.football-data.co.uk/mmz4281/${t.seasonCode}/${t.code}.csv`;
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 15000);
            const res = await fetch(url, { signal: ctrl.signal });
            clearTimeout(timer);
            if (!res.ok) return { task: t, error: `HTTP ${res.status}` };
            const text = await res.text();
            if (cachedFile && text.length > 100) fs.writeFileSync(cachedFile, text, "utf8");
            filesFetched++;
            return { task: t, text };
          } catch (err) {
            return { task: t, error: err.message };
          }
        })
      );

      for (const item of texts) {
        if (!item.text) {
          failedFiles.push(`${item.task.seasonCode}/${item.task.code}: ${item.error || "empty"}`);
          continue;
        }
        const res = importFootballDataUkCsvText({
          csvText: item.text,
          leagueCode: item.task.code,
          leagueName: item.task.name,
          country: item.task.country,
          tier: item.task.tier,
          seasonCode: item.task.seasonCode,
          cutoffDate,
        });
        totalRead += res.read;
        totalImported += res.imported;
        totalWithStats += res.withStats;
        totalSkippedPostCutoff += res.skippedPostCutoff;
      }
    }

    const summary = {
      seasons: seasons.length,
      leagues: leagues.length,
      filesFetched,
      totalRead,
      totalImported,
      totalWithStats,
      totalSkippedPostCutoff,
      failedCount: failedFiles.length,
    };

    if (typeof onCompleted === "function") await onCompleted(summary);

    db.prepare(`
      UPDATE ingestion_runs SET
        status = 'completed', finished_at = ?, records_read = ?, records_upserted = ?,
        warnings_count = ?, summary_json = ?
      WHERE id = ?
    `).run(
      new Date().toISOString(),
      totalRead,
      totalImported,
      totalSkippedPostCutoff + failedFiles.length,
      JSON.stringify(summary),
      runId
    );

    return summary;
  } catch (err) {
    db.prepare(
      "UPDATE ingestion_runs SET status = 'failed', finished_at = ?, summary_json = ? WHERE id = ?"
    ).run(new Date().toISOString(), JSON.stringify({ error: err.message }), runId);
    throw err;
  }
}
