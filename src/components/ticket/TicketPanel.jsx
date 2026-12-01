import { Sparkles, Trash2, X } from "lucide-react";
import { formatOdds } from "../../lib/api.js";
import { TeamBadge } from "./OddsButton.jsx";
import { combinedOdds, winProbability } from "./ticketUtils.js";

export function StakeField({ stake, setStake, id = "ticket-stake" }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">
        Stake ($)
      </label>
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

export default function TicketPanel({ legs, onRemove, onClear, stake, setStake, oddsFmt, onGenerate, onClose }) {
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
          Your ticket is empty. Tap any odds in the match list, or use{" "}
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
                <div className="mt-0.5 text-[11px] text-[#5A6270] dark:text-[#9AA1AE]">
                  {l.market} ·{" "}
                  <span className="font-bold text-[#374DF5] dark:text-[#6C7EFF]">{l.pick}</span>
                </div>
              </div>
              <span className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                {formatOdds(l.odds, oddsFmt)}
              </span>
              <button
                type="button"
                onClick={() => onRemove(l.matchId)}
                aria-label={`Remove ${l.homeTeam} v ${l.awayTeam}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8A92A0] hover:bg-[#FDECEC] hover:text-[#D92D20]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {legs.length > 0 && (
        <>
          <StakeField stake={stake} setStake={setStake} />
          <TicketTotals legs={legs} stake={stake} oddsFmt={oddsFmt} />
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
