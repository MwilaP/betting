import { useEffect, useState } from "react";
import { Check, Flame, Plus, Sparkles, TrendingUp, Trophy } from "lucide-react";
import { apiFetch, formatOdds } from "../../lib/api.js";
import { BottomSheet, LoadingList } from "../UI.jsx";
import { TeamBadge } from "../ticket/OddsButton.jsx";

function TeamSummaryColumn({ name, badge, data, sideLabel }) {
  const act = data?.active || {};
  return (
    <div className="rounded-xl border border-[#E5E9F0] bg-[#F7F9FC] p-3 dark:border-[#2B3042] dark:bg-[#202434]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <TeamBadge src={badge} name={name} size="md" />
          <div className="min-w-0">
            <div className="truncate text-xs font-extrabold text-[#12141C] dark:text-white">{name}</div>
            <div className="text-[10px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">
              {sideLabel} · {act.played || 0} games
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-lg bg-white px-1.5 py-1.5 ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
          <div className="text-[9px] font-bold uppercase text-[#8A92A0]">Scored</div>
          <div className="font-odds text-xs font-extrabold text-[#374DF5] dark:text-[#6C7EFF]">
            {act.avgScored ?? 0}
          </div>
          <div className="font-odds text-[9px] text-[#8A92A0]">
            {act.minScored ?? 0}–{act.maxScored ?? 0}
          </div>
        </div>
        <div className="rounded-lg bg-white px-1.5 py-1.5 ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
          <div className="text-[9px] font-bold uppercase text-[#8A92A0]">1+ Goal</div>
          <div className="font-odds text-xs font-extrabold text-[#0F9D58] dark:text-emerald-400">
            {act.scored1PlusRate ?? 0}%
          </div>
          <div className="font-odds text-[9px] text-[#8A92A0]">O2.5: {act.over25Rate ?? 0}%</div>
        </div>
        <div className="rounded-lg bg-white px-1.5 py-1.5 ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
          <div className="text-[9px] font-bold uppercase text-[#8A92A0]">BTTS</div>
          <div className="font-odds text-xs font-extrabold text-[#12141C] dark:text-white">
            {act.bttsRate ?? 0}%
          </div>
          <div className="font-odds text-[9px] text-[#8A92A0]">Unb: {act.unbeatenRate ?? 0}%</div>
        </div>
      </div>

      {/* Window comparison: L3 vs L5 vs L10 */}
      <div className="mt-2 flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 font-odds text-[10px] text-[#5A6270] ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:text-[#9AA1AE] dark:ring-[#2B3042]">
        <span>L3 avg: <strong className="text-[#12141C] dark:text-white">{data?.l3?.avgScored ?? 0}</strong></span>
        <span>L5 avg: <strong className="text-[#12141C] dark:text-white">{data?.l5?.avgScored ?? 0}</strong></span>
        <span>L10 avg: <strong className="text-[#12141C] dark:text-white">{data?.l10?.avgScored ?? 0}</strong></span>
      </div>

      {Array.isArray(data?.recentMatches) && data.recentMatches.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {data.recentMatches.slice(0, 5).map((rm, idx) => {
            const pillColor =
              rm.result === "W"
                ? "bg-[#EAFBF1] text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400"
                : rm.result === "L"
                  ? "bg-[#FDECEC] text-[#D92D20] dark:bg-rose-500/15 dark:text-rose-400"
                  : "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#2A2F42] dark:text-[#9AA1AE]";
            return (
              <span
                key={`${rm.date}-${idx}`}
                title={`${rm.date} (${rm.venue}) vs ${rm.opponent}: ${rm.score}`}
                className={`rounded px-1.5 py-0.5 font-odds text-[10px] font-bold ${pillColor}`}
              >
                {rm.result} {rm.score}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MatchThresholdModal({
  matchId,
  open,
  onClose,
  legs = [],
  oddsFmt = "decimal",
  onToggleLeg,
}) {
  const [windowSize, setWindowSize] = useState(5);
  const [venue, setVenue] = useState("all");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !matchId) return;
    let active = true;
    setLoading(true);
    setError("");
    apiFetch(`/api/bet-builder/match/${encodeURIComponent(matchId)}?window=${windowSize}&venue=${venue}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || "Could not load match threshold breakdown.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, matchId, windowSize, venue]);

  const isLegSelected = (market, pick) =>
    legs.some((l) => String(l.matchId) === String(matchId) && l.market === market && l.pick === pick);

  const handlePickThreshold = (t) => {
    if (!data?.match || !t.odd) return;
    const m = data.match;
    onToggleLeg?.({
      matchId: String(m.id),
      leagueId: m.leagueId,
      leagueName: m.leagueName,
      countryName: m.countryName,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      homeBadge: m.teamHomeBadge,
      awayBadge: m.teamAwayBadge,
      matchDate: m.matchDate,
      kickoffTime: m.kickoffTime,
      market: t.market,
      pick: t.pick,
      odds: t.odd,
      confidence: Math.max(1, Math.min(99, Number(t.aiProb) || m.confidence || 50)),
      hitRate: t.hitRate,
      sampleSize: t.sampleSize,
    });
  };

  const title = data?.match
    ? `${data.match.homeTeam} vs ${data.match.awayTeam}`
    : "Team Stats & Betting Thresholds";

  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {/* Window & Venue Split Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-[#EDF1F6] p-1 dark:bg-[#242838]">
            {[3, 5, 10].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowSize(w)}
                className={`h-7 rounded-lg px-2.5 text-[11px] font-bold transition ${
                  windowSize === w
                    ? "bg-[#374DF5] text-white shadow-2xs"
                    : "text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:text-white"
                }`}
              >
                Last {w}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-xl bg-[#EDF1F6] p-1 dark:bg-[#242838]">
            {[
              { id: "all", label: "All Games" },
              { id: "split", label: "Home / Away Split" },
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setVenue(v.id)}
                className={`h-7 rounded-lg px-2.5 text-[11px] font-bold transition ${
                  venue === v.id
                    ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                    : "text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:text-white"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <LoadingList rows={3} />
        ) : error ? (
          <div className="rounded-xl bg-[#FDECEC] p-3 text-xs font-bold text-[#D92D20]">{error}</div>
        ) : data ? (
          <>
            {/* Independent Team Comparison */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <TeamSummaryColumn
                name={data.match.homeTeam}
                badge={data.match.teamHomeBadge}
                data={data.home}
                sideLabel="Home"
              />
              <TeamSummaryColumn
                name={data.match.awayTeam}
                badge={data.match.teamAwayBadge}
                data={data.away}
                sideLabel="Away"
              />
            </div>

            {/* Statistical Highlights (Clearly Distinguishing Historical Hit Rate vs AI Probability) */}
            {(data.recommendations?.mostConsistent || data.recommendations?.strongestAi || data.recommendations?.bestValue) && (
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  {
                    key: "consistent",
                    title: "Most Consistent (Hist.)",
                    icon: Trophy,
                    item: data.recommendations.mostConsistent,
                    badge: (it) => `${it.hitRate}% (${it.hits}/${it.sampleSize})`,
                    tone: "text-[#0F9D58] bg-[#EAFBF1] dark:bg-emerald-500/15 dark:text-emerald-400",
                  },
                  {
                    key: "ai",
                    title: "Top AI Prediction",
                    icon: Sparkles,
                    item: data.recommendations.strongestAi,
                    badge: (it) => `AI ${it.aiProb}%`,
                    tone: "text-[#374DF5] bg-[#EEF1FE] dark:bg-[#242B4D] dark:text-[#8090FF]",
                  },
                  {
                    key: "edge",
                    title: "Best Value Edge",
                    icon: Flame,
                    item: data.recommendations.bestValue,
                    badge: (it) => `+${it.valueEdge}% EV`,
                    tone: "text-amber-700 bg-amber-400/20 dark:text-amber-300",
                  },
                ]
                  .filter((x) => x.item)
                  .map(({ key, title: recTitle, icon: Icon, item, badge, tone }) => {
                    const selected = isLegSelected(item.market, item.pick);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handlePickThreshold(item)}
                        className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                          selected
                            ? "border-[#374DF5] bg-[#374DF5] text-white"
                            : "border-[#E5E9F0] bg-white hover:border-[#374DF5]/60 dark:border-[#2B3042] dark:bg-[#1B1E2B]"
                        }`}
                      >
                        <div className={`flex items-center gap-1 text-[10px] font-bold ${selected ? "text-indigo-100" : "text-[#7A8291]"}`}>
                          <Icon className="h-3 w-3" />
                          <span>{recTitle}</span>
                        </div>
                        <div className="mt-1 truncate text-xs font-extrabold">{item.label}</div>
                        <div className="mt-1.5 flex items-center justify-between gap-1">
                          <span className={`rounded px-1.5 py-0.5 font-odds text-[10px] font-extrabold ${selected ? "bg-white/20 text-white" : tone}`}>
                            {badge(item)}
                          </span>
                          <span className="font-odds text-xs font-extrabold">
                            {formatOdds(item.odd, oddsFmt)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            )}

            {/* Intelligent Betting Thresholds Comparison Table */}
            <div className="overflow-hidden rounded-xl border border-[#E5E9F0] dark:border-[#2B3042]">
              <div className="flex items-center justify-between border-b border-[#ECEFF4] bg-[#F7F9FC] px-3 py-2 text-[11px] font-extrabold text-[#12141C] dark:border-[#262B3D] dark:bg-[#171A26] dark:text-white">
                <span className="inline-flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-[#374DF5]" />
                  Betting Thresholds: Historical Hit Rate vs AI Prediction
                </span>
              </div>

              <div className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
                {data.thresholds.map((t) => {
                  const selected = isLegSelected(t.market, t.pick);
                  const strongHist = t.hitRate >= 70;
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 bg-white px-3 py-2.5 dark:bg-[#1B1E2B]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-[#12141C] dark:text-white">
                          {t.label}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-odds text-[10px]">
                          <span
                            className={`rounded px-1.5 py-0.2 font-extrabold ${
                              strongHist
                                ? "bg-[#EAFBF1] text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400"
                                : "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]"
                            }`}
                          >
                            Hist: {t.hitRate}% ({t.hits}/{t.sampleSize})
                          </span>
                          {t.aiProb > 0 && (
                            <span className="rounded bg-[#EEF1FE] px-1.5 py-0.2 font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                              AI: {t.aiProb}%
                            </span>
                          )}
                          {t.valueEdge !== null && t.valueEdge > 0 && (
                            <span className="rounded bg-amber-400/20 px-1.5 py-0.2 font-extrabold text-amber-700 dark:text-amber-300">
                              +{t.valueEdge}% EV
                            </span>
                          )}
                        </div>
                      </div>

                      {t.odd ? (
                        <button
                          type="button"
                          onClick={() => handlePickThreshold(t)}
                          className={`inline-flex h-9 min-w-[74px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2.5 font-odds text-xs font-extrabold transition ${
                            selected
                              ? "border-[#374DF5] bg-[#374DF5] text-white"
                              : "border-[#DCE2EC] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                          }`}
                        >
                          <span>{formatOdds(t.odd, oddsFmt)}</span>
                          {selected ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5 text-[#374DF5]" />}
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-[#9AA1AE]">N/A</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="text-[10px] leading-relaxed text-[#8A92A0]">
              Historical hit rate reflects actual recent results ({windowSize}-match window) and is shown separately from the AI model&apos;s forward probability estimate. Neither guarantees future match outcomes.
            </p>
          </>
        ) : null}
      </div>
    </BottomSheet>
  );
}
