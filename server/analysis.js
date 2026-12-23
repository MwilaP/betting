import { normalizeName } from "./dataLayer/entityMapper.js";

function pct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

function summarizeRecentResults(results, teamId, teamName) {
  const list = Array.isArray(results) ? results.slice(0, 5) : [];
  let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0, over25 = 0, btts = 0, cleanSheets = 0;
  const form = [];
  const matches = [];

  for (const m of list) {
    const hs = Number(m.match_hometeam_score);
    const as = Number(m.match_awayteam_score);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;

    const isHome =
      (teamId && String(m.match_hometeam_id) === String(teamId)) ||
      (teamName && normalizeName(m.match_hometeam_name) === normalizeName(teamName)) ||
      String(m.match_hometeam_name || "").toLowerCase() === String(teamName || "").toLowerCase();

    const goalsFor = isHome ? hs : as;
    const goalsAgainst = isHome ? as : hs;
    gf += goalsFor;
    ga += goalsAgainst;
    if (hs + as > 2.5) over25++;
    if (hs > 0 && as > 0) btts++;
    if (goalsAgainst === 0) cleanSheets++;

    let res = "D";
    if (goalsFor > goalsAgainst) { res = "W"; wins++; }
    else if (goalsFor < goalsAgainst) { res = "L"; losses++; }
    else { draws++; }

    form.push(res);
    matches.push({
      date: m.match_date || "",
      opponent: isHome ? m.match_awayteam_name : m.match_hometeam_name,
      venue: isHome ? "H" : "A",
      score: `${hs} - ${as}`,
      result: res,
      league: m.league_name || "",
    });
  }

  const count = form.length;
  return {
    played: count,
    form,
    wins,
    draws,
    losses,
    goalsFor: gf,
    goalsAgainst: ga,
    avgScored: count ? Number((gf / count).toFixed(2)) : 0,
    avgConceded: count ? Number((ga / count).toFixed(2)) : 0,
    over25Pct: count ? Math.round((over25 / count) * 100) : 0,
    bttsPct: count ? Math.round((btts / count) * 100) : 0,
    cleanSheets,
    matches,
  };
}

function summarizeH2H(list, homeId, homeName, awayName) {
  const items = Array.isArray(list) ? list.slice(0, 8) : [];
  let homeWins = 0, draws = 0, awayWins = 0, totalGoals = 0, over25 = 0, btts = 0, valid = 0;

  for (const m of items) {
    const hs = Number(m.match_hometeam_score);
    const as = Number(m.match_awayteam_score);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
    valid++;
    totalGoals += hs + as;
    if (hs + as > 2.5) over25++;
    if (hs > 0 && as > 0) btts++;

    if (hs === as) {
      draws++;
    } else {
      const mHomeIsHome =
        (homeId && String(m.match_hometeam_id) === String(homeId)) ||
        (homeName && normalizeName(m.match_hometeam_name) === normalizeName(homeName)) ||
        String(m.match_hometeam_name || "").toLowerCase() === String(homeName || "").toLowerCase();
      const homeWonThis = mHomeIsHome ? hs > as : as > hs;
      if (homeWonThis) homeWins++;
      else awayWins++;
    }
  }

  return {
    total: valid,
    homeWins,
    draws,
    awayWins,
    avgGoals: valid ? Number((totalGoals / valid).toFixed(2)) : 0,
    over25Pct: valid ? Math.round((over25 / valid) * 100) : 0,
    bttsPct: valid ? Math.round((btts / valid) * 100) : 0,
    homeName,
    awayName,
  };
}

function findTeamStanding(standingList, teamId, teamName) {
  if (!Array.isArray(standingList)) return null;
  const row = standingList.find(
    (s) =>
      (teamId && String(s.team_id) === String(teamId)) ||
      (teamName && normalizeName(s.team_name) === normalizeName(teamName)) ||
      String(s.team_name || "").toLowerCase() === String(teamName || "").toLowerCase()
  );
  if (!row) return null;
  return {
    position: Number(row.overall_league_position) || null,
    played: Number(row.overall_league_payed) || 0,
    points: Number(row.overall_league_PTS) || 0,
    gf: Number(row.overall_league_GF) || 0,
    ga: Number(row.overall_league_GA) || 0,
    promotion: row.overall_promotion || "",
    homeRecord: `${row.home_league_W || 0}W-${row.home_league_D || 0}D-${row.home_league_L || 0}L`,
    homeGoals: `${row.home_league_GF || 0}:${row.home_league_GA || 0}`,
    awayRecord: `${row.away_league_W || 0}W-${row.away_league_D || 0}D-${row.away_league_L || 0}L`,
    awayGoals: `${row.away_league_GF || 0}:${row.away_league_GA || 0}`,
  };
}

function computeValueEdges(oddsCmp) {
  if (!oddsCmp || typeof oddsCmp !== "object") return [];
  const defs = [
    ["odd_1", "1X2", "1 (Home)"],
    ["odd_x", "1X2", "X (Draw)"],
    ["odd_2", "1X2", "2 (Away)"],
    ["odd_1x", "Double Chance", "1X"],
    ["odd_12", "Double Chance", "12"],
    ["odd_x2", "Double Chance", "X2"],
    ["o/u_over_+1.5", "Over/Under", "Over 1.5"],
    ["o/u_over_+2.5", "Over/Under", "Over 2.5"],
    ["o/u_under_+2.5", "Over/Under", "Under 2.5"],
    ["o/u_over_+3.5", "Over/Under", "Over 3.5"],
    ["bts_yes", "BTTS", "BTTS Yes"],
    ["bts_no", "BTTS", "BTTS No"],
  ];

  const edges = [];
  for (const [key, market, pick] of defs) {
    const item = oddsCmp[key];
    const odd = Number(item?.odd);
    const modelProb = Number(item?.prob);
    if (!(odd > 1.05) || !(modelProb > 0)) continue;
    const impliedProb = Number(((100 / odd)).toFixed(1));
    const edge = Number((modelProb - impliedProb).toFixed(1));
    edges.push({
      market,
      pick,
      odd: Number(odd.toFixed(2)),
      modelProb: Math.round(modelProb),
      impliedProb: Math.round(impliedProb),
      edge,
    });
  }
  return edges.sort((a, b) => b.edge - a.edge || b.modelProb - a.modelProb).slice(0, 6);
}

/**
 * Normalized flat AI Model Probability Matrix (0-100%) attached to every match list & detail item
 * so users can filter fixtures by any matrix market and minimum percentage threshold.
 */
export function buildProbabilityMatrix(g, confidence) {
  const probs = g.probabilities || g.prob || {};
  const probH = pct(probs.prob_HW) || 34;
  const probD = pct(probs.prob_D) || 33;
  const probA = pct(probs.prob_AW) || 33;

  const dc1x = pct(probs.prob_HW_D) || Math.min(99, probH + probD);
  const dc12 = pct(probs.prob_HW_AW) || Math.min(99, probH + probA);
  const dcx2 = pct(probs.prob_AW_D) || Math.min(99, probD + probA);

  const over15 = pct(probs.prob_O_1);
  const over25 = pct(probs.prob_O || probs.prob_O_2);
  const under25 = pct(probs.prob_U || probs.prob_U_2) || (over25 > 0 ? Math.max(0, 100 - over25) : 0);
  const over35 = pct(probs.prob_O_3);

  const bttsYes = pct(probs.prob_bts);
  const bttsNo = pct(probs.prob_ots) || (bttsYes > 0 ? Math.max(0, 100 - bttsYes) : 0);

  const htft11 = pct(probs.prob_htft_11);
  const htftXX = pct(probs.prob_htft_xx);
  const htft22 = pct(probs.prob_htft_22);

  const anyMatrix = Math.max(
    confidence || 0,
    probH,
    probD,
    probA,
    dc1x,
    dc12,
    dcx2,
    over15,
    over25,
    under25,
    over35,
    bttsYes,
    bttsNo
  );

  return {
    ai_confidence: pct(confidence),
    any_matrix: anyMatrix,
    prob_1: probH,
    prob_x: probD,
    prob_2: probA,
    dc_1x: dc1x,
    dc_12: dc12,
    dc_x2: dcx2,
    over_15: over15,
    over_25: over25,
    under_25: under25,
    over_35: over35,
    btts_yes: bttsYes,
    btts_no: bttsNo,
    htft_11: htft11,
    htft_xx: htftXX,
    htft_22: htft22,
  };
}

/**
 * Compact probability & quick-insight object included on every match in getGamesList AND getGameDetails.
 */
export function buildCompactInsights(g, decodedPick, aiOdds, confidence) {
  const probs = g.probabilities || g.prob || {};
  const probH = pct(probs.prob_HW);
  const probD = pct(probs.prob_D);
  const probA = pct(probs.prob_AW);
  const over15 = pct(probs.prob_O_1);
  const over25 = pct(probs.prob_O || probs.prob_O_2);
  const btts = pct(probs.prob_bts);

  const tags = [];
  if (over25 >= 62) tags.push(`Over 2.5 (${over25}%)`);
  else if (over25 > 0 && over25 <= 38) tags.push(`Under 2.5 (${100 - over25}%)`);
  if (btts >= 60) tags.push(`BTTS Yes (${btts}%)`);
  if (probH >= 60) tags.push(`Home Strong (${probH}%)`);
  else if (probA >= 55) tags.push(`Away Fav (${probA}%)`);

  const implied = aiOdds > 1 ? Math.round(100 / aiOdds) : confidence;
  const valueEdge = confidence - implied;

  return {
    over15,
    over25,
    btts,
    valueEdge,
    tags: tags.slice(0, 3),
  };
}

/**
 * Full data-driven AI Match Analysis dossier built for getGameDetails.
 */
export function buildFullMatchAnalysis(g, baseMatch) {
  const probs = g.probabilities || g.prob || {};
  const homeForm = summarizeRecentResults(g.h2h?.firstTeam_lastResults, g.match_hometeam_id, baseMatch.homeTeam);
  const awayForm = summarizeRecentResults(g.h2h?.secondTeam_lastResults, g.match_awayteam_id, baseMatch.awayTeam);
  const h2hSummary = summarizeH2H(g.h2h?.firstTeam_VS_secondTeam, g.match_hometeam_id, baseMatch.homeTeam, baseMatch.awayTeam);
  const homeStanding = findTeamStanding(g.standing, g.match_hometeam_id, baseMatch.homeTeam);
  const awayStanding = findTeamStanding(g.standing, g.match_awayteam_id, baseMatch.awayTeam);
  const valueEdges = computeValueEdges(g.odds_cmp);

  const probabilities = {
    result: [
      { label: `1 (${baseMatch.homeTeam})`, value: pct(probs.prob_HW) },
      { label: "X (Draw)", value: pct(probs.prob_D) },
      { label: `2 (${baseMatch.awayTeam})`, value: pct(probs.prob_AW) },
    ],
    doubleChance: [
      { label: "1X", value: pct(probs.prob_HW_D) },
      { label: "12", value: pct(probs.prob_HW_AW) },
      { label: "X2", value: pct(probs.prob_AW_D) },
    ],
    goals: [
      { label: "Over 1.5", value: pct(probs.prob_O_1) },
      { label: "Over 2.5", value: pct(probs.prob_O || probs.prob_O_2) },
      { label: "Under 2.5", value: pct(probs.prob_U || probs.prob_U_2) },
      { label: "Over 3.5", value: pct(probs.prob_O_3) },
    ],
    btts: [
      { label: "BTTS Yes", value: pct(probs.prob_bts) },
      { label: "BTTS No", value: pct(probs.prob_ots) },
    ],
    htft: [
      { label: "HT/FT 1/1", value: pct(probs.prob_htft_11) },
      { label: "HT/FT X/X", value: pct(probs.prob_htft_xx) },
      { label: "HT/FT 2/2", value: pct(probs.prob_htft_22) },
    ].filter((x) => x.value > 0),
  };

  // Synthesize concrete, factual takeaways from real standings, form, H2H, and probabilities
  const insights = [];
  insights.push(
    `Primary AI projection backs ${baseMatch.aiPick} (${baseMatch.aiMarket}) at ${baseMatch.aiOdds.toFixed(2)} with a ${baseMatch.confidence}% model confidence rating.`
  );

  if (homeStanding && awayStanding) {
    insights.push(
      `Table comparison: ${baseMatch.homeTeam} rank #${homeStanding.position} (${homeStanding.points} pts, Home ${homeStanding.homeRecord}) vs ${baseMatch.awayTeam} at #${awayStanding.position} (${awayStanding.points} pts, Away ${awayStanding.awayRecord}).`
    );
  }

  if (homeForm.played > 0 && awayForm.played > 0) {
    insights.push(
      `Recent form (last ${homeForm.played}): ${baseMatch.homeTeam} (${homeForm.form.join("")}, ${homeForm.avgScored} GF / ${homeForm.avgConceded} GA per game) vs ${baseMatch.awayTeam} (${awayForm.form.join("")}, ${awayForm.avgScored} GF / ${awayForm.avgConceded} GA per game).`
    );
  }

  if (h2hSummary.total > 0) {
    insights.push(
      `Head-to-head (${h2hSummary.total} meetings): ${baseMatch.homeTeam} ${h2hSummary.homeWins}W • ${h2hSummary.draws}D • ${baseMatch.awayTeam} ${h2hSummary.awayWins}W, averaging ${h2hSummary.avgGoals} goals/game (${h2hSummary.bttsPct}% BTTS).`
    );
  }

  const over25 = pct(probs.prob_O || probs.prob_O_2);
  const bttsYes = pct(probs.prob_bts);
  if (over25 > 0 || bttsYes > 0) {
    insights.push(
      `Goal profile: Over 1.5 at ${pct(probs.prob_O_1)}%, Over 2.5 at ${over25}%, and Both Teams To Score (Yes) at ${bttsYes}%.`
    );
  }

  const topEdge = valueEdges.find((e) => e.edge > 0);
  if (topEdge) {
    insights.push(
      `Strongest price edge: ${topEdge.pick} (${topEdge.market} @ ${topEdge.odd.toFixed(2)}) carries a +${topEdge.edge}% edge over implied market probability (${topEdge.modelProb}% vs ${topEdge.impliedProb}%).`
    );
  }

  return {
    insights,
    probabilities,
    valueEdges,
    homeForm,
    awayForm,
    homeStanding,
    awayStanding,
    h2hSummary,
  };
}
