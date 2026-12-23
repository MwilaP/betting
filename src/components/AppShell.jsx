import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ChevronRight,
  ChevronUp,
  Crown,
  Flame,
  FlaskConical,
  Globe,
  LogOut,
  Moon,
  Search,
  Sparkles,
  Sun,
  Ticket,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSlip } from "../context/SlipContext.jsx";
import { apiFetch, formatOdds, peekApiCache } from "../lib/api.js";
import { BottomSheet, BrandLogo, LoadingList } from "./UI.jsx";
import { TeamBadge } from "./ticket/OddsButton.jsx";
import TicketPanel from "./ticket/TicketPanel.jsx";
import TicketPreview, { TicketSavedDialog } from "./ticket/TicketPreview.jsx";

const topDesktopNav = [
  { to: "/app", label: "SCORES", icon: Activity, end: true },
  { to: "/app/generator", label: "BUILDER", icon: Sparkles },
  { to: "/app/strategies", label: "STRATEGIES", icon: FlaskConical },
  { to: "/app/vip", label: "VIP TIPS", icon: Crown },
  { to: "/app/tickets", label: "MY TICKETS", icon: Ticket },
  { to: "/app/leagues", label: "COMPETITIONS", icon: Globe },
];

const mobileSubStrip = [
  { to: "/app", label: "Football", icon: Activity, end: true },
  { to: "/app/strategies", label: "Strategies", icon: FlaskConical },
  { to: "/app/vip", label: "VIP Tips", icon: Crown },
  { to: "/app/generator", label: "Builder", icon: Sparkles },
  { to: "/app/leagues", label: "Competitions", icon: Globe },
  { to: "/app/tickets", label: "Tickets", icon: Ticket },
];

const mobileBottomNav = [
  { to: "/app", label: "Matches", icon: Activity, end: true },
  { to: "/app/generator", label: "Builder", icon: Sparkles },
  { to: "/app/tickets", label: "Tickets", icon: Ticket },
  { to: "/app/leagues", label: "Leagues", icon: Globe },
  { to: "/app/profile", label: "Profile", icon: User },
];

export default function AppShell() {
  const { user, theme, toggleTheme, logout, pushToast } = useAuth();
  const { legs, open, setOpen, removeLeg, clearSlip, totalOdds } = useSlip();
  const navigate = useNavigate();
  const location = useLocation();
  const onBuilder = location.pathname.startsWith("/app/generator");

  const [stake, setStake] = useState("10");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [slipBump, setSlipBump] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const prevSlipSigRef = useRef("");

  const [todayMatches, setTodayMatches] = useState(
    () => peekApiCache("/api/matches?day=today")?.matches || []
  );
  const [leaguesCatalog, setLeaguesCatalog] = useState(
    () => peekApiCache("/api/leagues")?.leagues || []
  );

  useEffect(() => {
    apiFetch("/api/matches?day=today")
      .then((d) => setTodayMatches(d.matches || []))
      .catch(() => {});
    apiFetch("/api/leagues")
      .then((d) => setLeaguesCatalog(d.leagues || []))
      .catch(() => {});
  }, []);

  // SofaScore Ctrl+K / Cmd+K Quick Search shortcut
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Tactile micro-pulse on the Slip bar whenever selections change
  useEffect(() => {
    const sig = legs.map((l) => `${l.matchId}:${l.pick}`).join("|");
    if (prevSlipSigRef.current && sig && sig !== prevSlipSigRef.current) {
      setSlipBump(true);
      const t = setTimeout(() => setSlipBump(false), 320);
      prevSlipSigRef.current = sig;
      return () => clearTimeout(t);
    }
    prevSlipSigRef.current = sig;
    return undefined;
  }, [legs]);

  // Top trending fixtures for SofaScore desktop ticker
  const trendingFixtures = useMemo(() => {
    return [...todayMatches]
      .sort((a, b) => {
        const la = a.state === "live" ? 1 : 0;
        const lb = b.state === "live" ? 1 : 0;
        return lb - la || b.starRating - a.starRating || b.confidence - a.confidence;
      })
      .slice(0, 12);
  }, [todayMatches]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return {
        matches: trendingFixtures.slice(0, 6),
        leagues: leaguesCatalog.filter((l) => (l.matchCount || 0) > 0).slice(0, 5),
      };
    }
    return {
      matches: todayMatches
        .filter(
          (m) =>
            m.homeTeam.toLowerCase().includes(q) ||
            m.awayTeam.toLowerCase().includes(q) ||
            m.leagueName.toLowerCase().includes(q)
        )
        .slice(0, 8),
      leagues: leaguesCatalog
        .filter(
          (l) => l.name.toLowerCase().includes(q) || l.countryName.toLowerCase().includes(q)
        )
        .slice(0, 6),
    };
  }, [searchQuery, todayMatches, leaguesCatalog, trendingFixtures]);

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const handleOpenPreview = () => {
    if (!legs.length) return;
    setOpen(false);
    setPreviewOpen(true);
  };

  const handleConfirmSaveSlip = async (name) => {
    if (!legs.length) return;
    setSaving(true);
    try {
      await apiFetch("/api/tickets", {
        method: "POST",
        body: {
          name: name || undefined,
          stake: Number(stake) || 10,
          legs: legs.map((l) => ({
            matchId: l.matchId,
            homeTeam: l.homeTeam,
            awayTeam: l.awayTeam,
            leagueName: l.leagueName,
            matchDate: l.matchDate,
            kickoffTime: l.kickoffTime,
            market: l.market,
            pick: l.pick,
            odds: l.odds,
            confidence: l.confidence,
          })),
        },
      });
      setPreviewOpen(false);
      setOpen(false);
      setSavedOpen(true);
    } catch (err) {
      pushToast(err.message || "Could not save ticket", "error");
    } finally {
      setSaving(false);
    }
  };

  const oddsFmt = user?.oddsFormat || "decimal";
  const showGlobalBar = legs.length > 0 && !onBuilder;
  const originState = {
    from: `${location.pathname}${location.search}`,
    fromLabel: "Matches",
  };

  return (
    <div className="min-h-screen bg-[#EDF1F6] text-[#12141C] dark:bg-[#12141C] dark:text-[#F3F5F9]">
      {/* SofaScore Desktop Trending Fixtures Ticker Strip */}
      {trendingFixtures.length > 0 && (
        <div className="hidden border-b border-[#E5E9F0] bg-white lg:block dark:border-[#2B3042] dark:bg-[#1B1E2B]">
          <div className="mx-auto flex h-10 max-w-[1280px] items-center gap-2.5 px-4">
            <Link
              to="/app/vip"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#374DF5] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#2C3EC4]"
            >
              <Flame className="h-3 w-3" />
              Trending
            </Link>
            <span className="shrink-0 text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">Today</span>
            <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto py-1">
              {trendingFixtures.map((m) => (
                <Link
                  key={m.id}
                  to={`/app/match/${m.id}?tab=analysis`}
                  state={originState}
                  title={`${m.homeTeam} vs ${m.awayTeam}`}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E9F0] bg-white px-2.5 text-[11px] transition hover:bg-[#F3F5F9] dark:border-[#2B3042] dark:bg-[#242838] dark:hover:bg-[#2D3347]"
                >
                  {m.state === "live" ? (
                    <span className="font-odds font-bold text-[#D92D20]">
                      {m.status.replace(/^LIVE\s*/i, "") || "LIVE"}
                    </span>
                  ) : (
                    <span className="font-odds font-medium text-[#5A6270] dark:text-[#9AA1AE]">
                      {m.kickoffTime}
                    </span>
                  )}
                  <TeamBadge src={m.teamHomeBadge} name={m.homeTeam} />
                  <span className="font-odds text-[11px] font-bold text-[#12141C] dark:text-white">
                    {m.homeScore !== null ? `${m.homeScore}-${m.awayScore}` : "-"}
                  </span>
                  <TeamBadge src={m.teamAwayBadge} name={m.awayTeam} />
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SofaScore Royal Cobalt Top Header */}
      <header className="sticky top-0 z-30 bg-[#2C3EC4] text-white shadow-sm dark:bg-[#19225C]">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-2 px-3 sm:px-4">
          <div className="flex shrink-0 items-center gap-3 2xl:gap-5">
            <BrandLogo onCobalt to="/app" />

            {/* Desktop Segmented Navigation (SofaScore White Active Pill) */}
            <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main navigation">
              {topDesktopNav.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-extrabold tracking-wide transition 2xl:gap-1.5 2xl:px-3 2xl:text-xs ${
                      isActive
                        ? "bg-white text-[#2C3EC4] shadow-2xs"
                        : "text-white/90 hover:bg-white/12 hover:text-white"
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Right Controls: Search + Theme + Profile */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Desktop Search Trigger Pill ("Search AlphaSport Ctrl+K") */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search matches and leagues"
              className="hidden h-9 items-center justify-between gap-2 rounded-full bg-white/15 px-3 text-xs text-white/85 transition hover:bg-white/22 sm:flex lg:w-9 lg:justify-center lg:px-0 xl:w-48 xl:justify-between xl:px-3"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden truncate whitespace-nowrap xl:inline">Search matches...</span>
              </span>
              <kbd className="hidden shrink-0 whitespace-nowrap rounded bg-white/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold xl:inline">
                Ctrl K
              </kbd>
            </button>

            {/* Mobile Search Icon */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search matches and leagues"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/20 sm:hidden"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white transition hover:bg-white/20"
            >
              {theme === "dark" ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4" />}
            </button>

            <NavLink
              to="/app/profile"
              title={user?.fullName || "Profile"}
              className={({ isActive }) =>
                `inline-flex h-9 items-center gap-2 rounded-full px-2.5 text-xs font-bold transition ${
                  isActive ? "bg-white text-[#2C3EC4]" : "bg-white/12 text-white hover:bg-white/20"
                }`
              }
            >
              <User className="h-4 w-4" />
              <span className="hidden max-w-[96px] truncate md:inline">
                {(user?.fullName || user?.email || "Profile").split(" ")[0]}
              </span>
            </NavLink>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white/85 transition hover:bg-rose-500 hover:text-white lg:flex"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile SofaScore Sub-Header Strip */}
        <div className="border-t border-white/12 bg-[#2636B0] lg:hidden dark:bg-[#141C4C]">
          <div className="no-scrollbar mx-auto flex max-w-[1280px] items-center gap-1 overflow-x-auto px-2">
            {mobileSubStrip.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex shrink-0 items-center gap-1.5 border-b-[3px] px-3 py-2 text-xs font-bold transition ${
                    isActive
                      ? "border-white bg-white/10 text-white"
                      : "border-transparent text-white/75 hover:text-white"
                  }`
                }
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main
        id="main-content"
        className={`mx-auto w-full max-w-[1280px] px-2.5 pt-3 sm:px-4 lg:pt-5 ${
          showGlobalBar ? "pb-36 lg:pb-16" : "pb-24 lg:pb-10"
        }`}
      >
        <Suspense fallback={<LoadingList rows={5} />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Unified Docked Ticket Slip Bar (SofaScore Cobalt) */}
      {showGlobalBar && (
        <>
          <div className="fixed inset-x-0 bottom-[4.4rem] z-30 px-3 lg:hidden">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={`mx-auto flex h-12 w-full max-w-lg items-center justify-between rounded-2xl bg-[#374DF5] px-4 text-white shadow-xl shadow-[#2C3EC4]/35 transition-transform duration-200 ${
                slipBump ? "scale-[1.02] ring-2 ring-white/80" : ""
              }`}
            >
              <span className="flex items-center gap-2 text-sm font-bold">
                <Ticket className="h-4 w-4" />
                <span>
                  {legs.length} {legs.length === 1 ? "selection" : "selections"}
                </span>
              </span>
              <span className="flex items-center gap-2 text-sm font-bold">
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-odds text-xs">
                  Odds {formatOdds(totalOdds, oddsFmt)}
                </span>
                <span className="inline-flex items-center gap-0.5 text-xs">
                  Review <ChevronUp className="h-4 w-4" />
                </span>
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOpen(true)}
            className={`fixed right-6 bottom-6 z-40 hidden items-center gap-2.5 rounded-full bg-[#374DF5] px-4 py-3 text-sm font-bold text-white shadow-xl shadow-[#2C3EC4]/35 transition hover:bg-[#2C3EC4] lg:flex ${
              slipBump ? "scale-105 ring-2 ring-indigo-200" : ""
            }`}
          >
            <Ticket className="h-4 w-4" />
            <span>Ticket Slip ({legs.length})</span>
            <span className="rounded-full bg-white/20 px-2 py-0.5 font-odds text-xs">
              {formatOdds(totalOdds, oddsFmt)}
            </span>
          </button>
        </>
      )}

      {/* SofaScore Pure-White Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E9F0] bg-white pb-safe lg:hidden dark:border-[#2B3042] dark:bg-[#1B1E2B]"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {mobileBottomNav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] transition ${
                  isActive
                    ? "font-bold text-[#374DF5] dark:text-[#6C7EFF]"
                    : "font-medium text-[#5A6270] dark:text-[#9AA1AE]"
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* SofaScore Quick Search Modal / Sheet */}
      <BottomSheet
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Search Matches & Competitions"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8A92A0]" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Type a team, club or competition..."
              className="h-11 w-full rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] pr-4 pl-10 text-sm text-[#12141C] outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
            />
          </div>

          {searchResults.leagues.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#8A92A0]">
                Competitions
              </div>
              <div className="divide-y divide-[#E5E9F0] rounded-xl border border-[#E5E9F0] dark:divide-[#2B3042] dark:border-[#2B3042]">
                {searchResults.leagues.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      navigate(`/app?day=all&league=${l.id}`);
                    }}
                    className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left hover:bg-[#F3F5F9] dark:hover:bg-[#242838]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {l.leagueLogo || l.countryLogo ? (
                        <img
                          src={l.leagueLogo || l.countryLogo}
                          alt=""
                          className="h-6 w-6 shrink-0 rounded-full bg-white object-contain p-0.5"
                        />
                      ) : (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF1FE] text-[9px] font-bold text-[#374DF5]">
                          {l.countryCode}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#12141C] dark:text-white">{l.name}</div>
                        <div className="truncate text-[10px] text-[#5A6270] dark:text-[#9AA1AE]">{l.countryName}</div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#8A92A0]" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#8A92A0]">
              {searchQuery.trim() ? "Matching Fixtures" : "Today's Featured Fixtures"}
            </div>
            {searchResults.matches.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#8A92A0]">No matches found for &ldquo;{searchQuery}&rdquo;.</p>
            ) : (
              <div className="divide-y divide-[#E5E9F0] rounded-xl border border-[#E5E9F0] dark:divide-[#2B3042] dark:border-[#2B3042]">
                {searchResults.matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      navigate(`/app/match/${m.id}?tab=analysis`, { state: originState });
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-[#F3F5F9] dark:hover:bg-[#242838]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#12141C] dark:text-white">
                        <TeamBadge src={m.teamHomeBadge} name={m.homeTeam} />
                        <span className="truncate">{m.homeTeam}</span>
                        <span className="text-[#8A92A0]">vs</span>
                        <TeamBadge src={m.teamAwayBadge} name={m.awayTeam} />
                        <span className="truncate">{m.awayTeam}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5A6270] dark:text-[#9AA1AE]">
                        {m.leagueName} · {m.kickoffTime} ·{" "}
                        <span className="font-semibold text-[#374DF5] dark:text-[#6C7EFF]">
                          AI: {m.aiPick} ({m.confidence}%)
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#8A92A0]" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </BottomSheet>

      {/* Unified Ticket Slip Sheet -> Preview -> Saved Dialog */}
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Your Ticket Slip">
        <TicketPanel
          legs={legs}
          onRemove={removeLeg}
          onClear={clearSlip}
          stake={stake}
          setStake={setStake}
          oddsFmt={oddsFmt}
          onGenerate={handleOpenPreview}
        />
      </BottomSheet>

      <TicketPreview
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        legs={legs}
        stake={stake}
        setStake={setStake}
        oddsFmt={oddsFmt}
        saving={saving}
        onConfirm={handleConfirmSaveSlip}
      />

      <TicketSavedDialog
        open={savedOpen}
        onNewTicket={() => {
          clearSlip();
          setSavedOpen(false);
        }}
        onViewTickets={() => {
          clearSlip();
          setSavedOpen(false);
          navigate("/app/tickets");
        }}
      />
    </div>
  );
}
