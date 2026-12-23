import { dateOffset, fetchUpstreamGameDetail, fetchUpstreamGames } from "./upstream.js";
import { isApiFootballLiveEnabled } from "./dataLayer/apiFootballProvider.js";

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

/**
 * Enrich tickets with live scores & auto-settle pending legs/tickets against upstream matches.
 */
export async function syncAndEnrichTickets(tickets, persistCallbacks = {}, forceRefresh = false) {
  if (!tickets.length) return { tickets: [], updatedTickets: 0, updatedLegs: 0 };

  // Collect dates & matchIds we need to look up (for pending tickets or active match days)
  const afLive = isApiFootballLiveEnabled();
  const minLiveDate = dateOffset(-3);
  const datesToFetch = new Set();
  const matchIdsNeeded = new Set();
  for (const t of tickets) {
    for (const l of t.legs || []) {
      matchIdsNeeded.add(String(l.matchId));
      if (l.matchDate && /^\d{4}-\d{2}-\d{2}$/.test(l.matchDate)) {
        if (!afLive || forceRefresh || l.matchDate >= minLiveDate) {
          datesToFetch.add(l.matchDate);
        }
      }
    }
  }

  const matchById = new Map();
  await Promise.all(
    [...datesToFetch].slice(0, afLive ? 4 : 10).map(async (d) => {
      try {
        const list = await fetchUpstreamGames(d, "", forceRefresh);
        for (const m of list) matchById.set(String(m.id), m);
      } catch {
        // ignore transient upstream error on single date
      }
    })
  );

  // Fallback per-match detail lookup for any pending leg not found in date lists.
  // Skipped on API-Football Free tier unless explicitly requested via forceRefresh to protect the 100/day quota.
  if (!afLive || forceRefresh) {
    const missingPendingIds = [];
    for (const t of tickets) {
      for (const l of t.legs || []) {
        if (l.outcome === "pending" && !matchById.has(String(l.matchId))) {
          missingPendingIds.push(String(l.matchId));
        }
      }
    }
    await Promise.all(
      [...new Set(missingPendingIds)].slice(0, afLive ? 4 : 8).map(async (id) => {
        try {
          const det = await fetchUpstreamGameDetail(id, "", forceRefresh);
          if (det) matchById.set(String(det.id), det);
        } catch {
          // ignore
        }
      })
    );
  }

  let updatedTickets = 0;
  let updatedLegs = 0;

  const enriched = [];
  for (const t of tickets) {
    const nextLegs = [];
    for (const l of t.legs || []) {
      const m = matchById.get(String(l.matchId));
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
