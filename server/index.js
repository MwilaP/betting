import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import { db } from "./db.js";
import {
  clearSessionCookie,
  createSession,
  getSessionUser,
  hashPassword,
  sanitizeUser,
  setSessionCookie,
  sha256,
  validateEmail,
  validatePassword,
  verifyPassword,
} from "./auth.js";
import { generateTicket } from "./generator.js";
import { buildMatchBetBuilder, runStatScreener } from "./betBuilder.js";
import {
  OBJECTIVES,
  STAT_CATALOG,
  STRATEGY_TEMPLATES,
  deleteUserStrategy,
  discoverStrategies,
  evaluateStrategy,
  generateLiveSignals,
  getDatasetSummary,
  importHistoricalCsv,
  listUserStrategies,
  saveUserStrategy,
  syncHistoricalDatabase,
  updateUserStrategy,
} from "./strategyEngine.js";
import { computePerformanceSummary, syncAndEnrichTickets } from "./settlement.js";
import { isSupabaseConfigured, supabaseAdmin, verifySupabaseRequest } from "./supabase.js";
import {
  dateOffset,
  fetchUpstreamGameDetail,
  fetchUpstreamGames,
  fetchUpstreamLeagues,
} from "./upstream.js";
import { importKaggleDirectory, DEFAULT_KAGGLE_CUTOFF } from "./dataLayer/kaggleImporter.js";
import { downloadAndImportFootballDataUk } from "./dataLayer/footballDataUkImporter.js";
import {
  mirrorAzazaGamesToCanonical,
  startControlledSyncScheduler,
} from "./dataLayer/apiFootballSync.js";
import { getDataHealthReport, runDataQualityAudit } from "./dataLayer/dataValidator.js";
import { isApiFootballLiveEnabled } from "./dataLayer/apiFootballProvider.js";
import { getUnifiedFeatureVectors, invalidateFeatureStore, rebuildRollingFeaturesMaterialized } from "./dataLayer/featureStore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use((req, res, next) =>
  express.json({ limit: req.path === "/api/strategies/dataset/import" ? "10mb" : "1mb" })(
    req,
    res,
    next
  )
);
app.use(cookieParser());

function mapSupabaseProfile(p) {
  return {
    id: p.id,
    fullName: p.full_name || "",
    email: p.email || "",
    phone: p.phone || "",
    role: p.role || "member",
    oddsFormat: p.odds_format || "decimal",
    theme: p.theme || "light",
    notificationsEnabled: Boolean(p.notifications_enabled),
    favoriteLeagues: Array.isArray(p.favorite_leagues) ? p.favorite_leagues : [],
    acceptedTermsAt: p.accepted_terms_at,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

// Unified auth middleware: uses Supabase JWT when configured, falls back to local SQLite session
async function requireUser(req, res, next) {
  try {
    if (isSupabaseConfigured) {
      const sb = await verifySupabaseRequest(req);
      if (!sb) {
        return res.status(401).json({ error: "Session expired or unauthorized. Please sign in again." });
      }
      req.supabase = sb.client;
      req.sbUser = sb.authUser;
      req.userProfile = mapSupabaseProfile(sb.profile);
      req.authMode = "supabase";
      return next();
    }

    const local = getSessionUser(req, res);
    if (!local) {
      return res.status(401).json({ error: "Session expired or unauthorized. Please sign in again." });
    }
    req.authUser = local.user;
    req.sessionId = local.sessionId;
    req.userProfile = sanitizeUser(local.user);
    req.authMode = "local";
    return next();
  } catch (err) {
    next(err);
  }
}

// ---------- HEALTH & PUBLIC STATS ----------
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    time: new Date().toISOString(),
    authProvider: isSupabaseConfigured ? "supabase" : "local-sqlite",
    dataSource: isApiFootballLiveEnabled() ? "api-football-v3" : "azazasport-live",
  });
});

app.get("/api/public/stats", async (_req, res) => {
  try {
    const [todayGames, leagues] = await Promise.all([
      fetchUpstreamGames(dateOffset(0)),
      fetchUpstreamLeagues(),
    ]);
    const vipCount = todayGames.filter((g) => g.isVip).length;
    res.json({
      totalMatches: todayGames.length,
      totalLeagues: leagues.length,
      winRate: 78,
      vipCount,
    });
  } catch {
    res.json({ totalMatches: 75, totalLeagues: 120, winRate: 78, vipCount: 14 });
  }
});

// ---------- LOCAL AUTH ROUTES (used when Supabase .env is not configured yet) ----------
app.post("/api/auth/register", (req, res) => {
  if (isSupabaseConfigured) {
    return res.status(400).json({ error: "Use Supabase Auth directly from the client." });
  }
  const { fullName, email, phone = "", password, confirmPassword, acceptTerms } = req.body || {};
  const cleanName = String(fullName || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").trim();

  if (cleanName.length < 2) return res.status(400).json({ error: "Please enter your full name (at least 2 characters)." });
  if (!validateEmail(cleanEmail)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (cleanPhone && !/^[+\d\s().-]{7,20}$/.test(cleanPhone)) return res.status(400).json({ error: "Please enter a valid phone number." });
  const pwErr = validatePassword(password);
  if (pwErr) return res.status(400).json({ error: pwErr });
  if (password !== confirmPassword) return res.status(400).json({ error: "Passwords do not match." });
  if (!acceptTerms) return res.status(400).json({ error: "You must accept the Terms of Service and Privacy Policy." });

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
  if (existing) return res.status(409).json({ error: "An account with this email address already exists." });

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO users (id, full_name, email, phone, password_hash, accepted_terms_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, cleanName, cleanEmail, cleanPhone, hashPassword(password), now, now, now);

  const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  const { rawToken } = createSession(id, false);
  setSessionCookie(res, rawToken, false);
  res.status(201).json({ message: "Account created successfully.", user: sanitizeUser(userRow) });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password, rememberMe = false } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!validateEmail(cleanEmail)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (!password) return res.status(400).json({ error: "Please enter your password." });

  const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);
  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  const { rawToken } = createSession(userRow.id, Boolean(rememberMe));
  setSessionCookie(res, rawToken, Boolean(rememberMe));
  res.json({ user: sanitizeUser(userRow) });
});

app.post("/api/auth/logout", (req, res) => {
  const auth = getSessionUser(req, res);
  if (auth) db.prepare("DELETE FROM sessions WHERE id = ?").run(auth.sessionId);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/auth/me", requireUser, (req, res) => {
  res.json({ user: req.userProfile, authMode: req.authMode });
});

app.post("/api/auth/forgot-password", (req, res) => {
  const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
  if (!validateEmail(cleanEmail)) return res.status(400).json({ error: "Please enter a valid email address." });

  const userRow = db.prepare("SELECT id, email FROM users WHERE email = ?").get(cleanEmail);
  let devResetPath = null;
  if (userRow) {
    const rawToken = crypto.randomBytes(24).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
    db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), userRow.id, sha256(rawToken), expiresAt, now.toISOString());
    if (process.env.NODE_ENV !== "production") devResetPath = `/reset-password?token=${rawToken}`;
  }
  res.json({
    message: "If an account exists for that email, password recovery instructions have been sent.",
    ...(devResetPath ? { devResetPath } : {}),
  });
});

app.post("/api/auth/reset-password", (req, res) => {
  const { token, password, confirmPassword } = req.body || {};
  if (!token) return res.status(400).json({ error: "Missing or invalid reset token." });
  const pwErr = validatePassword(password);
  if (pwErr) return res.status(400).json({ error: pwErr });
  if (password !== confirmPassword) return res.status(400).json({ error: "Passwords do not match." });

  const row = db.prepare("SELECT * FROM password_reset_tokens WHERE token_hash = ?").get(sha256(String(token)));
  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return res.status(400).json({ error: "This recovery link has expired or has already been used." });
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hashPassword(password), now, row.user_id);
  db.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?").run(now, row.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
  res.json({ message: "Your password has been reset. You can now sign in." });
});

// ---------- PROFILE & SETTINGS (Supabase or Local SQLite) ----------
app.patch("/api/profile", requireUser, async (req, res, next) => {
  try {
    const { fullName, email, phone, oddsFormat, theme, notificationsEnabled, favoriteLeagues } = req.body || {};
    const cur = req.userProfile;

    const nextName = fullName !== undefined ? String(fullName).trim() : cur.fullName;
    const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : cur.email;
    const nextPhone = phone !== undefined ? String(phone).trim() : cur.phone;
    const nextOdds = oddsFormat !== undefined ? String(oddsFormat) : cur.oddsFormat;
    const nextTheme = theme !== undefined ? String(theme) : cur.theme;
    const nextNotif = notificationsEnabled !== undefined ? Boolean(notificationsEnabled) : cur.notificationsEnabled;
    const nextFavs = favoriteLeagues !== undefined ? (Array.isArray(favoriteLeagues) ? favoriteLeagues : []) : cur.favoriteLeagues;

    if (nextName.length < 2) return res.status(400).json({ error: "Full name must be at least 2 characters." });
    if (!validateEmail(nextEmail)) return res.status(400).json({ error: "Please enter a valid email address." });
    if (!["decimal", "fractional", "american"].includes(nextOdds)) return res.status(400).json({ error: "Invalid odds format." });
    if (!["dark", "light"].includes(nextTheme)) return res.status(400).json({ error: "Invalid theme preference." });

    if (req.authMode === "supabase") {
      const { data, error } = await req.supabase
        .from("profiles")
        .upsert({
          id: cur.id,
          full_name: nextName,
          email: nextEmail,
          phone: nextPhone,
          odds_format: nextOdds,
          theme: nextTheme,
          notifications_enabled: nextNotif,
          favorite_leagues: nextFavs,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ user: mapSupabaseProfile(data) });
    }

    if (nextEmail !== cur.email) {
      const taken = db.prepare("SELECT id FROM users WHERE email = ? AND id != ?").get(nextEmail, cur.id);
      if (taken) return res.status(409).json({ error: "That email address is already in use." });
    }
    db.prepare(`
      UPDATE users
      SET full_name = ?, email = ?, phone = ?, odds_format = ?, theme = ?, notifications_enabled = ?, favorite_leagues_json = ?, updated_at = ?
      WHERE id = ?
    `).run(nextName, nextEmail, nextPhone, nextOdds, nextTheme, nextNotif ? 1 : 0, JSON.stringify(nextFavs), new Date().toISOString(), cur.id);

    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(cur.id);
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
});

app.post("/api/profile/change-password", requireUser, (req, res) => {
  if (req.authMode === "supabase") {
    return res.status(400).json({ error: "Change password directly via Supabase Auth on the client." });
  }
  const { currentPassword, newPassword, confirmPassword } = req.body || {};
  if (!verifyPassword(currentPassword, req.authUser.password_hash)) {
    return res.status(400).json({ error: "Current password is incorrect." });
  }
  const pwErr = validatePassword(newPassword);
  if (pwErr) return res.status(400).json({ error: pwErr });
  if (newPassword !== confirmPassword) return res.status(400).json({ error: "New passwords do not match." });

  db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
    .run(hashPassword(newPassword), new Date().toISOString(), req.authUser.id);
  res.json({ message: "Password updated successfully." });
});

app.delete("/api/profile", requireUser, async (req, res, next) => {
  try {
    if (req.authMode === "supabase") {
      await req.supabase.from("tickets").delete().eq("user_id", req.userProfile.id);
      await req.supabase.from("profiles").delete().eq("id", req.userProfile.id);
      if (supabaseAdmin) {
        await supabaseAdmin.auth.admin.deleteUser(req.userProfile.id).catch(() => {});
      }
      return res.json({ message: "Account permanently deleted." });
    }
    const { password } = req.body || {};
    if (!verifyPassword(password, req.authUser.password_hash)) {
      return res.status(400).json({ error: "Please confirm your current password to delete your account." });
    }
    db.prepare("DELETE FROM users WHERE id = ?").run(req.authUser.id);
    clearSessionCookie(res);
    res.json({ message: "Account permanently deleted." });
  } catch (err) {
    next(err);
  }
});

// ---------- LIVE UPSTREAM LEAGUES ----------
app.get("/api/leagues", requireUser, async (req, res, next) => {
  try {
    const afLive = isApiFootballLiveEnabled();
    const [leagues, yGames, tGames, tmGames] = await Promise.all([
      fetchUpstreamLeagues(),
      afLive ? Promise.resolve([]) : fetchUpstreamGames(dateOffset(-1)).catch(() => []),
      fetchUpstreamGames(dateOffset(0)).catch(() => []),
      afLive ? Promise.resolve([]) : fetchUpstreamGames(dateOffset(1)).catch(() => []),
    ]);

    const counts = new Map();
    for (const m of [...yGames, ...tGames, ...tmGames]) {
      counts.set(m.leagueId, (counts.get(m.leagueId) || 0) + 1);
    }

    const favs = req.userProfile.favoriteLeagues || [];
    const hydrated = leagues
      .map((l) => ({
        ...l,
        matchCount: counts.get(l.id) || 0,
        isFavorite: favs.includes(l.id),
      }))
      .sort((a, b) => {
        const fa = a.isFavorite ? 1 : 0;
        const fb = b.isFavorite ? 1 : 0;
        const aa = a.matchCount > 0 ? 1 : 0;
        const ab = b.matchCount > 0 ? 1 : 0;
        return (
          fb - fa ||
          ab - aa ||
          b.starRating - a.starRating ||
          b.matchCount - a.matchCount ||
          a.name.localeCompare(b.name)
        );
      });

    res.json({ leagues: hydrated });
  } catch (err) {
    next(err);
  }
});

app.post("/api/leagues/:id/favorite", requireUser, async (req, res, next) => {
  try {
    const leagueId = String(req.params.id);
    const favs = req.userProfile.favoriteLeagues || [];
    const exists = favs.includes(leagueId);
    const nextFavs = exists ? favs.filter((id) => id !== leagueId) : [...favs, leagueId];

    if (req.authMode === "supabase") {
      const { error } = await req.supabase
        .from("profiles")
        .update({ favorite_leagues: nextFavs, updated_at: new Date().toISOString() })
        .eq("id", req.userProfile.id);
      if (error) return res.status(400).json({ error: error.message });
    } else {
      db.prepare("UPDATE users SET favorite_leagues_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(nextFavs), new Date().toISOString(), req.userProfile.id);
    }
    res.json({ favoriteLeagues: nextFavs, isFavorite: !exists });
  } catch (err) {
    next(err);
  }
});

// ---------- LIVE UPSTREAM MATCHES (azazasport.eu getGamesList & getGameDetails) ----------
app.get("/api/matches", requireUser, async (req, res, next) => {
  try {
    const {
      day = "today",
      league = "",
      leagues = "",
      market = "",
      vip = "",
      q = "",
      probKey = "",
      minProb = "",
    } = req.query;
    let matches = [];

    if (day === "yesterday") matches = await fetchUpstreamGames(dateOffset(-1));
    else if (day === "tomorrow") matches = await fetchUpstreamGames(dateOffset(1));
    else if (/^\d{4}-\d{2}-\d{2}$/.test(String(day))) matches = await fetchUpstreamGames(String(day));
    else if (day === "all") {
      const [y, t, tm] = await Promise.all([
        fetchUpstreamGames(dateOffset(-1)),
        fetchUpstreamGames(dateOffset(0)),
        fetchUpstreamGames(dateOffset(1)),
      ]);
      matches = [...y, ...t, ...tm];
    } else {
      matches = await fetchUpstreamGames(dateOffset(0));
    }

    // Non-blocking mirror into unified canonical fixtures table when using legacy azazasport feed
    if (!isApiFootballLiveEnabled()) {
      try {
        mirrorAzazaGamesToCanonical(matches);
      } catch {
        // non-fatal
      }
    }

    const leagueSet = new Set(
      [
        ...(league ? [String(league).trim()] : []),
        ...String(leagues || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ]
    );
    if (leagueSet.size > 0) {
      matches = matches.filter((m) => leagueSet.has(m.leagueId));
    }
    if (market) matches = matches.filter((m) => m.aiMarket === String(market));
    if (vip === "true" || vip === "1") matches = matches.filter((m) => m.isVip);

    const minPct = Number(minProb);
    if (Number.isFinite(minPct) && minPct > 0) {
      const key = String(probKey || "ai_confidence").trim();
      matches = matches.filter((m) => {
        const val = Number(m.probMatrix?.[key] ?? (key === "ai_confidence" ? m.confidence : 0));
        return val >= minPct;
      });
    }

    if (q && String(q).trim()) {
      const needle = String(q).trim().toLowerCase();
      matches = matches.filter(
        (m) =>
          m.homeTeam.toLowerCase().includes(needle) ||
          m.awayTeam.toLowerCase().includes(needle) ||
          m.leagueName.toLowerCase().includes(needle) ||
          m.countryName.toLowerCase().includes(needle) ||
          m.aiPick.toLowerCase().includes(needle)
      );
    }

    res.json({
      matches,
      dates: { yesterday: dateOffset(-1), today: dateOffset(0), tomorrow: dateOffset(1) },
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/matches/:id", requireUser, async (req, res, next) => {
  try {
    const match = await fetchUpstreamGameDetail(req.params.id);
    if (!match) return res.status(404).json({ error: "Match not found." });
    res.json({ match });
  } catch (err) {
    next(err);
  }
});

// ---------- AI BET GENERATOR (APK-style filters: date, leagues, prediction type, games, odds range) ----------
app.post("/api/generator", requireUser, async (req, res, next) => {
  try {
    const ticket = await generateTicket({
      ...(req.body || {}),
      userId: req.userProfile.id,
    });
    res.json({ ticket });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// ---------- STATZ-INSPIRED TEAM BET BUILDER & THRESHOLD SCREENER ----------
app.get("/api/bet-builder/screener", requireUser, async (req, res, next) => {
  try {
    const result = await runStatScreener(req.query || {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get("/api/bet-builder/match/:id", requireUser, async (req, res, next) => {
  try {
    const data = await buildMatchBetBuilder(req.params.id, req.query || {});
    if (!data) return res.status(404).json({ error: "Match analysis not found." });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// ---------- STRATEGY BUILDER, DISCOVERY ENGINE, ROBUSTNESS & LIVE STATISTICAL SIGNALS ----------
app.get("/api/strategies/meta", requireUser, async (_req, res, next) => {
  try {
    await syncHistoricalDatabase(false);
    res.json({
      objectives: OBJECTIVES.map(({ evaluate: _ev, ...rest }) => rest),
      statCatalog: STAT_CATALOG,
      templates: STRATEGY_TEMPLATES,
      dataset: getDatasetSummary(),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/strategies/dataset/sync", requireUser, async (_req, res, next) => {
  try {
    const dataset = await syncHistoricalDatabase(true);
    res.json({ dataset });
  } catch (err) {
    next(err);
  }
});

app.post("/api/strategies/dataset/import", requireUser, (req, res, next) => {
  try {
    const result = importHistoricalCsv(req.body?.csvText || "");
    res.json(result);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

app.post("/api/strategies/evaluate", requireUser, async (req, res, next) => {
  try {
    const evaluation = await evaluateStrategy(req.body || {});
    res.json({ evaluation });
  } catch (err) {
    next(err);
  }
});

app.post("/api/strategies/discover", requireUser, async (req, res, next) => {
  try {
    const discovery = await discoverStrategies(req.body || {});
    res.json({ discovery });
  } catch (err) {
    next(err);
  }
});

app.post("/api/strategies/signals", requireUser, async (req, res, next) => {
  try {
    const result = await generateLiveSignals({
      userId: req.userProfile.id,
      ...(req.body || {}),
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get("/api/strategies", requireUser, (req, res) => {
  res.json({ strategies: listUserStrategies(req.userProfile.id) });
});

app.post("/api/strategies", requireUser, async (req, res, next) => {
  try {
    const strategy = await saveUserStrategy(req.userProfile.id, req.body || {});
    res.status(201).json({ strategy });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

app.patch("/api/strategies/:id", requireUser, async (req, res, next) => {
  try {
    const strategy = await updateUserStrategy(req.userProfile.id, req.params.id, req.body || {});
    res.json({ strategy });
  } catch (err) {
    if (err.status === 400 || err.status === 404) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

app.delete("/api/strategies/:id", requireUser, (req, res) => {
  const deleted = deleteUserStrategy(req.userProfile.id, req.params.id);
  if (!deleted) return res.status(404).json({ error: "Strategy not found." });
  res.json({ ok: true });
});

// ---------- UNIFIED FOOTBALL DATA INFRASTRUCTURE (KAGGLE + API-FOOTBALL + QUALITY) ----------
app.get("/api/data/health", requireUser, async (_req, res, next) => {
  try {
    await syncHistoricalDatabase(false);
    res.json({ health: getDataHealthReport() });
  } catch (err) {
    next(err);
  }
});

app.post("/api/data/audit", requireUser, (_req, res, next) => {
  try {
    const audit = runDataQualityAudit();
    res.json({ audit, health: getDataHealthReport() });
  } catch (err) {
    next(err);
  }
});

app.post("/api/data/import/kaggle-dir", requireUser, async (req, res, next) => {
  try {
    const dirPath = String(req.body?.dirPath || "").trim();
    const cutoffDate = String(req.body?.cutoffDate || DEFAULT_KAGGLE_CUTOFF).trim();
    if (!dirPath) {
      return res.status(400).json({ error: "Provide the local directory path containing the Kaggle CSV files." });
    }
    const report = await importKaggleDirectory({
      dirPath,
      cutoffDate,
      onCompleted: async () => {
        invalidateFeatureStore();
        rebuildRollingFeaturesMaterialized(3000);
        runDataQualityAudit();
      },
    });
    res.json({ report, health: getDataHealthReport() });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

app.post("/api/data/sync/football-data-uk", requireUser, async (req, res, next) => {
  try {
    const fdukDir = path.join(__dirname, "data", "downloads", "fduk");
    const result = await downloadAndImportFootballDataUk({
      cutoffDate: DEFAULT_KAGGLE_CUTOFF,
      cacheDir: fdukDir,
      forceDownload: Boolean(req.body?.forceDownload),
      onCompleted: async () => {
        invalidateFeatureStore();
        rebuildRollingFeaturesMaterialized(4000);
        runDataQualityAudit();
      },
    });
    res.json({ result, health: getDataHealthReport() });
  } catch (err) {
    next(err);
  }
});

app.get("/api/strategies/performance", requireUser, async (req, res, next) => {
  try {
    const result = await loadAndSyncUserTickets(req, false);
    res.json({ strategyBreakdown: result.performance?.strategyBreakdown || [] });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// ---------- SAVED TICKETS + AUTO-SETTLEMENT & BANKROLL SUMMARY ----------
async function loadAndSyncUserTickets(req, forceRefresh = false) {
  if (req.authMode === "supabase") {
    const { data: rows, error } = await req.supabase
      .from("tickets")
      .select("*, ticket_legs(*)")
      .order("created_at", { ascending: false });
    if (error) {
      const err = new Error(error.message);
      err.status = 400;
      throw err;
    }

    const rawTickets = (rows || []).map((t) => ({
      id: t.id,
      name: t.name,
      totalOdds: Number(t.total_odds),
      winProbability: t.win_probability,
      stake: Number(t.stake),
      potentialPayout: Number(t.potential_payout),
      status: t.status,
      notes: t.notes || "",
      createdAt: t.created_at,
      legs: (t.ticket_legs || []).map((l) => ({
        id: l.id,
        matchId: l.match_id,
        homeTeam: l.home_team,
        awayTeam: l.away_team,
        leagueName: l.league_name,
        matchDate: l.match_date,
        kickoffTime: l.kickoff_time,
        market: l.market,
        pick: l.pick,
        odds: Number(l.odds),
        confidence: l.confidence,
        outcome: l.outcome,
      })),
    }));

    const synced = await syncAndEnrichTickets(
      rawTickets,
      {
        updateLeg: async (legId, outcome) => {
          await req.supabase.from("ticket_legs").update({ outcome }).eq("id", legId);
        },
        updateTicket: async (ticketId, patch) => {
          await req.supabase
            .from("tickets")
            .update({
              status: patch.status,
              total_odds: patch.totalOdds,
              potential_payout: patch.potentialPayout,
            })
            .eq("id", ticketId);
        },
      },
      forceRefresh
    );

    return {
      tickets: synced.tickets,
      performance: computePerformanceSummary(synced.tickets),
      sync: { updatedTickets: synced.updatedTickets, updatedLegs: synced.updatedLegs },
    };
  }

  const rows = db.prepare("SELECT * FROM tickets WHERE user_id = ? ORDER BY created_at DESC").all(req.userProfile.id);
  const getLegs = db.prepare("SELECT * FROM saved_ticket_legs WHERE ticket_id = ?");
  const rawTickets = rows.map((t) => ({
    id: t.id,
    name: t.name,
    totalOdds: t.total_odds,
    winProbability: t.win_probability,
    stake: t.stake,
    potentialPayout: t.potential_payout,
    status: t.status,
    notes: t.notes,
    createdAt: t.created_at,
    legs: getLegs.all(t.id).map((l) => ({
      id: l.id,
      matchId: l.match_id,
      homeTeam: l.home_team,
      awayTeam: l.away_team,
      leagueName: l.league_name,
      matchDate: l.match_date,
      kickoffTime: l.kickoff_time,
      market: l.market,
      pick: l.pick,
      odds: l.odds,
      confidence: l.confidence,
      outcome: l.outcome,
      sourceType: l.source_type || "",
      strategyId: l.strategy_id || "",
      strategyName: l.strategy_name || "",
    })),
  }));

  const updateLegStmt = db.prepare("UPDATE saved_ticket_legs SET outcome = ? WHERE id = ?");
  const updateTicketStmt = db.prepare("UPDATE tickets SET status = ?, total_odds = ?, potential_payout = ? WHERE id = ?");
  const synced = await syncAndEnrichTickets(
    rawTickets,
    {
      updateLeg: (legId, outcome) => updateLegStmt.run(outcome, legId),
      updateTicket: (ticketId, patch) => updateTicketStmt.run(patch.status, patch.totalOdds, patch.potentialPayout, ticketId),
    },
    forceRefresh
  );

  return {
    tickets: synced.tickets,
    performance: computePerformanceSummary(synced.tickets),
    sync: { updatedTickets: synced.updatedTickets, updatedLegs: synced.updatedLegs },
  };
}

app.get("/api/tickets", requireUser, async (req, res, next) => {
  try {
    const result = await loadAndSyncUserTickets(req, req.query.refresh === "1");
    res.json(result);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

app.post("/api/tickets/sync", requireUser, async (req, res, next) => {
  try {
    const result = await loadAndSyncUserTickets(req, true);
    res.json(result);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

app.post("/api/tickets", requireUser, async (req, res, next) => {
  try {
    const { name, stake = 10, notes = "", legs = [] } = req.body || {};
    if (!Array.isArray(legs) || legs.length === 0) {
      return res.status(400).json({ error: "A ticket must include at least one match selection." });
    }

    const cleanName = String(name || "").trim() || `AI Ticket • ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
    const cleanStake = Math.max(1, Number(stake) || 10);
    const normalizedLegs = legs.map((l) => ({
      matchId: String(l.matchId),
      homeTeam: String(l.homeTeam || "Home"),
      awayTeam: String(l.awayTeam || "Away"),
      leagueName: String(l.leagueName || ""),
      matchDate: String(l.matchDate || dateOffset(0)),
      kickoffTime: String(l.kickoffTime || ""),
      market: String(l.market || "1X2"),
      pick: String(l.pick || "1"),
      odds: Number(l.odds || 1.5),
      confidence: Number(l.confidence || 70),
      outcome: String(l.outcome || "pending"),
      sourceType: String(l.sourceType || ""),
      strategyId: String(l.strategyId || ""),
      strategyName: String(l.strategyName || ""),
    }));

    const totalOdds = Number(normalizedLegs.reduce((acc, l) => acc * l.odds, 1).toFixed(2));
    const winProbability = Math.max(5, Math.min(95, Math.round(normalizedLegs.reduce((acc, l) => acc * (l.confidence / 100), 1) * 100)));
    const potentialPayout = Number((cleanStake * totalOdds).toFixed(2));

    if (req.authMode === "supabase") {
      const { data: ticket, error: tErr } = await req.supabase
        .from("tickets")
        .insert({
          user_id: req.userProfile.id,
          name: cleanName,
          total_odds: totalOdds,
          win_probability: winProbability,
          stake: cleanStake,
          potential_payout: potentialPayout,
          status: "pending",
          notes: String(notes || "").trim(),
        })
        .select()
        .single();
      if (tErr) return res.status(400).json({ error: tErr.message });

      const { error: lErr } = await req.supabase.from("ticket_legs").insert(
        normalizedLegs.map((l) => ({
          ticket_id: ticket.id,
          match_id: l.matchId,
          home_team: l.homeTeam,
          away_team: l.awayTeam,
          league_name: l.leagueName,
          match_date: l.matchDate,
          kickoff_time: l.kickoffTime,
          market: l.market,
          pick: l.pick,
          odds: l.odds,
          confidence: l.confidence,
          outcome: l.outcome,
        }))
      );
      if (lErr) return res.status(400).json({ error: lErr.message });
      return res.status(201).json({ id: ticket.id, message: "Ticket saved to Supabase." });
    }

    const ticketId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO tickets (id, user_id, name, total_odds, win_probability, stake, potential_payout, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ticketId, req.userProfile.id, cleanName, totalOdds, winProbability, cleanStake, potentialPayout, "pending", String(notes || "").trim(), now);

    const insertLeg = db.prepare(`
      INSERT INTO saved_ticket_legs (id, ticket_id, match_id, home_team, away_team, league_name, match_date, kickoff_time, market, pick, odds, confidence, outcome, source_type, strategy_id, strategy_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const l of normalizedLegs) {
      insertLeg.run(crypto.randomUUID(), ticketId, l.matchId, l.homeTeam, l.awayTeam, l.leagueName, l.matchDate, l.kickoffTime, l.market, l.pick, l.odds, l.confidence, l.outcome, l.sourceType, l.strategyId, l.strategyName);
    }
    res.status(201).json({ id: ticketId, message: "Ticket saved successfully." });
  } catch (err) {
    next(err);
  }
});

app.delete("/api/tickets/:id", requireUser, async (req, res, next) => {
  try {
    if (req.authMode === "supabase") {
      const { error } = await req.supabase.from("tickets").delete().eq("id", req.params.id);
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ message: "Ticket deleted." });
    }
    const result = db.prepare("DELETE FROM tickets WHERE id = ? AND user_id = ?").run(req.params.id, req.userProfile.id);
    if (result.changes === 0) return res.status(404).json({ error: "Ticket not found." });
    res.json({ message: "Ticket deleted." });
  } catch (err) {
    next(err);
  }
});

// ---------- STATIC PRODUCTION FRONTEND ----------
const distDir = path.join(__dirname, "..", "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile("index.html", { root: distDir });
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || "An unexpected server error occurred." });
});

app.listen(PORT, "127.0.0.1", () => {
  const liveLabel = isApiFootballLiveEnabled() ? "api-football-v3" : "azazasport";
  console.log(`AlphaSport AI API running on http://127.0.0.1:${PORT} (auth: ${isSupabaseConfigured ? "supabase" : "local-sqlite"}, data: kaggle+fduk+${liveLabel})`);
  startControlledSyncScheduler(async () => {
    if (!isApiFootballLiveEnabled()) {
      await syncHistoricalDatabase(false);
      const todayGames = await fetchUpstreamGames(dateOffset(0)).catch(() => []);
      if (todayGames.length) mirrorAzazaGamesToCanonical(todayGames);
    }
    getUnifiedFeatureVectors();
    runDataQualityAudit();
  });
});
