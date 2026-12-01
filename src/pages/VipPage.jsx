import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Check, Crown, Plus, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSlip } from "../context/SlipContext.jsx";
import { apiFetch, formatOdds, peekApiCache } from "../lib/api.js";
import { EmptyState, LoadingList, OutcomeBadge } from "../components/UI.jsx";
import { TeamBadge } from "../components/ticket/OddsButton.jsx";
import { aiPickOption, legFromOption } from "../components/ticket/ticketUtils.js";

const VIP_ENDPOINT = "/api/matches?day=all&vip=1";

export default function VipPage() {
  const { user } = useAuth();
  const { toggleLeg, hasMatch } = useSlip();
  const oddsFmt = user?.oddsFormat || "decimal";

  const [matches, setMatches] = useState(() => peekApiCache(VIP_ENDPOINT)?.matches || []);
  const [loading, setLoading] = useState(() => !peekApiCache(VIP_ENDPOINT));

  useEffect(() => {
    apiFetch(VIP_ENDPOINT)
      .then((d) => setMatches(d.matches || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl bg-[#2C3EC4] p-5 text-white shadow-xs dark:bg-[#1E2A78]">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
          <Crown className="h-3.5 w-3.5 text-amber-300" /> High-Confidence AI Selections
        </div>
        <h1 className="mt-2 text-lg font-extrabold sm:text-xl">VIP Tips &amp; Edge Picks</h1>
        <p className="mt-1 text-xs text-indigo-100">
          Top-rated fixtures ≥ 78% model confidence backed by probability edge, form, and H2H consistency.
        </p>
      </div>

      {loading ? (
        <LoadingList rows={3} />
      ) : matches.length === 0 ? (
        <EmptyState icon={Crown} title="No VIP picks available" description="Check back shortly for the next curated slate." />
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2">
          {matches.map((m) => {
            const aiOpt = aiPickOption(m);
            const inSlip = hasMatch(m.id, aiOpt.pick);
            const selectable = m.state !== "finished" && Boolean(aiOpt.odd);
            return (
              <div key={m.id} className="sofa-card flex flex-col justify-between overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF4] px-4 py-2.5 text-xs dark:border-[#262B3D]">
                  <span className="truncate font-bold text-[#5A6270] dark:text-[#9AA1AE]">
                    {m.countryName} · {m.leagueName}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-odds text-[11px] text-[#8A92A0]">
                      {m.matchDate} {m.kickoffTime}
                    </span>
                    <OutcomeBadge outcome={m.outcome} />
                  </div>
                </div>

                <div className="p-4">
                  <Link
                    to={`/app/match/${m.id}?tab=analysis`}
                    state={{ from: "/app/vip", fromLabel: "VIP Tips" }}
                    className="flex items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <TeamBadge src={m.teamHomeBadge} name={m.homeTeam} size="md" />
                        <span className="truncate text-sm font-bold text-[#12141C] group-hover:text-[#374DF5] dark:text-white dark:group-hover:text-[#6C7EFF]">
                          {m.homeTeam}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <TeamBadge src={m.teamAwayBadge} name={m.awayTeam} size="md" />
                        <span className="truncate text-sm font-bold text-[#12141C] group-hover:text-[#374DF5] dark:text-white dark:group-hover:text-[#6C7EFF]">
                          {m.awayTeam}
                        </span>
                      </div>
                    </div>

                    {m.homeScore !== null && (
                      <div className="font-odds text-lg font-extrabold text-[#12141C] dark:text-white">
                        {m.homeScore} - {m.awayScore}
                      </div>
                    )}
                  </Link>

                  <p className="mt-2.5 text-xs leading-relaxed text-[#7A8291] dark:text-[#9AA1AE]">
                    {m.analysisSummary}
                  </p>

                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEFF4] pt-3 dark:border-[#262B3D]">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#EEF1FE] px-2.5 py-1 text-xs font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                        <Sparkles className="h-3.5 w-3.5" /> {m.aiPick}
                      </span>
                      <span className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                        {formatOdds(aiOpt.odd || m.aiOdds, oddsFmt)}
                      </span>
                      <span className="rounded bg-[#EAFBF1] px-1.5 py-0.5 font-odds text-xs font-bold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
                        {m.confidence}%
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Link
                        to={`/app/match/${m.id}?tab=analysis`}
                        state={{ from: "/app/vip", fromLabel: "VIP Tips" }}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-[#D6DCE6] px-3 text-xs font-bold text-[#12141C] hover:border-[#374DF5] hover:text-[#374DF5] dark:border-[#343A4F] dark:text-slate-200"
                      >
                        <BarChart3 className="h-3.5 w-3.5 text-[#374DF5]" />
                        Details
                      </Link>

                      {selectable && (
                        <button
                          type="button"
                          onClick={() => toggleLeg(legFromOption(m, aiOpt))}
                          className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-extrabold transition ${
                            inSlip
                              ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                              : "bg-[#374DF5] text-white hover:bg-[#2C3EC4]"
                          }`}
                        >
                          {inSlip ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                          {inSlip ? "In Slip" : "Add"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
