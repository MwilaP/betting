import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch } from "../lib/api.js";
import { isSupabaseEnabled, supabase } from "../lib/supabase.js";
import { BrandLogo } from "../components/UI.jsx";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      return setError("Please enter a valid email address.");
    }
    setSubmitting(true);
    try {
      if (isSupabaseEnabled && supabase) {
        const { error: sbErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (sbErr) throw new Error(sbErr.message);
        setResult({
          message: "Password recovery instructions have been sent to your email via Supabase.",
        });
      } else {
        const data = await apiFetch("/api/auth/forgot-password", {
          method: "POST",
          body: { email: email.trim() },
        });
        setResult(data);
      }
    } catch (err) {
      setError(err.message || "Unable to send recovery instructions.");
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
              Reset your password
            </h1>
            <p className="mt-1 text-sm text-[#5A6275] dark:text-[#9CA5B8]">
              Enter your registered email and we&apos;ll send recovery instructions.
            </p>

            {result ? (
              <div className="mt-5 space-y-4">
                <div className="flex items-start gap-3 rounded-xl bg-[#E7F6EE] p-4 text-sm text-[#0F9D58] ring-1 ring-[#0F9D58]/20 dark:bg-[#0F9D58]/15 dark:text-[#34D399]">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <div className="font-extrabold">Check your inbox</div>
                    <p className="mt-1 text-xs leading-relaxed opacity-90">{result.message}</p>
                  </div>
                </div>

                {result.devResetPath && (
                  <div className="rounded-xl border border-dashed border-[#374DF5]/40 bg-[#EEF1FF]/60 p-3.5 text-xs dark:bg-[#374DF5]/15">
                    <div className="font-extrabold text-[#374DF5] dark:text-[#9AA8FF]">
                      Local Development Preview Link
                    </div>
                    <p className="mt-1 text-[#5A6275] dark:text-[#9CA5B8]">
                      No external email server is configured locally. Use this secure 15-minute reset link to test recovery:
                    </p>
                    <Link
                      to={result.devResetPath}
                      className="mt-2.5 inline-flex h-10 items-center rounded-xl bg-[#374DF5] px-3.5 font-extrabold text-white hover:bg-[#2C3EC4]"
                    >
                      Open Password Reset Page
                    </Link>
                  </div>
                )}

                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#374DF5] hover:underline dark:text-[#7C8DFF]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </Link>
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
                    htmlFor="forgot-email"
                    className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                  >
                    Email address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-12 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3.5 text-sm font-medium text-[#12141C] outline-none transition focus:border-[#374DF5] focus:bg-white focus:ring-2 focus:ring-[#374DF5]/15 dark:border-[#2A2F42] dark:bg-[#252A3A] dark:text-white dark:focus:bg-[#1B1E2B]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#374DF5] text-sm font-extrabold text-white shadow-sm shadow-[#374DF5]/20 transition hover:bg-[#2C3EC4] disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? "Sending..." : "Send recovery instructions"}
                </button>

                <Link
                  to="/login"
                  className="flex items-center justify-center gap-1.5 text-sm font-bold text-[#5A6275] hover:text-[#12141C] dark:text-[#9CA5B8] dark:hover:text-white"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </Link>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
