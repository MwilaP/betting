import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Crown,
  Globe,
  Search,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiFetch, peekApiCache } from "../lib/api.js";
import { EmptyState, LoadingList } from "../components/UI.jsx";
import FeaturedMatchWidget from "../components/FeaturedMatchWidget.jsx";
import LeagueGroup from "../components/ticket/LeagueGroup.jsx";
import MatchRow from "../components/ticket/MatchRow.jsx";
import MatchFilterSheet, { ActiveFilterBar } from "../components/ticket/MatchFilterSheet.jsx";
import { findProbMatrixMeta, getMatchProbValue } from "../components/ticket/ticketUtils.js";

const DAY_SEQUENCE = ["yesterday", "today", "tomorrow", "all"];
const DAY_LABELS = {
  yesterday: "Yesterday",
  today: "Today",
  tomorrow: "Tomorrow",
  all: "3-Day Slate",
};

const MATCHES_UI_KEY = "alphasport_sofa_matches_ui_v2";

function loadMatchesUi() {
  try {
    return JSON.parse(sessionStorage.getItem(MATCHES_UI_KEY)) || {};
  } catch {
    return {};
  }
}

function parseInitialLeagues(searchParams) {
  const multi = searchParams.get("leagues") || "";
  const single = searchParams.get("league") || "";
  return [
    ...new Set(
      [...multi.split(","), single]
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ];
}

export default function MatchesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const savedUi = useMemo(loadMatchesUi, []);
  const urlDay = searchParams.get("day");

  const [dayKey, setDayKey] = useState(() => {
    if (urlDay === "live") return "today";
    if (urlDay && DAY_SEQUENCE.includes(urlDay)) return urlDay;
    return savedUi.dayKey && DAY_SEQUENCE.includes(savedUi.dayKey) ? savedUi.dayKey : "today";
  });
  const [stateFilter, setStateFilter] = useState(() =>
    urlDay === "live" ? "live" : savedUi.stateFilter || "all"
  );
  const [scopeTab, setScopeTab] = useState(savedUi.scopeTab || "all"); // "all" | "favourites" | "vip"

  const [selectedLeagues, setSelectedLeagues] = useState(() => parseInitialLeagues(searchParams));
  const [probKey, setProbKey] = useState(() => searchParams.get("probKey") || "ai_confidence");
  const [minProb, setMinProb] = useState(() =>
    Math.max(0, Math.min(99, Number(searchParams.get("minProb")) || 0))
  );

  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);

  const matchesEndpoint = `/api/matches?day=${encodeURIComponent(dayKey)}`;
  const [matches, setMatches] = useState(() => peekApiCache(matchesEndpoint)?.matches || []);
  const [catalogLeagues, setCatalogLeagues] = useState(
    () => peekApiCache("/api/leagues")?.leagues || []
  );
  const [loading, setLoading] = useState(() => !peekApiCache(matchesEndpoint));
  const [error, setError] = useState("");
  const [openGroups, setOpenGroups] = useState(savedUi.openGroups || {});

  const favoriteLeagues = user?.favoriteLeagues || [];

  useEffect(() => {
    try {
      sessionStorage.setItem(
        MATCHES_UI_KEY,
        JSON.stringify({ dayKey, stateFilter, scopeTab, openGroups })
      );
    } catch {
      // ignore
    }
  }, [dayKey, stateFilter, scopeTab, openGroups]);

  useEffect(() => {
    apiFetch("/api/leagues")
      .then((d) => setCatalogLeagues(d.leagues || []))
      .catch(() => {});
  }, []);

  const pinnedLeagues = useMemo(
    () => catalogLeagues.filter((l) => l.isFavorite || l.isFeatured || l.matchCount > 0).slice(0, 14),
    [catalogLeagues]
  );

  const syncUrlParams = useCallback(
    (nextDay, nextLeagues, nextProbKey, nextMinProb) => {
      const next = {};
      if (nextDay !== "today") next.day = nextDay;
      if (nextLeagues.length === 1) next.league = nextLeagues[0];
      else if (nextLeagues.length > 1) next.leagues = nextLeagues.join(",");
      if (nextMinProb > 0) {
        next.probKey = nextProbKey;
        next.minProb = String(nextMinProb);
      }
      setSearchParams(next, { replace: true });
    },
    [setSearchParams]
  );

  useEffect(() => {
    let active = true;
    const cached = peekApiCache(matchesEndpoint);
    if (cached?.matches) {
      setMatches(cached.matches);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");

    apiFetch(matchesEndpoint)
      .then((data) => {
        if (active) setMatches(data.matches || []);
      })
      .catch((err) => {
        if (active && !cached) setError(err.message || "Failed to load matches.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [matchesEndpoint]);

  const leagueLookup = useMemo(() => {
    const map = new Map();
    for (const c of catalogLeagues) map.set(c.id, { id: c.id, name: c.name, countryName: c.countryName });
    for (const m of matches) {
      if (!map.has(m.leagueId)) map.set(m.leagueId, { id: m.leagueId, name: m.leagueName, countryName: m.countryName });
    }
    return map;
  }, [catalogLeagues, matches]);

  const liveCount = useMemo(() => matches.filter((m) => m.state === "live").length, [matches]);

  const statePool = useMemo(() => {
    let list = matches;
    if (scopeTab === "favourites") {
      list = list.filter((m) => favoriteLeagues.includes(m.leagueId));
    } else if (scopeTab === "vip") {
      list = list.filter((m) => m.isVip);
    }
    if (stateFilter === "live") return list.filter((m) => m.state === "live");
    if (stateFilter === "finished") return list.filter((m) => m.state === "finished");
    if (stateFilter === "upcoming") return list.filter((m) => m.state === "upcoming");
    return list;
  }, [matches, scopeTab, stateFilter, favoriteLeagues]);

  const filteredMatches = useMemo(() => {
    const leagueSet = new Set(selectedLeagues);
    const needle = query.trim().toLowerCase();

    return statePool.filter((m) => {
      if (leagueSet.size > 0 && !leagueSet.has(m.leagueId)) return false;
      if (minProb > 0 && getMatchProbValue(m, probKey) < minProb) return false;
      if (
        needle &&
        !(
          m.homeTeam.toLowerCase().includes(needle) ||
          m.awayTeam.toLowerCase().includes(needle) ||
          m.leagueName.toLowerCase().includes(needle) ||
          m.countryName.toLowerCase().includes(needle) ||
          m.aiPick.toLowerCase().includes(needle)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [statePool, selectedLeagues, minProb, probKey, query]);

  const grouped = useMemo(() => {
    const map = new Map();
    for (const m of filteredMatches) {
      if (!map.has(m.leagueId)) {
        map.set(m.leagueId, {
          leagueId: m.leagueId,
          leagueName: m.leagueName,
          countryName: m.countryName,
          countryCode: m.countryCode,
          countryLogo: m.countryLogo,
          leagueLogo: m.leagueLogo,
          starRating: m.starRating,
          items: [],
        });
      }
      map.get(m.leagueId).items.push(m);
    }
    return [...map.values()].sort((a, b) => {
      const fa = favoriteLeagues.includes(a.leagueId) ? 1 : 0;
      const fb = favoriteLeagues.includes(b.leagueId) ? 1 : 0;
      return fb - fa || (b.starRating || 0) - (a.starRating || 0);
    });
  }, [filteredMatches, favoriteLeagues]);

  const hasStructuredFilters = minProb > 0 || selectedLeagues.length > 0;
  const activeFilterCount = (minProb > 0 ? 1 : 0) + selectedLeagues.length;
  const activeProbMeta = useMemo(() => {
    if (!(minProb > 0)) return null;
    const meta = findProbMatrixMeta(probKey);
    return { key: probKey, short: meta.short, minProb };
  }, [probKey, minProb]);

  const isGroupOpen = (g, idx) => {
    if (query.trim() || hasStructuredFilters || stateFilter === "live") return true;
    const stored = openGroups[g.leagueId];
    return stored === undefined ? idx < 6 : stored;
  };

  const stepDay = (delta) => {
    const order = ["yesterday", "today", "tomorrow"];
    const curIdx = order.indexOf(dayKey);
    const nextKey = curIdx === -1 ? "today" : order[Math.max(0, Math.min(order.length - 1, curIdx + delta))];
    setDayKey(nextKey);
    syncUrlParams(nextKey, selectedLeagues, probKey, minProb);
  };

  const cycleCalendarDay = () => {
    const nextIdx = (DAY_SEQUENCE.indexOf(dayKey) + 1) % DAY_SEQUENCE.length;
    const nextKey = DAY_SEQUENCE[nextIdx];
    setDayKey(nextKey);
    syncUrlParams(nextKey, selectedLeagues, probKey, minProb);
  };

  const togglePinnedLeague = (lid) => {
    const next = selectedLeagues.includes(lid)
      ? selectedLeagues.filter((x) => x !== lid)
      : [...selectedLeagues, lid];
    setSelectedLeagues(next);
    syncUrlParams(dayKey, next, probKey, minProb);
  };

  const handleApplySheetFilters = ({
    probKey: nextKey,
    minProb: nextPct,
    selectedLeagues: nextLeagues,
  }) => {
    setProbKey(nextKey);
    setMinProb(nextPct);
    setSelectedLeagues(nextLeagues);
    syncUrlParams(dayKey, nextLeagues, nextKey, nextPct);
  };

  const clearStructuredFilters = () => {
    setSelectedLeagues([]);
    setMinProb(0);
    setProbKey("ai_confidence");
    syncUrlParams(dayKey, [], "ai_confidence", 0);
  };

  const clearAllFilters = () => {
    setSelectedLeagues([]);
    setMinProb(0);
    setProbKey("ai_confidence");
    setScopeTab("all");
    setStateFilter("all");
    setQuery("");
    setDayKey("today");
    setSearchParams({}, { replace: true });
  };

  return (
    <div className="space-y-2.5">
      {/* SofaScore Breadcrumb Subtitle */}
      <h1 className="px-1 text-xs font-medium text-[#7A8291] dark:text-[#9AA1AE]">
        Football live scores, AI tips &amp; daily fixtures
      </h1>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_324px] lg:items-start lg:gap-4 xl:grid-cols-[224px_minmax(0,1fr)_336px]">
        {/* LEFT RAIL (Desktop XL): SofaScore Pinned Competitions */}
        <aside className="sofa-card sticky top-20 hidden overflow-hidden xl:block" aria-label="Pinned competitions">
          <div className="flex items-center justify-between border-b border-[#ECEFF4] px-3.5 py-3 dark:border-[#262B3D]">
            <span className="text-xs font-extrabold text-[#12141C] dark:text-white">
              Pinned Leagues
            </span>
            <Link
              to="/app/leagues"
              className="text-[11px] font-bold text-[#374DF5] hover:underline dark:text-[#6C7EFF]"
            >
              All
            </Link>
          </div>

          <div className="max-h-[70vh] divide-y divide-[#F1F4F9] overflow-y-auto py-1 dark:divide-[#23283A]">
            {pinnedLeagues.map((l) => {
              const active = selectedLeagues.includes(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => togglePinnedLeague(l.id)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                    active
                      ? "bg-[#EEF1FE] text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]"
                      : "hover:bg-[#F6F8FC] dark:hover:bg-[#222636]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {l.leagueLogo || l.countryLogo ? (
                      <img
                        src={l.leagueLogo || l.countryLogo}
                        alt=""
                        className="h-5 w-5 shrink-0 rounded-full bg-white object-contain"
                      />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EDF1F6] text-[9px] font-bold text-[#5A6270]">
                        {l.countryCode}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[#12141C] dark:text-white">
                        {l.name}
                      </div>
                      <div className="truncate text-[10px] text-[#8A92A0]">{l.countryName}</div>
                    </div>
                  </div>
                  {l.isFavorite && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                </button>
              );
            })}
          </div>
        </aside>

        {/* CENTER COLUMN: SofaScore Unified Match Centre Card (Scores + AI Tip Only) */}
        <div className="min-w-0 space-y-3">
          <div className="sofa-card overflow-hidden">
            {/* Row 1: SofaScore View Scope Tabs (All | Favourites | VIP) + < Today > Date Stepper */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF4] px-3 pt-2.5 pb-2 sm:px-4 dark:border-[#262B3D]">
              <div className="flex items-center gap-4" role="tablist" aria-label="Competition scope">
                {[
                  { id: "all", label: "All" },
                  { id: "favourites", label: "Favourites" },
                  { id: "vip", label: "VIP", icon: Crown },
                ].map((t) => {
                  const active = scopeTab === t.id;
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setScopeTab(t.id)}
                      className={`inline-flex items-center gap-1 border-b-2 pb-2 text-xs font-bold transition ${
                        active
                          ? "border-[#374DF5] text-[#374DF5] dark:border-[#6C7EFF] dark:text-[#6C7EFF]"
                          : "border-transparent text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:text-white"
                      }`}
                    >
                      {Icon && <Icon className="h-3.5 w-3.5" />}
                      <span>{t.label}</span>
                    </button>
                  );
                })}

                <Link
                  to="/app/leagues"
                  className="hidden border-b-2 border-transparent pb-2 text-xs font-bold text-[#5A6270] hover:text-[#12141C] sm:inline-flex dark:text-[#9AA1AE] dark:hover:text-white"
                >
                  Competitions
                </Link>
              </div>

              {/* SofaScore Pill Date Stepper (< | Today | >) */}
              <div className="inline-flex h-8 items-center overflow-hidden rounded-full border border-[#D6DCE6] bg-white dark:border-[#343A4F] dark:bg-[#242838]">
                <button
                  type="button"
                  onClick={() => stepDay(-1)}
                  disabled={dayKey === "yesterday"}
                  aria-label="Previous day"
                  className="flex h-full w-8 items-center justify-center border-r border-[#E5E9F0] text-[#374DF5] hover:bg-[#F3F5F9] disabled:opacity-35 dark:border-[#343A4F] dark:text-[#6C7EFF]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={cycleCalendarDay}
                  title="Tap to switch date window"
                  className="inline-flex h-full items-center gap-1.5 px-3 text-xs font-bold text-[#374DF5] hover:bg-[#F3F5F9] dark:text-[#6C7EFF]"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>{DAY_LABELS[dayKey]}</span>
                </button>
                <button
                  type="button"
                  onClick={() => stepDay(1)}
                  disabled={dayKey === "tomorrow"}
                  aria-label="Next day"
                  className="flex h-full w-8 items-center justify-center border-l border-[#E5E9F0] text-[#374DF5] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-[#6C7EFF]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Row 2: SofaScore Status Pills (All dark, Live crimson, Finished, Upcoming) + AI Filter */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF4] px-3 py-2.5 sm:px-4 dark:border-[#262B3D]">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setStateFilter("all")}
                  className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-bold transition ${
                    stateFilter === "all"
                      ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                      : "bg-[#EDF1F6] text-[#12141C] hover:bg-[#E2E7F0] dark:bg-[#242838] dark:text-[#E5E9F0]"
                  }`}
                >
                  All
                </button>

                <button
                  type="button"
                  onClick={() => setStateFilter(stateFilter === "live" ? "all" : "live")}
                  className={`h-8 shrink-0 rounded-full px-3.5 font-odds text-xs font-bold transition ${
                    stateFilter === "live"
                      ? "bg-[#D92D20] text-white shadow-2xs"
                      : "bg-[#FDECEC] text-[#D92D20] hover:bg-[#FBD8D8] dark:bg-rose-500/18 dark:text-rose-400"
                  }`}
                >
                  Live ({liveCount})
                </button>

                <button
                  type="button"
                  onClick={() => setStateFilter(stateFilter === "finished" ? "all" : "finished")}
                  className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-bold transition ${
                    stateFilter === "finished"
                      ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                      : "bg-[#EDF1F6] text-[#12141C] hover:bg-[#E2E7F0] dark:bg-[#242838] dark:text-[#E5E9F0]"
                  }`}
                >
                  Finished
                </button>

                <button
                  type="button"
                  onClick={() => setStateFilter(stateFilter === "upcoming" ? "all" : "upcoming")}
                  className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-bold transition ${
                    stateFilter === "upcoming"
                      ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                      : "bg-[#EDF1F6] text-[#12141C] hover:bg-[#E2E7F0] dark:bg-[#242838] dark:text-[#E5E9F0]"
                  }`}
                >
                  Upcoming
                </button>
              </div>

              <button
                type="button"
                onClick={() => setFilterOpen(true)}
                aria-label="Open AI Probability Matrix and League filters"
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
                  activeFilterCount > 0
                    ? "bg-[#374DF5] text-white"
                    : "bg-[#EEF1FE] text-[#374DF5] hover:bg-[#E0E6FD] dark:bg-[#242B4D] dark:text-[#8090FF]"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>AI Filter</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-white px-1.5 py-0.2 font-odds text-[10px] font-extrabold text-[#374DF5]">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Row 3: Quick Inline Filter Search */}
            <div className="border-b border-[#ECEFF4] bg-[#F8FAFD] px-3 py-2 sm:px-4 dark:border-[#262B3D] dark:bg-[#161925]">
              <div className="relative w-full">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8A92A0]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter teams, AI tips or leagues..."
                  aria-label="Filter matches"
                  className="h-8 w-full rounded-lg border border-[#E2E6EE] bg-white pr-3 pl-8 text-xs text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#2F354A] dark:bg-[#242838] dark:text-white"
                />
              </div>
            </div>

            {/* Active AI Probability Matrix & League Filter Chips */}
            {hasStructuredFilters && (
              <div className="border-b border-[#ECEFF4] p-2.5 dark:border-[#262B3D]">
                <ActiveFilterBar
                  probKey={probKey}
                  minProb={minProb}
                  selectedLeagues={selectedLeagues}
                  leagueLookup={leagueLookup}
                  filteredCount={filteredMatches.length}
                  totalCount={statePool.length}
                  onOpenSheet={() => setFilterOpen(true)}
                  onClearProb={() => {
                    setMinProb(0);
                    syncUrlParams(dayKey, selectedLeagues, probKey, 0);
                  }}
                  onRemoveLeague={(lid) => {
                    const next = selectedLeagues.filter((x) => x !== lid);
                    setSelectedLeagues(next);
                    syncUrlParams(dayKey, next, probKey, minProb);
                  }}
                  onResetAll={clearStructuredFilters}
                />
              </div>
            )}

            {/* Competition-Grouped Match List (AI Tip Only — No 1X2 Odds Columns) */}
            {loading ? (
              <div className="p-2">
                <LoadingList rows={5} />
              </div>
            ) : error ? (
              <div role="alert" className="p-5 text-sm font-medium text-[#D92D20]">
                {error}
              </div>
            ) : grouped.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={scopeTab === "favourites" ? Star : Globe}
                  title={
                    stateFilter === "live"
                      ? "No live matches in play right now"
                      : scopeTab === "favourites"
                        ? "No matches in your saved leagues"
                        : "No fixtures match your active filters"
                  }
                  description={
                    scopeTab === "favourites"
                      ? "Star your favourite competitions in the Competitions tab to track them here."
                      : "Try adjusting the date, AI probability percentage, or resetting active filters."
                  }
                  action={
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="h-9 rounded-xl bg-[#374DF5] px-4 text-xs font-bold text-white hover:bg-[#2C3EC4]"
                    >
                      Show All Today&apos;s Matches
                    </button>
                  }
                />
              </div>
            ) : (
              <div className="divide-y-[6px] divide-[#EDF1F6] dark:divide-[#12141C]">
                {grouped.map((g, idx) => {
                  const open = isGroupOpen(g, idx);
                  return (
                    <LeagueGroup
                      key={g.leagueId}
                      group={g}
                      open={open}
                      showCols={false}
                      onToggle={() => setOpenGroups((prev) => ({ ...prev, [g.leagueId]: !open }))}
                    >
                      {g.items.map((m) => (
                        <MatchRow
                          key={m.id}
                          match={m}
                          tipOnly
                          showOdds={false}
                          activeProbFilter={activeProbMeta}
                        />
                      ))}
                    </LeagueGroup>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT RAIL (Desktop LG+): SofaScore "Who Will Win?" Featured Match Spotlight */}
        <div className="sticky top-20 hidden space-y-4 lg:block">
          <FeaturedMatchWidget matches={matches} />
        </div>
      </div>

      <MatchFilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        allMatches={statePool}
        catalogLeagues={catalogLeagues}
        favoriteLeagues={favoriteLeagues}
        probKey={probKey}
        minProb={minProb}
        selectedLeagues={selectedLeagues}
        onApply={handleApplySheetFilters}
      />
    </div>
  );
}
