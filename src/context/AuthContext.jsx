import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, invalidateApiCache } from "../lib/api.js";
import { isSupabaseEnabled, supabase } from "../lib/supabase.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [theme, setThemeState] = useState(() => localStorage.getItem("alphasport_theme") || "light");

  const pushToast = useCallback((message, type = "success") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => {
      // Keep at most 2 toasts on screen so rapid actions never obscure mobile navigation
      const trimmed = prev.filter((t) => t.message !== message).slice(-1);
      return [...trimmed, { id, message, type }];
    });
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyTheme = useCallback((nextTheme) => {
    const t = nextTheme === "light" ? "light" : "dark";
    setThemeState(t);
    localStorage.setItem("alphasport_theme", t);
    document.documentElement.classList.toggle("dark", t === "dark");
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiFetch("/api/auth/me");
      setUser(data.user);
      if (data.user?.theme) applyTheme(data.user.theme);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [applyTheme]);

  useEffect(() => {
    refreshMe();
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) refreshMe();
      else setUser(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [refreshMe]);

  const login = async (payload) => {
    if (isSupabaseEnabled && supabase) {
      const { error } = await supabase.auth.signInWithPassword({
        email: payload.email,
        password: payload.password,
      });
      if (error) throw new Error(error.message);
      const data = await apiFetch("/api/auth/me");
      setUser(data.user);
      if (data.user?.theme) applyTheme(data.user.theme);
      pushToast(`Welcome back, ${(data.user.fullName || data.user.email).split(" ")[0]}!`);
      return data.user;
    }

    const data = await apiFetch("/api/auth/login", { method: "POST", body: payload });
    setUser(data.user);
    if (data.user?.theme) applyTheme(data.user.theme);
    pushToast(`Welcome back, ${data.user.fullName.split(" ")[0]}!`);
    return data.user;
  };

  const register = async (payload) => {
    if (isSupabaseEnabled && supabase) {
      const { data: sbData, error } = await supabase.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          data: {
            full_name: payload.fullName,
            phone: payload.phone || "",
          },
        },
      });
      if (error) throw new Error(error.message);
      if (!sbData.session) {
        pushToast("Account created! Please check your email to confirm your address.", "info");
        return null;
      }
      let data = await apiFetch("/api/auth/me");
      if (data.user?.theme !== "light" && !localStorage.getItem("alphasport_theme")) {
        data = await apiFetch("/api/profile", { method: "PATCH", body: { theme: "light" } }).catch(() => data);
      }
      setUser(data.user);
      applyTheme(data.user?.theme || "light");
      pushToast("Account created! Welcome to AlphaSport AI.");
      return data.user;
    }

    const data = await apiFetch("/api/auth/register", { method: "POST", body: payload });
    setUser(data.user);
    if (data.user?.theme) applyTheme(data.user.theme);
    pushToast("Account created! Welcome to AlphaSport AI.");
    return data.user;
  };

  const logout = async () => {
    try {
      if (isSupabaseEnabled && supabase) {
        await supabase.auth.signOut();
      } else {
        await apiFetch("/api/auth/logout", { method: "POST" });
      }
    } catch {
      // ignore
    }
    invalidateApiCache();
    setUser(null);
    pushToast("You have been signed out.", "info");
  };

  const updateProfile = async (payload) => {
    const data = await apiFetch("/api/profile", { method: "PATCH", body: payload });
    setUser(data.user);
    if (data.user?.theme) applyTheme(data.user.theme);
    return data.user;
  };

  const toggleTheme = async () => {
    const next = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    if (user) {
      try {
        await updateProfile({ theme: next });
      } catch {
        // local theme updated
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        loading,
        theme,
        toggleTheme,
        login,
        register,
        logout,
        updateProfile,
        refreshMe,
        isSupabaseEnabled,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
