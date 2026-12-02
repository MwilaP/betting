import { supabase } from "./supabase.js";

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const responseCache = new Map();
const inFlight = new Map();
const DEFAULT_TTL_MS = 45_000;
const STALE_REVALIDATE_MS = 15_000;

export function peekApiCache(path) {
  const entry = responseCache.get(path);
  return entry ? entry.data : null;
}

export function invalidateApiCache(prefix = "") {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) responseCache.delete(key);
  }
}

async function rawFetchJson(path, options = {}) {
  const { body, headers = {}, skipCache: _skipCache, ttlMs: _ttlMs, ...rest } = options;
  let authHeaders = {};
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      authHeaders = { Authorization: `Bearer ${data.session.access_token}` };
    }
  }

  const response = await fetch(path, {
    credentials: "include",
    headers: {
      ...authHeaders,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...rest,
  });

  let data = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await response.json().catch(() => null);
  }

  if (!response.ok) {
    throw new ApiError(data?.error || `Request failed (${response.status})`, response.status, data);
  }
  return data;
}

export async function apiFetch(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const cacheable =
    method === "GET" &&
    !options.skipCache &&
    !path.startsWith("/api/auth") &&
    !path.includes("refresh=1");

  if (!cacheable) {
    const res = await rawFetchJson(path, options);
    if (method !== "GET") {
      if (
        path.startsWith("/api/strategies/evaluate") ||
        path.startsWith("/api/strategies/discover") ||
        path.startsWith("/api/strategies/signals") ||
        path.startsWith("/api/data/audit")
      ) {
        // Read-only analytical POST endpoints: preserve cached fixtures/leagues
      } else if (path.startsWith("/api/tickets")) {
        invalidateApiCache("/api/tickets");
      } else if (path.startsWith("/api/leagues")) {
        invalidateApiCache("/api/leagues");
      } else if (path.startsWith("/api/strategies")) {
        invalidateApiCache("/api/strategies");
      } else if (path.startsWith("/api/data")) {
        invalidateApiCache("/api/data");
        invalidateApiCache("/api/strategies");
      } else {
        invalidateApiCache();
      }
    }
    return res;
  }

  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const cached = responseCache.get(path);
  const age = cached ? Date.now() - cached.timestamp : Infinity;

  if (cached && age < ttlMs) {
    if (age > STALE_REVALIDATE_MS && !inFlight.has(path)) {
      const bg = rawFetchJson(path, options)
        .then((fresh) => {
          responseCache.set(path, { data: fresh, timestamp: Date.now() });
          return fresh;
        })
        .catch(() => null)
        .finally(() => inFlight.delete(path));
      inFlight.set(path, bg);
    }
    return cached.data;
  }

  if (inFlight.has(path)) {
    return inFlight.get(path);
  }

  const reqPromise = rawFetchJson(path, options)
    .then((fresh) => {
      responseCache.set(path, { data: fresh, timestamp: Date.now() });
      return fresh;
    })
    .finally(() => inFlight.delete(path));

  inFlight.set(path, reqPromise);
  return reqPromise;
}

export function formatOdds(decimalOdds, format = "decimal") {
  const d = Number(decimalOdds);
  if (!Number.isFinite(d) || d <= 1) return "1.00";
  if (format === "american") {
    if (d >= 2) return `+${Math.round((d - 1) * 100)}`;
    return `${Math.round(-100 / (d - 1))}`;
  }
  if (format === "fractional") {
    const num = Math.round((d - 1) * 100);
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const g = gcd(num, 100);
    return `${num / g}/${100 / g}`;
  }
  return d.toFixed(2);
}
