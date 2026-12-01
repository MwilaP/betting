import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { BrandLogo } from "../components/UI.jsx";

const REG_DRAFT_KEY = "alphasport_register_draft_v1";

function loadRegDraft() {
  try {
    return JSON.parse(sessionStorage.getItem(REG_DRAFT_KEY)) || {};
  } catch {
    return {};
  }
}

export default function RegisterPage() {
  const { user, loading: authLoading, register } = useAuth();
  const navigate = useNavigate();

  const savedDraft = loadRegDraft();
  const [form, setForm] = useState({
    fullName: savedDraft.fullName || "",
    email: savedDraft.email || "",
    phone: savedDraft.phone || "",
    password: "",
    confirmPassword: "",
    acceptTerms: Boolean(savedDraft.acceptTerms),
  });
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!authLoading && user) return <Navigate to="/app" replace />;

  const pwChecks = [
    { label: "8+ characters", ok: form.password.length >= 8 },
    { label: "Uppercase", ok: /[A-Z]/.test(form.password) },
    { label: "Lowercase", ok: /[a-z]/.test(form.password) },
    { label: "Number", ok: /[0-9]/.test(form.password) },
  ];

  const updateForm = (patch) => {
    setForm((prev) => {
      const next = { ...prev, ...patch };
      try {
        sessionStorage.setItem(
          REG_DRAFT_KEY,
          JSON.stringify({
            fullName: next.fullName,
            email: next.email,
            phone: next.phone,
            acceptTerms: next.acceptTerms,
          })
        );
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.fullName.trim().length < 2) return setError("Please enter your full name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) return setError("Please enter a valid email address.");
    if (pwChecks.some((c) => !c.ok)) return setError("Please meet all password security requirements.");
    if (form.password !== form.confirmPassword) return setError("Passwords do not match.");
    if (!form.acceptTerms) return setError("Please accept the Terms of Service and Privacy Policy.");

    setSubmitting(true);
    try {
      await register({
        ...form,
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
      });
      try {
        sessionStorage.removeItem(REG_DRAFT_KEY);
      } catch {
        /* ignore */
      }
      navigate("/app", { replace: true });
    } catch (err) {
      setError(err.message || "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    "h-12 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3.5 text-sm font-medium text-[#12141C] outline-none transition focus:border-[#374DF5] focus:bg-white focus:ring-2 focus:ring-[#374DF5]/15 dark:border-[#2A2F42] dark:bg-[#252A3A] dark:text-white dark:focus:bg-[#1B1E2B]";

  return (
    <div className="flex min-h-screen flex-col bg-[#EDF1F6] text-[#12141C] dark:bg-[#12141C] dark:text-[#F3F5F9]">
      {/* SofaScore Royal Cobalt Header */}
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
              Create your account
            </h1>
            <p className="mt-1 text-sm text-[#5A6275] dark:text-[#9CA5B8]">
              Get started with AI football probabilities, live scores & custom tickets.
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
                  htmlFor="reg-name"
                  className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                >
                  Full name *
                </label>
                <input
                  id="reg-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={form.fullName}
                  onChange={(e) => updateForm({ fullName: e.target.value })}
                  placeholder="Alex Morgan"
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                >
                  Email address *
                </label>
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={form.email}
                  onChange={(e) => updateForm({ email: e.target.value })}
                  placeholder="you@example.com"
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="reg-phone"
                  className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                >
                  Phone number{" "}
                  <span className="font-normal normal-case text-[#8A93A6]">(optional)</span>
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => updateForm({ phone: e.target.value })}
                  placeholder="+1 555 234 5678"
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="reg-password"
                  className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                >
                  Password *
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPw ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="Create a strong password"
                    className={`${inputClass} pr-11`}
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
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {pwChecks.map((c) => (
                    <span
                      key={c.label}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        c.ok
                          ? "bg-[#E7F6EE] text-[#0F9D58] dark:bg-[#0F9D58]/20 dark:text-[#34D399]"
                          : "bg-[#EDF1F6] text-[#5A6275] dark:bg-[#252A3A] dark:text-[#9CA5B8]"
                      }`}
                    >
                      <Check className={`h-3 w-3 ${c.ok ? "opacity-100" : "opacity-40"}`} />
                      {c.label}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-confirm"
                  className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5A6275] dark:text-[#9CA5B8]"
                >
                  Confirm password *
                </label>
                <input
                  id="reg-confirm"
                  type={showPw ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  placeholder="Re-enter your password"
                  className={inputClass}
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[#5A6275] dark:text-[#9CA5B8]">
                <input
                  type="checkbox"
                  checked={form.acceptTerms}
                  onChange={(e) => updateForm({ acceptTerms: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-[#DCE2EC] accent-[#374DF5]"
                />
                <span>
                  I accept the{" "}
                  <Link
                    to="/terms"
                    state={{ from: "/register", fromLabel: "Create Account" }}
                    className="font-bold text-[#374DF5] hover:underline dark:text-[#7C8DFF]"
                  >
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link
                    to="/privacy"
                    state={{ from: "/register", fromLabel: "Create Account" }}
                    className="font-bold text-[#374DF5] hover:underline dark:text-[#7C8DFF]"
                  >
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#374DF5] text-sm font-extrabold text-white shadow-sm shadow-[#374DF5]/20 transition hover:bg-[#2C3EC4] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? "Creating account..." : "Create account"}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-[#5A6275] dark:text-[#9CA5B8]">
              Already have an account?{" "}
              <Link
                to="/login"
                className="font-extrabold text-[#374DF5] hover:underline dark:text-[#7C8DFF]"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
