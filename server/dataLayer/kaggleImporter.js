import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { db } from "../db.js";
import {
  logQualityIssue,
  resolveCompetition,
  resolvePlayer,
  resolveTeam,
  upsertCanonicalFixture,
} from "./entityMapper.js";

export const DEFAULT_KAGGLE_CUTOFF = "2026-06-12";

export function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function resolveCsvOrGz(dirPath, baseName) {
  const plain = path.join(dirPath, baseName);
  if (fs.existsSync(plain)) return plain;
  const gz = path.join(dirPath, `${baseName}.gz`);
  if (fs.existsSync(gz)) return gz;
  return null;
}

async function streamCsv(filePathOrNull, onRow) {
  if (!filePathOrNull || !fs.existsSync(filePathOrNull)) return { present: false, rows: 0 };
  const rawStream = fs.createReadStream(filePathOrNull);
  const inputStream = filePathOrNull.endsWith(".gz")
    ? rawStream.pipe(zlib.createGunzip())
    : rawStream;
  inputStream.setEncoding("utf8");

  const rl = readline.createInterface({
    input: inputStream,
    crlfDelay: Infinity,
  });

  let headers = null;
  let count = 0;
  for await (const rawLine of rl) {
    const line = rawLine.replace(/^\uFEFF/, "");
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!headers) {
      headers = cols.map((h) => h.trim());
      continue;
    }
    const obj = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = cols[i] !== undefined ? cols[i].trim() : "";
    }
    count++;
    await onRow(obj, count);
  }
  return { present: true, rows: count };
}

function intOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function deriveSeasonFromYearOrDate(seasonCol, dateStr) {
  const y = Number(seasonCol);
  if (Number.isFinite(y) && y >= 1990 && y <= 2035) {
    return `${y}/${y + 1}`;
  }
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ""));
  if (!m) return "";
  const yr = Number(m[1]);
  const mo = Number(m[2]);
  return mo >= 7 ? `${yr}/${yr + 1}` : `${yr - 1}/${yr}`;
}

function formatKaggleDate(val) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(val || "").trim());
  return m ? m[1] : "";
}

/**
 * Import the Kaggle davidcariboo/player-scores Transfermarkt dataset folder into the unified DB.
 * Preserves cutoffDate (default 2026-06-12), derives HT goals from events & cards from appearances,
 * and leaves unavailable team stats (shots, corners, possession, fouls) strictly NULL.
 */
export async function importKaggleDirectory({
  dirPath,
  cutoffDate = DEFAULT_KAGGLE_CUTOFF,
  minDate = "",
  onCompleted = null,
}) {
  const resolvedDir = path.resolve(String(dirPath || ""));
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    const err = new Error(`Kaggle dataset directory not found: ${resolvedDir}`);
    err.status = 400;
    throw err;
  }

  const gamesCsv = resolveCsvOrGz(resolvedDir, "games.csv");
  if (!gamesCsv) {
    const err = new Error(
      `Missing required games.csv (or games.csv.gz) in ${resolvedDir}. Expected files from davidcariboo/player-scores.`
    );
    err.status = 400;
    throw err;
  }

  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO ingestion_runs (id, provider, job_type, status, started_at)
    VALUES (?, 'kaggle', 'historical_import', 'running', ?)
  `).run(runId, startedAt);

  const report = {
    runId,
    dirPath: resolvedDir,
    cutoffDate,
    filesDetected: {},
    counts: {
      competitions: 0,
      teams: 0,
      players: 0,
      valuationsApplied: 0,
      gamesRead: 0,
      gamesImported: 0,
      skippedPostCutoff: 0,
      skippedPreMinDate: 0,
      skippedIncomplete: 0,
      duplicatesSkipped: 0,
      eventsImported: 0,
      htScoresDerived: 0,
      appearancesImported: 0,
      cardMatchesAggregated: 0,
      lineupsMarked: 0,
    },
    dateRange: { minDate: null, maxDate: null },
    warnings: [],
  };

  try {
    const compMemo = new Map();
    const teamMemo = new Map();
    const resolveCompMemo = (payload) => {
      if (compMemo.has(payload.externalId)) return compMemo.get(payload.externalId);
      const cid = resolveCompetition(payload);
      compMemo.set(payload.externalId, cid);
      return cid;
    };
    const resolveTeamMemo = (payload) => {
      if (teamMemo.has(payload.externalId)) return teamMemo.get(payload.externalId);
      const cid = resolveTeam(payload);
      teamMemo.set(payload.externalId, cid);
      return cid;
    };

    // 1. Competitions
    const compCountryMap = new Map();
    const compNameMap = new Map();
    db.exec("BEGIN");
    const compRes = await streamCsv(resolveCsvOrGz(resolvedDir, "competitions.csv"), (r) => {
      const extId = r.competition_id;
      const name = r.name || extId;
      if (!extId) return;
      compCountryMap.set(extId, r.country_name || "");
      compNameMap.set(extId, name);
      resolveCompMemo({
        provider: "kaggle",
        externalId: extId,
        name,
        country: r.country_name || "",
        competitionType: r.type || r.sub_type || "",
        tier: Number(r.is_major_national_league) === 1 || r.sub_type === "first_tier" ? 1 : 2,
      });
      report.counts.competitions++;
    });
    db.exec("COMMIT");
    report.filesDetected["competitions.csv"] = compRes.present;

    // 2. Clubs -> canonical teams
    const clubCountryMap = new Map();
    const clubNameMap = new Map();
    db.exec("BEGIN");
    const clubRes = await streamCsv(resolveCsvOrGz(resolvedDir, "clubs.csv"), (r) => {
      const extId = r.club_id;
      const name = r.name || r.club_code || extId;
      if (!extId || !name) return;
      const country = compCountryMap.get(r.domestic_competition_id) || "";
      clubCountryMap.set(extId, country);
      clubNameMap.set(extId, name);
      resolveTeamMemo({
        provider: "kaggle",
        externalId: extId,
        name,
        country,
      });
      report.counts.teams++;
    });
    db.exec("COMMIT");
    report.filesDetected["clubs.csv"] = clubRes.present;

    // 3. Player Valuations (pre-scan latest valuation <= cutoffDate)
    const latestValuation = new Map();
    const valRes = await streamCsv(resolveCsvOrGz(resolvedDir, "player_valuations.csv"), (r) => {
      const d = formatKaggleDate(r.date);
      if (!d || d > cutoffDate) return;
      const pid = r.player_id;
      const eur = intOrNull(r.market_value_in_eur);
      if (!pid || eur === null) return;
      const prev = latestValuation.get(pid);
      if (!prev || d >= prev.date) {
        latestValuation.set(pid, { date: d, eur });
      }
    });
    report.filesDetected["player_valuations.csv"] = valRes.present;

    // 4. Players
    let pTx = 0;
    db.exec("BEGIN");
    const playerRes = await streamCsv(resolveCsvOrGz(resolvedDir, "players.csv"), (r) => {
      const pid = r.player_id;
      const name = r.name || `${r.first_name || ""} ${r.last_name || ""}`.trim();
      if (!pid || !name) return;
      const teamCid = r.current_club_id
        ? resolveTeamMemo({
            provider: "kaggle",
            externalId: r.current_club_id,
            name: r.current_club_name || clubNameMap.get(r.current_club_id) || r.current_club_id,
          })
        : "";
      const valEntry = latestValuation.get(pid);
      const mv = valEntry?.eur ?? intOrNull(r.market_value_in_eur);
      if (mv !== null) report.counts.valuationsApplied++;
      resolvePlayer({
        provider: "kaggle",
        externalId: pid,
        name,
        position: r.position || r.sub_position || "",
        country: r.country_of_citizenship || "",
        currentTeamId: teamCid,
        marketValueEur: mv,
      });
      report.counts.players++;
      pTx++;
      if (pTx % 3000 === 0) {
        db.exec("COMMIT");
        db.exec("BEGIN");
      }
    });
    db.exec("COMMIT");
    report.filesDetected["players.csv"] = playerRes.present;

    // 5. Games -> canonical fixtures + mirror to historical_matches
    const seenKeys = new Set();
    const extGameToCanonical = new Map();
    const upsertHistStmt = db.prepare(`
      INSERT INTO historical_matches (
        id, match_date, season, league_id, league_name, country_name,
        home_team, away_team, home_score, away_score, ht_home_score, ht_away_score,
        source, imported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'kaggle', ?)
      ON CONFLICT(id) DO UPDATE SET
        season = excluded.season,
        home_score = excluded.home_score,
        away_score = excluded.away_score,
        imported_at = excluded.imported_at
    `);

    const now = new Date().toISOString();
    let inTx = false;
    let txOps = 0;
    const ensureTx = () => {
      if (!inTx) {
        db.exec("BEGIN");
        inTx = true;
      }
    };
    const commitTx = () => {
      if (inTx) {
        db.exec("COMMIT");
        inTx = false;
        txOps = 0;
      }
    };

    const gamesRes = await streamCsv(gamesCsv, (r) => {
      report.counts.gamesRead++;
      const d = formatKaggleDate(r.date);
      if (!d) {
        report.counts.skippedIncomplete++;
        return;
      }
      if (d > cutoffDate) {
        report.counts.skippedPostCutoff++;
        return;
      }
      if (minDate && d < minDate) {
        report.counts.skippedPreMinDate++;
        return;
      }
      const hs = intOrNull(r.home_club_goals);
      const as = intOrNull(r.away_club_goals);
      if (hs === null || as === null || !r.home_club_id || !r.away_club_id) {
        report.counts.skippedIncomplete++;
        return;
      }

      const dedupeKey = `${d}|${r.home_club_id}|${r.away_club_id}`;
      if (seenKeys.has(dedupeKey)) {
        report.counts.duplicatesSkipped++;
        return;
      }
      seenKeys.add(dedupeKey);

      ensureTx();
      const compExtId = r.competition_id || "kaggle_comp";
      const compName = compNameMap.get(compExtId) || compExtId;
      const countryName = compCountryMap.get(compExtId) || clubCountryMap.get(r.home_club_id) || "";
      const compCid = resolveCompMemo({
        provider: "kaggle",
        externalId: compExtId,
        name: compName,
        country: countryName,
        competitionType: r.competition_type || "",
      });

      const homeName = r.home_club_name || clubNameMap.get(r.home_club_id) || `Club ${r.home_club_id}`;
      const awayName = r.away_club_name || clubNameMap.get(r.away_club_id) || `Club ${r.away_club_id}`;
      const homeCid = resolveTeamMemo({
        provider: "kaggle",
        externalId: r.home_club_id,
        name: homeName,
        country: clubCountryMap.get(r.home_club_id) || countryName,
      });
      const awayCid = resolveTeamMemo({
        provider: "kaggle",
        externalId: r.away_club_id,
        name: awayName,
        country: clubCountryMap.get(r.away_club_id) || countryName,
      });

      const season = deriveSeasonFromYearOrDate(r.season, d);
      const canonicalFixId = upsertCanonicalFixture({
        provider: "kaggle",
        externalId: r.game_id,
        matchDate: d,
        season,
        competitionId: compCid,
        competitionName: compName,
        countryName,
        homeTeamId: homeCid,
        awayTeamId: awayCid,
        homeTeamName: homeName,
        awayTeamName: awayName,
        homeScore: hs,
        awayScore: as,
        homePosition: intOrNull(r.home_club_position),
        awayPosition: intOrNull(r.away_club_position),
        status: "finished",
        rawStatus: "FT",
      });

      extGameToCanonical.set(String(r.game_id), {
        canonicalFixId,
        homeClubExtId: String(r.home_club_id),
        awayClubExtId: String(r.away_club_id),
        homeCid,
        awayCid,
        date: d,
      });

      upsertHistStmt.run(
        canonicalFixId,
        d,
        season,
        compCid,
        compName,
        countryName,
        homeName,
        awayName,
        hs,
        as,
        null,
        null,
        now
      );

      if (!report.dateRange.minDate || d < report.dateRange.minDate) report.dateRange.minDate = d;
      if (!report.dateRange.maxDate || d > report.dateRange.maxDate) report.dateRange.maxDate = d;
      report.counts.gamesImported++;
      txOps++;
      if (txOps >= 1500) commitTx();
    });
    commitTx();
    report.filesDetected["games.csv"] = gamesRes.present;

    // 6. Game Events -> match_events + derive 1st-half scores (minute <= 45)
    const insertEventStmt = db.prepare(`
      INSERT OR REPLACE INTO match_events (
        id, fixture_id, team_id, player_id, minute, event_type, sub_type, description, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'kaggle')
    `);
    const htTotals = new Map(); // canonicalFixId -> { h: number, a: number }

    const eventsRes = await streamCsv(resolveCsvOrGz(resolvedDir, "game_events.csv"), (r) => {
      const gameMeta = extGameToCanonical.get(String(r.game_id || ""));
      if (!gameMeta) return;
      ensureTx();
      const clubExt = String(r.club_id || "");
      const teamCid =
        clubExt === gameMeta.homeClubExtId
          ? gameMeta.homeCid
          : clubExt === gameMeta.awayClubExtId
            ? gameMeta.awayCid
            : "";
      const playerCid = r.player_id ? `player:kaggle:${r.player_id}` : "";
      const minute = intOrNull(r.minute);
      const evType = r.type || "Event";
      const evId = r.game_event_id ? `kaggle:${r.game_event_id}` : crypto.randomUUID();

      insertEventStmt.run(
        evId,
        gameMeta.canonicalFixId,
        teamCid,
        playerCid,
        minute,
        evType,
        r.sub_type || "",
        r.description || ""
      );

      if (evType.toLowerCase() === "goals" && minute !== null && minute <= 45) {
        const cur = htTotals.get(gameMeta.canonicalFixId) || { h: 0, a: 0 };
        if (clubExt === gameMeta.homeClubExtId) cur.h++;
        else if (clubExt === gameMeta.awayClubExtId) cur.a++;
        htTotals.set(gameMeta.canonicalFixId, cur);
      }
      report.counts.eventsImported++;
      txOps++;
      if (txOps >= 2000) commitTx();
    });
    commitTx();
    report.filesDetected["game_events.csv"] = eventsRes.present;

    // Apply derived HT scores where events were recorded
    if (htTotals.size > 0) {
      const updFixHt = db.prepare(
        "UPDATE fixtures SET ht_home_score = ?, ht_away_score = ?, has_events = 1 WHERE id = ?"
      );
      const updHistHt = db.prepare(
        "UPDATE historical_matches SET ht_home_score = ?, ht_away_score = ? WHERE id = ?"
      );
      db.exec("BEGIN");
      for (const [fixId, ht] of htTotals.entries()) {
        updFixHt.run(ht.h, ht.a, fixId);
        updHistHt.run(ht.h, ht.a, fixId);
        report.counts.htScoresDerived++;
      }
      db.exec("COMMIT");
    }

    // 7. Appearances -> player_appearances + aggregate match yellow/red cards into fixture_stats
    // NOTE: Shots, corners, possession, and fouls remain strictly NULL (never defaulted to 0).
    const insertAppStmt = db.prepare(`
      INSERT OR REPLACE INTO player_appearances (
        id, fixture_id, player_id, team_id, player_name, match_date,
        minutes_played, goals, assists, yellow_cards, red_cards, is_starter, position, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', 'kaggle')
    `);
    const cardAgg = new Map(); // canonicalFixId -> { hy, hr, ay, ar }

    const appRes = await streamCsv(resolveCsvOrGz(resolvedDir, "appearances.csv"), (r) => {
      const gameMeta = extGameToCanonical.get(String(r.game_id || ""));
      if (!gameMeta) return;
      ensureTx();
      const clubExt = String(r.player_club_id || "");
      const teamCid =
        clubExt === gameMeta.homeClubExtId
          ? gameMeta.homeCid
          : clubExt === gameMeta.awayClubExtId
            ? gameMeta.awayCid
            : "";
      const playerCid = r.player_id ? `player:kaggle:${r.player_id}` : "";
      const yc = intOrNull(r.yellow_cards) || 0;
      const rc = intOrNull(r.red_cards) || 0;
      const appId = r.appearance_id ? `kaggle:${r.appearance_id}` : crypto.randomUUID();

      insertAppStmt.run(
        appId,
        gameMeta.canonicalFixId,
        playerCid,
        teamCid,
        r.player_name || "",
        gameMeta.date,
        intOrNull(r.minutes_played) || 0,
        intOrNull(r.goals) || 0,
        intOrNull(r.assists) || 0,
        yc,
        rc
      );

      const agg = cardAgg.get(gameMeta.canonicalFixId) || { hy: 0, hr: 0, ay: 0, ar: 0 };
      if (clubExt === gameMeta.homeClubExtId) {
        agg.hy += yc;
        agg.hr += rc;
      } else if (clubExt === gameMeta.awayClubExtId) {
        agg.ay += yc;
        agg.ar += rc;
      }
      cardAgg.set(gameMeta.canonicalFixId, agg);

      report.counts.appearancesImported++;
      txOps++;
      if (txOps >= 2000) commitTx();
    });
    commitTx();
    report.filesDetected["appearances.csv"] = appRes.present;

    if (cardAgg.size > 0) {
      const insertStat = db.prepare(`
        INSERT INTO fixture_stats (
          fixture_id, team_id, side, shots_total, shots_on_target, shots_off_target,
          blocked_shots, corners, possession_pct, fouls, yellow_cards, red_cards, xg, source, updated_at
        ) VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL, 'kaggle', ?)
        ON CONFLICT(fixture_id, side) DO UPDATE SET
          yellow_cards = COALESCE(fixture_stats.yellow_cards, excluded.yellow_cards),
          red_cards = COALESCE(fixture_stats.red_cards, excluded.red_cards),
          updated_at = excluded.updated_at
      `);
      db.exec("BEGIN");
      for (const [fixId, agg] of cardAgg.entries()) {
        const meta = db.prepare("SELECT home_team_id, away_team_id FROM fixtures WHERE id = ?").get(fixId);
        if (!meta) continue;
        insertStat.run(fixId, meta.home_team_id, "home", agg.hy, agg.hr, now);
        insertStat.run(fixId, meta.away_team_id, "away", agg.ay, agg.ar, now);
        report.counts.cardMatchesAggregated++;
      }
      db.exec("COMMIT");
    }

    // 8. Optional game_lineups.csv -> mark starter status & fixtures.has_lineups
    const lineupFixSet = new Set();
    const updStarter = db.prepare(
      "UPDATE player_appearances SET is_starter = ?, position = COALESCE(NULLIF(position, ''), ?) WHERE fixture_id = ? AND player_id = ?"
    );
    const lineupRes = await streamCsv(resolveCsvOrGz(resolvedDir, "game_lineups.csv"), (r) => {
      const gameMeta = extGameToCanonical.get(String(r.game_id || ""));
      if (!gameMeta) return;
      ensureTx();
      const isStarter = String(r.type || "").toLowerCase().includes("starting") ? 1 : 0;
      if (r.player_id) {
        updStarter.run(isStarter, r.position || "", gameMeta.canonicalFixId, `player:kaggle:${r.player_id}`);
      }
      lineupFixSet.add(gameMeta.canonicalFixId);
      txOps++;
      if (txOps >= 2000) commitTx();
    });
    commitTx();
    report.filesDetected["game_lineups.csv"] = lineupRes.present;
    if (lineupFixSet.size > 0) {
      const markLineup = db.prepare("UPDATE fixtures SET has_lineups = 1 WHERE id = ?");
      db.exec("BEGIN");
      for (const fid of lineupFixSet) {
        markLineup.run(fid);
        report.counts.lineupsMarked++;
      }
      db.exec("COMMIT");
    }

    if (report.counts.duplicatesSkipped > 0) {
      logQualityIssue({
        severity: "info",
        issueType: "kaggle_duplicates_skipped",
        entityType: "dataset",
        entityId: runId,
        provider: "kaggle",
        details: { duplicatesSkipped: report.counts.duplicatesSkipped },
      });
    }

    if (typeof onCompleted === "function") {
      await onCompleted(report);
    }

    const finishedAt = new Date().toISOString();
    db.prepare(`
      UPDATE ingestion_runs SET
        status = 'completed',
        finished_at = ?,
        records_read = ?,
        records_upserted = ?,
        duplicates_skipped = ?,
        warnings_count = ?,
        summary_json = ?
      WHERE id = ?
    `).run(
      finishedAt,
      report.counts.gamesRead,
      report.counts.gamesImported,
      report.counts.duplicatesSkipped,
      report.counts.skippedPostCutoff + report.counts.skippedIncomplete,
      JSON.stringify(report),
      runId
    );

    return report;
  } catch (err) {
    db.prepare(
      "UPDATE ingestion_runs SET status = 'failed', finished_at = ?, summary_json = ? WHERE id = ?"
    ).run(new Date().toISOString(), JSON.stringify({ error: err.message }), runId);
    throw err;
  }
}
