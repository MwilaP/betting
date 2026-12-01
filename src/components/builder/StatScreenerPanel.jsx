import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Check,
  Flame,
  Info,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import { apiFetch, formatOdds } from "../../lib/api.js";
import { EmptyState, LoadingList } from "../UI.jsx";
import { TeamBadge } from "../ticket/OddsButton.jsx";

const PRESETS = [
  {
    id: "team_goals",
    label: "Team Goals 1+",
    grain: "team",
    category: "goals_scored",
    threshold: "1",
    window: 5,
    minHitRate: 70,
    minAiProb: 0,
    sortBy: "hitRate",
  },
  {
    id: "over_25",
    label: "Over 2.5 Goals",
    grain: "fixture",
    category: "match_goals_over",
    threshold: "2.5",
    window: 5,
    minHitRate: 60,
    minAiProb: 0,
    sortBy: "hitRate",
  },
  {
    id: "btts_yes",
    label: "BTTS Yes",
    grain: "fixture",
    category: "btts_yes",
    threshold: "1",
    window: 5,
    minHitRate: 60,
    minAiProb: 0,
    sortBy: "hitRate",
  },
  {
    id: "unbeaten",
    label: "Unbeaten (1X/X2)",
    grain: "team",
    category: "unbeaten",
    threshold: "1",
    window: 5,
    minHitRate: 70,
    minAiProb: 0,
    sortBy: "hitRate",
  },
  {
    id: "ai_top",
    label: "Top AI Predictions",
    grain: "fixture",
    category: "match_goals_over",
    threshold: "1.5",
    window: 5,
    minHitRate: 50,
    minAiProb: 70,
    sortBy: "aiProb",
  },
];

const TEAM_CATEGORIES = [
  { id: "goals_scored", label: "Goals Scored", thresholds: ["1", "2", "3"], unit: "+" },
  { id: "win", label: "Team Win", thresholds: null },
  { id: "unbeaten", label: "Unbeaten (1X/X2)", thresholds: null },
  { id: "ht_goals", label: "1st-Half Goals", thresholds: ["1", "2"], unit: "+" },
  { id: "btts", label: "BTTS Yes", thresholds: null },
  { id: "clean_sheet", label: "Clean Sheet", thresholds: null },
];

const FIXTURE_CATEGORIES = [
  { id: "match_goals_over", label: "Match Goals Over", thresholds: ["1.5", "2.5", "3.5"], prefix: "Over " },
  { id: "match_goals_under", label: "Match Goals Under", thresholds: ["2.5", "3.5", "4.5"], prefix: "Under " },
  { id: "btts_yes", label: "BTTS Yes", thresholds: null },
  { id: "btts_no", label: "BTTS No", thresholds: null },
  { id: "ht_goals_over", label: "1st-Half Goals", thresholds: ["0.5", "1.5"], prefix: "HT O" },
];

function TrendBadge({ trend }) {
  if (trend === "hot") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
        <Flame className="h-2.5 w-2.5" /> Hot L3
      </span>
    );
  }
  if (trend === "consistent") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-[#EAFBF1] px-1.5 py-0.5 text-[9px] font-extrabold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
        <ShieldCheck className="h-2.5 w-2.5" /> Consistent
      </span>
    );
  }
  return null;
}

function FormChipRow({ chips = [] }) {
  if (!chips.length) return <span className="text-[10px] text-[#9AA1AE]">—</span>;
  return (
    <div className="flex items-center gap-1">
      {chips.slice(0, 5).map((c, i) => (
        <span
          key={`${c.date}-${i}`}
          title={`${c.date} (${c.venue}) vs ${c.opponent} (${c.score})`}
          className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded px-1 font-odds text-[10px] font-extrabold ${
            c.hit
              ? "bg-[#0F9D58] text-white"
              : "bg-[#E5E9F0] text-[#5A6270] dark:bg-[#2B3042] dark:text-[#9AA1AE]"
          }`}
        >
          {c.value}
        </span>
      ))}
    </div>
  );
}

export default function StatScreenerPanel({
  dayDate,
  selectedLeagues = [],
  legs = [],
  oddsFmt = "decimal",
  onToggleLeg,
  onBatchAdd,
  onOpenDeepDive,
}) {
  const [activePreset, setActivePreset] = useState("team_goals");
  const [grain, setGrain] = useState("team");
  const [category, setCategory] = useState("goals_scored");
  const [threshold, setThreshold] = useState("1");
  const [windowSize, setWindowSize] = useState(5);
  const [venue, setVenue] = useState("all");
  const [minHitRate, setMinHitRate] = useState(70);
  const [minAiProb, setMinAiProb] = useState(0);
  const [sortBy, setSortBy] = useState("hitRate");
  const [onlyWithOdds, setOnlyWithOdds] = useState(true);
  const [filtersExpanded, setFiltersExpanded] = useState(true);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const categories = grain === "team" ? TEAM_CATEGORIES : FIXTURE_CATEGORIES;
  const activeCatMeta = categories.find((c) => c.id === category) || categories[0];

  const applyPreset = (p) => {
    setActivePreset(p.id);
    setGrain(p.grain);
    setCategory(p.category);
    setThreshold(p.threshold);
    setWindowSize(p.window);
    setMinHitRate(p.minHitRate);
    setMinAiProb(p.minAiProb);
    setSortBy(p.sortBy);
  };

  const switchGrain = (nextGrain) => {
    setActivePreset("");
    setGrain(nextGrain);
    if (nextGrain === "team") {
      setCategory("goals_scored");
      setThreshold("1");
    } else {
      setCategory("match_goals_over");
      setThreshold("2.5");
    }
  };

  const selectCategory = (catObj) => {
    setActivePreset("");
    setCategory(catObj.id);
    if (catObj.thresholds?.length) {
      setThreshold(catObj.thresholds[0]);
    } else {
      setThreshold("1");
    }
  };

  const resetFilters = () => {
    applyPreset(PRESETS[0]);
    setVenue("all");
    setOnlyWithOdds(true);
  };

  const queryUrl = useMemo(() => {
    const sp = new URLSearchParams({
      day: dayDate,
      grain,
      category,
      threshold: String(threshold),
      window: String(windowSize),
      venue,
      minHitRate: String(minHitRate),
      minAiProb: String(minAiProb),
      sortBy,
      onlyWithOdds: onlyWithOdds ? "1" : "0",
    });
    if (selectedLeagues.length > 0) sp.set("leagues", selectedLeagues.join(","));
    return `/api/bet-builder/screener?${sp.toString()}`;
  }, [dayDate, grain, category, threshold, windowSize, venue, minHitRate, minAiProb, sortBy, onlyWithOdds, selectedLeagues]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    apiFetch(queryUrl)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || "Failed to run statistical screener.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [queryUrl]);

  const toLeg = (r) => ({
    matchId: String(r.matchId),
    leagueId: r.leagueId,
    leagueName: r.leagueName,
    countryName: r.countryName,
    homeTeam: r.homeTeam,
    awayTeam: r.awayTeam,
    homeBadge: r.homeBadge,
    awayBadge: r.awayBadge,
    matchDate: r.matchDate,
    kickoffTime: r.kickoffTime,
    market: r.market,
    pick: r.pick,
    odds: r.odd,
    confidence: Math.max(1, Math.min(99, Number(r.aiProb || r.aiConfidence) || 50)),
    hitRate: r.hitRate,
    sampleSize: r.sampleSize,
  });

  const isRowSelected = (r) =>
    legs.some((l) => String(l.matchId) === String(r.matchId) && l.market === r.market && l.pick === r.pick);

  const handleAddTopThree = () => {
    if (!data?.rows?.length) return;
    const seen = new Set();
    const picks = [];
    for (const r of data.rows) {
      if (!r.odd || seen.has(r.matchId)) continue;
      seen.add(r.matchId);
      picks.push(toLeg(r));
      if (picks.length >= 3) break;
    }
    if (picks.length > 0) onBatchAdd?.(picks);
  };

  return (
    <div className="space-y-3">
      {/* Statz-Inspired Quick Presets ("Best Picks Today") */}
      <div className="sofa-card p-3 sm:p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
            <Zap className="h-3.5 w-3.5 text-[#374DF5]" />
            <span>Quick Stat Presets</span>
            <span className="hidden text-[11px] font-medium text-[#8A92A0] sm:inline">
              · Real Last 3/5/10 hit rates paired with AI model predictions
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-[#EDF1F6] px-2.5 text-[11px] font-bold text-[#5A6270] hover:text-[#12141C] dark:bg-[#242838] dark:text-[#9AA1AE]"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>{filtersExpanded ? "Hide Filters" : "Show Filters"}</span>
          </button>
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {PRESETS.map((p) => {
            const active = activePreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className={`h-8 shrink-0 rounded-full px-3 text-xs font-bold transition ${
                  active
                    ? "bg-[#374DF5] text-white shadow-2xs"
                    : "border border-[#DCE2EC] bg-white text-[#12141C] hover:border-[#374DF5]/60 dark:border-[#32384E] dark:bg-[#242838] dark:text-[#E5E9F0]"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* Statz-Style Structured Screener Controls */}
        {filtersExpanded && (
          <div className="mt-3 space-y-3 border-t border-[#ECEFF4] pt-3 dark:border-[#262B3D]">
            {/* Row 1: Stat Grain (Team vs Fixture) + Category Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-[#EDF1F6] p-1 dark:bg-[#242838]" role="tablist" aria-label="Stat grain">
                {[
                  { id: "team", label: "Team Stats" },
                  { id: "fixture", label: "Match Totals" },
                ].map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={grain === g.id}
                    onClick={() => switchGrain(g.id)}
                    className={`h-7 rounded-lg px-3 text-xs font-bold transition ${
                      grain === g.id
                        ? "bg-[#374DF5] text-white shadow-2xs"
                        : "text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:text-white"
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-xl bg-[#EDF1F6] p-1 dark:bg-[#242838]">
                  {[3, 5, 10].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => {
                        setActivePreset("");
                        setWindowSize(w);
                      }}
                      className={`h-7 rounded-lg px-2.5 text-[11px] font-bold transition ${
                        windowSize === w
                          ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                          : "text-[#5A6270] dark:text-[#9AA1AE]"
                      }`}
                    >
                      Last {w}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setVenue((v) => (v === "all" ? "split" : "all"))}
                  className={`h-9 rounded-xl border px-2.5 text-[11px] font-bold transition ${
                    venue === "split"
                      ? "border-[#374DF5] bg-[#EEF1FE] text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]"
                      : "border-[#DCE2EC] bg-white text-[#5A6270] dark:border-[#32384E] dark:bg-[#242838] dark:text-[#9AA1AE]"
                  }`}
                >
                  {venue === "split" ? "H/A Split ON" : "All Venues"}
                </button>
              </div>
            </div>

            {/* Category Pills + Transparent Unavailable-Feed Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              {categories.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => selectCategory(cat)}
                    className={`h-8 rounded-lg px-3 text-xs font-bold transition ${
                      active
                        ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                        : "bg-[#F3F5F9] text-[#5A6270] hover:bg-[#E5E9F0] dark:bg-[#242838] dark:text-[#9AA1AE]"
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}

              {["Shots", "Corners", "Cards", "Fouls"].map((unavail) => (
                <span
                  key={unavail}
                  title={`Historical per-match ${unavail.toLowerCase()} are not supplied by the current data feed.`}
                  className="inline-flex h-8 cursor-help items-center gap-1 rounded-lg border border-dashed border-[#D6DCE6] px-2.5 text-[11px] font-semibold text-[#9AA1AE] dark:border-[#32384E]"
                >
                  {unavail}
                  <span className="text-[9px] uppercase">N/A</span>
                </span>
              ))}
            </div>

            {/* Threshold + Sliders Row */}
            <div className="grid gap-3 sm:grid-cols-3">
              {/* Threshold Selector */}
              {activeCatMeta?.thresholds ? (
                <div className="rounded-xl bg-[#F7F9FC] p-2.5 dark:bg-[#202434]">
                  <div className="mb-1.5 text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">
                    Threshold Line
                  </div>
                  <div className="flex gap-1.5">
                    {activeCatMeta.thresholds.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setActivePreset("");
                          setThreshold(t);
                        }}
                        className={`h-8 flex-1 rounded-lg font-odds text-xs font-extrabold transition ${
                          String(threshold) === String(t)
                            ? "bg-[#374DF5] text-white"
                            : "bg-white text-[#12141C] ring-1 ring-[#E2E6EE] dark:bg-[#1B1E2B] dark:text-white dark:ring-[#32384E]"
                        }`}
                      >
                        {activeCatMeta.prefix || ""}
                        {t}
                        {activeCatMeta.unit || ""}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center rounded-xl bg-[#F7F9FC] p-2.5 text-xs text-[#5A6270] dark:bg-[#202434] dark:text-[#9AA1AE]">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[#7A8291]">Active Market</div>
                    <div className="mt-0.5 font-extrabold text-[#12141C] dark:text-white">
                      {activeCatMeta?.label}
                    </div>
                  </div>
                </div>
              )}

              {/* Min Historical Hit Rate Slider */}
              <div className="rounded-xl bg-[#F7F9FC] p-2.5 dark:bg-[#202434]">
                <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">
                  <span>Min Hist. Hit Rate</span>
                  <span className="font-odds text-xs font-extrabold text-[#0F9D58] dark:text-emerald-400">
                    ≥ {minHitRate}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="10"
                  value={minHitRate}
                  onChange={(e) => {
                    setActivePreset("");
                    setMinHitRate(Number(e.target.value));
                  }}
                  aria-label="Minimum historical hit rate percentage"
                  className="w-full accent-[#0F9D58]"
                />
              </div>

              {/* Min AI Model Probability Slider */}
              <div className="rounded-xl bg-[#F7F9FC] p-2.5 dark:bg-[#202434]">
                <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">
                  <span>Min AI Prediction</span>
                  <span className="font-odds text-xs font-extrabold text-[#374DF5] dark:text-[#8090FF]">
                    {minAiProb > 0 ? `≥ ${minAiProb}%` : "Any"}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="90"
                  step="5"
                  value={minAiProb}
                  onChange={(e) => {
                    setActivePreset("");
                    setMinAiProb(Number(e.target.value));
                  }}
                  aria-label="Minimum AI model prediction percentage"
                  className="w-full accent-[#374DF5]"
                />
              </div>
            </div>

            {/* Bottom Controls: Sort, Only Priced, Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-[#5A6270] dark:text-[#9AA1AE]">
                  <input
                    type="checkbox"
                    checked={onlyWithOdds}
                    onChange={(e) => setOnlyWithOdds(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#374DF5]"
                  />
                  <span>Only show priced selections</span>
                </label>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort results by"
                  className="h-8 rounded-lg border border-[#DCE2EC] bg-white px-2.5 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#32384E] dark:bg-[#242838] dark:text-white"
                >
                  <option value="hitRate">Sort: Hist. Hit Rate ↓</option>
                  <option value="aiProb">Sort: AI Prediction ↓</option>
                  <option value="valueEdge">Sort: Value Edge (+EV) ↓</option>
                  <option value="avg">Sort: Average ↓</option>
                  <option value="odds">Sort: Highest Odds ↓</option>
                </select>
              </div>

              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-bold text-[#5A6270] hover:bg-[#EDF1F6] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:bg-[#242838]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Screener Results Card */}
      <div className="sofa-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF4] px-3.5 py-3 dark:border-[#262B3D]">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-[#12141C] dark:text-white">
                Screener Results
              </h2>
              {data && (
                <span className="rounded-full bg-[#EEF1FE] px-2 py-0.5 font-odds text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                  {data.totalMatched} matches
                </span>
              )}
            </div>
            {data && (
              <p className="mt-0.5 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                Analyzed {data.analyzedFixtures} upcoming fixtures · Last {windowSize} {venue === "split" ? "(H/A split)" : "all venues"}
              </p>
            )}
          </div>

          {data?.rows?.some((r) => r.odd) && (
            <button
              type="button"
              onClick={handleAddTopThree}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#374DF5] px-3.5 text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-200" />
              <span>Add Top 3 to Slip</span>
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-3">
            <LoadingList rows={5} />
          </div>
        ) : error ? (
          <div className="p-4 text-xs font-bold text-[#D92D20]">{error}</div>
        ) : !data?.rows?.length ? (
          <div className="p-4">
            <EmptyState
              icon={SlidersHorizontal}
              title="No teams match these thresholds"
              description="Try lowering the minimum Historical Hit Rate or AI Prediction percentage, or switching the lookback window."
              action={
                <button
                  type="button"
                  onClick={resetFilters}
                  className="h-9 rounded-xl bg-[#374DF5] px-4 text-xs font-bold text-white"
                >
                  Reset Screener Filters
                </button>
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop Table Header */}
            <div className="hidden grid-cols-[minmax(0,1.6fr)_86px_84px_66px_132px_118px] items-center gap-2 border-b border-[#ECEFF4] bg-[#F7F9FC] px-3.5 py-2 text-[10px] font-bold uppercase tracking-wide text-[#7A8291] md:grid dark:border-[#262B3D] dark:bg-[#171A26] dark:text-[#9AA1AE]">
              <span>{grain === "team" ? "Team · Fixture" : "Fixture · Market"}</span>
              <span className="text-center">Hist. Hit</span>
              <span className="text-center">AI Pred</span>
              <span className="text-center">Avg</span>
              <span>Recent Form</span>
              <span className="text-right">Odd / Action</span>
            </div>

            <div className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
              {data.rows.map((r) => {
                const selected = isRowSelected(r);
                const strongHit = r.hitRate >= 70;
                return (
                  <div
                    key={r.rowKey}
                    className={`px-3 py-2.5 transition-colors sm:px-3.5 ${
                      selected
                        ? "bg-[#EEF1FE]/70 dark:bg-[#232946]/60"
                        : "bg-white hover:bg-[#F7F9FC] dark:bg-[#1B1E2B] dark:hover:bg-[#212536]"
                    }`}
                  >
                    {/* Desktop Row */}
                    <div className="hidden grid-cols-[minmax(0,1.6fr)_86px_84px_66px_132px_118px] items-center gap-2 md:grid">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <TeamBadge src={r.teamBadge} name={r.teamName} size="md" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-extrabold text-[#12141C] dark:text-white">
                                {r.teamName}
                              </span>
                              {r.venue !== "M" && (
                                <span className="rounded bg-[#EDF1F6] px-1 py-0.2 font-odds text-[9px] font-extrabold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
                                  {r.venue}
                                </span>
                              )}
                              <TrendBadge trend={r.trend} />
                            </div>
                            <div className="truncate text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                              {r.grain === "team" ? `v ${r.opponentName} · ` : ""}
                              {r.leagueName} · {r.kickoffTime}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="text-center">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 font-odds text-xs font-extrabold ${
                            strongHit
                              ? "bg-[#EAFBF1] text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400"
                              : "bg-[#EDF1F6] text-[#12141C] dark:bg-[#242838] dark:text-white"
                          }`}
                        >
                          {r.hitRate}%
                        </span>
                        <div className="mt-0.5 font-odds text-[10px] text-[#8A92A0]">
                          {r.hits}/{r.sampleSize}
                        </div>
                      </div>

                      <div className="text-center">
                        <span className="inline-block rounded-full bg-[#EEF1FE] px-2 py-0.5 font-odds text-xs font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                          {r.aiProb || r.aiConfidence}%
                        </span>
                        {r.valueEdge !== null && r.valueEdge > 0 && (
                          <div className="mt-0.5 font-odds text-[10px] font-bold text-[#0F9D58]">
                            +{r.valueEdge}% EV
                          </div>
                        )}
                      </div>

                      <div className="text-center font-odds">
                        <div className="text-xs font-extrabold text-[#12141C] dark:text-white">{r.avg}</div>
                        <div className="text-[10px] text-[#8A92A0]">
                          {r.min}–{r.max}
                        </div>
                      </div>

                      <div>
                        <FormChipRow chips={r.formChips} />
                      </div>

                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenDeepDive?.(r.matchId)}
                          title="Compare all thresholds & team splits"
                          aria-label={`Analyze ${r.homeTeam} vs ${r.awayTeam} thresholds`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E6EE] text-[#5A6270] hover:border-[#374DF5] hover:text-[#374DF5] dark:border-[#32384E] dark:text-[#9AA1AE]"
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                        </button>

                        {r.odd ? (
                          <button
                            type="button"
                            onClick={() => onToggleLeg?.(toLeg(r))}
                            aria-pressed={selected}
                            className={`inline-flex h-8 min-w-[70px] items-center justify-center gap-1 rounded-lg border px-2 font-odds text-xs font-extrabold transition ${
                              selected
                                ? "border-[#374DF5] bg-[#374DF5] text-white"
                                : "border-[#DCE2EC] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                            }`}
                          >
                            <span>{formatOdds(r.odd, oddsFmt)}</span>
                            {selected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 text-[#374DF5]" />}
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-[#9AA1AE]">N/A</span>
                        )}
                      </div>
                    </div>

                    {/* Mobile Compact Card */}
                    <div className="space-y-2 md:hidden">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <TeamBadge src={r.teamBadge} name={r.teamName} size="md" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="truncate text-xs font-extrabold text-[#12141C] dark:text-white">
                                {r.teamName}
                              </span>
                              {r.venue !== "M" && (
                                <span className="rounded bg-[#EDF1F6] px-1 font-odds text-[9px] font-extrabold text-[#5A6270] dark:bg-[#242838]">
                                  {r.venue}
                                </span>
                              )}
                              <TrendBadge trend={r.trend} />
                            </div>
                            <div className="truncate text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                              {r.grain === "team" ? `v ${r.opponentName} · ` : ""}
                              {r.kickoffTime} · {r.pick}
                            </div>
                          </div>
                        </div>

                        {r.odd && (
                          <button
                            type="button"
                            onClick={() => onToggleLeg?.(toLeg(r))}
                            aria-pressed={selected}
                            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 font-odds text-xs font-extrabold transition ${
                              selected
                                ? "border-[#374DF5] bg-[#374DF5] text-white"
                                : "border-[#DCE2EC] bg-[#F3F5F9] text-[#12141C] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                            }`}
                          >
                            <span>{formatOdds(r.odd, oddsFmt)}</span>
                            {selected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 text-[#374DF5]" />}
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 font-odds text-[10px]">
                          <span
                            className={`rounded px-1.5 py-0.5 font-extrabold ${
                              strongHit
                                ? "bg-[#EAFBF1] text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400"
                                : "bg-[#EDF1F6] text-[#12141C] dark:bg-[#242838] dark:text-white"
                            }`}
                          >
                            Hist {r.hitRate}% ({r.hits}/{r.sampleSize})
                          </span>
                          <span className="rounded bg-[#EEF1FE] px-1.5 py-0.5 font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                            AI {r.aiProb || r.aiConfidence}%
                          </span>
                          <span className="text-[#5A6270] dark:text-[#9AA1AE]">
                            Avg <strong>{r.avg}</strong>
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <FormChipRow chips={r.formChips} />
                          <button
                            type="button"
                            onClick={() => onOpenDeepDive?.(r.matchId)}
                            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#374DF5] dark:text-[#8090FF]"
                          >
                            <BarChart3 className="h-3 w-3" />
                            <span>Lines</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-start gap-2 border-t border-[#ECEFF4] bg-[#F7F9FC] px-3.5 py-2.5 text-[11px] text-[#7A8291] dark:border-[#262B3D] dark:bg-[#171A26] dark:text-[#9AA1AE]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#374DF5]" />
              <span>
                <strong>Hist. Hit</strong> is the actual percentage of recent matches meeting the threshold.{" "}
                <strong>AI Pred</strong> is our model&apos;s forward probability estimate. Shots, corners, cards &amp; fouls historical feeds are unavailable from the current provider.
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
