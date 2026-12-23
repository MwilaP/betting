import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  BarChart3,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Sparkles,
  Ticket,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiFetch, formatOdds, peekApiCache } from "../lib/api.js";
import { ConfirmDialog, EmptyState, LoadingList, OutcomeBadge } from "../components/UI.jsx";

function computeClientPerformance(tickets) {
  let wonCount = 0, lostCount = 0, pushCount = 0, pendingCount = 0;
  let settledStaked = 0, settledReturn = 0, pendingStake = 0;
  let winningOddsSum = 0, allOddsSum = 0;
  const marketMap = new Map();
  const strategyMap = new Map();

  for (const t of tickets) {
    const stake = Number(t.stake) || 0;
    const odds = Number(t.totalOdds) || 1;
    allOddsSum += odds;

    if (t.status === "won") {
      wonCount++;
      settledStaked += stake;
      settledReturn += Number(t.potentialPayout) || stake * odds;
      winningOddsSum += odds;
    } else if (t.status === "lost") {
      lostCount++;
      settledStaked += stake;
    } else if (t.status === "push") {
      pushCount++;
      settledStaked += stake;
      settledReturn += stake;
    } else {
      pendingCount++;
      pendingStake += stake;
    }

    for (const leg of t.legs || []) {
      const stratKey = leg.strategyId || leg.strategyName;
      if (stratKey) {
        const sCur = strategyMap.get(stratKey) || {
          strategyId: leg.strategyId || "",
          strategyName: leg.strategyName || stratKey,
          won: 0,
          lost: 0,
          pending: 0,
          total: 0,
          unitProfit: 0,
        };
        sCur.total++;
        if (leg.outcome === "won") {
          sCur.won++;
          sCur.unitProfit += (Number(leg.odds) || 1) - 1;
        } else if (leg.outcome === "lost") {
          sCur.lost++;
          sCur.unitProfit -= 1;
        } else if (leg.outcome === "pending") {
          sCur.pending++;
        }
        strategyMap.set(stratKey, sCur);
      }

      if (leg.outcome !== "won" && leg.outcome !== "lost") continue;
      const key = leg.market || "1X2";
      const cur = marketMap.get(key) || { market: key, won: 0, lost: 0, total: 0 };
      cur.total++;
      if (leg.outcome === "won") cur.won++;
      else cur.lost++;
      marketMap.set(key, cur);
    }
  }

  const decisions = wonCount + lostCount;
  const winRate = decisions > 0 ? Math.round((wonCount / decisions) * 100) : null;
  const netProfit = Number((settledReturn - settledStaked).toFixed(2));
  const roi = settledStaked > 0 ? Number(((netProfit / settledStaked) * 100).toFixed(1)) : null;
  const avgWinningOdds = wonCount > 0
    ? Number((winningOddsSum / wonCount).toFixed(2))
    : tickets.length > 0
      ? Number((allOddsSum / tickets.length).toFixed(2))
      : null;

  const marketBreakdown = [...marketMap.values()]
    .map((m) => ({ ...m, hitRate: Math.round((m.won / m.total) * 100) }))
    .sort((a, b) => b.hitRate - a.hitRate || b.won - a.won);

  const strategyBreakdown = [...strategyMap.values()]
    .map((s) => {
      const settled = s.won + s.lost;
      return {
        strategyId: s.strategyId,
        strategyName: s.strategyName,
        won: s.won,
        lost: s.lost,
        pending: s.pending,
        total: s.total,
        hitRate: settled > 0 ? Math.round((s.won / settled) * 100) : null,
        unitRoi: settled > 0 ? Number(((s.unitProfit / settled) * 100).toFixed(1)) : null,
      };
    })
    .sort((a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1) || b.total - a.total);

  return {
    totalTickets: tickets.length,
    wonCount,
    lostCount,
    pushCount,
    pendingCount,
    winRate,
    settledStaked,
    settledReturn,
    pendingStake,
    netProfit,
    roi,
    avgWinningOdds,
    hasWonTickets: wonCount > 0,
    bestMarket: marketBreakdown[0] || null,
    marketBreakdown,
    strategyBreakdown,
  };
}

export default function TicketsPage() {
  const { user, pushToast } = useAuth();
  const oddsFmt = user?.oddsFormat || "decimal";

  const [tickets, setTickets] = useState(() => peekApiCache("/api/tickets")?.tickets || []);
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState({});
  const [showMarkets, setShowMarkets] = useState(false);
  const [loading, setLoading] = useState(() => !peekApiCache("/api/tickets"));
  const [loadError, setLoadError] = useState("");
  const [syncStatus, setSyncStatus] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadTickets = () => {
    setLoadError("");
    if (!peekApiCache("/api/tickets")) setLoading(true);
    apiFetch("/api/tickets")
      .then((d) => {
        setTickets(d.tickets || []);
        if (d.sync && (d.sync.updatedTickets > 0 || d.sync.updatedLegs > 0)) {
          const msg = `Auto-settled ${d.sync.updatedLegs} leg(s) across ${d.sync.updatedTickets || 1} ticket(s)`;
          setSyncStatus(msg);
          pushToast(`${msg}!`);
        }
      })
      .catch((e) => {
        const msg = e.message || "Failed to load tickets";
        setLoadError(msg);
        pushToast(msg, "error");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const handleManualSync = async () => {
    setSyncing(true);
    setLoadError("");
    try {
      const d = await apiFetch("/api/tickets/sync", { method: "POST" });
      setTickets(d.tickets || []);
      const { updatedTickets = 0, updatedLegs = 0 } = d.sync || {};
      const msg =
        updatedLegs > 0 || updatedTickets > 0
          ? `Synced just now · ${updatedLegs} leg(s) settled`
          : "Synced just now · All scores up to date";
      setSyncStatus(msg);
      pushToast(msg, updatedLegs > 0 ? "success" : "info");
    } catch (err) {
      const msg = err.message || "Could not sync live scores.";
      setSyncStatus(`Sync failed: ${msg}`);
      pushToast(msg, "error");
    } finally {
      setSyncing(false);
    }
  };

  const perf = useMemo(() => computeClientPerformance(tickets), [tickets]);
  const filtered = tickets.filter((t) => (filter === "all" ? true : t.status === filter));

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/tickets/${deleteTarget.id}`, { method: "DELETE" });
      setTickets((prev) => prev.filter((t) => t.id !== deleteTarget.id));
      pushToast("Ticket deleted.");
      setDeleteTarget(null);
    } catch (err) {
      pushToast(err.message || "Could not delete ticket.", "error");
    } finally {
      setDeleting(false);
    }
  };

  const counts = {
    all: tickets.length,
    pending: perf.pendingCount,
    won: perf.wonCount,
    lost: perf.lostCount,
    ...(perf.pushCount > 0 ? { push: perf.pushCount } : {}),
  };

  return (
    <div className="space-y-4">
      <div className="sofa-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h1 className="text-base font-extrabold text-[#12141C] sm:text-lg dark:text-white">My Tickets</h1>
          <p className="text-xs text-[#7A8291] dark:text-[#9AA1AE]">
            Auto-settled against live match results with bankroll &amp; ROI tracking
          </p>
          {syncStatus && (
            <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#EEF1FE] px-2.5 py-0.5 text-[11px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
              {syncStatus}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {tickets.length > 0 && (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D6DCE6] bg-white px-3.5 text-xs font-bold text-[#374DF5] hover:bg-[#F3F5F9] disabled:opacity-50 dark:border-[#343A4F] dark:bg-[#242838] dark:text-[#6C7EFF]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Scores"}
            </button>
          )}
          <Link
            to="/app/generator"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#374DF5] px-4 text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
          >
            <Sparkles className="h-3.5 w-3.5" /> New Ticket
          </Link>
        </div>
      </div>

      {/* SofaScore Performance & Bankroll Card */}
      {tickets.length > 0 && (
        <section className="sofa-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#ECEFF4] px-4 py-3 dark:border-[#262B3D]">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
              <BarChart3 className="h-4 w-4 text-[#374DF5] dark:text-[#6C7EFF]" />
              Performance &amp; Bankroll Overview
            </div>
            {perf.marketBreakdown.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMarkets((s) => !s)}
                className="text-xs font-bold text-[#374DF5] hover:underline dark:text-[#6C7EFF]"
              >
                {showMarkets ? "Hide markets" : "Market breakdown"}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-px bg-[#ECEFF4] sm:grid-cols-4 dark:bg-[#262B3D]">
            <div className="bg-white p-3.5 dark:bg-[#1B1E2B]">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">
                <Award className="h-3.5 w-3.5 text-[#374DF5]" /> Win Rate
              </div>
              <div className="mt-1 font-odds text-xl font-extrabold text-[#12141C] dark:text-white">
                {perf.winRate !== null ? `${perf.winRate}%` : "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                {perf.wonCount}W · {perf.lostCount}L · {perf.pendingCount} Open
              </div>
            </div>

            <div className="bg-white p-3.5 dark:bg-[#1B1E2B]">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">
                <Wallet className="h-3.5 w-3.5 text-[#374DF5]" /> Net Profit / ROI
              </div>
              <div
                className={`mt-1 font-odds text-xl font-extrabold ${
                  perf.settledStaked === 0
                    ? "text-[#12141C] dark:text-white"
                    : perf.netProfit >= 0
                      ? "text-[#0F9D58] dark:text-emerald-400"
                      : "text-[#D92D20] dark:text-rose-400"
                }`}
              >
                {perf.settledStaked === 0
                  ? "$0.00"
                  : `${perf.netProfit >= 0 ? "+" : "-"}$${Math.abs(perf.netProfit).toFixed(2)}`}
              </div>
              <div className="mt-0.5 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                {perf.roi !== null
                  ? `${perf.roi >= 0 ? "+" : ""}${perf.roi}% ROI on $${perf.settledStaked.toFixed(0)}`
                  : `$${perf.pendingStake.toFixed(2)} active stake`}
              </div>
            </div>

            <div className="bg-white p-3.5 dark:bg-[#1B1E2B]">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">
                <TrendingUp className="h-3.5 w-3.5 text-[#374DF5]" />
                {perf.hasWonTickets ? "Avg Win Odds" : "Avg Ticket Odds"}
              </div>
              <div className="mt-1 font-odds text-xl font-extrabold text-[#374DF5] dark:text-[#6C7EFF]">
                {perf.avgWinningOdds ? formatOdds(perf.avgWinningOdds, oddsFmt) : "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                {perf.pendingCount > 0 ? `$${perf.pendingStake.toFixed(2)} in play` : `${perf.totalTickets} total tickets`}
              </div>
            </div>

            <div className="bg-white p-3.5 dark:bg-[#1B1E2B]">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7A8291] dark:text-[#9AA1AE]">
                <Sparkles className="h-3.5 w-3.5 text-[#374DF5]" /> Top Market
              </div>
              <div className="mt-1 truncate text-base font-extrabold text-[#12141C] dark:text-white">
                {perf.bestMarket ? perf.bestMarket.market : "Pending"}
              </div>
              <div className="mt-0.5 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                {perf.bestMarket
                  ? `${perf.bestMarket.hitRate}% legs hit (${perf.bestMarket.won}/${perf.bestMarket.total})`
                  : "Settles automatically"}
              </div>
            </div>
          </div>

          {perf.strategyBreakdown?.length > 0 && (
            <div className="border-t border-[#ECEFF4] bg-[#F7F9FC] px-4 py-3 dark:border-[#262B3D] dark:bg-[#161925]">
              <div className="mb-2 text-[11px] font-extrabold uppercase tracking-wide text-[#7A8291] dark:text-[#9AA1AE]">
                Strategy Live Forward Performance
              </div>
              <div className="flex flex-wrap gap-2">
                {perf.strategyBreakdown.map((sb) => (
                  <div
                    key={sb.strategyName}
                    className="rounded-xl border border-[#DCE2EC] bg-white px-3 py-1.5 text-xs dark:border-[#2B3042] dark:bg-[#1B1E2B]"
                  >
                    <span className="font-extrabold text-[#12141C] dark:text-white">{sb.strategyName}</span>
                    <span className="ml-2 font-odds text-[11px] font-bold text-[#374DF5]">
                      {sb.won}W-{sb.lost}L ({sb.pending} open)
                      {sb.hitRate !== null ? ` · ${sb.hitRate}%` : ""}
                      {sb.unitRoi !== null ? ` · ${sb.unitRoi >= 0 ? "+" : ""}${sb.unitRoi}% ROI` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {showMarkets && perf.marketBreakdown.length > 0 && (
            <div className="space-y-2 border-t border-[#ECEFF4] bg-[#F7F9FC] px-4 py-3 dark:border-[#262B3D] dark:bg-[#161925]">
              {perf.marketBreakdown.map((m) => (
                <div key={m.market} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#12141C] dark:text-white">{m.market}</span>
                    <span className="font-odds text-[#5A6270] dark:text-[#9AA1AE]">
                      {m.won}/{m.total} legs won ({m.hitRate}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DCE2EC] dark:bg-[#242838]">
                    <div style={{ width: `${m.hitRate}%` }} className="h-full bg-[#374DF5]" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SofaScore Status Filter Pills */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {Object.entries(counts).map(([st, cnt]) => {
          const active = filter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold capitalize transition ${
                active
                  ? "bg-[#12141C] text-white dark:bg-white dark:text-[#12141C]"
                  : "bg-white text-[#5A6270] ring-1 ring-[#E5E9F0] hover:text-[#12141C] dark:bg-[#1B1E2B] dark:text-[#9AA1AE] dark:ring-[#2B3042]"
              }`}
            >
              <span>{st}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 font-odds text-[10px] ${
                  active ? "bg-white/20" : "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838]"
                }`}
              >
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <LoadingList rows={3} />
      ) : loadError && tickets.length === 0 ? (
        <EmptyState
          icon={Ticket}
          title="Could not load tickets"
          description={loadError}
          action={
            <button
              type="button"
              onClick={loadTickets}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[#374DF5] px-4 text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Ticket}
          title={tickets.length === 0 ? "No saved tickets yet" : `No ${filter} tickets`}
          description={
            tickets.length === 0
              ? "Tap any match odds in Scores or open Ticket Builder to create your first accumulator."
              : "Switch the status filter above to view your other saved tickets."
          }
          action={
            tickets.length === 0 ? (
              <Link
                to="/app/generator"
                className="inline-flex h-9 items-center gap-2 rounded-full bg-[#374DF5] px-4 text-xs font-extrabold text-white hover:bg-[#2C3EC4]"
              >
                <Sparkles className="h-3.5 w-3.5" /> Open Ticket Builder
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((t) => {
            const isOpen = expanded[t.id] ?? (t.status === "pending");
            const payoutLabel =
              t.status === "won"
                ? `Won $${t.potentialPayout.toFixed(2)}`
                : t.status === "lost"
                  ? "Settled $0.00"
                  : t.status === "push"
                    ? `Refunded $${t.stake.toFixed(2)}`
                    : `Est. $${t.potentialPayout.toFixed(2)}`;

            return (
              <div key={t.id} className="sofa-card overflow-hidden">
                <div className="flex items-center justify-between gap-3 p-4">
                  <button
                    type="button"
                    onClick={() => setExpanded((e) => ({ ...e, [t.id]: !isOpen }))}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[#374DF5]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#8A92A0]" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-extrabold text-[#12141C] dark:text-white">{t.name}</span>
                        <OutcomeBadge outcome={t.status} />
                      </div>
                      <div className="mt-0.5 text-xs text-[#7A8291] dark:text-[#9AA1AE]">
                        {t.legs.length} {t.legs.length === 1 ? "leg" : "legs"} · Stake ${t.stake.toFixed(2)} · Odds{" "}
                        <span className="font-odds font-bold text-[#12141C] dark:text-white">
                          {formatOdds(t.totalOdds, oddsFmt)}
                        </span>{" "}
                        ·{" "}
                        <span
                          className={`font-odds font-bold ${
                            t.status === "lost"
                              ? "text-[#D92D20]"
                              : t.status === "won"
                                ? "text-[#0F9D58] dark:text-emerald-400"
                                : "text-[#374DF5] dark:text-[#6C7EFF]"
                          }`}
                        >
                          {payoutLabel}
                        </span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(t)}
                    aria-label={`Delete ${t.name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8A92A0] hover:bg-[#FDECEC] hover:text-[#D92D20]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {isOpen && (
                  <div className="divide-y divide-[#ECEFF4] border-t border-[#ECEFF4] bg-[#F8FAFD] dark:divide-[#262B3D] dark:border-[#262B3D] dark:bg-[#161925]">
                    {t.legs.map((leg) => {
                      const hasScore =
                        leg.homeScore !== null &&
                        leg.homeScore !== undefined &&
                        leg.awayScore !== null &&
                        leg.awayScore !== undefined;
                      const isLive = leg.matchState === "live";
                      const linkMatchId =
                        leg.resolvedMatchId || (leg.matchDate && leg.matchDate >= "2026-12-20" ? leg.matchId : null);
                      const rowBody = (
                        <>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-bold text-[#12141C] dark:text-white">
                                {leg.homeTeam} vs {leg.awayTeam}
                              </span>
                              {hasScore && (
                                <span className="shrink-0 rounded bg-[#EEF1FE] px-1.5 py-0.5 font-odds text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                                  {leg.homeScore} - {leg.awayScore}
                                </span>
                              )}
                              {isLive && (
                                <span className="inline-flex shrink-0 items-center gap-1 font-odds text-[10px] font-bold text-[#D92D20]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#D92D20] animate-pulse" />
                                  {leg.liveStatus || "LIVE"}
                                </span>
                              )}
                              {!linkMatchId && (
                                <span className="shrink-0 rounded bg-[#EDF1F6] px-1.5 py-0.5 text-[10px] font-bold text-[#7A8291] dark:bg-[#242838] dark:text-[#9AA1AE]">
                                  Archived
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[#7A8291] dark:text-[#9AA1AE]">
                              {leg.leagueName ? `${leg.leagueName} · ` : ""}
                              {leg.matchDate ? `${leg.matchDate} ${leg.kickoffTime || ""} · ` : ""}
                              <span className="font-bold text-[#374DF5] dark:text-[#6C7EFF]">
                                {leg.market}: {leg.pick}
                              </span>
                              {leg.strategyName && (
                                <span className="ml-1.5 rounded bg-[#EEF1FE] px-1.5 py-0.2 font-odds text-[10px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                                  {leg.strategyName}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">
                              {formatOdds(leg.odds, oddsFmt)}
                            </span>
                            <OutcomeBadge outcome={leg.outcome} />
                          </div>
                        </>
                      );

                      return linkMatchId ? (
                        <Link
                          key={leg.id}
                          to={`/app/match/${linkMatchId}?tab=analysis`}
                          state={{ from: "/app/tickets", fromLabel: "My Tickets" }}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-xs transition hover:bg-[#EEF1FE]/60 dark:hover:bg-[#222636]"
                        >
                          {rowBody}
                        </Link>
                      ) : (
                        <div
                          key={leg.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                        >
                          {rowBody}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        destructive
        confirmLabel="Delete Ticket"
        title="Delete saved ticket?"
        message={`Are you sure you want to permanently remove "${deleteTarget?.name || ""}"? This cannot be undone.`}
      />
    </div>
  );
}
