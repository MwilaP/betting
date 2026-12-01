import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { BrandLogo } from "../components/UI.jsx";

export default function LegalPage({ type = "terms" }) {
  const isTerms = type === "terms";
  const location = useLocation();
  const { user } = useAuth();

  const backTo = location.state?.from || (user ? "/app/profile" : "/");
  const backLabel = location.state?.fromLabel || (user ? "Account" : "Home");

  return (
    <div className="min-h-screen bg-[#EDF1F6] text-[#12141C] dark:bg-[#12141C] dark:text-[#F3F5F9]">
      {/* SofaScore Royal Cobalt Header */}
      <header className="bg-[#2C3EC4] text-white shadow-2xs">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center justify-between px-4 sm:px-6">
          <BrandLogo onCobalt to={user ? "/app" : "/"} />
          <Link
            to={backTo}
            state={{ restoreScroll: true }}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-xs font-extrabold text-white transition hover:bg-white/25"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to {backLabel}
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-2xl px-4 py-8">
        <article className="sofa-card space-y-4 p-6 sm:p-8">
          <h1 className="text-2xl font-extrabold text-[#12141C] dark:text-white">
            {isTerms ? "Terms of Service" : "Privacy Policy"}
          </h1>
          <p className="text-xs font-semibold text-[#8A93A6]">Effective Date: November 30, 2026</p>

          {isTerms ? (
            <div className="space-y-3 text-sm leading-relaxed text-[#5A6275] dark:text-[#9CA5B8]">
              <p>
                AlphaSport AI provides statistical football analytics, match insights, and accumulator planning tools for informational and entertainment purposes only. We do not accept wagers or operate as a sportsbook.
              </p>
              <p>
                You are responsible for maintaining the confidentiality of your account credentials and for all activity under your account. Predictions are probabilistic estimates and carry no guarantee of outcome.
              </p>
              <p>
                You may delete your account and associated saved tickets at any time from Account Settings.
              </p>
            </div>
          ) : (
            <div className="space-y-3 text-sm leading-relaxed text-[#5A6275] dark:text-[#9CA5B8]">
              <p>
                We collect only the information needed to operate your account: your full name, email address, optional phone number, hashed password, saved tickets, favorite leagues, and display preferences.
              </p>
              <p>
                Passwords are stored exclusively using salted cryptographic hashes. Sessions expire automatically and can be revoked at any time.
              </p>
              <p>
                You can update your profile or permanently delete your account and all stored data from your Profile & Settings page at any time.
              </p>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
