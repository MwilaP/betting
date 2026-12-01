import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { BrandLogo } from "../components/UI.jsx";

export default function LoginPage() {
  const { user, loading: authLoading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || "/app";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!authLoading && user) return <Navigate to={from} replace />;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      return setError("Please enter a valid email address.");
    }
    if (!password) {
      return setError("Please enter your password.");
    }
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password, rememberMe });
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#EDF1F6] text-[#12141C] dark:bg-[#12141C] dark:text-[#F3F5F9]">
      {/* SofaScore Royal Cobalt Header */}
      <header className="bg-[#2C3EC4] text-white shadow-2xs">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center justify-between px-4 sm:px-6">
          <BrandLogo onCobalt to="/" />
          <Link
            to="/register"
            className="inline-flex h-8 items-center rounded-full bg-white px-3.5 text-xs font-extrabold text-[#2C3EC4] transition hover:bg-indigo-50"
          >
            Create account
          </Link>
        </div>
      </header>

      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <div className="mx-auto w-full max-w-md">
          <div className="sofa-card p-6 sm:p-8">
            <h1 className="text-xl font-extrabold text-[#12141C] dark:text-white">
              Sign in to Match Centre
            </h1>
            <p className="mt-1 text-sm text-[#5A6275] dark:text-[#9CA5B8]">
              Access live scores, AI match probabilities, ticket builder & saved slips.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-xl bg-[#FDECEC] px-3.5 py-2.5 text-sm font-bold text-[#D92D20] ring-1 ring-[#D92D20]/20 dark:bg-[#D92D20]/15 dark:text-[#FF7A70]"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                >
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-12 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3.5 text-sm font-medium text-[#12141C] outline-none transition focus:border-[#374DF5] focus:bg-white focus:ring-2 focus:ring-[#374DF5]/15 dark:border-[#2A2F42] dark:bg-[#252A3A] dark:text-white dark:focus:bg-[#1B1E2B]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="login-password"
                    className="text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                  >
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-bold text-[#374DF5] hover:underline dark:text-[#7C8DFF]"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPw ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-12 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] pr-11 pl-3.5 text-sm font-medium text-[#12141C] outline-none transition focus:border-[#374DF5] focus:bg-white focus:ring-2 focus:ring-[#374DF5]/15 dark:border-[#2A2F42] dark:bg-[#252A3A] dark:text-white dark:focus:bg-[#1B1E2B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#8A93A6] hover:text-[#12141C] dark:hover:text-white"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[#5A6275] dark:text-[#9CA5B8]">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-[#DCE2EC] accent-[#374DF5]"
                />
                Remember me for 30 days
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#374DF5] text-sm font-extrabold text-white shadow-sm shadow-[#374DF5]/20 transition hover:bg-[#2C3EC4] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-[#5A6275] dark:text-[#9CA5B8]">
              New to AlphaSport AI?{" "}
              <Link
                to="/register"
                className="font-extrabold text-[#374DF5] hover:underline dark:text-[#7C8DFF]"
              >
                Create an account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
