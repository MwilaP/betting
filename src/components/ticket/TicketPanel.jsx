import { AlertTriangle, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, X } from "lucide-react";
import { formatOdds } from "../../lib/api.js";
import { TeamBadge } from "./OddsButton.jsx";
import { combinedOdds, winProbability } from "./ticketUtils.js";

function analyzeSlipHealth(legs, totalOdds) {
  if (!legs.length) return null;
  const warnings = [];
  const leagueCounts = new Map();
  let sumEdge = 0;
  let edgeCount = 0;

  for (const l of legs) {
    if (l.leagueName) {
      leagueCounts.set(l.leagueName, (leagueCounts.get(l.leagueName) || 0) + 1);
    }
    const implied = l.odds > 1.01 ? 100 / l.odds : null;
    if (typeof l.hitRate === "number" && implied) {
      const edge = l.hitRate - implied;
      sumEdge += edge;
      edgeCount++;
      if (edge < -3) {
        warnings.push(`${l.homeTeam}: hist ${l.hitRate}% is below ${Math.round(implied)}% implied odds`);
      }
    }
    if (typeof l.sampleSize === "number" && l.sampleSize > 0 && l.sampleSize < 8) {
      warnings.push(`${l.homeTeam}: small sample (${l.sampleSize}m)`);
    }
    if (l.robustnessStatus === "WARNING") {
      warnings.push(`${l.strategyName || l.homeTeam}: strategy has robustness warning`);
    }
  }

  for (const [lg, cnt] of leagueCounts.entries()) {
    if (cnt >= 3) warnings.push(`Correlated risk: ${cnt} legs from ${lg}`);
  }
  if (legs.length >= 6) warnings.push(`High variance: ${legs.length}-leg accumulator compounds risk`);
  else if (totalOdds >= 15) warnings.push(`High multiplier (${totalOdds.toFixed(2)}x) increases variance`);

  const riskLevel =
    legs.length >= 6 || totalOdds >= 15 || warnings.length >= 2
      ? "Aggressive"
      : legs.length >= 4 || totalOdds >= 6 || warnings.length === 1
        ? "Moderate"
        : "Low Risk";

  const avgEdge = edgeCount > 0 ? Math.round(sumEdge / edgeCount) : null;
  return { riskLevel, avgEdge, warnings: warnings.slice(0, 3) };
}

const STAKE_PRESETS = ["5", "10", "25", "50", "100"];

export function StakeField({ stake, setStake, id = "ticket-stake" }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">
          Stake ($)
        </label>
        <div className="flex items-center gap-1">
          {STAKE_PRESETS.map((val) => {
            const active = String(stake) === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => setStake(val)}
                className={`h-6 rounded-md px-1.5 font-odds text-[10px] font-bold transition ${
                  active
                    ? "bg-[#374DF5] text-white"
                    : "bg-[#EDF1F6] text-[#5A6270] hover:text-[#12141C] dark:bg-[#242838] dark:text-[#9AA1AE]"
                }`}
              >
                ${val}
              </button>
            );
          })}
        </div>
      </div>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min="1"
        step="1"
        value={stake}
        onChange={(e) => setStake(e.target.value)}
        className="h-10 w-full rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] px-3 font-odds text-sm font-bold text-[#12141C] outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
      />
    </div>
  );
}

export function TicketTotals({ legs, stake, oddsFmt }) {
  const odds = combinedOdds(legs);
  const payout = (Number(stake) || 0) * odds;
  return (
    <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-[#F3F5F9] p-3 ring-1 ring-[#E5E9F0] dark:bg-[#242838] dark:ring-[#32384E]">
      <div>
        <div className="text-[10px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">Picks</div>
        <div className="font-odds text-base font-extrabold text-[#12141C] dark:text-white">{legs.length}</div>
      </div>
      <div>
        <div className="text-[10px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">Total odds</div>
        <div className="font-odds text-base font-extrabold text-[#374DF5] dark:text-[#6C7EFF]">
          {formatOdds(odds, oddsFmt)}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">AI win</div>
        <div className="font-odds text-base font-extrabold text-[#12141C] dark:text-white">
          {winProbability(legs)}%
        </div>
      </div>
      <div className="text-right">
        <div className="text-[10px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">Return</div>
        <div className="font-odds text-base font-extrabold text-[#0F9D58] dark:text-emerald-400">
          ${payout.toFixed(2)}
        </div>
      </div>
    </div>
  );
}

export default function TicketPanel({
  legs,
  onRemove,
  onClear,
  stake,
  setStake,
  oddsFmt,
  onGenerate,
  onClose,
  onEditMatch,
}) {
  return (
    <div className="space-y-3">
      {onClose && (
        <div className="flex items-center justify-between lg:hidden">
          <span className="text-sm font-bold text-[#12141C] dark:text-white">Your ticket</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EDF1F6] text-[#5A6270] hover:bg-[#E2E7F0] dark:bg-[#242838]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {legs.length === 0 ? (
        <div className="rounded-xl bg-[#F3F5F9] px-4 py-8 text-center text-xs leading-relaxed text-[#7A8291] dark:bg-[#242838] dark:text-[#9AA1AE]">
          Your ticket is empty. Tap any odds in the{" "}
          <span className="font-bold text-[#374DF5] dark:text-[#6C7EFF]">Team Stat Screener</span>,
          fixture list, or use{" "}
          <span className="font-bold text-[#374DF5] dark:text-[#6C7EFF]">Auto-generate</span>.
        </div>
      ) : (
        <ul className="max-h-[46vh] divide-y divide-[#ECEFF4] overflow-y-auto rounded-xl border border-[#E5E9F0] bg-white lg:max-h-[40vh] dark:divide-[#262B3D] dark:border-[#2B3042] dark:bg-[#1B1E2B]">
          {legs.map((l) => (
            <li key={l.matchId} className="flex items-center gap-2 p-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[10px] text-[#7A8291] dark:text-[#9AA1AE]">
                  {l.leagueName ? `${l.leagueName} · ` : ""}
                  {l.kickoffTime || ""}
                </div>
                <div className="flex items-center gap-1.5 text-[13px] leading-tight font-bold text-[#12141C] dark:text-white">
                  <TeamBadge src={l.homeBadge} name={l.homeTeam} />
                  <span className="truncate">
                    {l.homeTeam} v {l.awayTeam}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5A6270] dark:text-[#9AA1AE]">
                  <span>
                    {l.market} ·{" "}
                    <span className="font-bold text-[#374DF5] dark:text-[#6C7EFF]">{l.pick}</span>
                  </span>
                  {l.strategyName && (
                    <span className="rounded bg-[#EEF1FE] px-1 py-0.2 font-odds text-[9px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                      {l.strategyName}
                    </span>
                  )}
                  {typeof l.hitRate === "number" && (
                    <span className="rounded bg-[#EAFBF1] px-1 py-0.2 font-odds text-[9px] font-extrabold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
                      Hist {l.hitRate}%
                    </span>
                  )}
                  {Number(l.confidence) > 0 && (
                    <span className="rounded bg-[#EEF1FE] px-1 py-0.2 font-odds text-[9px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                      AI {l.confidence}%
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <span className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                  {formatOdds(l.odds, oddsFmt)}
                </span>
                {onEditMatch && (
                  <button
                    type="button"
                    onClick={() => onEditMatch(l.matchId)}
                    title="Change threshold or market for this match"
                    aria-label={`Edit market for ${l.homeTeam} v ${l.awayTeam}`}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[#7A8291] hover:bg-[#EEF1FE] hover:text-[#374DF5] dark:hover:bg-[#242B4D]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemove(l.matchId)}
                  aria-label={`Remove ${l.homeTeam} v ${l.awayTeam}`}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#8A92A0] hover:bg-[#FDECEC] hover:text-[#D92D20]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {legs.length > 0 && (
        <>
          <StakeField stake={stake} setStake={setStake} />
          <TicketTotals legs={legs} stake={stake} oddsFmt={oddsFmt} />
          {(() => {
            const health = analyzeSlipHealth(legs, combinedOdds(legs));
            if (!health) return null;
            const riskStyle =
              health.riskLevel === "Low Risk"
                ? "bg-[#EAFBF1] text-[#0F9D58]"
                : health.riskLevel === "Moderate"
                  ? "bg-[#EEF1FE] text-[#374DF5]"
                  : "bg-amber-400/20 text-amber-700 dark:text-amber-300";
            return (
              <div className="rounded-xl border border-[#E5E9F0] bg-[#F7F9FC] p-2.5 text-[11px] dark:border-[#262B3D] dark:bg-[#202434]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-[#12141C] dark:text-white">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#374DF5]" />
                    Ticket Risk Validator
                  </span>
                  <div className="flex items-center gap-1.5">
                    {health.avgEdge !== null && (
                      <span
                        className={`font-odds text-[10px] font-extrabold ${
                          health.avgEdge >= 0 ? "text-[#0F9D58]" : "text-[#D92D20]"
                        }`}
                      >
                        Edge {health.avgEdge >= 0 ? "+" : ""}
                        {health.avgEdge}%
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 font-odds text-[10px] font-extrabold ${riskStyle}`}>
                      {health.riskLevel}
                    </span>
                  </div>
                </div>
                {health.warnings.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                    {health.warnings.map((w, idx) => (
                      <li key={idx} className="flex items-start gap-1">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{w}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })()}
        </>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClear}
          disabled={legs.length === 0}
          className="h-10 flex-1 rounded-xl border border-[#D6DCE6] text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] disabled:opacity-40 dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
        >
          Clear all
        </button>
        <button
          type="button"
          onClick={onGenerate}
          disabled={legs.length === 0}
          className="flex h-10 flex-[2] items-center justify-center gap-1.5 rounded-xl bg-[#374DF5] text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-40"
        >
          <Sparkles className="h-4 w-4 text-indigo-200" />
          Generate Ticket
        </button>
      </div>
    </div>
  );
}
