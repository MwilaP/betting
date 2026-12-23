import { buildCompactInsights, buildFullMatchAnalysis, buildProbabilityMatrix } from "./analysis.js";
import {
  fetchApiFootballGames,
  fetchApiFootballLeagues,
  fetchApiFootballRawGameDetail,
  isApiFootballLiveEnabled,
} from "./dataLayer/apiFootballProvider.js";

const UPSTREAM_BASE =
  process.env.UPSTREAM_API_BASE ||
  "https://www.azazasport.eu/clients/main/apps/ai1/appApi.php";

const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function dateOffset(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const PREDICTION_LABELS = {
  odd_1: { market: "1X2", pick: "1 (Home Win)" },
  odd_x: { market: "1X2", pick: "X (Draw)" },
  odd_2: { market: "1X2", pick: "2 (Away Win)" },
  odd_1x: { market: "Double Chance", pick: "1X (Home or Draw)" },
  odd_12: { market: "Double Chance", pick: "12 (Home or Away)" },
  odd_x2: { market: "Double Chance", pick: "X2 (Draw or Away)" },
  bts_yes: { market: "BTTS", pick: "BTTS Yes" },
  bts_no: { market: "BTTS", pick: "BTTS No" },
  "o/u_over_+1.5": { market: "Over/Under", pick: "Over 1.5 Goals" },
  "o/u_over_+2.5": { market: "Over/Under", pick: "Over 2.5 Goals" },
  "o/u_over_+3.5": { market: "Over/Under", pick: "Over 3.5 Goals" },
  "o/u_under_+2.5": { market: "Over/Under", pick: "Under 2.5 Goals" },
  "o/u_under_+3.5": { market: "Over/Under", pick: "Under 3.5 Goals" },
};

function decodePrediction(code, probs = {}) {
  const key = String(code || "").trim();
  if (!key || key === "?") {
    const h = Number(probs.prob_HW) || 0;
    const d = Number(probs.prob_D) || 0;
    const a = Number(probs.prob_AW) || 0;
    if (h >= d && h >= a && h > 0) return { market: "1X2", pick: "1 (Home Win)" };
    if (a >= h && a >= d && a > 0) return { market: "1X2", pick: "2 (Away Win)" };
    return { market: "Double Chance", pick: "1X (Home or Draw)" };
  }
  if (PREDICTION_LABELS[key]) return PREDICTION_LABELS[key];
  if (key.startsWith("o/u_over_")) return { market: "Over/Under", pick: `Over ${key.replace("o/u_over_+", "").replace("o/u_over_", "")} Goals` };
  if (key.startsWith("o/u_under_")) return { market: "Over/Under", pick: `Under ${key.replace("o/u_under_+", "").replace("o/u_under_", "")} Goals` };
  if (key.startsWith("ha_")) return { market: "Handicap", pick: key.replace("ha_", "AH ").toUpperCase() };
  return { market: "1X2", pick: key };
}

function mapOutcome(baseWin) {
  const v = String(baseWin ?? "").trim().toLowerCase();
  if (v === "1" || v === "w" || v === "won" || v === "true") return "won";
  if (v === "0" || v === "l" || v === "lost" || v === "false") return "lost";
  if (v === "p" || v === "push") return "push";
  return "pending";
}

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeOddsGroups(oddsCmp) {
  if (!oddsCmp || typeof oddsCmp !== "object") return [];
  const pick = (k, label) => {
    const o = oddsCmp[k];
    if (!o || !Number(o.odd) || Number(o.odd) <= 1.01) return null;
    return { label, value: Number(Number(o.odd).toFixed(2)), prob: Math.round(Number(o.prob) || 0) };
  };

  const ouLines = ["0.5", "1.5", "2.5", "3.5", "4.5"];
  const ouOptions = [];
  for (const ln of ouLines) {
    const ov = pick(`o/u_over_+${ln}`, `Over ${ln}`) || pick(`o/u_over_${ln}`, `Over ${ln}`);
    const un = pick(`o/u_under_+${ln}`, `Under ${ln}`) || pick(`o/u_under_${ln}`, `Under ${ln}`);
    if (ov) ouOptions.push(ov);
    if (un) ouOptions.push(un);
  }

  const groups = [
    { market: "1X2", options: [pick("odd_1", "1 (Home)"), pick("odd_x", "X (Draw)"), pick("odd_2", "2 (Away)")].filter(Boolean) },
    { market: "Double Chance", options: [pick("odd_1x", "1X"), pick("odd_12", "12"), pick("odd_x2", "X2")].filter(Boolean) },
    { market: "Goals Over/Under", options: ouOptions },
    { market: "Both Teams To Score", options: [pick("bts_yes", "BTTS Yes"), pick("bts_no", "BTTS No")].filter(Boolean) },
  ];
  return groups.filter((g) => g.options.length > 0);
}

function buildMarkets(oddsCmp) {
  if (!oddsCmp || typeof oddsCmp !== "object") return { x2: {}, dc: {}, btts: {}, ou: {} };
  const o = (k) => {
    const x = oddsCmp[k];
    const odd = Number(x?.odd);
    if (!x || !(odd > 1.01)) return null;
    return { odd: Number(odd.toFixed(2)), prob: Math.round(Number(x.prob) || 0) };
  };
  const ou = {};
  for (const key of Object.keys(oddsCmp)) {
    const m = /^o\/u_(over|under)_\+?(\d+(?:\.\d+)?)$/.exec(key);
    if (!m) continue;
    const line = m[2];
    if (!["0.5", "1.5", "2.5", "3.5", "4.5"].includes(line)) continue;
    const val = o(key);
    if (!val) continue;
    ou[line] = { ...(ou[line] || {}), [m[1]]: val };
  }
  return {
    x2: { home: o("odd_1"), draw: o("odd_x"), away: o("odd_2") },
    dc: { h1x: o("odd_1x"), h12: o("odd_12"), hx2: o("odd_x2") },
    btts: { yes: o("bts_yes"), no: o("bts_no") },
    ou,
  };
}

function deriveState(g) {
  if (g.match_live === "1") return "live";
  const s = String(g.match_status || "").trim().toLowerCase();
  if (!s) return "upcoming";
  if (/finish|after|aet|pen|^ft$|cancel|postp|abandon|award|walkover/.test(s)) return "finished";
  if (/^(\d+(\+\d+)?'?|ht|half\s*time|1st\s*half|2nd\s*half|break|extra\s*time|live|in\s*play)$/i.test(s)) {
    return "live";
  }
  return "upcoming";
}

function parseMinute(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { label: "—", sort: 999 };
  const clean = s.replace(/'$/, "");
  const m = /^(\d+)(?:\+(\d+))?$/.exec(clean);
  if (m) {
    const base = Number(m[1]);
    const extra = m[2] ? Number(m[2]) / 100 : 0;
    return { label: `${clean}'`, sort: base + extra };
  }
  const n = parseFloat(clean);
  return { label: `${clean}'`, sort: Number.isFinite(n) ? n : 999 };
}

export function normalizeMatchEvents(g) {
  const events = [];

  for (const goal of Array.isArray(g.goalscorer) ? g.goalscorer : []) {
    const isHome = Boolean(String(goal.home_scorer || "").trim());
    const player = String(isHome ? goal.home_scorer : goal.away_scorer || "").trim();
    const assist = String(isHome ? goal.home_assist : goal.away_assist || "").trim();
    const min = parseMinute(goal.time);
    events.push({
      type: "goal",
      side: isHome ? "home" : "away",
      minute: min.label,
      sortMinute: min.sort,
      player: player || "Goal",
      assist,
      score: String(goal.score || "").trim(),
      detail: String(goal.info || "").trim(),
      period: String(goal.score_info_time || "").trim(),
    });
  }

  for (const card of Array.isArray(g.cards) ? g.cards : []) {
    const isHome = Boolean(String(card.home_fault || "").trim());
    const player = String(isHome ? card.home_fault : card.away_fault || "").trim();
    const rawCard = String(card.card || "yellow card").toLowerCase();
    const cardType = rawCard.includes("yellow") && rawCard.includes("red")
      ? "second-yellow"
      : rawCard.includes("red")
        ? "red"
        : "yellow";
    const min = parseMinute(card.time);
    events.push({
      type: "card",
      cardType,
      side: isHome ? "home" : "away",
      minute: min.label,
      sortMinute: min.sort,
      player: player || "Card",
      detail: String(card.info || "").trim(),
      period: String(card.score_info_time || "").trim(),
    });
  }

  for (const side of ["home", "away"]) {
    const list = Array.isArray(g.substitutions?.[side]) ? g.substitutions[side] : [];
    for (const sub of list) {
      const rawSub = String(sub.substitution || "").trim();
      if (!rawSub) continue;
      const parts = rawSub.split("|").map((x) => x.trim());
      const playerOut = parts[0] || "";
      const playerIn = parts[1] || "";
      const min = parseMinute(sub.time);
      events.push({
        type: "sub",
        side,
        minute: min.label,
        sortMinute: min.sort,
        playerIn,
        playerOut,
        player: playerIn && playerOut ? `${playerIn} for ${playerOut}` : rawSub,
        detail: "",
        period: "",
      });
    }
  }

  return events.sort((a, b) => a.sortMinute - b.sortMinute);
}

export function normalizeUpstreamMatch(g, includeDetails = false) {
  const probs = g.probabilities || g.prob || {};
  const decoded = decodePrediction(g.base_prediction, probs);
  const probH = Math.round(Number(probs.prob_HW) || 34);
  const probD = Math.round(Number(probs.prob_D) || 33);
  const probA = Math.round(Number(probs.prob_AW) || 33);
  const confidence = Math.max(10, Math.min(99, Math.round(Number(g.base_percentage) || Math.max(probH, probD, probA))));
  const aiOdds = Number(Number(g.base_odd || 1.5).toFixed(2)) || 1.5;
  const computedState = deriveState(g);
  const rawStat = String(g.match_status || "").trim();
  const displayStatus =
    computedState === "live"
      ? /^half\s*time$/i.test(rawStat)
        ? "LIVE HT"
        : `LIVE ${rawStat}`.trim()
      : g.match_status_short || rawStat || "UPCOMING";

  const base = {
    id: String(g.match_id),
    leagueId: String(g.league_id),
    leagueName: g.league_name || "Football",
    countryName: g.country_name || "International",
    countryCode: (g.country_name || "INT").slice(0, 2).toUpperCase(),
    countryLogo: g.country_logo || "",
    leagueLogo: g.league_logo || "",
    teamHomeBadge: g.team_home_badge || "",
    teamAwayBadge: g.team_away_badge || "",
    season: "2026/2027",
    starRating: Number(g.league_star) || 3,
    matchDate: g.match_date || dateOffset(0),
    kickoffTime: g.match_time || "00:00",
    homeTeam: g.match_hometeam_name || "Home",
    awayTeam: g.match_awayteam_name || "Away",
    homeScore: numOrNull(g.match_hometeam_score),
    awayScore: numOrNull(g.match_awayteam_score),
    halftimeHomeScore: numOrNull(g.match_hometeam_halftime_score),
    halftimeAwayScore: numOrNull(g.match_awayteam_halftime_score),
    rawStatus: rawStat,
    status: displayStatus,
    isVip: Number(g.star) >= 1 && confidence >= 78,
    aiPick: decoded.pick,
    aiMarket: decoded.market,
    aiOdds,
    confidence,
    probHome: probH,
    probDraw: probD,
    probAway: probA,
    outcome: mapOutcome(g.base_win),
    state: computedState,
    markets: buildMarkets(g.odds_cmp),
    probMatrix: buildProbabilityMatrix(g, confidence),
    insights: buildCompactInsights(g, decoded.pick, aiOdds, confidence),
    analysisSummary: `Live AI model projects ${decoded.pick} at ${aiOdds.toFixed(2)} (${confidence}% confidence). 1X2 probabilities: Home ${probH}% • Draw ${probD}% • Away ${probA}%.`,
  };

  if (!includeDetails) return base;

  const h2hList = Array.isArray(g.h2h?.firstTeam_VS_secondTeam) ? g.h2h.firstTeam_VS_secondTeam : [];
  const standingList = Array.isArray(g.standing) ? g.standing : [];
  const statsList = Array.isArray(g.statistics) ? g.statistics : [];
  const homeLineup = Array.isArray(g.lineup?.home?.starting_lineups) ? g.lineup.home.starting_lineups : [];
  const awayLineup = Array.isArray(g.lineup?.away?.starting_lineups) ? g.lineup.away.starting_lineups : [];

  return {
    ...base,
    odds: normalizeOddsGroups(g.odds_cmp),
    h2h: h2hList.slice(0, 8).map((h) => ({
      date: h.match_date || "",
      home: h.match_hometeam_name || "",
      away: h.match_awayteam_name || "",
      score: `${h.match_hometeam_score ?? "-"} - ${h.match_awayteam_score ?? "-"}`,
      competition: h.league_name || "",
    })),
    standings: [...standingList]
      .sort((a, b) => (Number(a.overall_league_position) || 999) - (Number(b.overall_league_position) || 999))
      .map((s, idx) => {
        const teamName = s.team_name || "";
        const isHome =
          (g.match_hometeam_id && String(s.team_id) === String(g.match_hometeam_id)) ||
          teamName.toLowerCase() === String(base.homeTeam || "").toLowerCase();
        const isAway =
          (g.match_awayteam_id && String(s.team_id) === String(g.match_awayteam_id)) ||
          teamName.toLowerCase() === String(base.awayTeam || "").toLowerCase();
        const gf = Number(s.overall_league_GF || 0);
        const ga = Number(s.overall_league_GA || 0);
        const diff = gf - ga;
        const stagePart = s.stage_name && s.stage_name !== "Current" ? String(s.stage_name).trim() : "";
        const roundPart = s.league_round ? String(s.league_round).trim() : "";

        return {
          teamId: String(s.team_id || ""),
          pos: Number(s.overall_league_position) || idx + 1,
          team: teamName,
          teamBadge:
            s.team_badge ||
            s.team_logo ||
            (isHome ? base.teamHomeBadge : isAway ? base.teamAwayBadge : ""),
          played: Number(s.overall_league_payed) || 0,
          won: Number(s.overall_league_W) || 0,
          drawn: Number(s.overall_league_D) || 0,
          lost: Number(s.overall_league_L) || 0,
          gf,
          ga,
          gd: diff > 0 ? `+${diff}` : `${diff}`,
          pts: Number(s.overall_league_PTS) || 0,
          promotion: String(s.overall_promotion || "").trim(),
          group: [stagePart, roundPart].filter(Boolean).join(" · "),
          form: typeof s.form === "string" && s.form ? s.form.split("").slice(-5) : [],
        };
      }),
    stats: statsList.length > 0
      ? statsList.map((st) => ({ label: st.type || "", home: st.home || "0", away: st.away || "0" }))
      : [
          { label: "Win Probability", home: `${probH}%`, away: `${probA}%` },
          { label: "Double Chance Prob", home: `${Math.round(Number(probs.prob_HW_D) || 0)}%`, away: `${Math.round(Number(probs.prob_AW_D) || 0)}%` },
          { label: "Over 2.5 Goals Prob", home: `${Math.round(Number(probs.prob_O) || 0)}%`, away: `Under: ${Math.round(Number(probs.prob_U) || 0)}%` },
          { label: "BTTS Yes / No", home: `${Math.round(Number(probs.prob_bts) || 0)}%`, away: `${Math.round(Number(probs.prob_ots) || 0)}%` },
        ],
    lineups: {
      homeFormation: g.match_hometeam_system || "TBD",
      awayFormation: g.match_awayteam_system || "TBD",
      homeXI: homeLineup.map((p) => `${p.lineup_player}${p.lineup_number ? ` (#${p.lineup_number})` : ""}`),
      awayXI: awayLineup.map((p) => `${p.lineup_player}${p.lineup_number ? ` (#${p.lineup_number})` : ""}`),
    },
    events: normalizeMatchEvents(g),
    analysis: buildFullMatchAnalysis(g, base),
  };
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    const ct = String(res.headers.get("content-type") || "");
    if (!ct.includes("application/json")) {
      throw new Error(`Upstream returned non-JSON response (${ct || "unknown content-type"}). Configure API_FOOTBALL_KEY to use API-Football v3.`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchUpstreamGames(dayStr, userId = "", forceRefresh = false) {
  const cacheKey = `games:${dayStr}`;
  if (!forceRefresh) {
    const hit = getCached(cacheKey);
    if (hit) return hit;
  }

  if (isApiFootballLiveEnabled()) {
    const games = await fetchApiFootballGames(dayStr, forceRefresh, normalizeUpstreamMatch);
    setCached(cacheKey, games, 2 * 60 * 1000);
    return games;
  }

  const url = `${UPSTREAM_BASE}?app=GLOBAL1&fn=getGamesList&day=${encodeURIComponent(dayStr)}&daysBefore=0&daysAfter=0&user_id=${encodeURIComponent(userId)}`;
  const data = await fetchJson(url);
  const games = Array.isArray(data.games) ? data.games.map((g) => normalizeUpstreamMatch(g, false)) : [];
  setCached(cacheKey, games, 60 * 1000);
  return games;
}

export async function fetchUpstreamRawGameDetail(matchId, userId = "", forceRefresh = false) {
  const cacheKey = `rawdetail:${matchId}`;
  if (!forceRefresh) {
    const hit = getCached(cacheKey);
    if (hit) return hit;
  }

  if (isApiFootballLiveEnabled()) {
    const payload = await fetchApiFootballRawGameDetail(matchId, forceRefresh, normalizeUpstreamMatch);
    if (!payload) return null;
    setCached(cacheKey, payload, 5 * 60 * 1000);
    setCached(`detail:${matchId}`, payload.match, 2 * 60 * 1000);
    return payload;
  }

  const url = `${UPSTREAM_BASE}?app=GLOBAL1&fn=getGameDetails&match_id=${encodeURIComponent(matchId)}&user_id=${encodeURIComponent(userId)}`;
  const data = await fetchJson(url);
  const raw = Array.isArray(data.games) ? data.games[0] : null;
  if (!raw) return null;
  const match = normalizeUpstreamMatch(raw, true);
  const payload = { raw, match };
  setCached(cacheKey, payload, 5 * 60 * 1000);
  setCached(`detail:${matchId}`, match, 60 * 1000);
  return payload;
}

export async function fetchUpstreamGameDetail(matchId, userId = "", forceRefresh = false) {
  const cacheKey = `detail:${matchId}`;
  if (!forceRefresh) {
    const hit = getCached(cacheKey);
    if (hit) return hit;
  }

  const res = await fetchUpstreamRawGameDetail(matchId, userId, forceRefresh);
  return res?.match || null;
}

export async function fetchUpstreamLeagues(userId = "") {
  const cacheKey = "leagues:all";
  const hit = getCached(cacheKey);
  if (hit) return hit;

  if (isApiFootballLiveEnabled()) {
    const leagues = await fetchApiFootballLeagues();
    setCached(cacheKey, leagues, 60 * 60 * 1000);
    return leagues;
  }

  const url = `${UPSTREAM_BASE}?app=GLOBAL1&fn=paramLeagues&daysAfter=183&daysBefore=183&order=true&user_id=${encodeURIComponent(userId)}`;
  const data = await fetchJson(url);
  const leagues = Array.isArray(data.leagues)
    ? data.leagues.map((l) => ({
        id: String(l.league_id),
        countryId: String(l.country_id || ""),
        countryName: l.country_name || "International",
        countryCode: (l.country_name || "INT").slice(0, 2).toUpperCase(),
        countryLogo: l.country_logo || "",
        leagueLogo: l.league_logo || "",
        name: l.league_name || "League",
        season: l.league_season || "2026/2027",
        starRating: Number(l.league_star) || 3,
        isFeatured: l.league_favorite === "1" || Number(l.league_star) >= 4,
      }))
    : [];
  setCached(cacheKey, leagues, 5 * 60 * 1000);
  return leagues;
}
