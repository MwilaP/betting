import crypto from "node:crypto";
import { db } from "../db.js";
import {
  logQualityIssue,
  resolveCompetition,
  resolveTeam,
  upsertCanonicalFixture,
} from "./entityMapper.js";

const API_BASE = "https://v3.football.api-sports.io";
const PLAN_LIMITS = {
  free: 100,
  pro: 7500,
  ultra: 75000,
  mega: 150000,
};

function getConfig() {
  const apiKey = String(process.env.API_FOOTBALL_KEY || "").trim();
  const plan = String(process.env.API_FOOTBALL_PLAN || "free").trim().toLowerCase();
  const dailyLimit = PLAN_LIMITS[plan] || 100;
  const reserveRatio = 0.1; // Keep 10% headroom so quota never unexpectedly hard-locks
  const softLimit = Math.max(10, Math.floor(dailyLimit * (1 - reserveRatio)));
  return { apiKey, plan, dailyLimit, softLimit };
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function getApiFootballStatus() {
  const { apiKey, plan, dailyLimit, softLimit } = getConfig();
  const day = todayUtc();
  const row = db
    .prepare("SELECT requests_used, daily_limit, last_request_at FROM api_quota_log WHERE provider = 'api_football' AND day = ?")
    .get(day);
  const requestsUsedToday = row?.requests_used || 0;
  const lastRun = db
    .prepare("SELECT * FROM ingestion_runs WHERE provider = 'api_football' ORDER BY started_at DESC LIMIT 1")
    .get();
  const prioritizedLeaguesCount =
    db.prepare("SELECT COUNT(*) AS c FROM competitions WHERE active = 1 AND primary_source = 'api_football'").get()?.c || 0;

  return {
    configured: Boolean(apiKey),
    status: apiKey ? "active" : "awaiting_api_key",
    plan,
    dailyLimit,
    softLimit,
    requestsUsedToday,
    remainingToday: Math.max(0, softLimit - requestsUsedToday),
    lastRequestAt: row?.last_request_at || null,
    lastSync: lastRun ? { status: lastRun.status, finishedAt: lastRun.finished_at, summary: JSON.parse(lastRun.summary_json || "{}") } : null,
    prioritizedLeaguesCount,
  };
}

function reserveQuotaSlot() {
  const { dailyLimit, softLimit } = getConfig();
  const day = todayUtc();
  const row = db
    .prepare("SELECT requests_used FROM api_quota_log WHERE provider = 'api_football' AND day = ?")
    .get(day);
  const used = row?.requests_used || 0;
  if (used >= softLimit) {
    const err = new Error(
      `API-Football daily soft quota limit reached (${used}/${dailyLimit}). Cached DB data continues serving without disruption.`
    );
    err.status = 429;
    throw err;
  }
}

function incrementQuotaSlot() {
  const { dailyLimit } = getConfig();
  const day = todayUtc();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO api_quota_log (provider, day, requests_used, daily_limit, last_request_at)
    VALUES ('api_football', ?, 1, ?, ?)
    ON CONFLICT(provider, day) DO UPDATE SET
      requests_used = api_quota_log.requests_used + 1,
      daily_limit = excluded.daily_limit,
      last_request_at = excluded.last_request_at
  `).run(day, dailyLimit, now);
}

function syncQuotaFromHeaders(headers) {
  if (!headers || typeof headers.get !== "function") return false;
  const limitRaw = headers.get("x-ratelimit-requests-limit");
  const remRaw = headers.get("x-ratelimit-requests-remaining");
  if (limitRaw === null || remRaw === null) return false;
  const limit = Number(limitRaw);
  const remaining = Number(remRaw);
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(remaining) || remaining < 0) return false;
  const used = Math.max(0, Math.min(limit, Math.round(limit - remaining)));
  const day = todayUtc();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO api_quota_log (provider, day, requests_used, daily_limit, last_request_at)
    VALUES ('api_football', ?, ?, ?, ?)
    ON CONFLICT(provider, day) DO UPDATE SET
      requests_used = MAX(api_quota_log.requests_used, excluded.requests_used),
      daily_limit = excluded.daily_limit,
      last_request_at = excluded.last_request_at
  `).run(day, used, Math.round(limit), now);
  return true;
}

function getStaleCacheEntry(cacheKey) {
  const row = db
    .prepare("SELECT payload_json, fetched_at, expires_at FROM api_cache WHERE cache_key = ?")
    .get(cacheKey);
  if (!row) return null;
  try {
    return {
      fromCache: true,
      stale: true,
      fetchedAt: row.fetched_at,
      data: JSON.parse(row.payload_json),
    };
  } catch {
    return null;
  }
}

const inFlightRequests = new Map();

export async function apiFootballFetch(
  endpoint,
  params = {},
  { ttlMs = 30 * 60 * 1000, bypassCache = false, allowStaleOnQuota = true } = {}
) {
  const { apiKey } = getConfig();
  if (!apiKey) {
    const err = new Error("API_FOOTBALL_KEY is not configured.");
    err.status = 400;
    throw err;
  }

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const query = qs.toString();
  const cacheKey = `api_football:${endpoint}?${query}`;
  const nowIso = new Date().toISOString();

  if (!bypassCache) {
    const cached = db
      .prepare("SELECT payload_json, expires_at FROM api_cache WHERE cache_key = ?")
      .get(cacheKey);
    if (cached && cached.expires_at > nowIso) {
      return { fromCache: true, data: JSON.parse(cached.payload_json) };
    }
  }

  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const promise = (async () => {
    try {
      reserveQuotaSlot();
    } catch (quotaErr) {
      if (allowStaleOnQuota) {
        const stale = getStaleCacheEntry(cacheKey);
        if (stale) return stale;
      }
      throw quotaErr;
    }

    const url = `${API_BASE}/${endpoint}${query ? `?${query}` : ""}`;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: {
            "x-apisports-key": apiKey,
          },
        });
        const synced = syncQuotaFromHeaders(res.headers);
        if (res.status === 429) {
          lastErr = new Error("API-Football HTTP 429 (rate limit reached)");
          lastErr.status = 429;
          if (allowStaleOnQuota) {
            const stale = getStaleCacheEntry(cacheKey);
            if (stale) return stale;
          }
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
            continue;
          }
          throw lastErr;
        }
        if (res.status >= 500) {
          lastErr = new Error(`API-Football HTTP ${res.status}`);
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
            continue;
          }
          throw lastErr;
        }
        const ct = String(res.headers.get("content-type") || "");
        if (!ct.includes("application/json")) {
          throw new Error(`API-Football returned non-JSON response (${ct || "unknown content-type"})`);
        }
        const json = await res.json();
        if (!synced) incrementQuotaSlot();

        if (json?.errors && !Array.isArray(json.errors) && Object.keys(json.errors).length > 0) {
          const errStr = JSON.stringify(json.errors);
          const isRateErr = /requests|rate\s*limit|quota/i.test(errStr);
          if (isRateErr && allowStaleOnQuota) {
            const stale = getStaleCacheEntry(cacheKey);
            if (stale) return stale;
          }
          const e = new Error(`API-Football error: ${errStr}`);
          if (isRateErr) e.status = 429;
          if (!isRateErr) e.noRetry = true;
          throw e;
        }
        if (Array.isArray(json?.errors) && json.errors.length > 0) {
          const e = new Error(`API-Football error: ${JSON.stringify(json.errors)}`);
          e.noRetry = true;
          throw e;
        }

        const fetchedAt = new Date().toISOString();
        const expiresAt = new Date(Date.now() + ttlMs).toISOString();
        db.prepare(`
          INSERT INTO api_cache (cache_key, provider, endpoint, payload_json, fetched_at, expires_at)
          VALUES (?, 'api_football', ?, ?, ?, ?)
          ON CONFLICT(cache_key) DO UPDATE SET
            payload_json = excluded.payload_json,
            fetched_at = excluded.fetched_at,
            expires_at = excluded.expires_at
        `).run(cacheKey, endpoint, JSON.stringify(json), fetchedAt, expiresAt);

        return { fromCache: false, data: json };
      } catch (err) {
        lastErr = err;
        if (err?.noRetry) {
          throw err;
        }
        if (err?.status === 429 && allowStaleOnQuota) {
          const stale = getStaleCacheEntry(cacheKey);
          if (stale) return stale;
          throw err;
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
      }
    }

    if (allowStaleOnQuota) {
      const stale = getStaleCacheEntry(cacheKey);
      if (stale) return stale;
    }
    throw lastErr || new Error("API-Football request failed.");
  })().finally(() => {
    inFlightRequests.delete(cacheKey);
  });

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

function mapStatValue(list, ...labels) {
  for (const label of labels) {
    const found = list.find((s) => String(s.type || "").toLowerCase() === label.toLowerCase());
    if (!found || found.value === null || found.value === undefined) continue;
    if (typeof found.value === "string" && found.value.endsWith("%")) {
      const n = Number(found.value.replace("%", ""));
      return Number.isFinite(n) ? n : null;
    }
    const n = Number(found.value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export async function syncLeagueCoverage(season) {
  const yr = Number(season) || new Date().getUTCFullYear();
  const { data } = await apiFootballFetch("leagues", { season: yr }, { ttlMs: 24 * 60 * 60 * 1000 });
  const list = Array.isArray(data?.response) ? data.response : [];
  let updated = 0;

  db.exec("BEGIN");
  try {
    for (const item of list) {
      const lg = item.league;
      const co = item.country;
      const sInfo = Array.isArray(item.seasons) ? item.seasons[0] : null;
      if (!lg?.id) continue;
      resolveCompetition({
        provider: "api_football",
        externalId: String(lg.id),
        name: lg.name,
        country: co?.name || "",
        competitionType: lg.type || "",
        coverage: sInfo?.coverage || {},
      });
      updated++;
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
  return { season: yr, competitionsUpdated: updated };
}

function mapApiFootballStatus(shortStatus) {
  const s = String(shortStatus || "").toUpperCase();
  if (["FT", "AET", "PEN"].includes(s)) return "finished";
  if (["1H", "HT", "2H", "ET", "BT", "P", "LIVE"].includes(s)) return "live";
  if (["PST", "CANC", "ABD", "AWD", "WO"].includes(s)) return "finished";
  return "upcoming";
}

export async function syncFixturesForDate(
  day,
  { fetchStats = true, maxStatsCalls = 20, priorityLeagueExtIds = null, onUpdated = null } = {}
) {
  const statusInfo = getApiFootballStatus();
  if (!statusInfo.configured) {
    return {
      configured: false,
      day,
      message:
        "API_FOOTBALL_KEY is not set in .env. Currently serving historical Kaggle/SQLite features + azazasport live feed.",
      upserted: 0,
      statsFetched: 0,
    };
  }

  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO ingestion_runs (id, provider, job_type, status, started_at)
    VALUES (?, 'api_football', 'daily_fixtures_sync', 'running', ?)
  `).run(runId, startedAt);

  try {
    const { data } = await apiFootballFetch("fixtures", { date: day }, { ttlMs: 15 * 60 * 1000 });
    const list = Array.isArray(data?.response) ? data.response : [];
    const allowedSet =
      Array.isArray(priorityLeagueExtIds) && priorityLeagueExtIds.length > 0
        ? new Set(priorityLeagueExtIds.map(String))
        : null;

    const statsCandidates = [];
    let upserted = 0;

    db.exec("BEGIN");
    try {
      for (const item of list) {
        const fx = item.fixture;
        const lg = item.league;
        const tm = item.teams;
        const gl = item.goals;
        const sc = item.score;
        if (!fx?.id || !tm?.home?.id || !tm?.away?.id) continue;
        if (allowedSet && !allowedSet.has(String(lg?.id))) continue;

        const compCid = resolveCompetition({
          provider: "api_football",
          externalId: String(lg?.id || ""),
          name: lg?.name || "Unknown League",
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

        const matchDate = String(fx.date || day).slice(0, 10);
        const kickoffTime = String(fx.date || "").slice(11, 16);
        const fixStatus = mapApiFootballStatus(fx.status?.short);
        const canonicalFixId = upsertCanonicalFixture({
          provider: "api_football",
          externalId: String(fx.id),
          matchDate,
          kickoffTime,
          season: lg?.season ? `${lg.season}/${lg.season + 1}` : "",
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
        upserted++;

        if (fetchStats && fixStatus === "finished") {
          const cur = db.prepare("SELECT has_match_stats FROM fixtures WHERE id = ?").get(canonicalFixId);
          const compRow = db.prepare("SELECT coverage_json FROM competitions WHERE id = ?").get(compCid);
          let statsSupported = true;
          try {
            const cov = JSON.parse(compRow?.coverage_json || "{}");
            if (cov?.fixtures && cov.fixtures.statistics_fixtures === false) statsSupported = false;
          } catch {
            // default true if coverage unknown
          }
          if (cur && !cur.has_match_stats && statsSupported) {
            statsCandidates.push({
              canonicalFixId,
              extFixId: String(fx.id),
              homeCid,
              awayCid,
            });
          }
        }
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    let statsFetched = 0;
    const nowIso = new Date().toISOString();
    for (const c of statsCandidates.slice(0, maxStatsCalls)) {
      try {
        const sRes = await apiFootballFetch(
          "fixtures/statistics",
          { fixture: c.extFixId },
          { ttlMs: 30 * 24 * 60 * 60 * 1000 }
        );
        const teamStats = Array.isArray(sRes.data?.response) ? sRes.data.response : [];
        if (teamStats.length >= 2) {
          const insertStat = db.prepare(`
            INSERT INTO fixture_stats (
              fixture_id, team_id, side, shots_total, shots_on_target, shots_off_target,
              blocked_shots, corners, possession_pct, fouls, yellow_cards, red_cards, xg, source, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api_football', ?)
            ON CONFLICT(fixture_id, side) DO UPDATE SET
              shots_total = excluded.shots_total,
              shots_on_target = excluded.shots_on_target,
              shots_off_target = excluded.shots_off_target,
              blocked_shots = excluded.blocked_shots,
              corners = excluded.corners,
              possession_pct = excluded.possession_pct,
              fouls = excluded.fouls,
              yellow_cards = excluded.yellow_cards,
              red_cards = excluded.red_cards,
              xg = excluded.xg,
              updated_at = excluded.updated_at
          `);
          for (let idx = 0; idx < 2; idx++) {
            const entry = teamStats[idx];
            const side = idx === 0 ? "home" : "away";
            const tid = side === "home" ? c.homeCid : c.awayCid;
            const listStats = entry.statistics || [];
            insertStat.run(
              c.canonicalFixId,
              tid,
              side,
              mapStatValue(listStats, "Total Shots"),
              mapStatValue(listStats, "Shots on Goal"),
              mapStatValue(listStats, "Shots off Goal"),
              mapStatValue(listStats, "Blocked Shots"),
              mapStatValue(listStats, "Corner Kicks"),
              mapStatValue(listStats, "Ball Possession"),
              mapStatValue(listStats, "Fouls"),
              mapStatValue(listStats, "Yellow Cards"),
              mapStatValue(listStats, "Red Cards"),
              mapStatValue(listStats, "expected_goals"),
              nowIso
            );
          }
          db.prepare("UPDATE fixtures SET has_match_stats = 1, updated_at = ? WHERE id = ?").run(
            nowIso,
            c.canonicalFixId
          );
          statsFetched++;
        }
      } catch (err) {
        if (err.status === 429) break;
      }
    }

    const summary = { configured: true, day, read: list.length, upserted, statsFetched };
    db.prepare(`
      UPDATE ingestion_runs SET
        status = 'completed', finished_at = ?, records_read = ?, records_upserted = ?, summary_json = ?
      WHERE id = ?
    `).run(new Date().toISOString(), list.length, upserted, JSON.stringify(summary), runId);

    if (typeof onUpdated === "function") await onUpdated(summary);
    return summary;
  } catch (err) {
    logQualityIssue({
      severity: "warning",
      issueType: "api_sync_failure",
      entityType: "provider",
      entityId: "api_football",
      provider: "api_football",
      details: { day, error: err.message },
    });
    db.prepare(
      "UPDATE ingestion_runs SET status = 'failed', finished_at = ?, summary_json = ? WHERE id = ?"
    ).run(new Date().toISOString(), JSON.stringify({ error: err.message }), runId);
    throw err;
  }
}

/**
 * Mirror existing azazasport.eu games into canonical unified fixtures & teams
 * so live/upcoming fixtures are always queryable from the unified DB even without API_FOOTBALL_KEY.
 */
export function mirrorAzazaGamesToCanonical(games = []) {
  if (!Array.isArray(games) || games.length === 0) return 0;
  let count = 0;
  db.exec("BEGIN");
  try {
    for (const m of games) {
      if (!m?.id || !m.homeTeam || !m.awayTeam || !m.matchDate) continue;
      const compCid = resolveCompetition({
        provider: "azazasport",
        externalId: String(m.leagueId || m.leagueName || "misc"),
        name: m.leagueName || "League",
        country: m.countryName || "",
      });
      const homeCid = resolveTeam({
        provider: "azazasport",
        externalId: String(m.teamHomeId || m.homeTeam),
        name: m.homeTeam,
        country: m.countryName || "",
        logoUrl: m.teamHomeBadge || "",
      });
      const awayCid = resolveTeam({
        provider: "azazasport",
        externalId: String(m.teamAwayId || m.awayTeam),
        name: m.awayTeam,
        country: m.countryName || "",
        logoUrl: m.teamAwayBadge || "",
      });
      const hasOdds = Boolean(
        m.markets &&
          (Object.keys(m.markets.x2 || {}).length > 0 || Object.keys(m.markets.ou || {}).length > 0)
      );
      upsertCanonicalFixture({
        provider: "azazasport",
        externalId: String(m.id),
        matchDate: m.matchDate,
        kickoffTime: m.kickoffTime || "",
        competitionId: compCid,
        competitionName: m.leagueName || "",
        countryName: m.countryName || "",
        homeTeamId: homeCid,
        awayTeamId: awayCid,
        homeTeamName: m.homeTeam,
        awayTeamName: m.awayTeam,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        htHomeScore: m.htHomeScore ?? null,
        htAwayScore: m.htAwayScore ?? null,
        status: m.state === "finished" ? "finished" : m.state === "live" ? "live" : "upcoming",
        rawStatus: m.rawStatus || m.status || "",
        hasOdds,
        oddsObj: hasOdds ? m.markets : null,
      });
      count++;
    }
    db.exec("COMMIT");
    return count;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  }
}

let schedulerStarted = false;
export function startControlledSyncScheduler(syncFn) {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const runSafe = async () => {
    try {
      if (typeof syncFn === "function") await syncFn();
    } catch {
      // keep background scheduler resilient
    }
  };
  setTimeout(runSafe, 4000).unref();
  setInterval(runSafe, 30 * 60 * 1000).unref();
}
