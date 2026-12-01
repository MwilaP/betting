export const MARKET_TABS = [
  { id: "x2", label: "1X2", market: "1X2", cols: ["1", "X", "2"] },
  { id: "dc", label: "Double Chance", market: "Double Chance", cols: ["1X", "12", "X2"] },
  { id: "ou", label: "Over/Under", market: "Over/Under", cols: ["Over", "Under"] },
  { id: "btts", label: "BTTS", market: "BTTS", cols: ["Yes", "No"] },
];

export const OU_LINES = ["1.5", "2.5", "3.5"];
export const ALL_OU_LINES = ["0.5", "1.5", "2.5", "3.5", "4.5"];

export const PROB_MATRIX_GROUPS = [
  {
    category: "AI Recommendation",
    items: [
      { key: "ai_confidence", label: "AI Pick Confidence", short: "AI Pick" },
      { key: "any_matrix", label: "Any Matrix Market", short: "Peak Prob" },
    ],
  },
  {
    category: "Match Result (1X2)",
    items: [
      { key: "prob_1", label: "1 (Home Win)", short: "1 Home", tabId: "x2" },
      { key: "prob_x", label: "X (Draw)", short: "X Draw", tabId: "x2" },
      { key: "prob_2", label: "2 (Away Win)", short: "2 Away", tabId: "x2" },
    ],
  },
  {
    category: "Double Chance",
    items: [
      { key: "dc_1x", label: "1X (Home / Draw)", short: "DC 1X", tabId: "dc" },
      { key: "dc_12", label: "12 (Home / Away)", short: "DC 12", tabId: "dc" },
      { key: "dc_x2", label: "X2 (Draw / Away)", short: "DC X2", tabId: "dc" },
    ],
  },
  {
    category: "Goals Over / Under",
    items: [
      { key: "over_15", label: "Over 1.5 Goals", short: "Over 1.5", tabId: "ou", line: "1.5" },
      { key: "over_25", label: "Over 2.5 Goals", short: "Over 2.5", tabId: "ou", line: "2.5" },
      { key: "under_25", label: "Under 2.5 Goals", short: "Under 2.5", tabId: "ou", line: "2.5" },
      { key: "over_35", label: "Over 3.5 Goals", short: "Over 3.5", tabId: "ou", line: "3.5" },
    ],
  },
  {
    category: "Both Teams To Score",
    items: [
      { key: "btts_yes", label: "BTTS Yes", short: "BTTS Yes", tabId: "btts" },
      { key: "btts_no", label: "BTTS No", short: "BTTS No", tabId: "btts" },
    ],
  },
];

export const PROB_MATRIX_FLAT = PROB_MATRIX_GROUPS.flatMap((g) => g.items);

export function findProbMatrixMeta(probKey) {
  return PROB_MATRIX_FLAT.find((item) => item.key === probKey) || PROB_MATRIX_FLAT[0];
}

export function getMatchProbValue(match, probKey = "ai_confidence") {
  if (match?.probMatrix && typeof match.probMatrix[probKey] === "number") {
    return match.probMatrix[probKey];
  }
  switch (probKey) {
    case "ai_confidence":
      return Number(match?.confidence) || 0;
    case "prob_1":
      return Number(match?.probHome) || 0;
    case "prob_x":
      return Number(match?.probDraw) || 0;
    case "prob_2":
      return Number(match?.probAway) || 0;
    case "dc_1x":
      return Math.min(99, (Number(match?.probHome) || 0) + (Number(match?.probDraw) || 0));
    case "dc_12":
      return Math.min(99, (Number(match?.probHome) || 0) + (Number(match?.probAway) || 0));
    case "dc_x2":
      return Math.min(99, (Number(match?.probDraw) || 0) + (Number(match?.probAway) || 0));
    case "over_15":
      return Number(match?.insights?.over15) || 0;
    case "over_25":
      return Number(match?.insights?.over25) || 0;
    case "under_25":
      return match?.insights?.over25 ? Math.max(0, 100 - Number(match.insights.over25)) : 0;
    case "btts_yes":
      return Number(match?.insights?.btts) || 0;
    case "btts_no":
      return match?.insights?.btts ? Math.max(0, 100 - Number(match.insights.btts)) : 0;
    case "any_matrix":
      return Math.max(
        Number(match?.confidence) || 0,
        Number(match?.probHome) || 0,
        Number(match?.probDraw) || 0,
        Number(match?.probAway) || 0,
        Number(match?.insights?.over15) || 0,
        Number(match?.insights?.over25) || 0,
        Number(match?.insights?.btts) || 0
      );
    default:
      return 0;
  }
}

const opt = (market, pick, short, o) => ({
  market,
  pick,
  short,
  odd: o?.odd ?? null,
  prob: o?.prob ?? 0,
});

/** Odds buttons shown on the compact row for the active market tab. */
export function rowOptions(match, tabId, line = "2.5") {
  const mk = match.markets || {};
  switch (tabId) {
    case "dc":
      return [
        opt("Double Chance", "1X", "1X", mk.dc?.h1x),
        opt("Double Chance", "12", "12", mk.dc?.h12),
        opt("Double Chance", "X2", "X2", mk.dc?.hx2),
      ];
    case "ou":
      return [
        opt("Over/Under", `Over ${line}`, "O", mk.ou?.[line]?.over),
        opt("Over/Under", `Under ${line}`, "U", mk.ou?.[line]?.under),
      ];
    case "btts":
      return [
        opt("BTTS", "BTTS Yes", "Yes", mk.btts?.yes),
        opt("BTTS", "BTTS No", "No", mk.btts?.no),
      ];
    default:
      return [
        opt("1X2", "1 (Home)", "1", mk.x2?.home),
        opt("1X2", "X (Draw)", "X", mk.x2?.draw),
        opt("1X2", "2 (Away)", "2", mk.x2?.away),
      ];
  }
}

/** Every market for the expandable panel under a match row. */
export function allMarketGroups(match) {
  const mk = match.markets || {};
  const groups = [
    {
      title: "Match Result (1X2)",
      cols: 3,
      options: [
        opt("1X2", "1 (Home)", "1 Home", mk.x2?.home),
        opt("1X2", "X (Draw)", "X Draw", mk.x2?.draw),
        opt("1X2", "2 (Away)", "2 Away", mk.x2?.away),
      ],
    },
    {
      title: "Double Chance",
      cols: 3,
      options: [
        opt("Double Chance", "1X", "1X", mk.dc?.h1x),
        opt("Double Chance", "12", "12", mk.dc?.h12),
        opt("Double Chance", "X2", "X2", mk.dc?.hx2),
      ],
    },
    {
      title: "Both Teams To Score",
      cols: 2,
      options: [
        opt("BTTS", "BTTS Yes", "Yes", mk.btts?.yes),
        opt("BTTS", "BTTS No", "No", mk.btts?.no),
      ],
    },
  ];
  const ouOptions = [];
  for (const line of ALL_OU_LINES) {
    if (!mk.ou?.[line]) continue;
    ouOptions.push(opt("Over/Under", `Over ${line}`, `Over ${line}`, mk.ou[line].over));
    ouOptions.push(opt("Over/Under", `Under ${line}`, `Under ${line}`, mk.ou[line].under));
  }
  if (ouOptions.length) groups.splice(2, 0, { title: "Goals Over/Under", cols: 2, options: ouOptions });
  return groups.filter((g) => g.options.some((o) => o.odd));
}

export function legFromOption(match, option) {
  return {
    matchId: match.id,
    leagueId: match.leagueId,
    leagueName: match.leagueName,
    countryName: match.countryName,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    homeBadge: match.teamHomeBadge,
    awayBadge: match.teamAwayBadge,
    matchDate: match.matchDate,
    kickoffTime: match.kickoffTime,
    market: option.market,
    pick: option.pick,
    odds: option.odd,
    confidence: Math.max(1, Math.min(99, option.prob || 50)),
  };
}

/**
 * Normalize match.aiPick / match.aiMarket into a selectable option aligned with rowOptions/allMarketGroups.
 */
export function aiPickOption(match) {
  const rawPick = String(match.aiPick || "").trim();
  const rawMarket = String(match.aiMarket || "1X2").trim();
  const mk = match.markets || {};

  let market = rawMarket;
  let pick = rawPick;
  let matchedOdd = null;

  if (/^1\b/i.test(rawPick) && rawMarket === "1X2") {
    pick = "1 (Home)";
    matchedOdd = mk.x2?.home?.odd;
  } else if (/^x\b/i.test(rawPick) && rawMarket === "1X2") {
    pick = "X (Draw)";
    matchedOdd = mk.x2?.draw?.odd;
  } else if (/^2\b/i.test(rawPick) && rawMarket === "1X2") {
    pick = "2 (Away)";
    matchedOdd = mk.x2?.away?.odd;
  } else if (/^1x\b/i.test(rawPick)) {
    market = "Double Chance";
    pick = "1X";
    matchedOdd = mk.dc?.h1x?.odd;
  } else if (/^12\b/i.test(rawPick)) {
    market = "Double Chance";
    pick = "12";
    matchedOdd = mk.dc?.h12?.odd;
  } else if (/^x2\b/i.test(rawPick)) {
    market = "Double Chance";
    pick = "X2";
    matchedOdd = mk.dc?.hx2?.odd;
  } else if (/^btts\s+yes/i.test(rawPick)) {
    market = "BTTS";
    pick = "BTTS Yes";
    matchedOdd = mk.btts?.yes?.odd;
  } else if (/^btts\s+no/i.test(rawPick)) {
    market = "BTTS";
    pick = "BTTS No";
    matchedOdd = mk.btts?.no?.odd;
  } else {
    const ouMatch = /^(over|under)\s+\+?(\d+(?:\.\d+)?)/i.exec(rawPick);
    if (ouMatch) {
      const dir = ouMatch[1][0].toUpperCase() + ouMatch[1].slice(1).toLowerCase();
      const ln = ouMatch[2];
      market = "Over/Under";
      pick = `${dir} ${ln}`;
      matchedOdd = mk.ou?.[ln]?.[dir.toLowerCase()]?.odd;
    }
  }

  return {
    market,
    pick,
    short: rawPick,
    odd: matchedOdd || Number(match.aiOdds) || null,
    prob: Number(match.confidence) || 50,
  };
}

export function isSelected(legs, matchId, option) {
  return legs.some((l) => l.matchId === matchId && l.market === option.market && l.pick === option.pick);
}

export function combinedOdds(legs) {
  return Number(legs.reduce((acc, l) => acc * Number(l.odds || 1), 1).toFixed(2));
}

export function winProbability(legs) {
  if (!legs.length) return 0;
  const p = legs.reduce((acc, l) => acc * (Number(l.confidence || 50) / 100), 1);
  return Math.max(1, Math.min(99, Math.round(p * 100)));
}

export function isoDate(offset) {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

export function dayLabel(offset) {
  if (offset === 0) return { top: "Today", sub: "" };
  if (offset === 1) return { top: "Tomorrow", sub: "" };
  const d = new Date(Date.now() + offset * 86400000);
  return {
    top: d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    sub: d.toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" }),
  };
}
