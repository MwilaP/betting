import { Link } from "react-router-dom";
import { ArrowRight, Check, Database, Plus, ShieldCheck } from "lucide-react";
import { formatOdds } from "../../lib/api.js";
import { useSlip } from "../../context/SlipContext.jsx";
import { TeamBadge } from "../ticket/OddsButton.jsx";

export default function SignalCard({ signal, oddsFmt = "decimal", onAdded }) {
  const { toggleLeg, hasMatch } = useSlip();

  const strengthStyles =
    signal.signalStrength === "STRONG"
      ? "bg-[#EAFBF1] text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400"
      : signal.signalStrength === "MODERATE"
        ? "bg-[#EEF1FE] text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]"
        : "bg-amber-400/20 text-amber-700 dark:text-amber-300";

  const marketCtx = signal.marketContext;
  const inSlip = marketCtx?.odd ? hasMatch(signal.matchId, marketCtx.pick, marketCtx.market) : false;

  const handleToggleSlip = () => {
    if (!marketCtx?.odd) return;
    const wasInSlip = inSlip;
    toggleLeg({
      matchId: String(signal.matchId),
      leagueId: signal.leagueId || "",
      leagueName: signal.leagueName || "",
      countryName: signal.countryName || "",
      homeTeam: signal.homeTeam,
      awayTeam: signal.awayTeam,
      homeBadge: signal.homeBadge,
      awayBadge: signal.awayBadge,
      matchDate: signal.matchDate,
      kickoffTime: signal.kickoffTime,
      market: marketCtx.market,
      pick: marketCtx.pick,
      odds: marketCtx.odd,
      confidence: signal.confidenceScore,
      hitRate: signal.validation?.historicalHitRate,
      sampleSize: signal.validation?.historicalSample,
      robustnessStatus: signal.validation?.robustnessStatus,
      sourceType: "strategy",
      strategyId: signal.strategyId,
      strategyName: signal.strategyName,
    });
    if (typeof onAdded === "function" && !wasInSlip) onAdded(signal);
  };

  return (
    <div className="sofa-card overflow-hidden p-4">
      {/* Match Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[#ECEFF4] pb-3 dark:border-[#262B3D]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">
            {signal.leagueLogo && (
              <img src={signal.leagueLogo} alt="" className="h-3.5 w-3.5 rounded-full bg-white object-contain" />
            )}
            <span className="truncate">{signal.leagueName}</span>
            <span>·</span>
            <span className="font-odds">{signal.kickoffTime}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#12141C] dark:text-white">
            <span className="inline-flex items-center gap-1.5">
              <TeamBadge src={signal.homeBadge} name={signal.homeTeam} />
              <span>{signal.homeTeam}</span>
            </span>
            <span className="text-xs font-bold text-[#8A92A0]">vs</span>
            <span className="inline-flex items-center gap-1.5">
              <TeamBadge src={signal.awayBadge} name={signal.awayTeam} />
              <span>{signal.awayTeam}</span>
            </span>
          </div>
        </div>

        <span className="shrink-0 rounded-lg bg-[#374DF5] px-2.5 py-1 font-odds text-[11px] font-extrabold text-white">
          {signal.objectiveBanner}
        </span>
      </div>

      {/* Statistical Signal Banner (Strictly Separated from Bookmaker Odds) */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-odds text-xs font-extrabold ${strengthStyles}`}>
            Historical Signal: {signal.signalStrength}
          </span>
          <span className="rounded-full bg-[#F3F5F9] px-2.5 py-0.5 font-odds text-xs font-extrabold text-[#12141C] dark:bg-[#242838] dark:text-white">
            Confidence: {signal.confidenceScore}/100
          </span>
        </div>

        <span className="text-[11px] font-bold text-[#7A8291] dark:text-[#9AA1AE]">
          Strategy: {signal.strategyName}
        </span>
      </div>

      {/* Supporting Factors Checklist */}
      <div className="mt-3 rounded-xl bg-[#F7F9FC] p-3 dark:bg-[#202434]">
        <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-[#7A8291] dark:text-[#9AA1AE]">
          Supporting Statistical Factors
        </div>
        <ul className="space-y-1 text-xs">
          {signal.supportingFactors.map((f, i) => (
            <li key={i} className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[#12141C] dark:text-[#E5E9F0]">
                <Check className="h-3.5 w-3.5 shrink-0 text-[#0F9D58]" />
                <span className="truncate">{f.label}</span>
              </span>
              <span className="shrink-0 font-odds font-extrabold text-[#374DF5] dark:text-[#8090FF]">
                {f.actualValue}
              </span>
            </li>
          ))}

          <li className="flex items-center gap-1.5 pt-1 text-[#0F9D58] dark:text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="font-semibold">
              Robustness test: {signal.validation.robustnessStatus} · Walk-forward:{" "}
              {signal.validation.walkForwardPassed ? "PASSED" : "MONITOR"}
            </span>
          </li>
        </ul>
      </div>

      {/* Footer: Historical Sample + Optional Separated Market Context + Add to Slip */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-odds text-[11px] text-[#5A6270] dark:text-[#9AA1AE]">
          <span>
            Hist: <strong className="text-[#12141C] dark:text-white">{signal.validation.historicalSample}m</strong> ·{" "}
            <strong className="text-[#0F9D58]">{signal.validation.historicalHitRate}%</strong> (base {signal.validation.baselineRate}%)
          </span>
          {signal.dataCompleteness && (
            <span className="inline-flex items-center gap-1 rounded bg-[#F3F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
              <Database className="h-3 w-3 text-[#374DF5]" />
              H {signal.dataCompleteness.homePriorGames}g / A {signal.dataCompleteness.awayPriorGames}g · {signal.dataCompleteness.source}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {marketCtx?.odd ? (
            <button
              type="button"
              onClick={handleToggleSlip}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3 font-odds text-[11px] font-extrabold transition ${
                inSlip
                  ? "bg-[#0F9D58] text-white shadow-2xs"
                  : "bg-[#374DF5] text-white hover:bg-[#2C3EC4]"
              }`}
            >
              {inSlip ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>
                {inSlip ? "In Slip" : "Add to Slip"} · {formatOdds(marketCtx.odd, oddsFmt)} ({marketCtx.impliedProb}%)
              </span>
            </button>
          ) : (
            <span className="rounded-lg bg-[#F3F5F9] px-2.5 py-1 font-odds text-[11px] font-semibold text-[#8A92A0] dark:bg-[#242838]">
              Signal Only (No Live Odds)
            </span>
          )}
          <Link
            to={`/app/match/${signal.matchId}?tab=analysis`}
            state={{ from: "/app/strategies", fromLabel: "Strategies" }}
            className="inline-flex items-center gap-1 font-bold text-[#374DF5] hover:underline dark:text-[#8090FF]"
          >
            <span>Dossier</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
