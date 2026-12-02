import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });

export const dbPath = process.env.ALPHASPORT_DB_PATH
  ? path.resolve(process.env.ALPHASPORT_DB_PATH)
  : path.join(dataDir, "app.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
export const db = new DatabaseSync(dbPath);

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA busy_timeout = 5000;");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone TEXT DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    odds_format TEXT NOT NULL DEFAULT 'decimal',
    theme TEXT NOT NULL DEFAULT 'light',
    notifications_enabled INTEGER NOT NULL DEFAULT 1,
    favorite_leagues_json TEXT NOT NULL DEFAULT '[]',
    upstream_user_id TEXT DEFAULT '',
    accepted_terms_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    remember_me INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    total_odds REAL NOT NULL,
    win_probability INTEGER NOT NULL,
    stake REAL NOT NULL DEFAULT 10,
    potential_payout REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS saved_ticket_legs (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    match_id TEXT NOT NULL,
    home_team TEXT NOT NULL,
    away_team TEXT NOT NULL,
    league_name TEXT NOT NULL DEFAULT '',
    match_date TEXT NOT NULL DEFAULT '',
    kickoff_time TEXT NOT NULL DEFAULT '',
    market TEXT NOT NULL,
    pick TEXT NOT NULL,
    odds REAL NOT NULL,
    confidence INTEGER NOT NULL DEFAULT 70,
    outcome TEXT NOT NULL DEFAULT 'pending'
  );

  CREATE TABLE IF NOT EXISTS historical_matches (
    id TEXT PRIMARY KEY,
    match_date TEXT NOT NULL,
    season TEXT NOT NULL DEFAULT '',
    league_id TEXT NOT NULL DEFAULT '',
    league_name TEXT NOT NULL DEFAULT '',
    country_name TEXT NOT NULL DEFAULT '',
    home_team TEXT NOT NULL,
    away_team TEXT NOT NULL,
    home_score INTEGER NOT NULL,
    away_score INTEGER NOT NULL,
    ht_home_score INTEGER,
    ht_away_score INTEGER,
    source TEXT NOT NULL DEFAULT 'upstream',
    imported_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_hist_date ON historical_matches(match_date);
  CREATE INDEX IF NOT EXISTS idx_hist_home ON historical_matches(home_team);
  CREATE INDEX IF NOT EXISTS idx_hist_away ON historical_matches(away_team);
  CREATE INDEX IF NOT EXISTS idx_hist_league ON historical_matches(league_id);

  CREATE TABLE IF NOT EXISTS user_strategies (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    objective TEXT NOT NULL,
    conditions_json TEXT NOT NULL,
    evaluation_json TEXT NOT NULL DEFAULT '{}',
    is_approved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_strat_user ON user_strategies(user_id);

  -- ========== UNIFIED FOOTBALL DATA INFRASTRUCTURE ==========
  CREATE TABLE IF NOT EXISTS competitions (
    id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    country TEXT DEFAULT '',
    competition_type TEXT DEFAULT '',
    tier INTEGER NOT NULL DEFAULT 2,
    active INTEGER NOT NULL DEFAULT 1,
    coverage_json TEXT NOT NULL DEFAULT '{}',
    primary_source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_comp_norm ON competitions(normalized_name);

  CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    country TEXT DEFAULT '',
    logo_url TEXT DEFAULT '',
    primary_source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_teams_norm ON teams(normalized_name);

  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    position TEXT DEFAULT '',
    country TEXT DEFAULT '',
    current_team_id TEXT DEFAULT '',
    market_value_eur INTEGER,
    primary_source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_players_norm ON players(normalized_name);
  CREATE INDEX IF NOT EXISTS idx_players_team ON players(current_team_id);

  CREATE TABLE IF NOT EXISTS fixtures (
    id TEXT PRIMARY KEY,
    match_date TEXT NOT NULL,
    kickoff_time TEXT DEFAULT '',
    season TEXT DEFAULT '',
    competition_id TEXT DEFAULT '',
    competition_name TEXT DEFAULT '',
    country_name TEXT DEFAULT '',
    home_team_id TEXT NOT NULL,
    away_team_id TEXT NOT NULL,
    home_team_name TEXT NOT NULL,
    away_team_name TEXT NOT NULL,
    home_score INTEGER,
    away_score INTEGER,
    ht_home_score INTEGER,
    ht_away_score INTEGER,
    home_position INTEGER,
    away_position INTEGER,
    status TEXT NOT NULL DEFAULT 'upcoming',
    raw_status TEXT DEFAULT '',
    has_match_stats INTEGER NOT NULL DEFAULT 0,
    has_events INTEGER NOT NULL DEFAULT 0,
    has_lineups INTEGER NOT NULL DEFAULT 0,
    has_odds INTEGER NOT NULL DEFAULT 0,
    authoritative_source TEXT NOT NULL,
    quality_score INTEGER NOT NULL DEFAULT 100,
    odds_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_fix_date_status ON fixtures(match_date, status);
  CREATE INDEX IF NOT EXISTS idx_fix_home ON fixtures(home_team_id);
  CREATE INDEX IF NOT EXISTS idx_fix_away ON fixtures(away_team_id);
  CREATE INDEX IF NOT EXISTS idx_fix_comp ON fixtures(competition_id);

  CREATE TABLE IF NOT EXISTS fixture_stats (
    fixture_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('home', 'away')),
    shots_total INTEGER,
    shots_on_target INTEGER,
    shots_off_target INTEGER,
    blocked_shots INTEGER,
    corners INTEGER,
    possession_pct REAL,
    fouls INTEGER,
    yellow_cards INTEGER,
    red_cards INTEGER,
    xg REAL,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (fixture_id, side)
  );
  CREATE INDEX IF NOT EXISTS idx_fstats_team ON fixture_stats(team_id);

  CREATE TABLE IF NOT EXISTS player_appearances (
    id TEXT PRIMARY KEY,
    fixture_id TEXT NOT NULL,
    player_id TEXT NOT NULL,
    team_id TEXT DEFAULT '',
    player_name TEXT DEFAULT '',
    match_date TEXT NOT NULL,
    minutes_played INTEGER NOT NULL DEFAULT 0,
    goals INTEGER NOT NULL DEFAULT 0,
    assists INTEGER NOT NULL DEFAULT 0,
    yellow_cards INTEGER NOT NULL DEFAULT 0,
    red_cards INTEGER NOT NULL DEFAULT 0,
    is_starter INTEGER,
    position TEXT DEFAULT '',
    source TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_papp_fix ON player_appearances(fixture_id);
  CREATE INDEX IF NOT EXISTS idx_papp_team_date ON player_appearances(team_id, match_date);
  CREATE INDEX IF NOT EXISTS idx_papp_player ON player_appearances(player_id);

  CREATE TABLE IF NOT EXISTS match_events (
    id TEXT PRIMARY KEY,
    fixture_id TEXT NOT NULL,
    team_id TEXT DEFAULT '',
    player_id TEXT DEFAULT '',
    minute INTEGER,
    event_type TEXT NOT NULL,
    sub_type TEXT DEFAULT '',
    description TEXT DEFAULT '',
    source TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_mev_fix ON match_events(fixture_id);

  CREATE TABLE IF NOT EXISTS fixture_injuries (
    id TEXT PRIMARY KEY,
    fixture_id TEXT DEFAULT '',
    team_id TEXT DEFAULT '',
    player_id TEXT DEFAULT '',
    player_name TEXT NOT NULL,
    reason TEXT DEFAULT '',
    status_type TEXT DEFAULT '',
    match_date TEXT DEFAULT '',
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_inj_team_date ON fixture_injuries(team_id, match_date);

  CREATE TABLE IF NOT EXISTS provider_mappings (
    provider TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    external_id TEXT NOT NULL,
    canonical_id TEXT NOT NULL,
    external_name TEXT DEFAULT '',
    confidence REAL NOT NULL DEFAULT 1.0,
    match_method TEXT NOT NULL DEFAULT 'exact',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider, entity_type, external_id)
  );
  CREATE INDEX IF NOT EXISTS idx_pmap_canon ON provider_mappings(canonical_id);

  CREATE TABLE IF NOT EXISTS team_rolling_features (
    fixture_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('home', 'away')),
    match_date TEXT NOT NULL,
    window_key TEXT NOT NULL,
    sample_size INTEGER NOT NULL,
    features_json TEXT NOT NULL,
    computed_at TEXT NOT NULL,
    PRIMARY KEY (fixture_id, side, window_key)
  );
  CREATE INDEX IF NOT EXISTS idx_trf_team_date ON team_rolling_features(team_id, match_date);

  CREATE TABLE IF NOT EXISTS ingestion_runs (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    job_type TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    records_read INTEGER NOT NULL DEFAULT 0,
    records_upserted INTEGER NOT NULL DEFAULT 0,
    duplicates_skipped INTEGER NOT NULL DEFAULT 0,
    warnings_count INTEGER NOT NULL DEFAULT 0,
    summary_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS data_quality_issues (
    id TEXT PRIMARY KEY,
    severity TEXT NOT NULL,
    issue_type TEXT NOT NULL,
    entity_type TEXT DEFAULT '',
    entity_id TEXT DEFAULT '',
    provider TEXT DEFAULT '',
    details_json TEXT NOT NULL DEFAULT '{}',
    detected_at TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_dqi_open ON data_quality_issues(resolved, severity);

  CREATE TABLE IF NOT EXISTS api_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_quota_log (
    provider TEXT NOT NULL,
    day TEXT NOT NULL,
    requests_used INTEGER NOT NULL DEFAULT 0,
    daily_limit INTEGER NOT NULL DEFAULT 100,
    last_request_at TEXT,
    PRIMARY KEY (provider, day)
  );
`);

// Safe migration for existing SQLite databases created before upstream_user_id was added
const userCols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
if (!userCols.includes("upstream_user_id")) {
  db.exec("ALTER TABLE users ADD COLUMN upstream_user_id TEXT DEFAULT '';");
}

// Safe migration for strategy/source attribution on saved ticket legs
const legCols = db.prepare("PRAGMA table_info(saved_ticket_legs)").all().map((c) => c.name);
if (!legCols.includes("source_type")) {
  db.exec("ALTER TABLE saved_ticket_legs ADD COLUMN source_type TEXT DEFAULT '';");
}
if (!legCols.includes("strategy_id")) {
  db.exec("ALTER TABLE saved_ticket_legs ADD COLUMN strategy_id TEXT DEFAULT '';");
}
if (!legCols.includes("strategy_name")) {
  db.exec("ALTER TABLE saved_ticket_legs ADD COLUMN strategy_name TEXT DEFAULT '';");
}
