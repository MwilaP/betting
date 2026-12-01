import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL || "";
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

export const isSupabaseEnabled = Boolean(
  url &&
  anonKey &&
  !url.includes("YOUR_PROJECT_ID") &&
  !anonKey.includes("YOUR_SUPABASE_ANON_KEY")
);

export const supabase = isSupabaseEnabled
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
