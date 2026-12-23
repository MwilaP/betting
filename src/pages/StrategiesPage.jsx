import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Database,
  FlaskConical,
  FolderUp,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Save,
  SearchCode,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Trash2,
  Upload,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSlip } from "../context/SlipContext.jsx";
import { apiFetch } from "../lib/api.js";
import { EmptyState, LoadingList } from "../components/UI.jsx";
import ConditionBuilder from "../components/strategies/ConditionBuilder.jsx";
import EvaluationReport from "../components/strategies/EvaluationReport.jsx";
import SignalCard from "../components/strategies/SignalCard.jsx";

const TABS = [
  { id: "builder", label: "No-Code Builder", icon: SlidersHorizontal },
  { id: "discover", label: "Discover Strategies", icon: SearchCode },
  { id: "signals", label: "Live Signals", icon: Activity },
  { id: "saved", label: "Saved & Data Lab", icon: Database },
];

export default function StrategiesPage() {
  const { user, pushToast } = useAuth();
  const { replaceLegs } = useSlip();
  const navigate = useNavigate();
  const oddsFmt = user?.oddsFormat || "decimal";

  const [tab, setTab] = useState("builder");
  const [meta, setMeta] = useState(null);
  const [metaLoading, setMetaLoading] = useState(true);

  // Builder draft state
  const [activeTemplateId, setActiveTemplateId] = useState("goals_hunter");
  const [strategyName, setStrategyName] = useState("Goals Hunter");
  const [objective, setObjective] = useState("over_25");
  const [conditions, setConditions] = useState([
    { target: "home", stat: "over_25_pct", period: "l10", op: ">=", value: 60 },
    { target: "away", stat: "over_25_pct", period: "l10", op: ">=", value: 60 },
    { target: "combined", stat: "combined_avg_goals", period: "l10", op: ">=", value: 2.7 },
  ]);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState(null);
  const [saving, setSaving] = useState(false);

  // Discovery state
  const [discObjective, setDiscObjective] = useState("over_25");
  const [discMinSample, setDiscMinSample] = useState(30);
  const [discPeriod, setDiscPeriod] = useState("l10");
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState(null);

  // Live Signals state
  const [signalDay, setSignalDay] = useState("today");
  const [signalSource, setSignalSource] = useState("draft"); // "draft" | "approved"
  const [loadingSignals, setLoadingSignals] = useState(false);
  const [signalResult, setSignalResult] = useState(null);
  const [signalTicketCount, setSignalTicketCount] = useState(5);

  // Saved Strategies & Historical DB Lab state
  const [savedStrategies, setSavedStrategies] = useState([]);
  const [strategyPerf, setStrategyPerf] = useState([]);
  const [dataHealth, setDataHealth] = useState(null);
  const [kaggleDirPath, setKaggleDirPath] = useState("");
  const [kaggleCutoff, setKaggleCutoff] = useState("2026-06-12");
  const [importingKaggleDir, setImportingKaggleDir] = useState(false);
  const [syncingFduk, setSyncingFduk] = useState(false);
  const [syncingDb, setSyncingDb] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);

  const loadMetaAndSaved = useCallback(async () => {
    try {
      const [mRes, sRes, hRes, pRes] = await Promise.all([
        apiFetch("/api/strategies/meta"),
        apiFetch("/api/strategies"),
        apiFetch("/api/data/health").catch(() => null),
        apiFetch("/api/strategies/performance").catch(() => null),
      ]);
      setMeta(mRes);
      setSavedStrategies(sRes.strategies || []);
      if (hRes?.health) setDataHealth(hRes.health);
      if (pRes?.strategyBreakdown) setStrategyPerf(pRes.strategyBreakdown);
    } catch (err) {
      pushToast(err.message || "Could not load Strategy Engine metadata.", "error");
    } finally {
      setMetaLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadMetaAndSaved();
  }, [loadMetaAndSaved]);

  const handleSelectTemplate = (tpl) => {
    setActiveTemplateId(tpl.id);
    setStrategyName(tpl.name);
    setObjective(tpl.objective);
    setConditions(tpl.conditions);
    setEvaluation(null);
  };

  const handleEvaluate = async () => {
    setEvaluating(true);
    try {
      const res = await apiFetch("/api/strategies/evaluate", {
        method: "POST",
        body: { objective, conditions },
      });
      setEvaluation(res.evaluation);
    } catch (err) {
      pushToast(err.message || "Backtest & validation failed.", "error");
    } finally {
      setEvaluating(false);
    }
  };

  const handleSaveStrategy = async (approve = true) => {
    const cleanName = strategyName.trim() || "Custom Strategy";
    setSaving(true);
    try {
      const res = await apiFetch("/api/strategies", {
        method: "POST",
        body: {
          name: cleanName,
          objective,
          conditions,
          isApproved: approve,
        },
      });
      setSavedStrategies((prev) => [res.strategy, ...prev]);
      if (res.strategy.evaluation) setEvaluation(res.strategy.evaluation);
      pushToast(
        approve
          ? `"${cleanName}" saved & approved for Live Statistical Signals.`
          : `"${cleanName}" saved to your library.`
      );
    } catch (err) {
      pushToast(err.message || "Could not save strategy.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      const res = await apiFetch("/api/strategies/discover", {
        method: "POST",
        body: { objective: discObjective, minSample: discMinSample, period: discPeriod },
      });
      setDiscovered(res.discovery);
    } catch (err) {
      pushToast(err.message || "Strategy discovery failed.", "error");
    } finally {
      setDiscovering(false);
    }
  };

  const handleLoadDiscovered = (item, runImmediately = false) => {
    setActiveTemplateId("");
    setStrategyName(item.name);
    setObjective(item.objective);
    setConditions(item.conditions);
    setEvaluation(null);
    setTab("builder");
    if (runImmediately) {
      setTimeout(() => {
        apiFetch("/api/strategies/evaluate", {
          method: "POST",
          body: { objective: item.objective, conditions: item.conditions },
        })
          .then((r) => setEvaluation(r.evaluation))
          .catch(() => {});
      }, 20);
    }
  };

  const handleRunSignals = useCallback(
    async (srcOverride = null, dayOverride = null) => {
      const src = srcOverride || signalSource;
      const chosenDay = dayOverride || signalDay;
      const dateStr =
        chosenDay === "tomorrow"
          ? new Date(Date.now() + 86400000).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);

      setLoadingSignals(true);
      try {
        const body =
          src === "draft"
            ? { day: dateStr, objective, conditions }
            : { day: dateStr };
        const res = await apiFetch("/api/strategies/signals", {
          method: "POST",
          body,
        });
        setSignalResult(res);
      } catch (err) {
        pushToast(err.message || "Could not evaluate live statistical signals.", "error");
      } finally {
        setLoadingSignals(false);
      }
    },
    [signalSource, signalDay, objective, conditions, pushToast]
  );

  useEffect(() => {
    if (tab === "signals" && !signalResult && !loadingSignals) {
      handleRunSignals();
    }
  }, [tab, signalResult, loadingSignals, handleRunSignals]);

  const handleToggleApproveSaved = async (strat) => {
    try {
      const res = await apiFetch(`/api/strategies/${strat.id}`, {
        method: "PATCH",
        body: { isApproved: !strat.isApproved },
      });
      setSavedStrategies((prev) => prev.map((s) => (s.id === strat.id ? res.strategy : s)));
      pushToast(res.strategy.isApproved ? "Strategy approved for Live Signals." : "Removed from Live Signals.");
    } catch (err) {
      pushToast(err.message || "Update failed.", "error");
    }
  };

  const handleDeleteSaved = async (id) => {
    try {
      await apiFetch(`/api/strategies/${id}`, { method: "DELETE" });
      setSavedStrategies((prev) => prev.filter((s) => s.id !== id));
      pushToast("Strategy deleted.");
    } catch (err) {
      pushToast(err.message || "Delete failed.", "error");
    }
  };

  const handleSyncDataset = async () => {
    setSyncingDb(true);
    try {
      const res = await apiFetch("/api/strategies/dataset/sync", { method: "POST" });
      setMeta((prev) => (prev ? { ...prev, dataset: res.dataset } : prev));
      pushToast(`Synced ${res.dataset.totalMatches.toLocaleString()} historical matches.`);
    } catch (err) {
      pushToast(err.message || "Sync failed.", "error");
    } finally {
      setSyncingDb(false);
    }
  };

  const handleCsvUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingCsv(true);
    try {
      const csvText = await file.text();
      const res = await apiFetch("/api/strategies/dataset/import", {
        method: "POST",
        body: { csvText },
      });
      setMeta((prev) => (prev ? { ...prev, dataset: res.dataset } : prev));
      pushToast(`Imported ${res.imported.toLocaleString()} matches from ${file.name}.`);
    } catch (err) {
      pushToast(err.message || "CSV import failed.", "error");
    } finally {
      setImportingCsv(false);
      e.target.value = "";
    }
  };

  const handleImportKaggleDir = async () => {
    if (!kaggleDirPath.trim()) {
      pushToast("Enter the local folder path containing your Kaggle CSV files.", "error");
      return;
    }
    setImportingKaggleDir(true);
    try {
      const res = await apiFetch("/api/data/import/kaggle-dir", {
        method: "POST",
        body: { dirPath: kaggleDirPath.trim(), cutoffDate: kaggleCutoff },
      });
      if (res.health) setDataHealth(res.health);
      pushToast(`Imported ${res.report?.counts?.gamesImported?.toLocaleString() || 0} Kaggle fixtures.`);
    } catch (err) {
      pushToast(err.message || "Kaggle directory import failed.", "error");
    } finally {
      setImportingKaggleDir(false);
    }
  };

  const handleSyncFootballDataUk = async () => {
    setSyncingFduk(true);
    try {
      const res = await apiFetch("/api/data/sync/football-data-uk", { method: "POST", body: {} });
      if (res.health) setDataHealth(res.health);
      pushToast(
        `Synced ${res.result?.totalImported?.toLocaleString() || 0} Football-Data.co.uk matches (${res.result?.totalWithStats?.toLocaleString() || 0} with shots/corners).`
      );
    } catch (err) {
      pushToast(err.message || "Football-Data.co.uk sync failed.", "error");
    } finally {
      setSyncingFduk(false);
    }
  };

  const uniquePlayableSignals = useMemo(() => {
    const candidates = (signalResult?.signals || []).filter((s) => s.marketContext?.odd);
    const seen = new Set();
    const out = [];
    for (const sig of candidates) {
      const mid = String(sig.matchId);
      if (seen.has(mid)) continue;
      seen.add(mid);
      out.push(sig);
    }
    return out;
  }, [signalResult]);

  const handleBuildTicketFromSignals = (customCount = null) => {
    if (!uniquePlayableSignals.length) {
      pushToast("No qualifying signals currently have live bookmaker odds.", "error");
      return;
    }
    const desired = Math.max(1, Number(customCount ?? signalTicketCount) || 1);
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
    pushToast(
      picked.length < desired
        ? `Loaded ${picked.length} Strategy Signal(s) into your Ticket Builder (${uniquePlayableSignals.length} available with live odds).`
        : `Loaded ${picked.length} Strategy Signal(s) into your Ticket Builder.`
    );
    navigate("/app/generator");
  };

  if (metaLoading) return <LoadingList rows={4} />;

  const dataset = meta?.dataset || {};
  const objectives = meta?.objectives || [];

  return (
    <div className="space-y-3.5">
      {/* Header Banner Card */}
      <div className="sofa-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF4] px-4 py-3.5 dark:border-[#262B3D]">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF1FE] px-2.5 py-0.5 text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
              <FlaskConical className="h-3.5 w-3.5" />
              Quantitative Research Lab &amp; Strategy Engine
            </div>
            <h1 className="mt-1.5 text-lg font-extrabold text-[#12141C] sm:text-xl dark:text-white">
              Strategy Builder &amp; Discovery Engine
            </h1>
            <p className="text-xs text-[#7A8291] dark:text-[#9AA1AE]">
              Build rules, discover statistical patterns, run robustness &amp; walk-forward tests, and scan live matches for signals.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-[#F3F5F9] px-3 py-2 text-xs dark:bg-[#242838]">
            <Database className="h-4 w-4 text-[#374DF5]" />
            <div className="font-odds">
              <div className="font-extrabold text-[#12141C] dark:text-white">
                {(dataset.totalMatches || 0).toLocaleString()} Matches
              </div>
              <div className="text-[10px] text-[#7A8291] dark:text-[#9AA1AE]">
                {dataset.leagueCount || 0} leagues · {dataset.seasonCount || 0} seasons
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto px-3 py-2 sm:px-4" role="tablist">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold transition ${
                  active
                    ? "bg-[#374DF5] text-white shadow-2xs"
                    : "text-[#5A6270] hover:bg-[#EDF1F6] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:bg-[#242838] dark:hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: NO-CODE BUILDER & EVALUATION */}
      {tab === "builder" && (
        <div className="space-y-3.5">
          <div className="sofa-card space-y-4 p-4">
            <ConditionBuilder
              templates={meta?.templates || []}
              objectives={objectives}
              statCatalog={meta?.statCatalog || { team: [], combined: [] }}
              activeTemplateId={activeTemplateId}
              objective={objective}
              setObjective={(v) => {
                setActiveTemplateId("");
                setObjective(v);
              }}
              conditions={conditions}
              setConditions={(fn) => {
                setActiveTemplateId("");
                setConditions(fn);
              }}
              onSelectTemplate={handleSelectTemplate}
            />

            {/* Actions Footer: Strategy Name + Backtest & Validate + Save & Approve */}
            <div className="flex flex-col gap-2 border-t border-[#ECEFF4] pt-3 sm:flex-row sm:items-center dark:border-[#262B3D]">
              <input
                type="text"
                value={strategyName}
                onChange={(e) => setStrategyName(e.target.value)}
                placeholder="Strategy name (e.g., Over 2.5 High Consistency)"
                aria-label="Strategy name"
                className="h-10 flex-1 rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleEvaluate}
                  disabled={evaluating}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#374DF5] px-4 text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-50 sm:flex-none"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{evaluating ? "Running Tests..." : "Backtest & Validate"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveStrategy(true)}
                  disabled={saving}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F9D58] px-4 text-xs font-extrabold text-white hover:bg-[#0C854A] disabled:opacity-50 sm:flex-none"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? "Saving..." : "Save & Approve"}</span>
                </button>
              </div>
            </div>
          </div>

          {evaluating && <LoadingList rows={3} />}
          {!evaluating && evaluation && <EvaluationReport evaluation={evaluation} />}
        </div>
      )}

      {/* TAB 2: STRATEGY DISCOVERY ENGINE */}
      {tab === "discover" && (
        <div className="space-y-3.5">
          <div className="sofa-card space-y-3 p-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#12141C] dark:text-white">
                Automated Strategy Discovery Engine
              </h2>
              <p className="mt-0.5 text-xs text-[#5A6270] dark:text-[#9AA1AE]">
                Pick an objective and let the engine search combinations across our Statistical Library, then rank discoveries by Composite Strategy Score (Sample Size + Lift + Robustness + Walk-Forward).
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                  Target Outcome Objective
                </label>
                <select
                  value={discObjective}
                  onChange={(e) => setDiscObjective(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                >
                  {objectives.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.group} · {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                  Lookback Window
                </label>
                <select
                  value={discPeriod}
                  onChange={(e) => setDiscPeriod(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#DCE2EC] bg-[#F3F5F9] px-3 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                >
                  <option value="l5">Last 5 matches</option>
                  <option value="l10">Last 10 matches</option>
                  <option value="l15">Last 15 matches</option>
                  <option value="season">Full Season</option>
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                  <span>Min Sample Size</span>
                  <span className="font-odds text-[#374DF5]">{discMinSample} matches</span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="150"
                  step="5"
                  value={discMinSample}
                  onChange={(e) => setDiscMinSample(Number(e.target.value))}
                  className="mt-2 w-full accent-[#374DF5]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleDiscover}
              disabled={discovering}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#374DF5] px-5 text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-indigo-200" />
              <span>{discovering ? "Discovering Combinations..." : "Discover Strategies"}</span>
            </button>
          </div>

          {discovering && <LoadingList rows={4} />}

          {!discovering && discovered && (
            <div className="space-y-2.5">
              <div className="px-1 text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                Evaluated against {discovered.totalDatasetVectors.toLocaleString()} historical match vectors · Baseline {discovered.objectiveLabel} rate:{" "}
                <strong className="font-odds text-[#12141C] dark:text-white">{discovered.baselineRate}%</strong>
              </div>

              {discovered.strategies.length === 0 ? (
                <EmptyState
                  icon={SearchCode}
                  title="No multi-factor strategies met the minimum sample"
                  description="Lower the Minimum Sample Size slider or try another lookback window."
                />
              ) : (
                discovered.strategies.map((s) => (
                  <div key={s.id} className="sofa-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-[#374DF5] px-2 py-0.5 font-odds text-xs font-extrabold text-white">
                            Score {s.score}/100
                          </span>
                          <span className="text-xs font-extrabold text-[#12141C] dark:text-white">
                            {s.verdict}
                          </span>
                          <span className="rounded-full bg-[#EAFBF1] px-2 py-0.5 font-odds text-[11px] font-bold text-[#0F9D58]">
                            Hit {s.backtest.hitRate}% (+{s.backtest.lift}% lift)
                          </span>
                          <span className="font-odds text-[11px] text-[#7A8291]">
                            n = {s.backtest.sampleSize}
                          </span>
                        </div>

                        <p className="mt-2 rounded-xl bg-[#F7F9FC] p-2.5 font-odds text-xs font-semibold text-[#12141C] dark:bg-[#202434] dark:text-[#E5E9F0]">
                          {s.ruleSummary}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-bold">
                          <span className={s.robustnessPassed ? "text-[#0F9D58]" : "text-amber-600"}>
                            Robustness: {s.robustnessStatus}
                          </span>
                          <span className={s.walkForwardPassed ? "text-[#0F9D58]" : "text-[#7A8291]"}>
                            Walk-Forward: {s.walkForwardPassed ? `PASSED (${s.avgOosHitRate}% OOS)` : `${s.avgOosHitRate}% OOS`}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col gap-1.5 sm:items-end">
                        <button
                          type="button"
                          onClick={() => handleLoadDiscovered(s, true)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#374DF5] px-3.5 text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          Inspect &amp; Edit
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: LIVE STATISTICAL SIGNALS */}
      {tab === "signals" && (
        <div className="space-y-3.5">
          <div className="sofa-card flex flex-wrap items-center justify-between gap-2 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-[#EDF1F6] p-1 dark:bg-[#242838]">
                {[
                  { id: "draft", label: "Current Builder Rules" },
                  { id: "approved", label: `Approved Strategies (${savedStrategies.filter((s) => s.isApproved).length})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSignalSource(opt.id);
                      handleRunSignals(opt.id, signalDay);
                    }}
                    className={`h-8 rounded-lg px-3 text-xs font-bold transition ${
                      signalSource === opt.id
                        ? "bg-[#374DF5] text-white"
                        : "text-[#5A6270] dark:text-[#9AA1AE]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl bg-[#EDF1F6] p-1 dark:bg-[#242838]">
                {["today", "tomorrow"].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setSignalDay(d);
                      handleRunSignals(signalSource, d);
                    }}
                    className={`h-8 rounded-lg px-3 text-xs font-bold capitalize transition ${
                      signalDay === d
                        ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                        : "text-[#5A6270] dark:text-[#9AA1AE]"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleRunSignals()}
              disabled={loadingSignals}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#EEF1FE] px-3.5 text-xs font-extrabold text-[#374DF5] hover:bg-[#374DF5] hover:text-white dark:bg-[#242B4D] dark:text-[#8090FF]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingSignals ? "animate-spin" : ""}`} />
              <span>Scan Matches</span>
            </button>
          </div>

          {loadingSignals ? (
            <LoadingList rows={4} />
          ) : !signalResult?.signals?.length ? (
            <EmptyState
              icon={Activity}
              title="No live matches triggered a Statistical Signal"
              description={
                signalResult?.message ||
                `Evaluated ${signalResult?.evaluatedMatches || 0} fixtures for ${signalDay}. Adjust conditions in the Builder or approve additional strategies.`
              }
              action={
                <button
                  type="button"
                  onClick={() => setTab("builder")}
                  className="h-9 rounded-xl bg-[#374DF5] px-4 text-xs font-bold text-white"
                >
                  Open No-Code Builder
                </button>
              }
            />
          ) : (
            <div className="space-y-3">
              <div className="sofa-card flex flex-wrap items-center justify-between gap-2.5 p-3">
                <span className="text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                  Found {signalResult.signals.length} Statistical Signal{signalResult.signals.length === 1 ? "" : "s"} (
                  <strong className="text-[#12141C] dark:text-white">{uniquePlayableSignals.length}</strong> unique match
                  {uniquePlayableSignals.length === 1 ? "" : "es"} with live odds across {signalResult.evaluatedMatches} fixtures)
                </span>
                {uniquePlayableSignals.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex h-8 items-center rounded-xl border border-[#DCE2EC] bg-[#F7F9FC] dark:border-[#32384E] dark:bg-[#202434]">
                      <span className="pl-2.5 pr-1.5 text-[11px] font-bold text-[#7A8291] dark:text-[#9AA1AE]">
                        Games
                      </span>
                      <button
                        type="button"
                        onClick={() => setSignalTicketCount((n) => Math.max(1, n - 1))}
                        aria-label="Decrease signal ticket games"
                        className="flex h-8 w-7 items-center justify-center text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, uniquePlayableSignals.length)}
                        value={signalTicketCount}
                        aria-label="Number of signal games for ticket"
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
                        aria-label="Increase signal ticket games"
                        className="flex h-8 w-7 items-center justify-center text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSignalTicketCount(uniquePlayableSignals.length)}
                      className="h-8 rounded-xl bg-[#EEF1FE] px-2.5 font-odds text-[11px] font-extrabold text-[#374DF5] hover:bg-[#374DF5] hover:text-white dark:bg-[#242B4D] dark:text-[#8090FF]"
                    >
                      All ({uniquePlayableSignals.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBuildTicketFromSignals()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0F9D58] px-3 text-xs font-extrabold text-white hover:bg-[#0C854A]"
                    >
                      <Ticket className="h-3.5 w-3.5" />
                      <span>
                        Build Ticket ({Math.min(signalTicketCount, uniquePlayableSignals.length)}{" "}
                        {Math.min(signalTicketCount, uniquePlayableSignals.length) === 1 ? "game" : "games"})
                      </span>
                    </button>
                  </div>
                )}
              </div>
              {signalResult.signals.map((sig) => (
                <SignalCard
                  key={sig.signalId}
                  signal={sig}
                  oddsFmt={oddsFmt}
                  onAdded={() => pushToast(`Added ${sig.homeTeam} vs ${sig.awayTeam} (${sig.objectiveBanner}) to Ticket Slip.`)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SAVED STRATEGIES & HISTORICAL DATA LAB */}
      {tab === "saved" && (
        <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="sofa-card overflow-hidden p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#12141C] dark:text-white">
                Your Saved &amp; Approved Strategies ({savedStrategies.length})
              </h2>
            </div>

            {savedStrategies.length === 0 ? (
              <EmptyState
                icon={BookmarkCheck}
                title="No saved strategies yet"
                description="Backtest a strategy in the No-Code Builder and click Save & Approve to track its live Statistical Signals."
              />
            ) : (
              <div className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
                {savedStrategies.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-[#12141C] dark:text-white">
                          {s.name}
                        </span>
                        {s.isApproved && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EAFBF1] px-2 py-0.5 text-[10px] font-extrabold text-[#0F9D58]">
                            <CheckCircle2 className="h-3 w-3" /> Approved
                          </span>
                        )}
                        {s.evaluation?.score?.total !== undefined && (
                          <span className="rounded-full bg-[#EEF1FE] px-2 py-0.5 font-odds text-[10px] font-extrabold text-[#374DF5]">
                            Score {s.evaluation.score.total}/100
                          </span>
                        )}
                        {(() => {
                          const lp = strategyPerf.find((p) => p.strategyId === s.id || p.strategyName === s.name);
                          if (!lp || lp.total === 0) return null;
                          return (
                            <span className="rounded-full bg-amber-400/20 px-2 py-0.5 font-odds text-[10px] font-extrabold text-amber-800 dark:text-amber-300">
                              Live: {lp.won}W-{lp.lost}L{lp.hitRate !== null ? ` (${lp.hitRate}%)` : ""}
                              {lp.unitRoi !== null ? ` · ${lp.unitRoi >= 0 ? "+" : ""}${lp.unitRoi}% ROI` : ""}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="mt-0.5 text-xs text-[#7A8291] dark:text-[#9AA1AE]">
                        Target: {s.evaluation?.objectiveLabel || s.objective} · {s.conditions.length} rules · Sample{" "}
                        {s.evaluation?.backtest?.sampleSize || 0} ({s.evaluation?.backtest?.hitRate || 0}% hit)
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleLoadDiscovered({ name: s.name, objective: s.objective, conditions: s.conditions }, true)}
                        className="h-8 rounded-lg border border-[#DCE2EC] px-2.5 text-xs font-bold text-[#12141C] hover:border-[#374DF5] dark:border-[#32384E] dark:text-white"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleApproveSaved(s)}
                        className={`h-8 rounded-lg px-2.5 text-xs font-bold ${
                          s.isApproved
                            ? "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838]"
                            : "bg-[#0F9D58] text-white"
                        }`}
                      >
                        {s.isApproved ? "Pause" : "Approve"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSaved(s.id)}
                        aria-label={`Delete ${s.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8A92A0] hover:bg-[#FDECEC] hover:text-[#D92D20]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Historical Research Laboratory Sync & Kaggle CSV Import */}
          <div className="sofa-card space-y-3 p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#374DF5]" />
              <h2 className="text-sm font-extrabold text-[#12141C] dark:text-white">
                Historical Research Laboratory
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F7F9FC] p-3 font-odds text-xs dark:bg-[#202434]">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#8A92A0]">Matches</div>
                <div className="text-base font-extrabold text-[#374DF5]">
                  {(dataset.totalMatches || 0).toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#8A92A0]">Leagues</div>
                <div className="text-base font-extrabold text-[#12141C] dark:text-white">
                  {dataset.leagueCount || 0}
                </div>
              </div>
              <div className="col-span-2 text-[11px] text-[#5A6270] dark:text-[#9AA1AE]">
                Span: {dataset.minDate || "—"} → {dataset.maxDate || "—"} ({dataset.seasonCount || 0} seasons)
              </div>
            </div>

            <button
              type="button"
              onClick={handleSyncDataset}
              disabled={syncingDb}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#374DF5] text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingDb ? "animate-spin" : ""}`} />
              <span>{syncingDb ? "Syncing Matches..." : "Sync Latest Match Feed"}</span>
            </button>

            <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#D6DCE6] bg-[#F7F9FC] p-4 text-center transition hover:border-[#374DF5] dark:border-[#32384E] dark:bg-[#202434]">
              <Upload className="h-5 w-5 text-[#374DF5]" />
              <span className="text-xs font-extrabold text-[#12141C] dark:text-white">
                {importingCsv ? "Importing CSV..." : "Import Kaggle / Football CSV"}
              </span>
              <span className="text-[10px] text-[#7A8291] dark:text-[#9AA1AE]">
                Columns: Date, HomeTeam, AwayTeam, FTHG, FTAG, Div/Season
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvUpload}
                disabled={importingCsv}
                className="sr-only"
              />
            </label>

            {/* Unified Hybrid Data Infrastructure & Quality Panel */}
            <div className="border-t border-[#ECEFF4] pt-3 dark:border-[#262B3D] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-extrabold text-[#12141C] dark:text-white">
                  Hybrid Data Health (Kaggle + Football-Data)
                </span>
                {dataHealth?.apiFootballStatus?.configured ? (
                  <span
                    className={`rounded-full px-2 py-0.5 font-odds text-[10px] font-bold ${
                      dataHealth.apiFootballStatus.remainingToday <= 10
                        ? "bg-amber-400/20 text-amber-800 dark:text-amber-300"
                        : "bg-[#EAFBF1] text-[#0F9D58]"
                    }`}
                  >
                    API-Football {dataHealth.apiFootballStatus.plan === "free" ? "Free" : dataHealth.apiFootballStatus.plan.toUpperCase()} ·{" "}
                    {dataHealth.apiFootballStatus.requestsUsedToday}/{dataHealth.apiFootballStatus.dailyLimit} req today
                  </span>
                ) : (
                  <span className="rounded-full bg-[#EAFBF1] px-2 py-0.5 font-odds text-[10px] font-bold text-[#0F9D58]">
                    Zero-Cost Stack
                  </span>
                )}
              </div>

              {dataHealth?.statCoverage && (
                <div className="space-y-1.5">
                  {dataHealth.statCoverage.map((sc) => (
                    <div key={sc.id} className="rounded-lg bg-[#F7F9FC] px-2.5 py-1.5 text-[11px] dark:bg-[#202434]">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-[#12141C] dark:text-white">{sc.label}</span>
                        <span className={`font-odds ${sc.coveragePct > 0 ? "text-[#0F9D58]" : "text-[#8A92A0]"}`}>
                          {sc.coveragePct}% ({sc.availableFixtures.toLocaleString()})
                        </span>
                      </div>
                      <div className="text-[10px] text-[#7A8291] dark:text-[#9AA1AE]">
                        Sources: {sc.sources.join(" · ")}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5 rounded-xl bg-[#F7F9FC] p-2.5 dark:bg-[#202434]">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#12141C] dark:text-white">
                  <FolderUp className="h-3.5 w-3.5 text-[#374DF5]" />
                  Kaggle Transfermarkt Folder Import
                </div>
                <input
                  type="text"
                  value={kaggleDirPath}
                  onChange={(e) => setKaggleDirPath(e.target.value)}
                  placeholder="C:\data\player-scores"
                  className="h-8 w-full rounded-lg border border-[#DCE2EC] bg-white px-2.5 text-[11px] outline-none focus:border-[#374DF5] dark:border-[#32384E] dark:bg-[#161925]"
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={kaggleCutoff}
                    onChange={(e) => setKaggleCutoff(e.target.value)}
                    aria-label="Kaggle cutoff date"
                    className="h-8 w-28 rounded-lg border border-[#DCE2EC] bg-white px-2 font-odds text-[11px] dark:border-[#32384E] dark:bg-[#161925]"
                  />
                  <button
                    type="button"
                    onClick={handleImportKaggleDir}
                    disabled={importingKaggleDir}
                    className="h-8 flex-1 rounded-lg bg-[#12141C] text-[11px] font-bold text-white hover:bg-[#374DF5] disabled:opacity-50 dark:bg-[#374DF5]"
                  >
                    {importingKaggleDir ? "Importing..." : "Import Folder"}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSyncFootballDataUk}
                disabled={syncingFduk}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE2EC] bg-white text-[11px] font-extrabold text-[#12141C] hover:border-[#374DF5] disabled:opacity-50 dark:border-[#32384E] dark:bg-[#202434] dark:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#374DF5] ${syncingFduk ? "animate-spin" : ""}`} />
                <span>
                  {syncingFduk
                    ? "Syncing Football-Data.co.uk..."
                    : "Sync Football-Data.co.uk (15 Leagues / 6 Seasons)"}
                </span>
              </button>

              {dataHealth?.openIssues?.length > 0 && (
                <div className="rounded-lg bg-amber-400/15 px-2.5 py-2 text-[10px] text-amber-800 dark:text-amber-300">
                  <div className="flex items-center gap-1 font-extrabold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {dataHealth.openIssues.length} Data Quality Notice(s)
                  </div>
                  <div className="mt-0.5 truncate">
                    Latest: {dataHealth.openIssues[0].issue_type} ({dataHealth.openIssues[0].provider})
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
