import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  "";
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL &&
  SUPABASE_ANON_KEY &&
  !SUPABASE_URL.includes("YOUR_PROJECT_ID") &&
  !SUPABASE_ANON_KEY.includes("YOUR_SUPABASE_ANON_KEY")
);

export const supabaseAdmin =
  isSupabaseConfigured && SUPABASE_SECRET_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

export function createUserSupabaseClient(accessToken) {
  if (!isSupabaseConfigured) return null;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
  });
}

export async function verifySupabaseRequest(req) {
  if (!isSupabaseConfigured) return null;
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const client = createUserSupabaseClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;

  let profile = null;
  try {
    const { data: p } = await client
      .from("profiles")
      .select("*")
      .eq("id", data.user.id)
      .maybeSingle();
    profile = p;
  } catch {
    profile = null;
  }

  return {
    client,
    authUser: data.user,
    profile: profile || {
      id: data.user.id,
      full_name: data.user.user_metadata?.full_name || data.user.email?.split("@")[0] || "Member",
      email: data.user.email || "",
      phone: data.user.user_metadata?.phone || "",
      role: "member",
      odds_format: "decimal",
      theme: "light",
      notifications_enabled: true,
      favorite_leagues: [],
      upstream_user_id: null,
      accepted_terms_at: data.user.created_at,
      created_at: data.user.created_at,
      updated_at: data.user.updated_at || data.user.created_at,
    },
  };
}
