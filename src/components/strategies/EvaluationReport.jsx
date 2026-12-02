import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

function StatusBadge({ status }) {
  if (status === "PASSED" || status === "STRONG") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#EAFBF1] px-2.5 py-0.5 font-odds text-[11px] font-extrabold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5" />
        {status}
      </span>
    );
  }
  if (status === "OVERFIT RISK" || status === "WARNING") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FDECEC] px-2.5 py-0.5 font-odds text-[11px] font-extrabold text-[#D92D20] dark:bg-rose-500/18 dark:text-rose-400">
        <AlertTriangle className="h-3.5 w-3.5" />
        {status}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 font-odds text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
      <Activity className="h-3.5 w-3.5" />
      {status}
    </span>
  );
}

export default function EvaluationReport({ evaluation }) {
  const [showSampleMatches, setShowSampleMatches] = useState(false);

  if (!evaluation) return null;

  const { backtest, baselineRate, robustness, walkForward, score, sampleCoverage, sampleMatches = [] } = evaluation;
  const liftPositive = backtest.lift >= 0;

  return (
    <div className="space-y-3.5">
      {sampleCoverage && sampleCoverage.excludedInsufficientSample > 0 && (
        <div className="rounded-xl border border-[#DCE2EC] bg-[#F7F9FC] px-3.5 py-2.5 text-xs text-[#5A6270] dark:border-[#262B3D] dark:bg-[#202434] dark:text-[#9AA1AE]">
          <strong className="text-[#12141C] dark:text-white">Strict Sample Depth Guard:</strong> Evaluated{" "}
          <span className="font-odds font-bold text-[#374DF5]">{sampleCoverage.eligibleVectors}</span> of{" "}
          <span className="font-odds font-bold">{sampleCoverage.totalVectors}</span> finished matches meeting minimum prior-game requirements ({sampleCoverage.excludedInsufficientSample} early-history rows excluded; import Kaggle Transfermarkt CSVs in Saved &amp; Data Lab for multi-season depth).
        </div>
      )}
      {/* Composite Strategy Score + Backtest KPIs */}
      <div className="sofa-card overflow-hidden p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF4] pb-3.5 dark:border-[#262B3D]">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wide text-[#7A8291] dark:text-[#9AA1AE]">
              Anti-Overfit Strategy Evaluation · {evaluation.objectiveLabel}
            </div>
            <div className="mt-1 flex items-center gap-2.5">
              <span className="font-odds text-3xl font-extrabold text-[#374DF5] dark:text-[#7C8DFF]">
                {score.total}
                <span className="text-base font-bold text-[#8A92A0]">/100</span>
              </span>
              <StatusBadge status={score.verdict} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl bg-[#F3F5F9] px-3 py-2 text-center dark:bg-[#242838]">
              <div className="text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">Sample</div>
              <div className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                {backtest.sampleSize}
              </div>
              <div className="font-odds text-[10px] text-[#8A92A0]">{backtest.leagueCount} leagues</div>
            </div>

            <div className="rounded-xl bg-[#F3F5F9] px-3 py-2 text-center dark:bg-[#242838]">
              <div className="text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">Hit Rate</div>
              <div className="font-odds text-sm font-extrabold text-[#0F9D58] dark:text-emerald-400">
                {backtest.hitRate}%
              </div>
              <div className="font-odds text-[10px] text-[#8A92A0]">Base {baselineRate}%</div>
            </div>

            <div className="rounded-xl bg-[#F3F5F9] px-3 py-2 text-center dark:bg-[#242838]">
              <div className="text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">Hist. Lift</div>
              <div
                className={`font-odds text-sm font-extrabold ${
                  liftPositive ? "text-[#0F9D58] dark:text-emerald-400" : "text-[#D92D20]"
                }`}
              >
                {liftPositive ? "+" : ""}
                {backtest.lift}%
              </div>
              <div className="font-odds text-[10px] text-[#8A92A0]">Rec: {backtest.recentHitRate}%</div>
            </div>

            <div className="rounded-xl bg-[#F3F5F9] px-3 py-2 text-center dark:bg-[#242838]">
              <div className="text-[10px] font-bold uppercase text-[#7A8291] dark:text-[#9AA1AE]">Max Loss Streak</div>
              <div className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                {backtest.maxLosingStreak}L
              </div>
              <div className="font-odds text-[10px] text-[#8A92A0]">Best {backtest.longestWinStreak}W</div>
            </div>
          </div>
        </div>

        {/* 6-Component Score Breakdown Bars */}
        <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {score.breakdown.map((b) => {
            const pctFill = Math.round((b.score / b.max) * 100);
            return (
              <div key={b.key} className="rounded-xl bg-[#F7F9FC] p-2.5 dark:bg-[#202434]">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-[#5A6270] dark:text-[#9AA1AE]">{b.label}</span>
                  <span className="font-odds text-[#12141C] dark:text-white">
                    {b.score}/{b.max}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#DCE2EC] dark:bg-[#161925]">
                  <div
                    style={{ width: `${Math.max(4, pctFill)}%` }}
                    className={`h-full rounded-full ${
                      pctFill >= 70 ? "bg-[#0F9D58]" : pctFill >= 45 ? "bg-[#374DF5]" : "bg-[#D92D20]"
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* First-Class Feature: Robustness Testing (Neighbor Threshold Sweep) */}
      <div className="sofa-card overflow-hidden p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#374DF5]" />
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#12141C] dark:text-white">
              Robustness Test (Neighbor Threshold Sweep)
            </h3>
          </div>
          <StatusBadge status={robustness.status} />
        </div>
        <p className="mt-1 text-xs text-[#5A6270] dark:text-[#9AA1AE]">{robustness.summary}</p>

        <div className="mt-3 space-y-3">
          {robustness.checks.map((chk) => (
            <div
              key={chk.conditionIndex}
              className="rounded-xl border border-[#E5E9F0] bg-[#F7F9FC] p-3 dark:border-[#2B3042] dark:bg-[#202434]"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#12141C] dark:text-white">
                  {chk.label}
                </span>
                <div className="flex items-center gap-2 font-odds text-[11px]">
                  <span className="text-[#7A8291] dark:text-[#9AA1AE]">
                    Max drop: <strong>{chk.maxNeighborDrop}%</strong> · σ {chk.neighborStdDev}%
                  </span>
                  <StatusBadge status={chk.status} />
                </div>
              </div>

              {/* Threshold Sensitivity Curve Bars */}
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-9">
                {chk.curve.map((pt, i) => (
                  <div
                    key={`${pt.value}-${i}`}
                    title={`Threshold ${pt.value}: ${pt.hitRate}% (${pt.sampleSize} matches)`}
                    className={`flex flex-col items-center rounded-lg p-1.5 text-center ${
                      pt.isCenter
                        ? "bg-[#374DF5] text-white shadow-2xs"
                        : "bg-white text-[#12141C] ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:text-white dark:ring-[#2B3042]"
                    }`}
                  >
                    <div className="flex h-10 w-full items-end justify-center px-1">
                      <div
                        style={{ height: `${Math.max(12, Math.round(pt.hitRate))}%` }}
                        className={`w-full max-w-[16px] rounded-t ${
                          pt.isCenter ? "bg-white" : "bg-[#374DF5]/70"
                        }`}
                      />
                    </div>
                    <div className="mt-1 font-odds text-[10px] font-extrabold">{pt.hitRate}%</div>
                    <div
                      className={`font-odds text-[9px] ${
                        pt.isCenter ? "text-indigo-100" : "text-[#8A92A0]"
                      }`}
                    >
                      @{pt.value}
                    </div>
                    <div
                      className={`font-odds text-[8px] ${
                        pt.isCenter ? "text-indigo-200" : "text-[#9AA1AE]"
                      }`}
                    >
                      n={pt.sampleSize}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Walk-Forward Out-of-Sample Testing */}
      <div className="sofa-card overflow-hidden p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#374DF5]" />
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#12141C] dark:text-white">
              Walk-Forward Out-of-Sample Test ({walkForward.mode})
            </h3>
          </div>
          <StatusBadge status={walkForward.passed ? "PASSED" : "CAUTION"} />
        </div>
        <p className="mt-1 text-xs text-[#5A6270] dark:text-[#9AA1AE]">{walkForward.summary}</p>

        {walkForward.folds.length > 0 && (
          <div className="mt-3 overflow-x-auto rounded-xl border border-[#E5E9F0] dark:border-[#2B3042]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECEFF4] bg-[#F7F9FC] text-[10px] font-bold uppercase text-[#7A8291] dark:border-[#262B3D] dark:bg-[#171A26] dark:text-[#9AA1AE]">
                <tr>
                  <th className="px-3 py-2">Fold</th>
                  <th className="px-3 py-2">Train Window</th>
                  <th className="px-3 py-2">Test Window</th>
                  <th className="px-3 py-2 text-center">Train %</th>
                  <th className="px-3 py-2 text-center">Test (OOS) %</th>
                  <th className="px-3 py-2 text-right">Drift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF4] bg-white dark:divide-[#262B3D] dark:bg-[#1B1E2B]">
                {walkForward.folds.map((f) => (
                  <tr key={f.fold}>
                    <td className="px-3 py-2 font-odds font-bold">#{f.fold}</td>
                    <td className="px-3 py-2 text-[11px] text-[#5A6270] dark:text-[#9AA1AE]">{f.trainPeriod}</td>
                    <td className="px-3 py-2 text-[11px] font-bold text-[#12141C] dark:text-white">{f.testPeriod}</td>
                    <td className="px-3 py-2 text-center font-odds">
                      {f.trainHitRate}% <span className="text-[10px] text-[#8A92A0]">({f.trainSample})</span>
                    </td>
                    <td className="px-3 py-2 text-center font-odds font-extrabold text-[#374DF5] dark:text-[#8090FF]">
                      {f.testHitRate}% <span className="text-[10px] font-normal text-[#8A92A0]">({f.testSample})</span>
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-odds font-bold ${
                        f.degradation <= 5 ? "text-[#0F9D58]" : "text-[#D92D20]"
                      }`}
                    >
                      {f.degradation > 0 ? `-${f.degradation}%` : `+${Math.abs(f.degradation)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Expandable Sample Historical Matches */}
      {sampleMatches.length > 0 && (
        <div className="sofa-card overflow-hidden">
          <button
            type="button"
            onClick={() => setShowSampleMatches((s) => !s)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-extrabold text-[#12141C] hover:bg-[#F7F9FC] dark:text-white dark:hover:bg-[#212536]"
          >
            <span className="inline-flex items-center gap-2">
              <History className="h-4 w-4 text-[#374DF5]" />
              Recent Historical Matching Fixtures ({sampleMatches.length} shown)
            </span>
            {showSampleMatches ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showSampleMatches && (
            <div className="divide-y divide-[#ECEFF4] border-t border-[#ECEFF4] dark:divide-[#262B3D] dark:border-[#262B3D]">
              {sampleMatches.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-bold text-[#12141C] dark:text-white">
                      {m.homeTeam} vs {m.awayTeam}
                    </div>
                    <div className="truncate text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                      {m.matchDate} · {m.leagueName}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-odds">
                    <span className="font-extrabold text-[#12141C] dark:text-white">{m.score}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        m.outcome === "HIT"
                          ? "bg-[#EAFBF1] text-[#0F9D58]"
                          : m.outcome === "MISS"
                            ? "bg-[#FDECEC] text-[#D92D20]"
                            : "bg-[#EDF1F6] text-[#5A6270]"
                      }`}
                    >
                      {m.outcome}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
