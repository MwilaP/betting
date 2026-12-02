import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });

export const dbPath = path.join(dataDir, "app.db");
export const db = new DatabaseSync(dbPath);

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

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
`);

// Safe migration for existing SQLite databases created before upstream_user_id was added
const userCols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
if (!userCols.includes("upstream_user_id")) {
  db.exec("ALTER TABLE users ADD COLUMN upstream_user_id TEXT DEFAULT '';");
}
