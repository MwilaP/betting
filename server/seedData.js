function dateOffset(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildSeedLeagues() {
  return [
    { id: "epl", country_name: "England", country_code: "GB", name: "Premier League", season: "2026/2027", star_rating: 5, is_featured: 1 },
    { id: "laliga", country_name: "Spain", country_code: "ES", name: "La Liga", season: "2026/2027", star_rating: 5, is_featured: 1 },
    { id: "seriea", country_name: "Italy", country_code: "IT", name: "Serie A", season: "2026/2027", star_rating: 5, is_featured: 1 },
    { id: "bundesliga", country_name: "Germany", country_code: "DE", name: "Bundesliga", season: "2026/2027", star_rating: 5, is_featured: 1 },
    { id: "ligue1", country_name: "France", country_code: "FR", name: "Ligue 1", season: "2026/2027", star_rating: 4, is_featured: 1 },
    { id: "ucl", country_name: "Europe", country_code: "EU", name: "Champions League", season: "2026/2027", star_rating: 5, is_featured: 1 },
    { id: "eredivisie", country_name: "Netherlands", country_code: "NL", name: "Eredivisie", season: "2026/2027", star_rating: 4, is_featured: 0 },
    { id: "arg", country_name: "Argentina", country_code: "AR", name: "Liga Profesional", season: "2026", star_rating: 3, is_featured: 0 },
    { id: "austria", country_name: "Austria", country_code: "AT", name: "Bundesliga", season: "2026/2027", star_rating: 3, is_featured: 0 },
  ];
}

function makeDetails(home, away, probH, probD, probA, odds1, oddsX, odds2, over25, btts) {
  return {
    odds: [
      { market: "1X2", options: [{ label: "1 (Home)", value: odds1 }, { label: "X (Draw)", value: oddsX }, { label: "2 (Away)", value: odds2 }] },
      { market: "Double Chance", options: [{ label: "1X", value: Number((1 / (probH / 100 + probD / 100) * 0.94).toFixed(2)) }, { label: "12", value: Number((1 / (probH / 100 + probA / 100) * 0.94).toFixed(2)) }, { label: "X2", value: Number((1 / (probA / 100 + probD / 100) * 0.94).toFixed(2)) }] },
      { market: "Goals Over/Under", options: [{ label: "Over 1.5", value: Number((over25 * 0.72).toFixed(2)) }, { label: "Over 2.5", value: over25 }, { label: "Under 2.5", value: Number((1 / (1 - 1 / over25) * 0.93).toFixed(2)) }] },
      { market: "Both Teams To Score", options: [{ label: "BTTS Yes", value: btts }, { label: "BTTS No", value: Number((1 / (1 - 1 / btts) * 0.93).toFixed(2)) }] },
    ],
    h2h: [
      { date: "2026-04-12", home, away, score: "2 - 1", competition: "League" },
      { date: "2025-11-23", home: away, away: home, score: "1 - 1", competition: "League" },
      { date: "2025-05-04", home, away, score: "3 - 1", competition: "League" },
      { date: "2024-12-15", home: away, away: home, score: "2 - 0", competition: "League" },
      { date: "2024-03-10", home, away, score: "1 - 0", competition: "Cup" },
    ],
    standings: [
      { pos: 1, team: home, played: 14, won: 10, drawn: 2, lost: 2, gd: "+18", pts: 32, form: ["W", "W", "D", "W", "W"] },
      { pos: 2, team: "Athletic Club", played: 14, won: 9, drawn: 3, lost: 2, gd: "+14", pts: 30, form: ["W", "D", "W", "W", "L"] },
      { pos: 3, team: away, played: 14, won: 8, drawn: 3, lost: 3, gd: "+11", pts: 27, form: ["W", "L", "W", "D", "W"] },
      { pos: 4, team: "Sporting SC", played: 14, won: 7, drawn: 4, lost: 3, gd: "+8", pts: 25, form: ["D", "W", "W", "D", "L"] },
      { pos: 5, team: "Real United", played: 14, won: 7, drawn: 2, lost: 5, gd: "+5", pts: 23, form: ["L", "W", "L", "W", "W"] },
    ],
    stats: [
      { label: "Expected Goals (xG / match)", home: "2.14", away: "1.42" },
      { label: "Possession Avg", home: "58%", away: "49%" },
      { label: "Shots on Target / match", home: "6.4", away: "4.8" },
      { label: "Clean Sheets (Last 10)", home: "5", away: "3" },
      { label: "Over 2.5 Hit Rate", home: "70%", away: "60%" },
      { label: "BTTS Hit Rate", home: "60%", away: "65%" },
    ],
    lineups: {
      homeFormation: "4-3-3",
      awayFormation: "4-2-3-1",
      homeXI: ["A. Becker (GK)", "T. Alexander (RB)", "V. Dijk (CB)", "I. Konate (CB)", "A. Robertson (LB)", "R. Gravenberch (CM)", "A. Mac Allister (CM)", "D. Szoboszlai (CAM)", "M. Salah (RW)", "D. Nunez (ST)", "L. Diaz (LW)"],
      awayXI: ["D. Raya (GK)", "B. White (RB)", "W. Saliba (CB)", "G. Magalhaes (CB)", "J. Timber (LB)", "D. Rice (CDM)", "T. Partey (CDM)", "M. Odegaard (CAM)", "B. Saka (RW)", "K. Havertz (ST)", "G. Martinelli (LW)"],
    },
    events: [
      { minute: "24'", team: "home", type: "goal", player: "M. Salah", detail: "Right-footed finish inside box" },
      { minute: "41'", team: "away", type: "card", player: "D. Rice", detail: "Yellow card — tactical foul" },
      { minute: "63'", team: "away", type: "goal", player: "B. Saka", detail: "Curled strike from edge of box" },
      { minute: "78'", team: "home", type: "sub", player: "C. Gakpo in for L. Diaz", detail: "Tactical substitution" },
    ],
  };
}

export function buildSeedMatches() {
  const yesterday = dateOffset(-1);
  const today = dateOffset(0);
  const tomorrow = dateOffset(1);

  const raw = [
    // YESTERDAY (finished, showing Won/Lost/Push badges)
    {
      id: "m-y1", league_id: "epl", match_date: yesterday, kickoff_time: "15:00",
      home_team: "Arsenal", away_team: "Brighton", home_score: 2, away_score: 0, status: "FT",
      is_vip: 1, ai_pick: "1 (Home Win)", ai_market: "1X2", ai_odds: 1.62, confidence: 84,
      prob_home: 63, prob_draw: 22, prob_away: 15, outcome: "won",
      analysis_summary: "Arsenal dominated home xG (2.41 vs 0.68) with high midfield press and zero big chances conceded.",
      d: makeDetails("Arsenal", "Brighton", 63, 22, 15, 1.62, 3.95, 5.20, 1.78, 1.85),
    },
    {
      id: "m-y2", league_id: "laliga", match_date: yesterday, kickoff_time: "18:30",
      home_team: "Barcelona", away_team: "Sevilla", home_score: 3, away_score: 1, status: "FT",
      is_vip: 1, ai_pick: "Over 2.5 Goals", ai_market: "Over/Under", ai_odds: 1.68, confidence: 81,
      prob_home: 68, prob_draw: 19, prob_away: 13, outcome: "won",
      analysis_summary: "High-tempo transition matchup; both sides ranked top 6 in shots on target over the last 5 rounds.",
      d: makeDetails("Barcelona", "Sevilla", 68, 19, 13, 1.44, 4.50, 6.80, 1.68, 1.80),
    },
    {
      id: "m-y3", league_id: "seriea", match_date: yesterday, kickoff_time: "20:45",
      home_team: "AC Milan", away_team: "Atalanta", home_score: 1, away_score: 2, status: "FT",
      is_vip: 0, ai_pick: "1X (Double Chance)", ai_market: "Double Chance", ai_odds: 1.38, confidence: 72,
      prob_home: 44, prob_draw: 29, prob_away: 27, outcome: "lost",
      analysis_summary: "Atalanta's late counter-attack overturned Milan's first-half lead despite balanced possession.",
      d: makeDetails("AC Milan", "Atalanta", 44, 29, 27, 2.20, 3.40, 3.25, 1.75, 1.66),
    },
    {
      id: "m-y4", league_id: "bundesliga", match_date: yesterday, kickoff_time: "17:30",
      home_team: "Bayer Leverkusen", away_team: "RB Leipzig", home_score: 2, away_score: 2, status: "FT",
      is_vip: 0, ai_pick: "BTTS Yes", ai_market: "BTTS", ai_odds: 1.60, confidence: 79,
      prob_home: 47, prob_draw: 26, prob_away: 27, outcome: "won",
      analysis_summary: "Both attacks converted early chances; 8th consecutive H2H meeting with both sides scoring.",
      d: makeDetails("Bayer Leverkusen", "RB Leipzig", 47, 26, 27, 2.05, 3.60, 3.40, 1.62, 1.60),
    },

    // TODAY (upcoming & live)
    {
      id: "m-t1", league_id: "epl", match_date: today, kickoff_time: "17:30",
      home_team: "Liverpool", away_team: "Newcastle United", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 1, ai_pick: "1 (Home Win)", ai_market: "1X2", ai_odds: 1.55, confidence: 86,
      prob_home: 66, prob_draw: 20, prob_away: 14, outcome: "pending",
      analysis_summary: "Liverpool are unbeaten in 12 home league fixtures averaging 2.35 xG, while Newcastle miss two starting defenders.",
      d: makeDetails("Liverpool", "Newcastle United", 66, 20, 14, 1.55, 4.30, 5.60, 1.66, 1.74),
    },
    {
      id: "m-t2", league_id: "epl", match_date: today, kickoff_time: "20:00",
      home_team: "Manchester City", away_team: "Tottenham", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 1, ai_pick: "Over 2.5 Goals", ai_market: "Over/Under", ai_odds: 1.58, confidence: 83,
      prob_home: 61, prob_draw: 21, prob_away: 18, outcome: "pending",
      analysis_summary: "Tottenham's high defensive line creates space in behind; last 6 meetings averaged 3.8 goals per match.",
      d: makeDetails("Manchester City", "Tottenham", 61, 21, 18, 1.58, 4.20, 5.10, 1.58, 1.64),
    },
    {
      id: "m-t3", league_id: "laliga", match_date: today, kickoff_time: "19:00",
      home_team: "Real Madrid", away_team: "Villarreal", home_score: 1, away_score: 0, status: "LIVE 58'",
      is_vip: 1, ai_pick: "1 (Home Win)", ai_market: "1X2", ai_odds: 1.48, confidence: 88,
      prob_home: 70, prob_draw: 18, prob_away: 12, outcome: "pending",
      analysis_summary: "Madrid lead 1-0 with 64% possession and 14 shots; AI model maintains 88% hold probability.",
      d: makeDetails("Real Madrid", "Villarreal", 70, 18, 12, 1.48, 4.45, 6.40, 1.64, 1.82),
    },
    {
      id: "m-t4", league_id: "seriea", match_date: today, kickoff_time: "20:45",
      home_team: "Inter Milan", away_team: "Napoli", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 0, ai_pick: "1X (Double Chance)", ai_market: "Double Chance", ai_odds: 1.32, confidence: 80,
      prob_home: 51, prob_draw: 28, prob_away: 21, outcome: "pending",
      analysis_summary: "Inter have conceded just 0.6 goals/game at San Siro; Napoli's away xG drops 28% against top-4 opposition.",
      d: makeDetails("Inter Milan", "Napoli", 51, 28, 21, 1.92, 3.45, 4.00, 1.95, 1.84),
    },
    {
      id: "m-t5", league_id: "bundesliga", match_date: today, kickoff_time: "18:30",
      home_team: "Bayern Munich", away_team: "Borussia Dortmund", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 1, ai_pick: "BTTS Yes", ai_market: "BTTS", ai_odds: 1.54, confidence: 85,
      prob_home: 62, prob_draw: 20, prob_away: 18, outcome: "pending",
      analysis_summary: "Der Klassiker consistently produces open transitions; both sides scored in 9 of the last 10 Bundesliga clashes.",
      d: makeDetails("Bayern Munich", "Borussia Dortmund", 62, 20, 18, 1.56, 4.40, 5.20, 1.48, 1.54),
    },
    {
      id: "m-t6", league_id: "ligue1", match_date: today, kickoff_time: "21:00",
      home_team: "PSG", away_team: "Marseille", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 0, ai_pick: "1 (Home Win)", ai_market: "1X2", ai_odds: 1.52, confidence: 78,
      prob_home: 65, prob_draw: 20, prob_away: 15, outcome: "pending",
      analysis_summary: "PSG hold a strong Le Classique home record with superior squad depth and wing-play xA advantage.",
      d: makeDetails("PSG", "Marseille", 65, 20, 15, 1.52, 4.35, 5.80, 1.62, 1.72),
    },
    {
      id: "m-t7", league_id: "eredivisie", match_date: today, kickoff_time: "19:45",
      home_team: "PSV Eindhoven", away_team: "Feyenoord", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 0, ai_pick: "Over 2.5 Goals", ai_market: "Over/Under", ai_odds: 1.64, confidence: 77,
      prob_home: 52, prob_draw: 24, prob_away: 24, outcome: "pending",
      analysis_summary: "Eredivisie's top two attacks meet; combined expected goals model projects 3.25 total goals.",
      d: makeDetails("PSV Eindhoven", "Feyenoord", 52, 24, 24, 1.88, 3.70, 3.85, 1.64, 1.58),
    },
    {
      id: "m-t8", league_id: "arg", match_date: today, kickoff_time: "22:30",
      home_team: "River Plate", away_team: "Racing Club", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 0, ai_pick: "1X (Double Chance)", ai_market: "Double Chance", ai_odds: 1.29, confidence: 76,
      prob_home: 54, prob_draw: 27, prob_away: 19, outcome: "pending",
      analysis_summary: "River Plate have won 7 of their last 9 at Estadio Monumental with strong set-piece efficiency.",
      d: makeDetails("River Plate", "Racing Club", 54, 27, 19, 1.82, 3.35, 4.40, 2.02, 1.94),
    },

    // TOMORROW
    {
      id: "m-tm1", league_id: "ucl", match_date: tomorrow, kickoff_time: "20:00",
      home_team: "Real Madrid", away_team: "Bayern Munich", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 1, ai_pick: "BTTS Yes", ai_market: "BTTS", ai_odds: 1.56, confidence: 84,
      prob_home: 46, prob_draw: 26, prob_away: 28, outcome: "pending",
      analysis_summary: "Two elite UCL attacks with vertical pace; both teams have scored in 85% of their knockout/league-phase fixtures.",
      d: makeDetails("Real Madrid", "Bayern Munich", 46, 26, 28, 2.12, 3.60, 3.25, 1.62, 1.56),
    },
    {
      id: "m-tm2", league_id: "ucl", match_date: tomorrow, kickoff_time: "20:00",
      home_team: "Arsenal", away_team: "Inter Milan", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 1, ai_pick: "1X (Double Chance)", ai_market: "Double Chance", ai_odds: 1.30, confidence: 82,
      prob_home: 50, prob_draw: 29, prob_away: 21, outcome: "pending",
      analysis_summary: "Arsenal's Emirates defensive structure limits Inter's transition lanes; tight low-margin edge to hosts.",
      d: makeDetails("Arsenal", "Inter Milan", 50, 29, 21, 1.95, 3.40, 3.95, 1.96, 1.88),
    },
    {
      id: "m-tm3", league_id: "ucl", match_date: tomorrow, kickoff_time: "17:45",
      home_team: "Atletico Madrid", away_team: "Benfica", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 0, ai_pick: "1 (Home Win)", ai_market: "1X2", ai_odds: 1.72, confidence: 75,
      prob_home: 57, prob_draw: 24, prob_away: 19, outcome: "pending",
      analysis_summary: "Atletico's Metropolitano press and aerial dominance give them a clear xG edge over Benfica.",
      d: makeDetails("Atletico Madrid", "Benfica", 57, 24, 19, 1.72, 3.70, 4.75, 1.82, 1.80),
    },
    {
      id: "m-tm4", league_id: "austria", match_date: tomorrow, kickoff_time: "18:30",
      home_team: "RB Salzburg", away_team: "Sturm Graz", home_score: null, away_score: null, status: "UPCOMING",
      is_vip: 0, ai_pick: "Over 2.5 Goals", ai_market: "Over/Under", ai_odds: 1.70, confidence: 74,
      prob_home: 49, prob_draw: 25, prob_away: 26, outcome: "pending",
      analysis_summary: "Austria's top two title contenders average 3.1 goals per head-to-head fixture over the past two seasons.",
      d: makeDetails("RB Salzburg", "Sturm Graz", 49, 25, 26, 1.98, 3.55, 3.60, 1.70, 1.65),
    },
  ];

  return raw.map(({ d, ...rest }) => ({
    ...rest,
    odds_json: JSON.stringify(d.odds),
    h2h_json: JSON.stringify(d.h2h),
    standings_json: JSON.stringify(d.standings),
    stats_json: JSON.stringify(d.stats),
    lineups_json: JSON.stringify(d.lineups),
    events_json: JSON.stringify(d.events),
  }));
}
