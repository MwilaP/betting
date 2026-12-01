import { useState } from "react";
import { CheckCircle2, Loader2, Save } from "lucide-react";
import { BottomSheet } from "../UI.jsx";
import { formatOdds } from "../../lib/api.js";
import { TeamBadge } from "./OddsButton.jsx";
import { StakeField, TicketTotals } from "./TicketPanel.jsx";

export default function TicketPreview({
  open,
  onClose,
  legs,
  stake,
  setStake,
  oddsFmt,
  onConfirm,
  saving,
}) {
  const [name, setName] = useState("");
  const now = new Date();
  return (
    <BottomSheet open={open} onClose={onClose} title="Ticket Preview">
      <div className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-[#E5E9F0] dark:border-[#2B3042]">
          <div className="flex items-center justify-between border-b border-[#ECEFF4] bg-[#F7F9FC] px-3.5 py-2.5 text-[11px] text-[#7A8291] dark:border-[#262B3D] dark:bg-[#171A26] dark:text-[#9AA1AE]">
            <span className="font-bold uppercase tracking-wide">Accumulator · {legs.length} selections</span>
            <span>{now.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</span>
          </div>
          <ol className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
            {legs.map((l, i) => (
              <li key={l.matchId} className="flex items-center gap-2.5 px-3.5 py-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EEF1FE] font-odds text-[10px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] text-[#7A8291] dark:text-[#9AA1AE]">
                    {l.leagueName ? `${l.leagueName} · ` : ""}
                    {l.matchDate} {l.kickoffTime}
                  </div>
                  <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#12141C] dark:text-white">
                    <TeamBadge src={l.homeBadge} name={l.homeTeam} />
                    <span className="truncate">
                      {l.homeTeam} v {l.awayTeam}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#5A6270] dark:text-[#9AA1AE]">
                    {l.market}: <span className="font-bold text-[#374DF5] dark:text-[#6C7EFF]">{l.pick}</span>
                  </div>
                </div>
                <span className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                  {formatOdds(l.odds, oddsFmt)}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="preview-name" className="mb-1 block text-[11px] font-bold text-[#5A6270] dark:text-[#9AA1AE]">
              Ticket name (optional)
            </label>
            <input
              id="preview-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Weekend acca"
              maxLength={60}
              className="h-10 w-full rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] px-3 text-sm text-[#12141C] outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
            />
          </div>
          <StakeField stake={stake} setStake={setStake} id="preview-stake" />
        </div>

        <TicketTotals legs={legs} stake={stake} oddsFmt={oddsFmt} />

        <p className="text-[11px] leading-relaxed text-[#7A8291] dark:text-[#9AA1AE]">
          Odds are statistical estimates for analysis only and may move before kickoff. Your ticket is saved to My Tickets.
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-11 flex-1 rounded-xl border border-[#D6DCE6] text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
          >
            Edit selections
          </button>
          <button
            type="button"
            onClick={() => onConfirm(name.trim())}
            disabled={saving || legs.length === 0}
            className="flex h-11 flex-[2] items-center justify-center gap-2 rounded-xl bg-[#374DF5] text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? "Saving..." : "Confirm & Save Ticket"}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

export function TicketSavedDialog({ open, onViewTickets, onNewTicket }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true">
      <div className="fixed inset-0 bg-[#12141C]/55 backdrop-blur-[2px]" />
      <div className="relative z-10 w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-2xl ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAFBF1] text-[#0F9D58]">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-base font-extrabold text-[#12141C] dark:text-white">Your ticket has been saved</h3>
        <p className="mt-1 text-xs text-[#5A6270] dark:text-[#9AA1AE]">
          Track live scores and auto-settlement any time under <span className="font-bold">My Tickets</span>.
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onNewTicket}
            className="h-10 flex-1 rounded-xl border border-[#D6DCE6] text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
          >
            New ticket
          </button>
          <button
            type="button"
            onClick={onViewTickets}
            className="h-10 flex-1 rounded-xl bg-[#374DF5] text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
          >
            View My Tickets
          </button>
        </div>
      </div>
    </div>
  );
}
