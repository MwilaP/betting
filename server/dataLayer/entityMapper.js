import crypto from "node:crypto";
import { db } from "../db.js";

/**
 * Authoritative source priority matrix per data category.
 * Higher-index providers cannot silently overwrite higher-priority truth.
 */
export const AUTHORITATIVE_PRIORITY = {
  match_results: ["azazasport", "football_data_uk", "kaggle"],
  match_stats: ["football_data_uk", "kaggle"],
  upcoming_fixtures: ["azazasport"],
  historical_players: ["kaggle"],
  odds: ["azazasport", "football_data_uk"],
};

const CLUB_ALIASES = new Map([
  ["man utd", "manchester united"],
  ["man united", "manchester united"],
  ["man city", "manchester city"],
  ["nott m forest", "nottingham forest"],
  ["nottm forest", "nottingham forest"],
  ["nott'm forest", "nottingham forest"],
  ["sheffield utd", "sheffield united"],
  ["west brom", "west bromwich albion"],
  ["psg", "paris saint germain"],
  ["paris sg", "paris saint germain"],
  ["st etienne", "saint etienne"],
  ["wolves", "wolverhampton wanderers"],
  ["wolverhampton", "wolverhampton wanderers"],
  ["spurs", "tottenham hotspur"],
  ["tottenham", "tottenham hotspur"],
  ["inter milan", "internazionale"],
  ["inter", "internazionale"],
  ["verona", "hellas verona"],
  ["ac milan", "milan"],
  ["bayern munich", "bayern munchen"],
  ["m gladbach", "borussia monchengladbach"],
  ["m'gladbach", "borussia monchengladbach"],
  ["ein frankfurt", "eintracht frankfurt"],
  ["fc koln", "koln"],
  ["leverkusen", "bayer leverkusen"],
  ["dortmund", "borussia dortmund"],
  ["mainz", "mainz 05"],
  ["hertha", "hertha bsc"],
  ["ath bilbao", "athletic club"],
  ["athletic bilbao", "athletic club"],
  ["ath madrid", "atletico de madrid"],
  ["atletico madrid", "atletico de madrid"],
  ["espanol", "espanyol"],
  ["sociedad", "real sociedad"],
  ["real sociedad", "real sociedad"],
  ["vallecano", "rayo vallecano"],
  ["betis", "real betis"],
  ["newcastle", "newcastle united"],
  ["west ham", "west ham united"],
  ["leeds", "leeds united"],
  ["brighton", "brighton hove albion"],
  ["qpr", "queens park rangers"],
  ["rb leipzig", "rasenballsport leipzig"],
  ["sporting cp", "sporting clube portugal"],
  ["sp lisbon", "sporting clube portugal"],
  ["sp braga", "braga"],
  ["fc porto", "porto"],
  ["sl benfica", "benfica"],
  ["psv eindhoven", "psv"],
  ["az alkmaar", "az"],
  ["feyenoord", "feyenoord"],
]);

const STRIP_TOKENS = new Set([
  "fc",
  "cf",
  "sc",
  "ac",
  "afc",
  "fk",
  "sk",
  "cd",
  "ud",
  "sv",
  "as",
  "ss",
  "bk",
  "if",
  "ik",
  "sd",
  "rc",
  "ca",
  "club",
  "de",
  "futbol",
  "football",
  "calcio",
]);

export function normalizeName(str) {
  let clean = String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) return "";
  if (CLUB_ALIASES.has(clean)) clean = CLUB_ALIASES.get(clean);

  const tokens = clean.split(" ").filter((t) => t && !STRIP_TOKENS.has(t));
  const joined = (tokens.length > 0 ? tokens : clean.split(" ")).join(" ").trim();
  return CLUB_ALIASES.get(joined) || joined;
}

export function tokenSimilarity(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const setA = new Set(na.split(" ").filter(Boolean));
  const setB = new Set(nb.split(" ").filter(Boolean));
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function providerPriority(category, provider) {
  const order = AUTHORITATIVE_PRIORITY[category] || [];
  const idx = order.indexOf(String(provider || ""));
  return idx === -1 ? 99 : idx;
}

const stmts = {
  getMapped: db.prepare("SELECT canonical_id FROM provider_mappings WHERE provider = ? AND entity_type = ? AND external_id = ?"),
  upsertMap: db.prepare(`
    INSERT INTO provider_mappings (
      provider, entity_type, external_id, canonical_id, external_name, confidence, match_method, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider, entity_type, external_id) DO UPDATE SET
      canonical_id = excluded.canonical_id,
      external_name = excluded.external_name,
      confidence = excluded.confidence,
      match_method = excluded.match_method,
      updated_at = excluded.updated_at
  `),
  insertIssue: db.prepare(`
    INSERT INTO data_quality_issues (
      id, severity, issue_type, entity_type, entity_id, provider, details_json, detected_at, resolved
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(id) DO UPDATE SET
      severity = excluded.severity,
      details_json = excluded.details_json,
      detected_at = excluded.detected_at,
      resolved = 0
  `),
  updCompCov: db.prepare("UPDATE competitions SET coverage_json = ?, updated_at = ? WHERE id = ?"),
  findCompNorm: db.prepare("SELECT id, canonical_name, normalized_name, country FROM competitions WHERE normalized_name = ?"),
  insertComp: db.prepare(`
    INSERT INTO competitions (
      id, canonical_name, normalized_name, country, competition_type, tier, active, coverage_json, primary_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      canonical_name = excluded.canonical_name,
      coverage_json = CASE WHEN excluded.coverage_json != '{}' THEN excluded.coverage_json ELSE competitions.coverage_json END,
      updated_at = excluded.updated_at
  `),
  updTeamLogo: db.prepare("UPDATE teams SET logo_url = COALESCE(NULLIF(logo_url, ''), ?), updated_at = ? WHERE id = ?"),
  findTeamNorm: db.prepare("SELECT id, canonical_name, country FROM teams WHERE normalized_name = ?"),
  findTeamLike: db.prepare("SELECT id, canonical_name, normalized_name, country FROM teams WHERE normalized_name LIKE ? LIMIT 15"),
  insertTeam: db.prepare(`
    INSERT INTO teams (id, canonical_name, normalized_name, country, logo_url, primary_source, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      canonical_name = excluded.canonical_name,
      logo_url = COALESCE(NULLIF(teams.logo_url, ''), excluded.logo_url),
      updated_at = excluded.updated_at
  `),
  updPlayerVal: db.prepare("UPDATE players SET market_value_eur = ?, updated_at = ? WHERE id = ?"),
  insertPlayer: db.prepare(`
    INSERT INTO players (
      id, canonical_name, normalized_name, position, country, current_team_id, market_value_eur, primary_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      canonical_name = excluded.canonical_name,
      position = COALESCE(NULLIF(excluded.position, ''), players.position),
      current_team_id = COALESCE(NULLIF(excluded.current_team_id, ''), players.current_team_id),
      market_value_eur = COALESCE(excluded.market_value_eur, players.market_value_eur),
      updated_at = excluded.updated_at
  `),
  findFixByTeams: db.prepare("SELECT id FROM fixtures WHERE match_date = ? AND home_team_id = ? AND away_team_id = ? LIMIT 1"),
  getFixById: db.prepare("SELECT * FROM fixtures WHERE id = ?"),
  insertFix: db.prepare(`
    INSERT INTO fixtures (
      id, match_date, kickoff_time, season, competition_id, competition_name, country_name,
      home_team_id, away_team_id, home_team_name, away_team_name,
      home_score, away_score, ht_home_score, ht_away_score, home_position, away_position,
      status, raw_status, has_match_stats, has_events, has_lineups, has_odds,
      authoritative_source, quality_score, odds_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  updateFix: db.prepare(`
    UPDATE fixtures SET
      kickoff_time = COALESCE(NULLIF(?, ''), kickoff_time),
      season = COALESCE(NULLIF(?, ''), season),
      competition_id = COALESCE(NULLIF(?, ''), competition_id),
      competition_name = COALESCE(NULLIF(?, ''), competition_name),
      country_name = COALESCE(NULLIF(?, ''), country_name),
      home_score = ?,
      away_score = ?,
      ht_home_score = COALESCE(?, ht_home_score),
      ht_away_score = COALESCE(?, ht_away_score),
      home_position = COALESCE(?, home_position),
      away_position = COALESCE(?, away_position),
      status = ?,
      raw_status = COALESCE(NULLIF(?, ''), raw_status),
      has_match_stats = MAX(has_match_stats, ?),
      has_events = MAX(has_events, ?),
      has_lineups = MAX(has_lineups, ?),
      has_odds = MAX(has_odds, ?),
      authoritative_source = ?,
      odds_json = CASE WHEN ? = 1 THEN ? ELSE odds_json END,
      updated_at = ?
    WHERE id = ?
  `),
};

export function logQualityIssue({
  severity = "warning",
  issueType,
  entityType = "",
  entityId = "",
  provider = "",
  details = {},
}) {
  const rawKey = `${issueType}|${entityType}|${entityId}|${provider}`;
  const id = crypto.createHash("sha1").update(rawKey).digest("hex").slice(0, 24);
  const now = new Date().toISOString();
  stmts.insertIssue.run(id, severity, issueType, entityType, String(entityId), provider, JSON.stringify(details), now);
  return id;
}

function getMappedCanonical(provider, entityType, externalId) {
  if (!externalId) return null;
  const row = stmts.getMapped.get(provider, entityType, String(externalId));
  return row?.canonical_id || null;
}

function upsertMapping({ provider, entityType, externalId, canonicalId, externalName, confidence, matchMethod }) {
  if (!externalId || !canonicalId) return;
  const now = new Date().toISOString();
  stmts.upsertMap.run(provider, entityType, String(externalId), canonicalId, String(externalName || ""), confidence, matchMethod, now);
}

export function resolveCompetition({
  provider,
  externalId,
  name,
  country = "",
  competitionType = "",
  tier = 2,
  coverage = null,
}) {
  const ext = String(externalId || normalizeName(name) || name || "").trim();
  const cleanName = String(name || ext || "Unknown Competition").trim();
  const norm = normalizeName(cleanName);
  const now = new Date().toISOString();

  const existingId = ext ? getMappedCanonical(provider, "competition", ext) : null;
  if (existingId) {
    if (coverage) {
      stmts.updCompCov.run(JSON.stringify(coverage), now, existingId);
    }
    return existingId;
  }

  let matched = null;
  let confidence = 1.0;
  let matchMethod = "provider_native";

  if (norm) {
    const candidates = stmts.findCompNorm.all(norm);

    if (candidates.length === 1) {
      const c = candidates[0];
      const sameCountry =
        !country || !c.country || normalizeName(country) === normalizeName(c.country);
      if (sameCountry) {
        matched = c.id;
        confidence = 0.98;
        matchMethod = "normalized_exact";
      } else {
        logQualityIssue({
          severity: "warning",
          issueType: "ambiguous_entity_mapping",
          entityType: "competition",
          entityId: `${provider}:${ext}`,
          provider,
          details: { externalName: cleanName, country, candidateId: c.id, candidateCountry: c.country },
        });
      }
    } else if (candidates.length > 1) {
      const exactCountry = candidates.find(
        (c) => country && c.country && normalizeName(c.country) === normalizeName(country)
      );
      if (exactCountry) {
        matched = exactCountry.id;
        confidence = 0.99;
        matchMethod = "normalized_with_country";
      } else {
        logQualityIssue({
          severity: "warning",
          issueType: "ambiguous_entity_mapping",
          entityType: "competition",
          entityId: `${provider}:${ext}`,
          provider,
          details: { externalName: cleanName, country, candidates: candidates.map((c) => c.id) },
        });
      }
    }
  }

  const canonicalId = matched || `comp:${provider}:${ext}`;
  if (!matched) {
    stmts.insertComp.run(
      canonicalId,
      cleanName,
      norm || cleanName.toLowerCase(),
      String(country || ""),
      String(competitionType || ""),
      Number(tier) || 2,
      JSON.stringify(coverage || {}),
      provider,
      now
    );
  }

  if (ext) {
    upsertMapping({
      provider,
      entityType: "competition",
      externalId: ext,
      canonicalId,
      externalName: cleanName,
      confidence,
      matchMethod,
    });
  }
  return canonicalId;
}

export function resolveTeam({ provider, externalId, name, country = "", logoUrl = "" }) {
  const cleanName = String(name || "").trim();
  const norm = normalizeName(cleanName);
  const ext = String(externalId || norm || cleanName).trim();
  const now = new Date().toISOString();

  const existingId = ext ? getMappedCanonical(provider, "team", ext) : null;
  if (existingId) {
    if (logoUrl) {
      stmts.updTeamLogo.run(logoUrl, now, existingId);
    }
    return existingId;
  }

  let matched = null;
  let confidence = 1.0;
  let matchMethod = "provider_native";

  if (norm) {
    const exactRows = stmts.findTeamNorm.all(norm);

    if (exactRows.length === 1) {
      const c = exactRows[0];
      const sameCountry =
        !country || !c.country || normalizeName(country) === normalizeName(c.country);
      if (sameCountry) {
        matched = c.id;
        confidence = 0.98;
        matchMethod = "normalized_exact";
      } else {
        logQualityIssue({
          severity: "warning",
          issueType: "ambiguous_entity_mapping",
          entityType: "team",
          entityId: `${provider}:${ext}`,
          provider,
          details: { externalName: cleanName, country, candidateId: c.id, candidateCountry: c.country },
        });
      }
    } else if (exactRows.length > 1 && country) {
      const byCountry = exactRows.find(
        (c) => normalizeName(c.country) === normalizeName(country)
      );
      if (byCountry) {
        matched = byCountry.id;
        confidence = 0.99;
        matchMethod = "normalized_with_country";
      }
    } else if (exactRows.length === 0) {
      // Check high-confidence token similarity ONLY if unambiguous, otherwise flag
      const tokens = norm.split(" ").filter((t) => t.length >= 4);
      if (tokens.length > 0) {
        const candidates = stmts.findTeamLike.all(`%${tokens[0]}%`);
        let best = null;
        for (const c of candidates) {
          const sim = tokenSimilarity(cleanName, c.canonical_name);
          if (sim >= 0.65 && (!best || sim > best.sim)) {
            best = { ...c, sim };
          }
        }
        if (best && best.sim >= 0.90) {
          const sameCountry =
            !country || !best.country || normalizeName(country) === normalizeName(best.country);
          if (sameCountry) {
            matched = best.id;
            confidence = Number(best.sim.toFixed(2));
            matchMethod = "token_similarity_high";
          }
        } else if (best && best.sim >= 0.65) {
          // Retain separate provider identity rather than silently mis-merging
          logQualityIssue({
            severity: "warning",
            issueType: "ambiguous_entity_mapping",
            entityType: "team",
            entityId: `${provider}:${ext}`,
            provider,
            details: {
              externalName: cleanName,
              candidateId: best.id,
              candidateName: best.canonical_name,
              similarity: Number(best.sim.toFixed(2)),
            },
          });
        }
      }
    }
  }

  const canonicalId = matched || `team:${provider}:${ext}`;
  if (!matched) {
    stmts.insertTeam.run(
      canonicalId,
      cleanName || ext,
      norm || ext.toLowerCase(),
      String(country || ""),
      String(logoUrl || ""),
      provider,
      now
    );
  }

  if (ext) {
    upsertMapping({
      provider,
      entityType: "team",
      externalId: ext,
      canonicalId,
      externalName: cleanName,
      confidence,
      matchMethod,
    });
  }
  return canonicalId;
}

export function resolvePlayer({
  provider,
  externalId,
  name,
  position = "",
  country = "",
  currentTeamId = "",
  marketValueEur = null,
}) {
  const cleanName = String(name || "").trim();
  const norm = normalizeName(cleanName);
  const ext = String(externalId || norm || cleanName).trim();
  const now = new Date().toISOString();

  const existingId = ext ? getMappedCanonical(provider, "player", ext) : null;
  if (existingId) {
    if (marketValueEur !== null && marketValueEur !== undefined) {
      stmts.updPlayerVal.run(Number(marketValueEur), now, existingId);
    }
    return existingId;
  }

  const canonicalId = `player:${provider}:${ext}`;
  stmts.insertPlayer.run(
    canonicalId,
    cleanName || ext,
    norm || ext.toLowerCase(),
    String(position || ""),
    String(country || ""),
    String(currentTeamId || ""),
    marketValueEur !== null && marketValueEur !== undefined ? Number(marketValueEur) : null,
    provider,
    now
  );

  if (ext) {
    upsertMapping({
      provider,
      entityType: "player",
      externalId: ext,
      canonicalId,
      externalName: cleanName,
      confidence: 1.0,
      matchMethod: "provider_native",
    });
  }
  return canonicalId;
}

/**
 * Resolve & upsert a canonical fixture while preserving provider precedence
 * and flagging conflicting scores rather than silently overwriting truth.
 */
export function upsertCanonicalFixture({
  provider,
  externalId,
  matchDate,
  kickoffTime = "",
  season = "",
  competitionId = "",
  competitionName = "",
  countryName = "",
  homeTeamId,
  awayTeamId,
  homeTeamName,
  awayTeamName,
  homeScore = null,
  awayScore = null,
  htHomeScore = null,
  htAwayScore = null,
  homePosition = null,
  awayPosition = null,
  status = "upcoming",
  rawStatus = "",
  hasMatchStats = 0,
  hasEvents = 0,
  hasLineups = 0,
  hasOdds = 0,
  oddsObj = null,
}) {
  const now = new Date().toISOString();
  const ext = String(externalId || "").trim();

  let canonicalId = ext ? getMappedCanonical(provider, "fixture", ext) : null;
  if (!canonicalId && matchDate && homeTeamId && awayTeamId) {
    const byTeams = stmts.findFixByTeams.get(matchDate, homeTeamId, awayTeamId);
    if (byTeams) canonicalId = byTeams.id;
  }

  const existing = canonicalId ? stmts.getFixById.get(canonicalId) : null;

  if (!existing) {
    canonicalId = canonicalId || `fix:${provider}:${ext || `${matchDate}_${homeTeamId}_${awayTeamId}`}`;
    stmts.insertFix.run(
      canonicalId,
      matchDate,
      kickoffTime,
      season,
      competitionId,
      competitionName,
      countryName,
      homeTeamId,
      awayTeamId,
      homeTeamName,
      awayTeamName,
      homeScore,
      awayScore,
      htHomeScore,
      htAwayScore,
      homePosition,
      awayPosition,
      status,
      rawStatus,
      hasMatchStats ? 1 : 0,
      hasEvents ? 1 : 0,
      hasLineups ? 1 : 0,
      hasOdds ? 1 : 0,
      provider,
      status === "finished" && (homeScore === null || awayScore === null) ? 50 : 100,
      oddsObj ? JSON.stringify(oddsObj) : "{}",
      now
    );
  } else {
    // Check for conflicting scores on finished fixtures
    let nextHomeScore = existing.home_score;
    let nextAwayScore = existing.away_score;
    let nextSource = existing.authoritative_source;
    let nextStatus = existing.status;

    const existingFinished =
      existing.status === "finished" && existing.home_score !== null && existing.away_score !== null;
    const incomingFinished =
      status === "finished" && homeScore !== null && awayScore !== null;

    if (existingFinished && incomingFinished) {
      if (Number(existing.home_score) !== Number(homeScore) || Number(existing.away_score) !== Number(awayScore)) {
        logQualityIssue({
          severity: "error",
          issueType: "conflicting_match_result",
          entityType: "fixture",
          entityId: canonicalId,
          provider,
          details: {
            matchDate,
            homeTeamName,
            awayTeamName,
            existing: { provider: existing.authoritative_source, score: `${existing.home_score}-${existing.away_score}` },
            incoming: { provider, score: `${homeScore}-${awayScore}` },
          },
        });
        if (providerPriority("match_results", provider) < providerPriority("match_results", existing.authoritative_source)) {
          nextHomeScore = homeScore;
          nextAwayScore = awayScore;
          nextSource = provider;
        }
      }
    } else if (!existingFinished && incomingFinished) {
      nextHomeScore = homeScore;
      nextAwayScore = awayScore;
      nextStatus = "finished";
      nextSource = provider;
    } else if (status === "live" && existing.status === "upcoming") {
      nextHomeScore = homeScore ?? existing.home_score;
      nextAwayScore = awayScore ?? existing.away_score;
      nextStatus = "live";
    }

    stmts.updateFix.run(
      kickoffTime,
      season,
      competitionId,
      competitionName,
      countryName,
      nextHomeScore,
      nextAwayScore,
      htHomeScore,
      htAwayScore,
      homePosition,
      awayPosition,
      nextStatus,
      rawStatus,
      hasMatchStats ? 1 : 0,
      hasEvents ? 1 : 0,
      hasLineups ? 1 : 0,
      hasOdds ? 1 : 0,
      nextSource,
      oddsObj && hasOdds ? 1 : 0,
      oddsObj ? JSON.stringify(oddsObj) : "{}",
      now,
      canonicalId
    );
  }

  if (ext) {
    upsertMapping({
      provider,
      entityType: "fixture",
      externalId: ext,
      canonicalId,
      externalName: `${homeTeamName} vs ${awayTeamName} (${matchDate})`,
      confidence: 1.0,
      matchMethod: existing ? "canonical_linked" : "provider_native",
    });
  }

  return canonicalId;
}
