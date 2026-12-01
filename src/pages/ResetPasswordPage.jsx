import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { apiFetch } from "../lib/api.js";
import { isSupabaseEnabled, supabase } from "../lib/supabase.js";
import { BrandLogo } from "../components/UI.jsx";

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!isSupabaseEnabled && !token) return setError("Missing password recovery token.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirmPassword) return setError("Passwords do not match.");

    setSubmitting(true);
    try {
      if (isSupabaseEnabled && supabase) {
        const { error: sbErr } = await supabase.auth.updateUser({ password });
        if (sbErr) throw new Error(sbErr.message);
      } else {
        await apiFetch("/api/auth/reset-password", {
          method: "POST",
          body: { token, password, confirmPassword },
        });
      }
      setDone(true);
      setTimeout(() => navigate("/login", { replace: true }), 1800);
    } catch (err) {
      setError(err.message || "Unable to reset password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#EDF1F6] text-[#12141C] dark:bg-[#12141C] dark:text-[#F3F5F9]">
      <header className="bg-[#2C3EC4] text-white shadow-2xs">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center justify-between px-4 sm:px-6">
          <BrandLogo onCobalt to="/" />
          <Link
            to="/login"
            className="inline-flex h-8 items-center rounded-full bg-white/15 px-3.5 text-xs font-extrabold text-white transition hover:bg-white/25"
          >
            Sign in
          </Link>
        </div>
      </header>

      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <div className="mx-auto w-full max-w-md">
          <div className="sofa-card p-6 sm:p-8">
            <h1 className="text-xl font-extrabold text-[#12141C] dark:text-white">
              Choose a new password
            </h1>
            <p className="mt-1 text-sm text-[#5A6275] dark:text-[#9CA5B8]">
              Use at least 8 characters with uppercase, lowercase, and a number.
            </p>

            {done ? (
              <div className="mt-5 flex items-start gap-3 rounded-xl bg-[#E7F6EE] p-4 text-sm text-[#0F9D58] ring-1 ring-[#0F9D58]/20 dark:bg-[#0F9D58]/15 dark:text-[#34D399]">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <div className="font-extrabold">Password updated!</div>
                  <p className="mt-1 text-xs">Redirecting you to sign in...</p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FDECEC] px-3.5 py-2.5 text-sm font-bold text-[#D92D20] ring-1 ring-[#D92D20]/20 dark:bg-[#D92D20]/15 dark:text-[#FF7A70]"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reset-pw"
                    className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                  >
                    New password
                  </label>
                  <div className="relative">
                    <input
                      id="reset-pw"
                      type={showPw ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="New strong password"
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

                <div>
                  <label
                    htmlFor="reset-confirm"
                    className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                  >
                    Confirm new password
                  </label>
                  <input
                    id="reset-confirm"
                    type={showPw ? "text" : "password"}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="h-12 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3.5 text-sm font-medium text-[#12141C] outline-none transition focus:border-[#374DF5] focus:bg-white focus:ring-2 focus:ring-[#374DF5]/15 dark:border-[#2A2F42] dark:bg-[#252A3A] dark:text-white dark:focus:bg-[#1B1E2B]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#374DF5] text-sm font-extrabold text-white shadow-sm shadow-[#374DF5]/20 transition hover:bg-[#2C3EC4] disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? "Updating..." : "Reset password"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
