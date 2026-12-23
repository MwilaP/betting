import { db } from "./db.js";
import { normalizeName, tokenSimilarity } from "./dataLayer/entityMapper.js";
import { dateOffset, fetchUpstreamGameDetail, fetchUpstreamGames } from "./upstream.js";
import { fetchApiFootballFixturesOnly, isApiFootballLiveEnabled } from "./dataLayer/apiFootballProvider.js";
import { getApiFootballStatus } from "./dataLayer/apiFootballSync.js";

function parseOverUnder(pick, market) {
  const s = `${market || ""} ${pick || ""}`.toLowerCase();
  const m = /\b(over|under)\s*\+?(\d+(?:\.\d+)?)/.exec(s) || /^([ou])\s*\+?(\d+(?:\.\d+)?)$/.exec(String(pick || "").trim().toLowerCase());
  if (!m) return null;
  const dir = m[1].startsWith("o") ? "over" : "under";
  const line = Number(m[2]);
  return Number.isFinite(line) ? { dir, line } : null;
}

/**
 * Grade a single ticket leg against a finished/cancelled match.
 * Returns "won" | "lost" | "push" | "pending".
 */
export function gradeLeg(leg, match) {
  if (!match) return leg.outcome || "pending";

  const rawStatus = String(match.rawStatus || match.status || "").toLowerCase();
  if (/cancel|postp|abandon|award|walkover/.test(rawStatus)) {
    return "push";
  }

  if (match.state !== "finished" || match.homeScore === null || match.awayScore === null) {
    return "pending";
  }

  const h = Number(match.homeScore);
  const a = Number(match.awayScore);
  if (!Number.isFinite(h) || !Number.isFinite(a)) return "pending";

  const market = String(leg.market || "").trim().toLowerCase();
  const pick = String(leg.pick || "").trim();
  const pickLower = pick.toLowerCase();

  // 1b. Team Goals (e.g. "Home Over 0.5", "Away Over 1.5", "Home Under 2.5")
  const teamGoalsMatch = /^(home|away)\s+(over|under)\s*\+?(\d+(?:\.\d+)?)/i.exec(pickLower);
  if (market.includes("team goals") || teamGoalsMatch) {
    const mSide = teamGoalsMatch || /(home|away).*?(over|under)\s*\+?(\d+(?:\.\d+)?)/i.exec(`${market} ${pickLower}`);
    if (mSide) {
      const sideScore = mSide[1].toLowerCase() === "home" ? h : a;
      const dir = mSide[2].toLowerCase();
      const line = Number(mSide[3]);
      if (Number.isFinite(line)) {
        if (sideScore === line) return "push";
        return dir === "over" ? (sideScore > line ? "won" : "lost") : (sideScore < line ? "won" : "lost");
      }
    }
  }

  // 1c. Draw No Bet (DNB)
  if (market.includes("draw no bet") || market === "dnb" || pickLower.includes("dnb")) {
    if (h === a) return "push";
    if (pickLower.includes("home") || pickLower.startsWith("1")) return h > a ? "won" : "lost";
    if (pickLower.includes("away") || pickLower.startsWith("2")) return a > h ? "won" : "lost";
  }

  // 1. Over / Under
  const ou = parseOverUnder(pick, market);
  if (ou) {
    const total = h + a;
    if (total === ou.line) return "push";
    return ou.dir === "over" ? (total > ou.line ? "won" : "lost") : (total < ou.line ? "won" : "lost");
  }

  // 2. Both Teams To Score (BTTS)
  if (market.includes("btts") || market.includes("both teams") || pickLower.startsWith("btts")) {
    const bothScored = h > 0 && a > 0;
    if (pickLower.includes("yes")) return bothScored ? "won" : "lost";
    if (pickLower.includes("no")) return !bothScored ? "won" : "lost";
  }

  // 3. Double Chance
  if (market.includes("double chance") || /^(1x|12|x2)\b/i.test(pick)) {
    if (pickLower.startsWith("1x")) return h >= a ? "won" : "lost";
    if (pickLower.startsWith("12")) return h !== a ? "won" : "lost";
    if (pickLower.startsWith("x2")) return a >= h ? "won" : "lost";
  }

  // 4. 1X2 Match Result
  if (market === "1x2" || market.includes("match result") || /^[1x2]\b/i.test(pick)) {
    if (pickLower.startsWith("1") || pickLower.includes("home")) return h > a ? "won" : "lost";
    if (pickLower.startsWith("x") || pickLower.includes("draw")) return h === a ? "won" : "lost";
    if (pickLower.startsWith("2") || pickLower.includes("away")) return a > h ? "won" : "lost";
  }

  return leg.outcome || "pending";
}

/**
 * Compute aggregate ticket status & effective odds/payout from graded legs.
 */
export function evaluateTicketStatus(legs, stake) {
  if (!legs.length) return { status: "pending", effectiveOdds: 1, effectivePayout: Number(stake) || 0 };

  const outcomes = legs.map((l) => l.outcome || "pending");
  let effectiveOdds = 1;
  for (const l of legs) {
    const odd = Number(l.odds) || 1;
    effectiveOdds *= l.outcome === "push" ? 1 : odd;
  }
  effectiveOdds = Number(effectiveOdds.toFixed(2));
  const cleanStake = Number(stake) || 0;

  if (outcomes.includes("lost")) {
    return { status: "lost", effectiveOdds, effectivePayout: 0 };
  }
  if (outcomes.includes("pending")) {
    return { status: "pending", effectiveOdds, effectivePayout: Number((cleanStake * effectiveOdds).toFixed(2)) };
  }
  if (outcomes.every((o) => o === "push")) {
    return { status: "push", effectiveOdds: 1, effectivePayout: Number(cleanStake.toFixed(2)) };
  }
  return { status: "won", effectiveOdds, effectivePayout: Number((cleanStake * effectiveOdds).toFixed(2)) };
}

/**
 * Compute user bankroll & performance summary from hydrated tickets.
 */
export function computePerformanceSummary(tickets) {
  let totalTickets = tickets.length;
  let wonCount = 0;
  let lostCount = 0;
  let pushCount = 0;
  let pendingCount = 0;
  let settledStaked = 0;
  let settledReturn = 0;
  let pendingStake = 0;
  let winningOddsSum = 0;
  let allOddsSum = 0;

  const marketMap = new Map();
  const strategyMap = new Map();

  for (const t of tickets) {
    const stake = Number(t.stake) || 0;
    const odds = Number(t.totalOdds) || 1;
    allOddsSum += odds;

    if (t.status === "won") {
      wonCount++;
      settledStaked += stake;
      settledReturn += Number(t.potentialPayout) || Number((stake * odds).toFixed(2));
      winningOddsSum += odds;
    } else if (t.status === "lost") {
      lostCount++;
      settledStaked += stake;
    } else if (t.status === "push") {
      pushCount++;
      settledStaked += stake;
      settledReturn += stake;
    } else {
      pendingCount++;
      pendingStake += stake;
    }

    for (const leg of t.legs || []) {
      const stratKey = leg.strategyId || leg.strategyName;
      if (stratKey) {
        const sCur = strategyMap.get(stratKey) || {
          strategyId: leg.strategyId || "",
          strategyName: leg.strategyName || stratKey,
          won: 0,
          lost: 0,
          pending: 0,
          total: 0,
          unitProfit: 0,
          oddsSum: 0,
        };
        sCur.total++;
        sCur.oddsSum += Number(leg.odds) || 1;
        if (leg.outcome === "won") {
          sCur.won++;
          sCur.unitProfit += (Number(leg.odds) || 1) - 1;
        } else if (leg.outcome === "lost") {
          sCur.lost++;
          sCur.unitProfit -= 1;
        } else if (leg.outcome === "pending") {
          sCur.pending++;
        }
        strategyMap.set(stratKey, sCur);
      }

      if (leg.outcome !== "won" && leg.outcome !== "lost") continue;
      const key = leg.market || "1X2";
      const cur = marketMap.get(key) || { market: key, won: 0, lost: 0, total: 0 };
      cur.total++;
      if (leg.outcome === "won") cur.won++;
      else cur.lost++;
      marketMap.set(key, cur);
    }
  }

  const decisions = wonCount + lostCount;
  const winRate = decisions > 0 ? Math.round((wonCount / decisions) * 100) : null;
  const netProfit = Number((settledReturn - settledStaked).toFixed(2));
  const roi = settledStaked > 0 ? Number(((netProfit / settledStaked) * 100).toFixed(1)) : null;
  const avgWinningOdds = wonCount > 0
    ? Number((winningOddsSum / wonCount).toFixed(2))
    : totalTickets > 0
      ? Number((allOddsSum / totalTickets).toFixed(2))
      : null;

  const marketBreakdown = [...marketMap.values()]
    .map((m) => ({ ...m, hitRate: Math.round((m.won / m.total) * 100) }))
    .sort((a, b) => b.hitRate - a.hitRate || b.won - a.won);

  const strategyBreakdown = [...strategyMap.values()]
    .map((s) => {
      const settled = s.won + s.lost;
      return {
        strategyId: s.strategyId,
        strategyName: s.strategyName,
        won: s.won,
        lost: s.lost,
        pending: s.pending,
        total: s.total,
        hitRate: settled > 0 ? Math.round((s.won / settled) * 100) : null,
        avgOdds: s.total > 0 ? Number((s.oddsSum / s.total).toFixed(2)) : null,
        unitRoi: settled > 0 ? Number(((s.unitProfit / settled) * 100).toFixed(1)) : null,
      };
    })
    .sort((a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1) || b.total - a.total);

  return {
    totalTickets,
    wonCount,
    lostCount,
    pushCount,
    pendingCount,
    winRate,
    settledStaked: Number(settledStaked.toFixed(2)),
    settledReturn: Number(settledReturn.toFixed(2)),
    pendingStake: Number(pendingStake.toFixed(2)),
    netProfit,
    roi,
    avgWinningOdds,
    hasWonTickets: wonCount > 0,
    bestMarket: marketBreakdown[0] || null,
    marketBreakdown,
    strategyBreakdown,
  };
}

function shiftDate(dateStr, deltaDays) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "";
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function pairKey(dateStr, home, away) {
  return `${dateStr}|${normalizeName(home)}|${normalizeName(away)}`;
}

function teamsCompatible(legHome, legAway, fxHome, fxAway) {
  const lh = normalizeName(legHome);
  const la = normalizeName(legAway);
  const fh = normalizeName(fxHome);
  const fa = normalizeName(fxAway);
  if (!lh || !la || !fh || !fa) return false;
  if (lh === fh && la === fa) return true;
  return tokenSimilarity(legHome, fxHome) >= 0.6 && tokenSimilarity(legAway, fxAway) >= 0.6;
}

function stateRank(st) {
  if (st === "finished") return 3;
  if (st === "live") return 2;
  return 1;
}

function upsertIndexedFixture(mapByAfId, mapByTeamDate, fixturesByDate, fx) {
  if (!fx) return;
  if (fx.afExternalId) {
    const prev = mapByAfId.get(String(fx.afExternalId));
    if (!prev || stateRank(fx.state) >= stateRank(prev.state)) {
      mapByAfId.set(String(fx.afExternalId), fx);
    }
  }
  if (fx.matchDate && fx.homeTeam && fx.awayTeam) {
    const pk = pairKey(fx.matchDate, fx.homeTeam, fx.awayTeam);
    const prev = mapByTeamDate.get(pk);
    if (!prev || stateRank(fx.state) >= stateRank(prev.state)) {
      mapByTeamDate.set(pk, fx);
    }
    const list = fixturesByDate.get(fx.matchDate) || [];
    list.push(fx);
    fixturesByDate.set(fx.matchDate, list);
  }
}

function findMatchingFixture(leg, mapByAfId, mapByTeamDate, fixturesByDate) {
  // 1. Exact API-Football ID match (ONLY if team names are compatible so legacy IDs never collide)
  const byId = mapByAfId.get(String(leg.matchId));
  if (byId && teamsCompatible(leg.homeTeam, leg.awayTeam, byId.homeTeam, byId.awayTeam)) {
    return byId;
  }

  // 2. Normalized team-name + date (±1 day UTC shift tolerance)
  const candidateDates = [
    leg.matchDate,
    shiftDate(leg.matchDate, -1),
    shiftDate(leg.matchDate, 1),
  ].filter(Boolean);

  for (const d of candidateDates) {
    const exact = mapByTeamDate.get(pairKey(d, leg.homeTeam, leg.awayTeam));
    if (exact) return exact;
  }

  // 3. Fuzzy token-similarity scan across candidate dates
  let best = null;
  for (const d of candidateDates) {
    const list = fixturesByDate.get(d);
    if (!list) continue;
    for (const fx of list) {
      if (teamsCompatible(leg.homeTeam, leg.awayTeam, fx.homeTeam, fx.awayTeam)) {
        if (!best || stateRank(fx.state) > stateRank(best.state)) {
          best = fx;
        }
      }
    }
  }
  return best;
}

/**
 * Enrich tickets with live scores & auto-settle pending legs/tickets.
 * Uses local SQLite canonical fixtures first (0 API calls), then minimal odds-free
 * API-Football date fetches when enabled — matching safely by team name + date.
 */
export async function syncAndEnrichTickets(tickets, persistCallbacks = {}, forceRefresh = false) {
  if (!tickets.length) return { tickets: [], updatedTickets: 0, updatedLegs: 0 };

  const afLive = isApiFootballLiveEnabled();
  const today = dateOffset(0);

  const mapByAfId = new Map();
  const mapByTeamDate = new Map();
  const fixturesByDate = new Map();

  // Phase A: Local SQLite fixtures lookup (±1 day around every leg's matchDate, 0 API calls)
  const localDates = new Set();
  const legDates = new Set();
  for (const t of tickets) {
    for (const l of t.legs || []) {
      if (l.matchDate && /^\d{4}-\d{2}-\d{2}$/.test(l.matchDate)) {
        legDates.add(l.matchDate);
        localDates.add(l.matchDate);
        localDates.add(shiftDate(l.matchDate, -1));
        localDates.add(shiftDate(l.matchDate, 1));
      }
    }
  }

  if (localDates.size > 0) {
    try {
      const dateArr = [...localDates].filter(Boolean);
      const ph = dateArr.map(() => "?").join(",");
      const rows = db
        .prepare(`
          SELECT f.id, f.match_date, f.home_team_name, f.away_team_name,
                 f.home_score, f.away_score, f.status, f.raw_status,
                 pm.external_id AS af_ext_id
          FROM fixtures f
          LEFT JOIN provider_mappings pm
            ON pm.canonical_id = f.id
           AND pm.provider = 'api_football'
           AND pm.entity_type = 'fixture'
          WHERE f.match_date IN (${ph})
        `)
        .all(...dateArr);

      for (const r of rows) {
        const fxState =
          r.status === "finished" ? "finished" : r.status === "live" ? "live" : "upcoming";
        upsertIndexedFixture(mapByAfId, mapByTeamDate, fixturesByDate, {
          id: String(r.af_ext_id || r.id),
          afExternalId: r.af_ext_id ? String(r.af_ext_id) : null,
          matchDate: r.match_date,
          homeTeam: r.home_team_name || "",
          awayTeam: r.away_team_name || "",
          homeScore: r.home_score !== null && r.home_score !== undefined ? Number(r.home_score) : null,
          awayScore: r.away_score !== null && r.away_score !== undefined ? Number(r.away_score) : null,
          state: fxState,
          status: fxState === "live" ? `LIVE ${r.raw_status || ""}`.trim() : r.raw_status || fxState.toUpperCase(),
          rawStatus: r.raw_status || "",
        });
      }
    } catch {
      // non-fatal: fall through to upstream date fetch if local query fails
    }
  }

  // Phase B: Minimal upstream date fetch (0 odds, 0 standings, 0 per-leg detail loops on AF Free)
  const neededDates = new Set();
  for (const t of tickets) {
    for (const l of t.legs || []) {
      const d = l.matchDate;
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (d === today && l.outcome === "pending") {
        neededDates.add(d);
        continue;
      }
      if (l.outcome === "pending") {
        const hit = findMatchingFixture(l, mapByAfId, mapByTeamDate, fixturesByDate);
        if (!hit || hit.state !== "finished") {
          neededDates.add(d);
        }
      }
    }
  }

  const orderedDates = [...neededDates].sort((a, b) => b.localeCompare(a));

  if (afLive) {
    const afPlan = getApiFootballStatus().plan;
    const minFreeDate = dateOffset(-1);
    const maxFreeDate = dateOffset(1);
    const eligibleDates =
      afPlan === "free"
        ? orderedDates.filter((d) => d >= minFreeDate && d <= maxFreeDate)
        : orderedDates;
    const cap = forceRefresh ? 5 : 3;
    await Promise.all(
      eligibleDates.slice(0, cap).map(async (d) => {
        try {
          const list = await fetchApiFootballFixturesOnly(d, forceRefresh && d >= minFreeDate);
          for (const fx of list) {
            upsertIndexedFixture(mapByAfId, mapByTeamDate, fixturesByDate, fx);
          }
        } catch {
          // ignore transient upstream error on single date
        }
      })
    );
  } else {
    await Promise.all(
      orderedDates.slice(0, 10).map(async (d) => {
        try {
          const list = await fetchUpstreamGames(d, "", forceRefresh);
          for (const m of list) {
            upsertIndexedFixture(mapByAfId, mapByTeamDate, fixturesByDate, {
              ...m,
              afExternalId: String(m.id),
            });
          }
        } catch {
          // ignore transient upstream error on single date
        }
      })
    );

    const missingPendingIds = [];
    for (const t of tickets) {
      for (const l of t.legs || []) {
        if (l.outcome === "pending" && !findMatchingFixture(l, mapByAfId, mapByTeamDate, fixturesByDate)) {
          missingPendingIds.push(String(l.matchId));
        }
      }
    }
    await Promise.all(
      [...new Set(missingPendingIds)].slice(0, 8).map(async (id) => {
        try {
          const det = await fetchUpstreamGameDetail(id, "", forceRefresh);
          if (det) {
            upsertIndexedFixture(mapByAfId, mapByTeamDate, fixturesByDate, {
              ...det,
              afExternalId: String(det.id),
            });
          }
        } catch {
          // ignore
        }
      })
    );
  }

  // Phase C: Safe matching, grading, and resolvedMatchId enrichment
  let updatedTickets = 0;
  let updatedLegs = 0;

  const enriched = [];
  for (const t of tickets) {
    const nextLegs = [];
    for (const l of t.legs || []) {
      const m = findMatchingFixture(l, mapByAfId, mapByTeamDate, fixturesByDate);
      let nextOutcome = l.outcome || "pending";
      if (nextOutcome === "pending" && m) {
        const graded = gradeLeg(l, m);
        if (graded !== nextOutcome) {
          nextOutcome = graded;
          updatedLegs++;
          if (persistCallbacks.updateLeg) {
            await persistCallbacks.updateLeg(l.id, nextOutcome);
          }
        }
      }
      nextLegs.push({
        ...l,
        outcome: nextOutcome,
        homeScore: m ? m.homeScore : null,
        awayScore: m ? m.awayScore : null,
        liveStatus: m ? m.status : null,
        matchState: m ? m.state : (nextOutcome === "pending" ? "upcoming" : "finished"),
        resolvedMatchId: afLive ? (m?.afExternalId || null) : String(l.matchId),
      });
    }

    const evalRes = evaluateTicketStatus(nextLegs, t.stake);
    let nextStatus = t.status;
    let nextTotalOdds = t.totalOdds;
    let nextPayout = t.potentialPayout;

    if (
      evalRes.status !== t.status ||
      (evalRes.status !== "lost" && Math.abs(evalRes.effectivePayout - Number(t.potentialPayout)) > 0.01)
    ) {
      nextStatus = evalRes.status;
      nextTotalOdds = evalRes.effectiveOdds;
      nextPayout = evalRes.status === "lost" ? Number(t.potentialPayout) : evalRes.effectivePayout;
      updatedTickets++;
      if (persistCallbacks.updateTicket) {
        await persistCallbacks.updateTicket(t.id, {
          status: nextStatus,
          totalOdds: nextTotalOdds,
          potentialPayout: nextPayout,
        });
      }
    }

    enriched.push({
      ...t,
      status: nextStatus,
      totalOdds: nextTotalOdds,
      potentialPayout: nextPayout,
      legs: nextLegs,
    });
  }

  return { tickets: enriched, updatedTickets, updatedLegs };
}
