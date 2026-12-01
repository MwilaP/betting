import crypto from "node:crypto";
import { db } from "./db.js";

export const SESSION_COOKIE = "alphasport_session";

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, expectedHex] = String(storedHash || "").split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim());
}

export function validatePassword(password) {
  const p = String(password || "");
  if (p.length < 8) return "Password must be at least 8 characters.";
  if (!/[A-Z]/.test(p)) return "Password must include at least one uppercase letter.";
  if (!/[a-z]/.test(p)) return "Password must include at least one lowercase letter.";
  if (!/[0-9]/.test(p)) return "Password must include at least one number.";
  return null;
}

export function sanitizeUser(row) {
  if (!row) return null;
  let favoriteLeagues = [];
  try {
    favoriteLeagues = JSON.parse(row.favorite_leagues_json || "[]");
  } catch {
    favoriteLeagues = [];
  }
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || "",
    role: row.role,
    oddsFormat: row.odds_format || "decimal",
    theme: row.theme || "dark",
    notificationsEnabled: Boolean(row.notifications_enabled),
    favoriteLeagues,
    acceptedTermsAt: row.accepted_terms_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function setSessionCookie(res, token, rememberMe) {
  const maxAgeMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.FORCE_SECURE_COOKIE === "true",
    path: "/",
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: "/", sameSite: "lax", httpOnly: true });
}

export function createSession(userId, rememberMe = false) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256(rawToken);
  const now = new Date();
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  const id = crypto.randomUUID();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, remember_me, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, userId, tokenHash, rememberMe ? 1 : 0, expiresAt, now.toISOString());

  return { rawToken, expiresAt };
}

export function getSessionUser(req, res) {
  const rawToken = req.cookies?.[SESSION_COOKIE];
  if (!rawToken) return null;
  const tokenHash = sha256(rawToken);
  const row = db.prepare(`
    SELECT s.id AS session_id, s.expires_at, u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);

  if (!row) {
    if (res) clearSessionCookie(res);
    return null;
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(row.session_id);
    if (res) clearSessionCookie(res);
    return null;
  }
  return { user: row, sessionId: row.session_id };
}

export function requireAuth(req, res, next) {
  const auth = getSessionUser(req, res);
  if (!auth) {
    return res.status(401).json({ error: "Session expired or unauthorized. Please sign in again." });
  }
  req.authUser = auth.user;
  req.sessionId = auth.sessionId;
  next();
}
