import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiFetch } from "../lib/api.js";
import { BrandLogo } from "../components/UI.jsx";

export default function LandingPage() {
  const { user, loading } = useAuth();
  const [stats, setStats] = useState({
    totalMatches: 16,
    totalLeagues: 9,
    winRate: 75,
    vipCount: 8,
  });

  useEffect(() => {
    apiFetch("/api/public/stats").then(setStats).catch(() => {});
  }, []);

  if (!loading && user) return <Navigate to="/app" replace />;

  return (
    <div className="min-h-screen bg-[#EDF1F6] text-[#12141C] dark:bg-[#12141C] dark:text-[#F3F5F9]">
      {/* SofaScore Royal Cobalt Top Bar */}
      <header className="sticky top-0 z-30 bg-[#2C3EC4] text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center justify-between px-4 sm:px-6">
          <BrandLogo onCobalt to="/" />
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="inline-flex h-9 items-center rounded-full px-4 text-xs font-bold text-white/95 transition hover:bg-white/15 sm:text-sm"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="inline-flex h-9 items-center rounded-full bg-white px-4 text-xs font-extrabold text-[#2C3EC4] shadow-2xs transition hover:bg-indigo-50 sm:text-sm"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1240px] px-4 pt-8 pb-16 sm:px-6 sm:pt-12">
        {/* Hero Grid: Platform Pitch + Live Match Centre Preview */}
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#EEF1FF] px-3 py-1 text-xs font-extrabold text-[#374DF5] ring-1 ring-[#374DF5]/20 dark:bg-[#374DF5]/20 dark:text-[#9AA8FF]">
              <Sparkles className="h-3.5 w-3.5" />
              Live Match Centre & AI Probability Engine
            </div>
            <h1 className="mt-4 font-odds text-3xl font-extrabold tracking-tight text-[#12141C] dark:text-white sm:text-5xl sm:leading-[1.12]">
              Live scores, deep match dossiers & smart AI ticket building.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#5A6275] dark:text-[#9CA5B8] sm:text-base">
              Browse daily competitions in a crisp, SofaScore-inspired Match Centre. Inspect dual-sided statistics, H2H form, standings, and build custom or AI-generated accumulators in seconds.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/register"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#374DF5] px-6 text-sm font-extrabold text-white shadow-sm shadow-[#374DF5]/25 transition hover:bg-[#2C3EC4]"
              >
                Create free account
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex h-12 items-center justify-center rounded-xl border border-[#DCE2EC] bg-white px-6 text-sm font-bold text-[#12141C] transition hover:bg-[#F7F9FC] dark:border-[#2A2F42] dark:bg-[#1B1E2B] dark:text-white dark:hover:bg-[#252A3A]"
              >
                Sign in to Match Centre
              </Link>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-[#5A6275] dark:text-[#9CA5B8]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#0F9D58]" />
                1X2 & Market Probabilities
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#0F9D58]" />
                1-Tap Ticket Slip Builder
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#0F9D58]" />
                Auto-Settled ROI Tracking
              </span>
            </div>
          </div>

          {/* SofaScore-Style Match Centre Card Preview */}
          <div className="lg:col-span-5">
            <div className="sofa-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#EDF1F6] px-4 py-3 dark:border-[#252A3A]">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EEF1FF] text-[#374DF5] dark:bg-[#374DF5]/20 dark:text-[#9AA8FF]">
                    <Trophy className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-[#12141C] dark:text-white">
                      UEFA Champions League
                    </div>
                    <div className="text-[11px] font-medium text-[#8A93A6]">
                      Europe · Featured AI Dossier
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FDECEC] px-2.5 py-0.5 font-odds text-[11px] font-extrabold text-[#D92D20] dark:bg-[#D92D20]/20 dark:text-[#FF7A70]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D92D20]" />
                  LIVE
                </span>
              </div>

              <div className="divide-y divide-[#EDF1F6] dark:divide-[#252A3A]">
                {[
                  {
                    status: "67",
                    isLive: true,
                    home: "Arsenal",
                    away: "Bayern München",
                    hScore: 2,
                    aScore: 1,
                    pick: "Over 2.5",
                    prob: "78%",
                    odd: "1.74",
                  },
                  {
                    status: "21:00",
                    isLive: false,
                    home: "Real Madrid",
                    away: "AC Milan",
                    hScore: null,
                    aScore: null,
                    pick: "Home Win",
                    prob: "72%",
                    odd: "1.62",
                  },
                ].map((row) => (
                  <div key={row.home} className="flex items-center gap-3 px-4 py-3">
                    <div className="w-11 shrink-0 text-center font-odds text-xs font-bold">
                      {row.isLive ? (
                        <span className="text-[#D92D20]">
                          {row.status}
                          <span className="sofa-live-tick">&apos;</span>
                        </span>
                      ) : (
                        <span className="text-[#5A6275] dark:text-[#9CA5B8]">{row.status}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 border-l border-[#EDF1F6] pl-3 dark:border-[#252A3A]">
                      <div className="flex items-center justify-between text-[13px] font-bold text-[#12141C] dark:text-white">
                        <span className="truncate">{row.home}</span>
                        {row.hScore !== null && (
                          <span className="font-odds text-[#D92D20]">{row.hScore}</span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[13px] font-medium text-[#5A6275] dark:text-[#9CA5B8]">
                        <span className="truncate">{row.away}</span>
                        {row.aScore !== null && (
                          <span className="font-odds text-[#D92D20]">{row.aScore}</span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <span className="inline-flex items-center rounded-md bg-[#EEF1FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#374DF5] dark:bg-[#374DF5]/20 dark:text-[#9AA8FF]">
                          AI: {row.pick} · {row.prob}
                        </span>
                      </div>
                    </div>
                    <div className="flex h-9 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-[#374DF5] font-odds text-xs font-extrabold text-white">
                      {row.odd}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-[#F7F9FC] px-4 py-2.5 text-center text-[11px] font-bold text-[#5A6275] dark:bg-[#151824] dark:text-[#9CA5B8]">
                Sign in to unlock all {stats.totalMatches}+ live & upcoming fixtures
              </div>
            </div>
          </div>
        </div>

        {/* Live Platform Metrics Strip */}
        <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Active Fixtures", value: stats.totalMatches },
            { label: "Covered Competitions", value: stats.totalLeagues },
            { label: "Recent AI Hit Rate", value: `${stats.winRate}%` },
            { label: "High-Confidence Picks", value: stats.vipCount },
          ].map((item) => (
            <div key={item.label} className="sofa-card p-4">
              <div className="font-odds text-2xl font-extrabold text-[#374DF5] dark:text-[#7C8DFF]">
                {item.value}
              </div>
              <div className="mt-0.5 text-xs font-bold text-[#5A6275] dark:text-[#9CA5B8]">
                {item.label}
              </div>
            </div>
          ))}
        </div>

        {/* Core Capabilities */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Activity,
              title: "Match Centre & Live Scores",
              desc: " Fixtures grouped by country and competition with live minute indicators and AI probability pills.",
            },
            {
              icon: BarChart3,
              title: "SofaScore-Grade Dossiers",
              desc: "Inspect dual-sided statistics bars, match incidents, standings, H2H history, lineups and market odds.",
            },
            {
              icon: Sparkles,
              title: "Smart Ticket Builder",
              desc: "Select odds inline across leagues or auto-generate accumulators filtered by AI confidence matrix.",
            },
            {
              icon: Ticket,
              title: "Auto-Settled ROI Ledger",
              desc: "Save custom and AI tickets to your cloud ledger with automatic settlement and net profit tracking.",
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="sofa-card p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF1FF] text-[#374DF5] dark:bg-[#374DF5]/20 dark:text-[#9AA8FF]">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="mt-3.5 text-sm font-extrabold text-[#12141C] dark:text-white">
                {title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#5A6275] dark:text-[#9CA5B8]">
                {desc}
              </p>
            </div>
          ))}
        </div>
      </main>

      <footer className="border-t border-[#DCE2EC] bg-white py-6 text-center text-xs text-[#5A6275] dark:border-[#252A3A] dark:bg-[#1B1E2B] dark:text-[#9CA5B8]">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-center gap-5 px-4">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-4 w-4 text-[#0F9D58]" />
            Statistical football analytics & informational insights only
          </span>
          <Link
            to="/terms"
            state={{ from: "/", fromLabel: "Home" }}
            className="font-bold hover:text-[#374DF5] dark:hover:text-[#9AA8FF]"
          >
            Terms of Service
          </Link>
          <Link
            to="/privacy"
            state={{ from: "/", fromLabel: "Home" }}
            className="font-bold hover:text-[#374DF5] dark:hover:text-[#9AA8FF]"
          >
            Privacy Policy
          </Link>
        </div>
      </footer>
    </div>
  );
}
