import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, BarChart3, ChevronUp, LayoutGrid, Minus, Plus, Search, SlidersHorizontal, Sparkles, Ticket } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSlip } from "../context/SlipContext.jsx";
import { apiFetch, formatOdds, peekApiCache } from "../lib/api.js";
import { BottomSheet, EmptyState, LoadingList } from "../components/UI.jsx";
import LeagueGroup from "../components/ticket/LeagueGroup.jsx";
import MatchRow from "../components/ticket/MatchRow.jsx";
import TicketPanel from "../components/ticket/TicketPanel.jsx";
import TicketPreview, { TicketSavedDialog } from "../components/ticket/TicketPreview.jsx";
import AutoGenSheet from "../components/ticket/AutoGenSheet.jsx";
import MatchFilterSheet, { ActiveFilterBar } from "../components/ticket/MatchFilterSheet.jsx";
import StatScreenerPanel from "../components/builder/StatScreenerPanel.jsx";
import MatchThresholdModal from "../components/builder/MatchThresholdModal.jsx";
import SignalCard from "../components/strategies/SignalCard.jsx";
import {
  MARKET_TABS,
  OU_LINES,
  combinedOdds,
  dayLabel,
  findProbMatrixMeta,
  getMatchProbValue,
  isoDate,
  legFromOption,
} from "../components/ticket/ticketUtils.js";

const UI_KEY = "alphasport_builder_ui_v2";
const DAY_OFFSETS = [0, 1, 2, 3];

function loadUi() {
  try {
    return JSON.parse(sessionStorage.getItem(UI_KEY)) || {};
  } catch {
    return {};
  }
}

export default function GeneratorPage() {
  const { user, pushToast } = useAuth();
  const { legs, toggleLeg, removeLeg, replaceLegs, clearSlip } = useSlip();
  const navigate = useNavigate();
  const oddsFmt = user?.oddsFormat || "decimal";
  const favoriteLeagues = user?.favoriteLeagues || [];

  const saved = useMemo(loadUi, []);
  const [builderMode, setBuilderMode] = useState(saved.builderMode || "screener"); // "screener" | "grid"
  const [deepDiveMatchId, setDeepDiveMatchId] = useState(null);
  const [dayOffset, setDayOffset] = useState(saved.dayOffset ?? 0);
  const [tabId, setTabId] = useState(saved.tabId || "x2");
  const [line, setLine] = useState(saved.line || "2.5");
  const [openGroups, setOpenGroups] = useState(saved.openGroups || {});
  const [openRows, setOpenRows] = useState({});
  const [query, setQuery] = useState("");
  const [selectedLeagues, setSelectedLeagues] = useState([]);
  const [probKey, setProbKey] = useState("ai_confidence");
  const [minProb, setMinProb] = useState(0);
  const [filterOpen, setFilterOpen] = useState(false);

  const dayEndpoint = `/api/matches?day=${isoDate(dayOffset)}`;
  const [matches, setMatches] = useState(() => peekApiCache(dayEndpoint)?.matches || []);
  const [loading, setLoading] = useState(() => !peekApiCache(dayEndpoint));
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [leagues, setLeagues] = useState(() => peekApiCache("/api/leagues")?.leagues || []);
  const [strategySignals, setStrategySignals] = useState([]);
  const [signalsLoading, setSignalsLoading] = useState(false);
  const [signalsMessage, setSignalsMessage] = useState("");
  const [signalTicketCount, setSignalTicketCount] = useState(5);
  const [stake, setStake] = useState("10");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setSignalsLoading(true);
    apiFetch("/api/strategies/signals", { method: "POST", body: { day: isoDate(dayOffset) } })
      .then((res) => {
        if (!active) return;
        setStrategySignals(res.signals || []);
        setSignalsMessage(res.message || "");
      })
      .catch(() => {
        if (active) setStrategySignals([]);
      })
      .finally(() => {
        if (active) setSignalsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dayOffset]);

  useEffect(() => {
    try {
      sessionStorage.setItem(UI_KEY, JSON.stringify({ builderMode, dayOffset, tabId, line, openGroups }));
    } catch {
      // ignore
    }
  }, [builderMode, dayOffset, tabId, line, openGroups]);

  useEffect(() => {
    apiFetch("/api/leagues")
      .then((d) => setLeagues(d.leagues || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    const cached = peekApiCache(dayEndpoint);
    if (cached?.matches && reloadKey === 0) {
      setMatches(cached.matches);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");
    apiFetch(dayEndpoint, { skipCache: reloadKey > 0 })
      .then((d) => {
        if (active) setMatches(d.matches || []);
      })
      .catch((e) => {
        if (active && !cached) setError(e.message || "Failed to load fixtures.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dayEndpoint, reloadKey]);

  const upcomingMatches = useMemo(
    () => matches.filter((m) => m.state !== "finished"),
    [matches]
  );

  const leagueLookup = useMemo(() => {
    const map = new Map();
    for (const c of leagues) map.set(c.id, { id: c.id, name: c.name, countryName: c.countryName });
    for (const m of upcomingMatches) {
      if (!map.has(m.leagueId)) map.set(m.leagueId, { id: m.leagueId, name: m.leagueName, countryName: m.countryName });
    }
    return map;
  }, [leagues, upcomingMatches]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const leagueSet = new Set(selectedLeagues);
    const map = new Map();
    for (const m of upcomingMatches) {
      if (leagueSet.size > 0 && !leagueSet.has(m.leagueId)) continue;
      if (minProb > 0 && getMatchProbValue(m, probKey) < minProb) continue;
      if (
        q &&
        !(
          m.homeTeam.toLowerCase().includes(q) ||
          m.awayTeam.toLowerCase().includes(q) ||
          m.leagueName.toLowerCase().includes(q) ||
          m.countryName.toLowerCase().includes(q)
        )
      )
        continue;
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
    const list = [...map.values()];
    for (const g of list) g.items.sort((a, b) => a.kickoffTime.localeCompare(b.kickoffTime));
    list.sort((a, b) => {
      const fa = favoriteLeagues.includes(a.leagueId) ? 1 : 0;
      const fb = favoriteLeagues.includes(b.leagueId) ? 1 : 0;
      return fb - fa || b.starRating - a.starRating || a.leagueName.localeCompare(b.leagueName);
    });
    return list;
  }, [upcomingMatches, query, favoriteLeagues, selectedLeagues, minProb, probKey]);

  const filteredMatchCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.items.length, 0),
    [groups]
  );
  const activeFilterCount = (minProb > 0 ? 1 : 0) + selectedLeagues.length;
  const activeProbMeta = useMemo(() => {
    if (!(minProb > 0)) return null;
    const meta = findProbMatrixMeta(probKey);
    return { key: probKey, short: meta.short, minProb };
  }, [probKey, minProb]);

  const isGroupOpen = (g, index) => {
    if (query.trim() || activeFilterCount > 0) return true;
    const stored = openGroups[g.leagueId];
    return stored === undefined ? index < 3 : stored;
  };

  const setAllGroups = (value) => {
    const next = {};
    for (const g of groups) next[g.leagueId] = value;
    setOpenGroups(next);
  };

  const activeTab = MARKET_TABS.find((t) => t.id === tabId) || MARKET_TABS[0];
  const columnLabels = tabId === "ou" ? [`O ${line}`, `U ${line}`] : activeTab.cols;

  const handlePick = useCallback(
    (match, option) => {
      if (!option.odd) return;
      toggleLeg(legFromOption(match, option));
    },
    [toggleLeg]
  );

  const handleAutoGenerate = async (filters) => {
    const data = await apiFetch("/api/generator", { method: "POST", body: filters });
    replaceLegs(data.ticket.legs);
    setAutoOpen(false);
    pushToast(
      `Added ${data.ticket.legs.length} selections (odds ${formatOdds(data.ticket.totalOdds, oddsFmt)}).`
    );
    setDrawerOpen(true);
  };

  const handleConfirmSave = async (name) => {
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
            sourceType: l.sourceType || "",
            strategyId: l.strategyId || "",
            strategyName: l.strategyName || "",
          })),
        },
      });
      setPreviewOpen(false);
      setDrawerOpen(false);
      setSavedOpen(true);
    } catch (err) {
      pushToast(err.message || "Could not save the ticket.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleBatchAdd = useCallback(
    (newLegs) => {
      const merged = [...legs];
      for (const leg of newLegs) {
        const idx = merged.findIndex((l) => String(l.matchId) === String(leg.matchId));
        if (idx >= 0) merged[idx] = leg;
        else merged.push(leg);
      }
      replaceLegs(merged);
      pushToast(`Added ${newLegs.length} top statistical selections to your Ticket Slip.`);
    },
    [legs, replaceLegs, pushToast]
  );

  const uniquePlayableSignals = useMemo(() => {
    const candidates = strategySignals.filter((s) => s.marketContext?.odd);
    const seen = new Set();
    const out = [];
    for (const sig of candidates) {
      const mid = String(sig.matchId);
      if (seen.has(mid)) continue;
      seen.add(mid);
      out.push(sig);
    }
    return out;
  }, [strategySignals]);

  const handleBuildFromGenSignals = () => {
    if (!uniquePlayableSignals.length) return;
    const desired = Math.max(1, Number(signalTicketCount) || 1);
    const picked = uniquePlayableSignals.slice(0, desired).map((sig) => ({
      matchId: String(sig.matchId),
      leagueId: sig.leagueId || "",
      leagueName: sig.leagueName || "",
      countryName: sig.countryName || "",
      homeTeam: sig.homeTeam,
      awayTeam: sig.awayTeam,
      homeBadge: sig.homeBadge,
      awayBadge: sig.awayBadge,
      matchDate: sig.matchDate,
      kickoffTime: sig.kickoffTime,
      market: sig.marketContext.market,
      pick: sig.marketContext.pick,
      odds: sig.marketContext.odd,
      confidence: sig.confidenceScore,
      hitRate: sig.validation?.historicalHitRate,
      sampleSize: sig.validation?.historicalSample,
      robustnessStatus: sig.validation?.robustnessStatus,
      sourceType: "strategy",
      strategyId: sig.strategyId,
      strategyName: sig.strategyName,
    }));
    replaceLegs(picked);
    pushToast(`Loaded ${picked.length} Strategy Signal(s) into your Ticket Slip.`);
    setDrawerOpen(true);
  };

  const openPreview = () => {
    if (legs.length === 0) return;
    setDrawerOpen(false);
    setPreviewOpen(true);
  };

  const totalOdds = combinedOdds(legs);

  const panel = (extra = {}) => (
    <TicketPanel
      legs={legs}
      onRemove={removeLeg}
      onClear={clearSlip}
      stake={stake}
      setStake={setStake}
      oddsFmt={oddsFmt}
      onGenerate={openPreview}
      onEditMatch={(mid) => {
        setDrawerOpen(false);
        setDeepDiveMatchId(mid);
      }}
      {...extra}
    />
  );

  return (
    <div className={`lg:grid lg:grid-cols-[minmax(0,1fr)_344px] lg:items-start lg:gap-4 ${legs.length ? "pb-20 lg:pb-0" : ""}`}>
      <div className="min-w-0 space-y-3">
        {/* SofaScore Builder Header Card */}
        <div className="sofa-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF4] px-4 py-3.5 dark:border-[#262B3D]">
            <div>
              <h1 className="text-base font-extrabold text-[#12141C] sm:text-lg dark:text-white">
                Team Bet Builder &amp; AI Screener
              </h1>
              <p className="text-xs text-[#7A8291] dark:text-[#9AA1AE]">
                Screen teams by Last 3/5/10 hit rates &amp; AI predictions, or build directly from fixture odds
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAutoOpen(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#374DF5] px-4 text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-200" /> Auto-generate
            </button>
          </div>

          {/* Mode Switcher: Team Stat Screener vs Strategy Signals vs Fixture Odds Grid */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#ECEFF4] bg-white px-3 py-2 sm:px-4 dark:border-[#262B3D] dark:bg-[#1B1E2B]" role="tablist" aria-label="Builder view mode">
            {[
              { id: "screener", label: "Team Stat Screener", icon: BarChart3 },
              {
                id: "signals",
                label: `Strategy Signals${strategySignals.length ? ` (${strategySignals.length})` : ""}`,
                icon: Activity,
              },
              { id: "grid", label: "Fixture Odds Grid", icon: LayoutGrid },
            ].map(({ id: mId, label, icon: Icon }) => {
              const active = builderMode === mId;
              return (
                <button
                  key={mId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setBuilderMode(mId)}
                  className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition sm:flex-none sm:px-4 ${
                    active
                      ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                      : "bg-[#EDF1F6] text-[#5A6270] hover:text-[#12141C] dark:bg-[#242838] dark:text-[#9AA1AE] dark:hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* SofaScore Date Selector Bar */}
          <div className="grid grid-cols-4 gap-1.5 border-b border-[#ECEFF4] bg-[#F7F9FC] p-2 dark:border-[#262B3D] dark:bg-[#161925]" role="tablist" aria-label="Match date">
            {DAY_OFFSETS.map((off) => {
              const l = dayLabel(off);
              const active = dayOffset === off;
              return (
                <button
                  key={off}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDayOffset(off)}
                  className={`flex h-10 flex-col items-center justify-center rounded-xl leading-tight transition ${
                    active
                      ? "bg-[#374DF5] text-white shadow-2xs"
                      : "bg-white text-[#5A6270] ring-1 ring-[#E5E9F0] hover:text-[#12141C] dark:bg-[#242838] dark:text-[#9AA1AE] dark:ring-[#32384E]"
                  }`}
                >
                  <span className="text-xs font-bold">{l.top}</span>
                  {l.sub && <span className="text-[10px] opacity-80">{l.sub}</span>}
                </button>
              );
            })}
          </div>

          {/* Competition-Grouped Fixture Odds Grid (when in "grid" mode) */}
          {builderMode === "grid" && (
            <>
              <div className="space-y-2 border-b border-[#ECEFF4] px-3 py-2.5 sm:px-4 dark:border-[#262B3D]">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8A92A0]" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Filter teams, leagues or countries..."
                      aria-label="Search fixtures"
                      className="h-9 w-full rounded-xl border border-[#E2E6EE] bg-[#F3F5F9] pr-3 pl-8 text-xs outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setFilterOpen(true)}
                    aria-label="Open AI Probability Matrix and League filters"
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                      activeFilterCount > 0
                        ? "bg-[#374DF5] text-white"
                        : "bg-[#EEF1FE] text-[#374DF5] hover:bg-[#E0E6FD] dark:bg-[#242B4D] dark:text-[#8090FF]"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Filters</span>
                    {activeFilterCount > 0 && (
                      <span className="rounded-full bg-white px-1.5 py-0.2 font-odds text-[10px] font-extrabold text-[#374DF5]">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="no-scrollbar flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Betting market">
                    {MARKET_TABS.map((t) => {
                      const active = tabId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTabId(t.id)}
                          className={`h-7 shrink-0 rounded-lg px-2.5 text-[11px] font-bold transition ${
                            active
                              ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                              : "bg-[#EDF1F6] text-[#5A6270] hover:text-[#12141C] dark:bg-[#242838] dark:text-[#9AA1AE]"
                          }`}
                        >
                          {t.label}
                        </button>
                      );
                    })}

                    {tabId === "ou" &&
                      OU_LINES.map((ln) => (
                        <button
                          key={ln}
                          type="button"
                          onClick={() => setLine(ln)}
                          className={`h-7 shrink-0 rounded-full px-2 font-odds text-[11px] font-bold ${
                            line === ln
                              ? "bg-[#374DF5] text-white"
                              : "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]"
                          }`}
                        >
                          {ln}
                        </button>
                      ))}
                  </div>

                  {groups.length > 0 && (
                    <div className="flex items-center gap-2.5 text-[11px] font-bold text-[#374DF5] dark:text-[#6C7EFF]">
                      <button type="button" onClick={() => setAllGroups(true)} className="hover:underline">
                        Expand all
                      </button>
                      <button type="button" onClick={() => setAllGroups(false)} className="hover:underline">
                        Collapse
                      </button>
                    </div>
                  )}
                </div>

                <ActiveFilterBar
                  probKey={probKey}
                  minProb={minProb}
                  selectedLeagues={selectedLeagues}
                  leagueLookup={leagueLookup}
                  filteredCount={filteredMatchCount}
                  totalCount={upcomingMatches.length}
                  onOpenSheet={() => setFilterOpen(true)}
                  onClearProb={() => setMinProb(0)}
                  onRemoveLeague={(lid) => setSelectedLeagues((prev) => prev.filter((x) => x !== lid))}
                  onResetAll={() => {
                    setSelectedLeagues([]);
                    setMinProb(0);
                    setProbKey("ai_confidence");
                  }}
                />
              </div>

              {loading ? (
                <div className="p-2">
                  <LoadingList rows={4} />
                </div>
              ) : error ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-[#D92D20]">
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="h-8 rounded-lg bg-[#D92D20] px-3 text-xs font-bold text-white"
                  >
                    Retry
                  </button>
                </div>
              ) : groups.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={SlidersHorizontal}
                    title="No fixtures to show"
                    description={
                      query || activeFilterCount > 0
                        ? "No matches fit your search, competition, or AI probability percentage filters."
                        : "There are no upcoming fixtures for this date. Try another day."
                    }
                    action={
                      query || activeFilterCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQuery("");
                            setSelectedLeagues([]);
                            setMinProb(0);
                            setProbKey("ai_confidence");
                          }}
                          className="h-9 rounded-xl bg-[#374DF5] px-4 text-xs font-bold text-white"
                        >
                          Reset filters
                        </button>
                      ) : null
                    }
                  />
                </div>
              ) : (
                <div className="divide-y-[6px] divide-[#EDF1F6] dark:divide-[#12141C]">
                  {groups.map((g, idx) => {
                    const open = isGroupOpen(g, idx);
                    const selectedCount = g.items.filter((m) => legs.some((l) => String(l.matchId) === String(m.id))).length;
                    return (
                      <LeagueGroup
                        key={g.leagueId}
                        group={g}
                        open={open}
                        selectedCount={selectedCount}
                        cols={columnLabels}
                        showCols
                        onToggle={() => setOpenGroups((prev) => ({ ...prev, [g.leagueId]: !open }))}
                      >
                        {g.items.map((m) => (
                          <MatchRow
                            key={m.id}
                            match={m}
                            tabId={tabId}
                            line={line}
                            legs={legs}
                            oddsFmt={oddsFmt}
                            showOdds
                            expanded={Boolean(openRows[m.id])}
                            onToggleExpand={() => setOpenRows((p) => ({ ...p, [m.id]: !p[m.id] }))}
                            onPick={handlePick}
                            activeProbFilter={activeProbMeta}
                          />
                        ))}
                      </LeagueGroup>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Statz-Inspired Team & Match Stat Screener (when in "screener" mode) */}
        {builderMode === "screener" && (
          <StatScreenerPanel
            dayDate={isoDate(dayOffset)}
            selectedLeagues={selectedLeagues}
            legs={legs}
            oddsFmt={oddsFmt}
            onToggleLeg={toggleLeg}
            onBatchAdd={handleBatchAdd}
            onOpenDeepDive={(mid) => setDeepDiveMatchId(mid)}
          />
        )}

        {/* Strategy Signals Mode (direct Strategy Builder -> Ticket Builder feed) */}
        {builderMode === "signals" && (
          <div className="space-y-3">
            {signalsLoading ? (
              <LoadingList rows={4} />
            ) : strategySignals.length === 0 ? (
              <div className="sofa-card p-4">
                <EmptyState
                  icon={Activity}
                  title="No approved Strategy Signals for this day"
                  description={
                    signalsMessage ||
                    "Approve a strategy in Strategy Builder -> Saved & Data Lab, and qualifying fixtures will stream directly here."
                  }
                  action={
                    <button
                      type="button"
                      onClick={() => navigate("/app/strategies")}
                      className="h-9 rounded-xl bg-[#374DF5] px-4 text-xs font-bold text-white"
                    >
                      Open Strategy Builder
                    </button>
                  }
                />
              </div>
            ) : (
              <>
                {uniquePlayableSignals.length > 0 && (
                  <div className="sofa-card flex flex-wrap items-center justify-between gap-2 p-3">
                    <span className="text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                      <strong className="text-[#12141C] dark:text-white">{uniquePlayableSignals.length}</strong> unique match
                      {uniquePlayableSignals.length === 1 ? "" : "es"} with live odds
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex h-8 items-center rounded-xl border border-[#DCE2EC] bg-[#F7F9FC] dark:border-[#32384E] dark:bg-[#202434]">
                        <span className="pl-2.5 pr-1.5 text-[11px] font-bold text-[#7A8291] dark:text-[#9AA1AE]">Games</span>
                        <button
                          type="button"
                          onClick={() => setSignalTicketCount((n) => Math.max(1, n - 1))}
                          aria-label="Decrease signal games"
                          className="flex h-8 w-7 items-center justify-center text-[#5A6270] dark:text-[#9AA1AE]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, uniquePlayableSignals.length)}
                          value={signalTicketCount}
                          aria-label="Number of signal games"
                          onChange={(e) => {
                            const v = Math.trunc(Number(e.target.value));
                            if (Number.isFinite(v)) {
                              setSignalTicketCount(Math.max(1, Math.min(Math.max(1, uniquePlayableSignals.length), v)));
                            }
                          }}
                          className="h-7 w-10 bg-transparent text-center font-odds text-xs font-extrabold text-[#12141C] outline-none dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSignalTicketCount((n) => Math.min(Math.max(1, uniquePlayableSignals.length), n + 1))
                          }
                          aria-label="Increase signal games"
                          className="flex h-8 w-7 items-center justify-center text-[#5A6270] dark:text-[#9AA1AE]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSignalTicketCount(uniquePlayableSignals.length)}
                        className="h-8 rounded-xl bg-[#EEF1FE] px-2.5 font-odds text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]"
                      >
                        All ({uniquePlayableSignals.length})
                      </button>
                      <button
                        type="button"
                        onClick={handleBuildFromGenSignals}
                        className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0F9D58] px-3 text-xs font-extrabold text-white hover:bg-[#0C854A]"
                      >
                        <Ticket className="h-3.5 w-3.5" />
                        <span>
                          Build Ticket ({Math.min(signalTicketCount, uniquePlayableSignals.length)}{" "}
                          {Math.min(signalTicketCount, uniquePlayableSignals.length) === 1 ? "game" : "games"})
                        </span>
                      </button>
                    </div>
                  </div>
                )}
                {strategySignals.map((sig) => (
                  <SignalCard
                    key={sig.signalId}
                    signal={sig}
                    oddsFmt={oddsFmt}
                    onAdded={() =>
                      pushToast(`Added ${sig.homeTeam} vs ${sig.awayTeam} (${sig.objectiveBanner}) to Ticket Slip.`)
                    }
                  />
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Desktop Sticky Ticket Panel */}
      <aside className="sofa-card sticky top-20 hidden p-4 lg:block" aria-label="Your ticket">
        <div className="mb-3 flex items-center justify-between border-b border-[#ECEFF4] pb-2.5 text-sm font-extrabold text-[#12141C] dark:border-[#262B3D] dark:text-white">
          <span className="inline-flex items-center gap-2">
            <Ticket className="h-4 w-4 text-[#374DF5]" /> Your Ticket
          </span>
          {legs.length > 0 && (
            <span className="rounded-full bg-[#374DF5] px-2 py-0.5 font-odds text-[10px] font-bold text-white">
              {legs.length}
            </span>
          )}
        </div>
        {panel()}
      </aside>

      {/* Mobile Sticky Ticket Bar */}
      {legs.length > 0 && (
        <div className="fixed inset-x-0 bottom-[4.4rem] z-30 px-3 lg:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="mx-auto flex h-12 w-full max-w-lg items-center justify-between rounded-2xl bg-[#374DF5] px-4 text-white shadow-xl shadow-[#2C3EC4]/35"
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <Ticket className="h-4 w-4" />
              {legs.length} {legs.length === 1 ? "selection" : "selections"}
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
      )}

      <BottomSheet open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Your Ticket">
        {panel()}
      </BottomSheet>

      <AutoGenSheet open={autoOpen} onClose={() => setAutoOpen(false)} leagues={leagues} onGenerate={handleAutoGenerate} />

      <MatchFilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        allMatches={upcomingMatches}
        catalogLeagues={leagues}
        favoriteLeagues={favoriteLeagues}
        probKey={probKey}
        minProb={minProb}
        selectedLeagues={selectedLeagues}
        onApply={({ probKey: nextKey, minProb: nextPct, selectedLeagues: nextLeagues, suggestedTabId, suggestedLine }) => {
          setProbKey(nextKey);
          setMinProb(nextPct);
          setSelectedLeagues(nextLeagues);
          if (suggestedTabId) setTabId(suggestedTabId);
          if (suggestedLine) setLine(suggestedLine);
        }}
      />

      <TicketPreview
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        legs={legs}
        stake={stake}
        setStake={setStake}
        oddsFmt={oddsFmt}
        saving={saving}
        onConfirm={handleConfirmSave}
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

      <MatchThresholdModal
        matchId={deepDiveMatchId}
        open={Boolean(deepDiveMatchId)}
        onClose={() => setDeepDiveMatchId(null)}
        legs={legs}
        oddsFmt={oddsFmt}
        onToggleLeg={toggleLeg}
      />
    </div>
  );
}
