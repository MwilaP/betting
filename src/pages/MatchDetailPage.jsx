import { useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSlip } from "../context/SlipContext.jsx";
import { apiFetch, formatOdds, peekApiCache } from "../lib/api.js";
import { EmptyState, LoadingList, OutcomeBadge, ProbabilityBar } from "../components/UI.jsx";
import { TeamBadge } from "../components/ticket/OddsButton.jsx";
import { aiPickOption, rowOptions } from "../components/ticket/ticketUtils.js";

const TABS = [
  { id: "analysis", label: "Details & AI" },
  { id: "odds", label: "Odds" },
  { id: "timeline", label: "Incidents" },
  { id: "stats", label: "Statistics" },
  { id: "standings", label: "Standings" },
  { id: "h2h", label: "H2H" },
  { id: "lineups", label: "Lineups" },
];

function FormPill({ res }) {
  const styles =
    res === "W"
      ? "bg-[#0F9D58] text-white"
      : res === "L"
        ? "bg-[#D92D20] text-white"
        : "bg-[#8A92A0] text-white";
  return (
    <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-odds text-[10px] font-extrabold ${styles}`}>
      {res}
    </span>
  );
}

function ProbGroupCard({ title, items }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="rounded-xl bg-[#F3F5F9] p-3.5 dark:bg-[#242838]">
      <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-[#7A8291] dark:text-[#9AA1AE]">
        {title}
      </div>
      <div className="space-y-2.5">
        {items.map((it) => {
          const strong = it.value >= 60;
          const medium = it.value >= 40 && it.value < 60;
          return (
            <div key={it.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-semibold text-[#12141C] dark:text-[#F3F5F9]">{it.label}</span>
                <span
                  className={`font-odds font-extrabold ${
                    strong ? "text-[#374DF5] dark:text-[#6C7EFF]" : "text-[#5A6270] dark:text-[#9AA1AE]"
                  }`}
                >
                  {it.value}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DCE2EC] dark:bg-[#171A26]">
                <div
                  style={{ width: `${Math.max(2, it.value)}%` }}
                  className={`h-full rounded-full transition-all ${
                    strong ? "bg-[#374DF5] dark:bg-[#5E72FF]" : medium ? "bg-[#374DF5]/65" : "bg-[#9AA1AE]"
                  }`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TeamFormCard({ teamName, badge, formObj, standing, isHome }) {
  const f = formObj || { played: 0, form: [], avgScored: 0, avgConceded: 0, over25Pct: 0, bttsPct: 0, matches: [] };
  return (
    <div className="sofa-card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF4] px-4 py-3 dark:border-[#262B3D]">
        <div className="flex min-w-0 items-center gap-2">
          <TeamBadge src={badge} name={teamName} size="md" />
          <span className="truncate text-xs font-extrabold text-[#12141C] dark:text-white">{teamName}</span>
        </div>
        <span className="shrink-0 rounded-full bg-[#EDF1F6] px-2 py-0.5 text-[10px] font-bold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
          {isHome ? "Home Form" : "Away Form"}
        </span>
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {f.form.length > 0 ? (
              f.form.map((r, i) => <FormPill key={i} res={r} />)
            ) : (
              <span className="text-xs text-[#8A92A0]">No recent form logged</span>
            )}
          </div>
          {standing?.position && (
            <span className="rounded-full bg-[#EEF1FE] px-2.5 py-0.5 font-odds text-[11px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
              #{standing.position} · {standing.points} pts
            </span>
          )}
        </div>

        {standing && (
          <div className="flex items-center justify-between rounded-lg bg-[#F3F5F9] px-3 py-1.5 text-[11px] dark:bg-[#242838]">
            <span className="text-[#7A8291] dark:text-[#9AA1AE]">
              {isHome ? "Home League Record" : "Away League Record"}
            </span>
            <span className="font-odds font-bold text-[#12141C] dark:text-white">
              {isHome ? `${standing.homeRecord} (${standing.homeGoals})` : `${standing.awayRecord} (${standing.awayGoals})`}
            </span>
          </div>
        )}

        {f.played > 0 && (
          <div className="grid grid-cols-4 gap-1.5 text-center">
            <div className="rounded-lg bg-[#F3F5F9] px-1.5 py-2 dark:bg-[#242838]">
              <div className="text-[9px] font-bold uppercase text-[#8A92A0]">GF/G</div>
              <div className="font-odds text-xs font-extrabold text-[#374DF5] dark:text-[#6C7EFF]">{f.avgScored}</div>
            </div>
            <div className="rounded-lg bg-[#F3F5F9] px-1.5 py-2 dark:bg-[#242838]">
              <div className="text-[9px] font-bold uppercase text-[#8A92A0]">GA/G</div>
              <div className="font-odds text-xs font-extrabold text-[#12141C] dark:text-white">{f.avgConceded}</div>
            </div>
            <div className="rounded-lg bg-[#F3F5F9] px-1.5 py-2 dark:bg-[#242838]">
              <div className="text-[9px] font-bold uppercase text-[#8A92A0]">O2.5</div>
              <div className="font-odds text-xs font-extrabold text-[#12141C] dark:text-white">{f.over25Pct}%</div>
            </div>
            <div className="rounded-lg bg-[#F3F5F9] px-1.5 py-2 dark:bg-[#242838]">
              <div className="text-[9px] font-bold uppercase text-[#8A92A0]">BTTS</div>
              <div className="font-odds text-xs font-extrabold text-[#12141C] dark:text-white">{f.bttsPct}%</div>
            </div>
          </div>
        )}

        {f.matches.length > 0 && (
          <div className="divide-y divide-[#ECEFF4] border-t border-[#ECEFF4] pt-1 dark:divide-[#262B3D] dark:border-[#262B3D]">
            {f.matches.map((m, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 py-1.5 text-[11px]">
                <div className="min-w-0 truncate">
                  <span className="mr-1.5 rounded bg-[#EDF1F6] px-1 py-0.5 font-odds text-[9px] font-bold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
                    {m.venue}
                  </span>
                  <span className="font-medium text-[#12141C] dark:text-[#E5E9F0]">vs {m.opponent}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="font-odds font-bold text-[#12141C] dark:text-white">{m.score}</span>
                  <FormPill res={m.result} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EventBadge({ event }) {
  if (event.type === "goal") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#0F9D58] px-2 py-0.5 font-odds text-[10px] font-extrabold text-white">
        ⚽ {event.score || "GOAL"}
      </span>
    );
  }
  if (event.type === "card") {
    const color =
      event.cardType === "red"
        ? "bg-[#D92D20]"
        : event.cardType === "second-yellow"
          ? "bg-gradient-to-br from-amber-400 to-[#D92D20]"
          : "bg-amber-400";
    return <span className={`inline-block h-3.5 w-2.5 shrink-0 rounded-[2px] ${color}`} aria-label={event.cardType} />;
  }
  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EDF1F6] text-[11px] font-bold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
      ⇄
    </span>
  );
}

function EventContent({ event, align = "left" }) {
  const right = align === "right";
  return (
    <div className={`min-w-0 ${right ? "text-right" : "text-left"}`}>
      <div className={`flex items-center gap-1.5 ${right ? "flex-row-reverse" : ""}`}>
        <EventBadge event={event} />
        {event.type === "sub" && event.playerIn && event.playerOut ? (
          <div className="min-w-0 text-xs">
            <div className="inline-flex items-center gap-0.5 font-bold text-[#0F9D58] dark:text-emerald-400">
              <ArrowUpRight className="h-3 w-3 shrink-0" />
              <span className="truncate">{event.playerIn}</span>
            </div>
            <div className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] text-[#D92D20] dark:text-rose-400">
              <ArrowDownLeft className="h-3 w-3 shrink-0" />
              <span className="truncate">{event.playerOut}</span>
            </div>
          </div>
        ) : (
          <span className="truncate text-xs font-bold text-[#12141C] dark:text-white">{event.player}</span>
        )}
      </div>
      {(event.assist || event.detail) && (
        <div className="mt-0.5 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
          {event.detail ? `${event.detail}${event.assist ? " · " : ""}` : ""}
          {event.assist ? `Assist: ${event.assist}` : ""}
        </div>
      )}
    </div>
  );
}

/**
 * SofaScore Dual-Sided Center-Split Stat Bar (Home Cobalt #374DF5 vs Away Emerald #0F9D58).
 */
function SofaStatRow({ stat }) {
  const parseNum = (v) => {
    const m = /-?\d+(?:\.\d+)?/.exec(String(v || ""));
    return m ? Math.abs(Number(m[0])) : 0;
  };
  const hNum = parseNum(stat.home);
  const aNum = parseNum(stat.away);
  const total = hNum + aNum || 1;
  const hPct = Math.round((hNum / total) * 100);
  const aPct = 100 - hPct;
  const homeLeads = hNum > aNum;
  const awayLeads = aNum > hNum;

  return (
    <div className="space-y-1.5 py-2.5">
      <div className="flex items-center justify-between text-xs">
        <span
          className={`rounded-md px-1.5 py-0.5 font-odds font-extrabold ${
            homeLeads
              ? "bg-[#EEF1FE] text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]"
              : "text-[#12141C] dark:text-[#E5E9F0]"
          }`}
        >
          {stat.home}
        </span>
        <span className="text-xs font-semibold text-[#5A6270] dark:text-[#9AA1AE]">{stat.label}</span>
        <span
          className={`rounded-md px-1.5 py-0.5 font-odds font-extrabold ${
            awayLeads
              ? "bg-[#EAFBF1] text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400"
              : "text-[#12141C] dark:text-[#E5E9F0]"
          }`}
        >
          {stat.away}
        </span>
      </div>

      {/* Dual center-radiating SofaScore comparison bar */}
      <div className="grid grid-cols-2 gap-1">
        <div className="flex h-1.5 justify-end overflow-hidden rounded-l-full bg-[#EDF1F6] dark:bg-[#242838]">
          <div
            style={{ width: `${hPct}%` }}
            className={`h-full rounded-l-full transition-all ${
              homeLeads ? "bg-[#374DF5] dark:bg-[#5E72FF]" : "bg-[#9AA1AE]"
            }`}
          />
        </div>
        <div className="flex h-1.5 justify-start overflow-hidden rounded-r-full bg-[#EDF1F6] dark:bg-[#242838]">
          <div
            style={{ width: `${aPct}%` }}
            className={`h-full rounded-r-full transition-all ${
              awayLeads ? "bg-[#0F9D58] dark:bg-emerald-400" : "bg-[#9AA1AE]"
            }`}
          />
        </div>
      </div>
    </div>
  );
}

export default function MatchDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, pushToast } = useAuth();
  const { legs, toggleLeg, removeLeg, hasMatch, totalOdds, setOpen } = useSlip();

  const backTo = location.state?.from || "/app";
  const backLabel = location.state?.fromLabel || "Matches";

  const requestedTab = searchParams.get("tab");
  const initialTab = TABS.some((t) => t.id === requestedTab) ? requestedTab : "analysis";

  const endpoint = `/api/matches/${id}`;
  const [match, setMatch] = useState(() => peekApiCache(endpoint)?.match || null);
  const [tab, setTab] = useState(initialTab);
  const [loading, setLoading] = useState(() => !peekApiCache(endpoint)?.match);
  const [error, setError] = useState("");

  const oddsFmt = user?.oddsFormat || "decimal";

  useEffect(() => {
    const qTab = searchParams.get("tab");
    if (qTab && TABS.some((t) => t.id === qTab)) {
      setTab(qTab);
    }
  }, [searchParams]);

  const changeTab = (nextId) => {
    setTab(nextId);
    setSearchParams({ tab: nextId }, { replace: true, state: location.state });
  };

  useEffect(() => {
    const cached = peekApiCache(endpoint)?.match;
    if (cached) {
      setMatch(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");
    apiFetch(endpoint)
      .then((d) => setMatch(d.match))
      .catch((e) => {
        if (!cached) setError(e.message || "Failed to load match.");
      })
      .finally(() => setLoading(false));
  }, [endpoint]);

  if (loading) return <LoadingList rows={4} />;
  if (error || !match) {
    return (
      <div className="space-y-4">
        <Link
          to={backTo}
          state={{ restoreScroll: true }}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#374DF5] dark:text-[#6C7EFF]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to {backLabel}
        </Link>
        <div className="sofa-card p-5 text-sm font-medium text-[#D92D20]">{error || "Match not found."}</div>
      </div>
    );
  }

  const isClosed = match.state === "finished";
  const canSelectOdds = !isClosed;

  const normalizeMarketName = (m) => {
    if (m === "Goals Over/Under") return "Over/Under";
    if (m === "Both Teams To Score") return "BTTS";
    return m;
  };

  const pickOption = (market, label, value, prob) => {
    if (!canSelectOdds) {
      pushToast?.("Markets are closed because this match has already finished.", "info");
      return;
    }
    if (!value || !(Number(value) > 1)) return;
    const normMarket = normalizeMarketName(market);
    toggleLeg({
      matchId: String(match.id),
      leagueId: match.leagueId,
      leagueName: match.leagueName,
      countryName: match.countryName,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      homeBadge: match.teamHomeBadge,
      awayBadge: match.teamAwayBadge,
      matchDate: match.matchDate,
      kickoffTime: match.kickoffTime,
      market: normMarket,
      pick: label,
      odds: Number(value),
      confidence: Math.max(1, Math.min(99, Number(prob) || match.confidence)),
    });
  };

  const events = Array.isArray(match.events) ? match.events : [];
  const firstHalfEvents = events.filter((e) => (e.sortMinute ?? 0) <= 45.99);
  const secondHalfEvents = events.filter((e) => (e.sortMinute ?? 0) > 45.99);
  const hasHalftime = match.halftimeHomeScore !== null && match.halftimeAwayScore !== null;

  const aiOpt = aiPickOption(match);
  const aiInSlip = hasMatch(match.id, aiOpt.pick, aiOpt.market);
  const currentMatchLeg = legs.find((l) => String(l.matchId) === String(match.id)) || null;
  const x2Opts = rowOptions(match, "x2", "2.5");
  const analysis = match.analysis || null;
  const h2hSummary = analysis?.h2hSummary || null;

  return (
    <div className="space-y-3">
      {/* SofaScore Top Breadcrumb + Origin-Aware Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={backTo}
          state={{ restoreScroll: true }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-bold text-[#12141C] shadow-2xs ring-1 ring-[#E5E9F0] hover:text-[#374DF5] dark:bg-[#1B1E2B] dark:text-white dark:ring-[#2B3042]"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#374DF5] dark:text-[#6C7EFF]" />
          <span>Back to {backLabel}</span>
        </Link>

        <div className="flex min-w-0 items-center gap-1 text-xs font-medium text-[#7A8291] dark:text-[#9AA1AE]">
          <span>Football</span>
          <ChevronRight className="h-3 w-3 shrink-0" />
          <span className="truncate">{match.countryName}</span>
          <ChevronRight className="h-3 w-3 shrink-0" />
          <span className="truncate font-bold text-[#12141C] dark:text-white">{match.leagueName}</span>
        </div>
      </div>

      {/* SofaScore 2-Column Desktop / Stacked Mobile Match Centre */}
      <div className="space-y-3.5 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-4 lg:space-y-0">
        {/* LEFT COLUMN (Scoreboard + Who Will Win + AI Pick) */}
        <div className="space-y-3.5 lg:sticky lg:top-20">
          {/* SofaScore White Scoreboard Card */}
          <div className="sofa-card overflow-hidden p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 text-xs text-[#7A8291] dark:text-[#9AA1AE]">
              <div className="flex min-w-0 items-center gap-1.5">
                {(match.leagueLogo || match.countryLogo) && (
                  <img
                    src={match.leagueLogo || match.countryLogo}
                    alt=""
                    className="h-4 w-4 shrink-0 rounded-full bg-white object-contain"
                  />
                )}
                <span className="truncate font-semibold">
                  {match.matchDate} · {match.kickoffTime}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {match.isVip && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                    <Crown className="h-3 w-3" /> VIP
                  </span>
                )}
                <OutcomeBadge outcome={match.outcome} />
              </div>
            </div>

            {/* 3-Column Crest Hero */}
            <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
              <div className="flex flex-col items-center">
                <TeamBadge src={match.teamHomeBadge} name={match.homeTeam} size="lg" />
                <div className="mt-2 line-clamp-2 text-xs font-extrabold text-[#12141C] sm:text-sm dark:text-white">
                  {match.homeTeam}
                </div>
              </div>

              <div className="px-2">
                {match.homeScore !== null ? (
                  <div
                    className={`font-odds text-3xl font-extrabold ${
                      match.state === "live"
                        ? "text-[#D92D20] dark:text-rose-400"
                        : "text-[#12141C] dark:text-white"
                    }`}
                  >
                    {match.homeScore} - {match.awayScore}
                  </div>
                ) : (
                  <div className="font-odds text-2xl font-extrabold text-[#12141C] dark:text-white">
                    {match.kickoffTime}
                  </div>
                )}

                <div
                  className={`mt-1 text-[11px] font-bold uppercase ${
                    match.state === "live"
                      ? "text-[#D92D20] dark:text-rose-400"
                      : "text-[#7A8291] dark:text-[#9AA1AE]"
                  }`}
                >
                  {match.status}
                </div>

                {hasHalftime && (
                  <div className="mt-0.5 font-odds text-[11px] text-[#8A92A0]">
                    (HT {match.halftimeHomeScore} - {match.halftimeAwayScore})
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center">
                <TeamBadge src={match.teamAwayBadge} name={match.awayTeam} size="lg" />
                <div className="mt-2 line-clamp-2 text-xs font-extrabold text-[#12141C] sm:text-sm dark:text-white">
                  {match.awayTeam}
                </div>
              </div>
            </div>

            {/* SofaScore "Who will win?" Interactive Probability & Quick 1X2 Strip */}
            <div className="mt-5 rounded-xl bg-[#F3F5F9] p-3.5 dark:bg-[#242838]">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-xs font-bold text-[#12141C] dark:text-white">
                  Who will win? · AI Projection
                </span>
                <Trophy className="h-3.5 w-3.5 text-[#374DF5] dark:text-[#6C7EFF]" />
              </div>

              <ProbabilityBar home={match.probHome} draw={match.probDraw} away={match.probAway} />

              {x2Opts.some((o) => o.odd) && (
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  {x2Opts.map((opt) => {
                    const selected = hasMatch(match.id, opt.pick, opt.market);
                    return (
                      <button
                        key={opt.pick}
                        type="button"
                        disabled={!opt.odd}
                        aria-pressed={selected}
                        aria-disabled={!canSelectOdds || !opt.odd}
                        onClick={() => pickOption(opt.market, opt.pick, opt.odd, opt.prob)}
                        className={`flex h-9 items-center justify-between rounded-lg border px-2.5 font-odds text-xs transition ${
                          selected
                            ? "border-[#374DF5] bg-[#374DF5] font-extrabold text-white"
                            : !canSelectOdds
                              ? "border-[#E5E9F0] bg-[#F3F5F9]/70 text-[#9AA1AE] dark:border-[#262B3D] dark:bg-[#1B1E2B]/60"
                              : "cursor-pointer border-[#DCE2EC] bg-white text-[#12141C] hover:border-[#374DF5]/50 dark:border-[#343A4F] dark:bg-[#1B1E2B] dark:text-white"
                        } disabled:opacity-45`}
                      >
                        <span className={selected ? "text-indigo-100" : "text-[#7A8291]"}>{opt.short}</span>
                        <span className="font-extrabold">
                          {opt.odd ? formatOdds(opt.odd, oddsFmt) : "-"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Primary AI Recommended Selection Banner */}
            <div className="mt-3.5 rounded-xl bg-[#374DF5] p-4 text-white dark:bg-[#2C3EC4]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-100">
                    <Sparkles className="h-3.5 w-3.5" />
                    AI Recommended Pick · {match.aiMarket}
                  </div>
                  <div className="mt-0.5 text-lg font-extrabold">{match.aiPick}</div>
                </div>
                <div className="rounded-lg bg-white/18 px-2.5 py-1 text-right font-odds">
                  <div className="text-[10px] text-indigo-100">Conf · Odds</div>
                  <div className="text-sm font-extrabold">
                    {match.confidence}% · {formatOdds(aiOpt.odd || match.aiOdds, oddsFmt)}
                  </div>
                </div>
              </div>

              <p className="mt-2 text-[11px] leading-relaxed text-indigo-100">
                {match.analysisSummary}
              </p>

              {canSelectOdds && aiOpt.odd && (
                <button
                  type="button"
                  onClick={() => pickOption(aiOpt.market, aiOpt.pick, aiOpt.odd, aiOpt.prob)}
                  className={`mt-3 flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition ${
                    aiInSlip
                      ? "bg-[#12141C] text-white"
                      : "bg-white text-[#2C3EC4] hover:bg-indigo-50"
                  }`}
                >
                  {aiInSlip ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>{aiInSlip ? "AI Pick in Ticket Slip" : "Add AI Pick to Slip"}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (SofaScore Sticky Tabs + Tab Content) */}
        <div className="min-w-0 space-y-3.5">
          {/* Sticky SofaScore Underline Tabs */}
          <div className="sticky top-[92px] z-20 lg:top-16">
            <div className="sofa-card relative overflow-hidden">
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto px-2 pr-8">
                {TABS.map((t) => {
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => changeTab(t.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 border-b-[3px] px-3 py-3 text-xs font-bold transition ${
                        active
                          ? "border-[#374DF5] text-[#374DF5] dark:border-[#6C7EFF] dark:text-[#6C7EFF]"
                          : "border-transparent text-[#5A6270] hover:text-[#12141C] dark:text-[#9AA1AE] dark:hover:text-white"
                      }`}
                    >
                      <span>{t.label}</span>
                      {t.id === "timeline" && events.length > 0 && (
                        <span className="rounded-full bg-[#EEF1FE] px-1.5 py-0.5 font-odds text-[10px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                          {events.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent sm:hidden dark:from-[#1B1E2B]"
              />
            </div>
          </div>

          {/* TAB 1: DETAILS & AI ANALYSIS */}
          {tab === "analysis" && analysis && (
            <div className="space-y-3.5">
              {/* AI Takeaways */}
              <section className="sofa-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF4] px-4 py-3 dark:border-[#262B3D]">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#374DF5] dark:text-[#6C7EFF]" />
                    <span className="truncate">AI Match Breakdown &amp; Key Takeaways</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-[#EEF1FE] px-2.5 py-0.5 font-odds text-[10px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                    {match.confidence}% CONF
                  </span>
                </div>
                <ul className="divide-y divide-[#ECEFF4] p-4 dark:divide-[#262B3D]">
                  {analysis.insights.map((lineText, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0 text-xs leading-relaxed text-[#5A6270] dark:text-[#D0D5E2]"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#374DF5] dark:text-[#6C7EFF]" />
                      <span>{lineText}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* AI Probability Matrix */}
              <section className="sofa-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#ECEFF4] px-4 py-3 dark:border-[#262B3D]">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
                    <BarChart3 className="h-4 w-4 text-[#374DF5] dark:text-[#6C7EFF]" />
                    AI Model Probability Matrix
                  </span>
                  <span className="text-[11px] font-medium text-[#8A92A0]">Statistical Distribution</span>
                </div>
                <div className="grid gap-3 p-4 sm:grid-cols-2">
                  <ProbGroupCard title="Match Result (1X2)" items={analysis.probabilities?.result} />
                  <ProbGroupCard title="Double Chance" items={analysis.probabilities?.doubleChance} />
                  <ProbGroupCard title="Goals Over / Under" items={analysis.probabilities?.goals} />
                  <ProbGroupCard
                    title="Both Teams To Score & HT/FT"
                    items={[
                      ...(analysis.probabilities?.btts || []),
                      ...(analysis.probabilities?.htft || []),
                    ]}
                  />
                </div>
              </section>

              {/* Value Edge Detector */}
              {Array.isArray(analysis.valueEdges) && analysis.valueEdges.length > 0 && (
                <section className="sofa-card overflow-hidden">
                  <div className="flex items-center justify-between border-b border-[#ECEFF4] px-4 py-3 dark:border-[#262B3D]">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
                      <TrendingUp className="h-4 w-4 text-[#374DF5] dark:text-[#6C7EFF]" />
                      Value Edge Detector
                    </span>
                    <span className="text-[11px] font-medium text-[#8A92A0]">Model % vs. Implied %</span>
                  </div>
                  <div className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
                    {analysis.valueEdges.map((edgeItem) => {
                      const selected = hasMatch(match.id, edgeItem.pick, normalizeMarketName(edgeItem.market));
                      const positive = edgeItem.edge > 0;
                      return (
                        <div
                          key={`${edgeItem.market}-${edgeItem.pick}`}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-[#12141C] dark:text-white">{edgeItem.pick}</span>
                              <span className="rounded bg-[#EDF1F6] px-1.5 py-0.5 text-[10px] font-semibold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
                                {edgeItem.market}
                              </span>
                              {positive && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-[#EAFBF1] px-1.5 py-0.5 font-odds text-[10px] font-bold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
                                  <Flame className="h-2.5 w-2.5" /> +{edgeItem.edge}% Edge
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-odds text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                              Model: <strong className="text-[#374DF5] dark:text-[#6C7EFF]">{edgeItem.modelProb}%</strong> · Implied: {edgeItem.impliedProb}%
                            </div>
                          </div>

                          <button
                            type="button"
                            aria-pressed={selected}
                            aria-disabled={!canSelectOdds}
                            onClick={() => pickOption(edgeItem.market, edgeItem.pick, edgeItem.odd, edgeItem.modelProb)}
                            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 font-odds text-xs font-extrabold transition ${
                              selected
                                ? "border-[#374DF5] bg-[#374DF5] text-white"
                                : !canSelectOdds
                                  ? "border-[#E5E9F0] bg-[#F3F5F9]/70 text-[#9AA1AE] dark:border-[#262B3D] dark:bg-[#202434]"
                                  : "cursor-pointer border-[#E2E6EE] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                            }`}
                          >
                            <span>{formatOdds(edgeItem.odd, oddsFmt)}</span>
                            {selected ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : canSelectOdds ? (
                              <Plus className="h-3.5 w-3.5 text-[#374DF5] dark:text-[#6C7EFF]" />
                            ) : (
                              <Lock className="h-3 w-3 opacity-50" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Pre-Match Team Form (Last 5) */}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <TeamFormCard
                  teamName={match.homeTeam}
                  badge={match.teamHomeBadge}
                  formObj={analysis.homeForm}
                  standing={analysis.homeStanding}
                  isHome
                />
                <TeamFormCard
                  teamName={match.awayTeam}
                  badge={match.teamAwayBadge}
                  formObj={analysis.awayForm}
                  standing={analysis.awayStanding}
                  isHome={false}
                />
              </div>
            </div>
          )}

          {/* TAB 2: ODDS */}
          {tab === "odds" && (
            <div className="space-y-3.5">
              {/* Closed Market Notice for Finished Matches */}
              {isClosed && (
                <div className="sofa-card flex items-center gap-2.5 border-l-4 border-l-[#8A92A0] px-4 py-3 text-xs font-semibold text-[#5A6270] dark:text-[#9AA1AE]">
                  <Lock className="h-4 w-4 shrink-0 text-[#8A92A0]" />
                  <span>
                    Full-time — Betting markets are closed for new ticket selections on this completed match.
                  </span>
                </div>
              )}

              {/* Active Selection & Direct Ticket Slip Action Bar */}
              {currentMatchLeg && (
                <div className="sofa-card flex flex-wrap items-center justify-between gap-2.5 border border-[#374DF5]/35 bg-[#EEF1FE]/80 px-4 py-3 dark:border-[#5E72FF]/45 dark:bg-[#242B4D]/75">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[#374DF5] dark:text-[#8090FF]">
                      Selected for Ticket Slip ({legs.length} {legs.length === 1 ? "leg" : "legs"} · Total{" "}
                      {formatOdds(totalOdds, oddsFmt)})
                    </div>
                    <div className="mt-0.5 text-xs font-extrabold text-[#12141C] dark:text-white">
                      {currentMatchLeg.market}: {currentMatchLeg.pick}{" "}
                      <span className="font-odds text-[#374DF5] dark:text-[#8090FF]">
                        @{formatOdds(currentMatchLeg.odds, oddsFmt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => removeLeg(match.id)}
                      aria-label="Remove selection"
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D6DCE6] bg-white px-2.5 text-xs font-bold text-[#5A6270] hover:text-[#D92D20] dark:border-[#343A4F] dark:bg-[#1B1E2B] dark:text-[#9AA1AE]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#374DF5] px-3 text-xs font-extrabold text-white shadow-2xs hover:bg-[#2C3EC4]"
                    >
                      <Ticket className="h-3.5 w-3.5" />
                      <span>Review Slip ({legs.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {!Array.isArray(match.odds) || match.odds.length === 0 ? (
                <EmptyState
                  icon={BarChart3}
                  title="Bookmaker odds not yet published"
                  description="Market prices have not been released for this fixture yet. Check Details & AI for statistical win probabilities."
                />
              ) : (
                match.odds.map((group) => {
                  const normMarket = normalizeMarketName(group.market);
                  return (
                    <div key={group.market} className="sofa-card p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#5A6270] dark:text-[#9AA1AE]">
                          {group.market}
                        </h2>
                        {canSelectOdds && (
                          <span className="text-[11px] font-medium text-[#8A92A0]">
                            Tap an odd to add to slip
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {group.options.map((opt) => {
                          const selected = hasMatch(match.id, opt.label, normMarket);
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              aria-pressed={selected}
                              aria-disabled={!canSelectOdds}
                              onClick={() => pickOption(group.market, opt.label, opt.value, opt.prob)}
                              className={`flex h-11 items-center justify-between rounded-xl border px-3.5 text-left transition ${
                                selected
                                  ? "cursor-pointer border-[#374DF5] bg-[#374DF5] text-white shadow-2xs"
                                  : !canSelectOdds
                                    ? "border-[#E5E9F0] bg-[#F3F5F9]/65 text-[#9AA1AE] dark:border-[#262B3D] dark:bg-[#202434] dark:text-[#6B7385]"
                                    : "cursor-pointer border-[#E2E6EE] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5]/60 hover:bg-[#E8ECFA] active:scale-[0.99] dark:border-[#2F354A] dark:bg-[#242838] dark:text-white dark:hover:border-[#5E72FF]"
                              }`}
                            >
                              <div className="min-w-0 pr-1.5">
                                <div className="truncate text-xs font-bold">{opt.label}</div>
                                {opt.prob > 0 && (
                                  <div
                                    className={`font-odds text-[10px] ${
                                      selected ? "text-indigo-100" : "text-[#7A8291] dark:text-[#9AA1AE]"
                                    }`}
                                  >
                                    {opt.prob}% prob
                                  </div>
                                )}
                              </div>
                              <span className="flex shrink-0 items-center gap-1 font-odds text-sm font-extrabold">
                                {formatOdds(opt.value, oddsFmt)}
                                {selected ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : canSelectOdds ? (
                                  <Plus className="h-3.5 w-3.5 text-[#374DF5] dark:text-[#6C7EFF]" />
                                ) : (
                                  <Lock className="h-3 w-3 opacity-50" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: SOFASCORE INCIDENTS TIMELINE */}
          {tab === "timeline" && (
            events.length === 0 ? (
              <EmptyState
                icon={Clock}
                title={match.state === "upcoming" ? "Match hasn't kicked off yet" : "No incidents recorded"}
                description={
                  match.state === "upcoming"
                    ? `Goals, cards, and substitutions will appear here once ${match.homeTeam} vs ${match.awayTeam} kicks off.`
                    : "Detailed minute-by-minute event logs were not supplied for this fixture."
                }
              />
            ) : (
              <div className="sofa-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#ECEFF4] px-4 py-3 text-xs font-extrabold dark:border-[#262B3D]">
                  <span className="truncate text-[#374DF5] dark:text-[#6C7EFF]">{match.homeTeam}</span>
                  <span className="text-[#8A92A0]">Incidents</span>
                  <span className="truncate text-right text-[#0F9D58] dark:text-emerald-400">{match.awayTeam}</span>
                </div>

                <div className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
                  {firstHalfEvents.map((ev, idx) => (
                    <div key={`fh-${idx}`} className="grid grid-cols-[1fr_52px_1fr] items-center gap-2 px-3.5 py-2.5">
                      <div>{ev.side === "home" ? <EventContent event={ev} align="right" /> : null}</div>
                      <div className="flex justify-center">
                        <span className="inline-flex h-6 min-w-[40px] items-center justify-center rounded-full bg-[#F3F5F9] px-2 font-odds text-[11px] font-bold text-[#12141C] dark:bg-[#242838] dark:text-white">
                          {ev.minute}
                        </span>
                      </div>
                      <div>{ev.side === "away" ? <EventContent event={ev} align="left" /> : null}</div>
                    </div>
                  ))}

                  {hasHalftime && (
                    <div className="bg-[#F3F5F9] py-1.5 text-center font-odds text-[11px] font-extrabold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
                      HT {match.halftimeHomeScore} - {match.halftimeAwayScore}
                    </div>
                  )}

                  {secondHalfEvents.map((ev, idx) => (
                    <div key={`sh-${idx}`} className="grid grid-cols-[1fr_52px_1fr] items-center gap-2 px-3.5 py-2.5">
                      <div>{ev.side === "home" ? <EventContent event={ev} align="right" /> : null}</div>
                      <div className="flex justify-center">
                        <span className="inline-flex h-6 min-w-[40px] items-center justify-center rounded-full bg-[#F3F5F9] px-2 font-odds text-[11px] font-bold text-[#12141C] dark:bg-[#242838] dark:text-white">
                          {ev.minute}
                        </span>
                      </div>
                      <div>{ev.side === "away" ? <EventContent event={ev} align="left" /> : null}</div>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}

          {/* TAB 4: SOFASCORE DUAL-SIDED STATISTICS */}
          {tab === "stats" && (
            <div className="sofa-card divide-y divide-[#ECEFF4] px-4 py-2 dark:divide-[#262B3D]">
              {match.stats.map((st) => (
                <SofaStatRow key={st.label} stat={st} />
              ))}
            </div>
          )}

          {/* TAB 5: SOFASCORE STANDINGS TABLE (Full League Table + Team Badges) */}
          {tab === "standings" && (
            !Array.isArray(match.standings) || match.standings.length === 0 ? (
              <EmptyState
                icon={Trophy}
                title="No league table for this competition"
                description="League standings are unavailable for knockout cups, youth ties, or seasons outside the active API-Football plan."
              />
            ) : (
              <div className="space-y-3.5">
                {(() => {
                  const sections = [];
                  const byGroup = new Map();
                  for (const row of match.standings) {
                    const gKey = row.group || "";
                    if (!byGroup.has(gKey)) {
                      const sec = { group: gKey, rows: [] };
                      byGroup.set(gKey, sec);
                      sections.push(sec);
                    }
                    byGroup.get(gKey).rows.push(row);
                  }

                  const rankBadgeClass = (row) => {
                    const promo = String(row.promotion || "").toLowerCase();
                    if (promo.includes("relegation")) return "bg-[#D92D20] text-white";
                    if (promo.includes("champions league") || promo.includes("direct") || promo.startsWith("promotion")) {
                      return "bg-[#0F9D58] text-white";
                    }
                    if (promo.includes("europa") || promo.includes("conference") || promo.includes("play-off") || promo.includes("next round")) {
                      return "bg-[#374DF5] text-white";
                    }
                    if (!promo && row.pos <= 4) return "bg-[#374DF5] text-white";
                    return "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]";
                  };

                  return sections.map((sec, sIdx) => (
                    <div key={sec.group || `table-${sIdx}`} className="sofa-card overflow-hidden">
                      <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF4] px-4 py-3 dark:border-[#262B3D]">
                        <div className="flex min-w-0 items-center gap-2">
                          {(match.leagueLogo || match.countryLogo) && (
                            <img
                              src={match.leagueLogo || match.countryLogo}
                              alt=""
                              className="h-5 w-5 shrink-0 rounded-full bg-white object-contain"
                            />
                          )}
                          <span className="truncate text-xs font-extrabold text-[#12141C] dark:text-white">
                            {sec.group ? `${match.leagueName} · ${sec.group}` : match.leagueName}
                          </span>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#EDF1F6] px-2.5 py-0.5 font-odds text-[11px] font-bold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
                          {sec.rows.length} Teams
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#ECEFF4] bg-[#F7F9FC] text-[11px] font-bold uppercase text-[#7A8291] dark:border-[#262B3D] dark:bg-[#171A26] dark:text-[#9AA1AE]">
                            <tr>
                              <th className="w-10 px-3 py-2.5">#</th>
                              <th className="px-2.5 py-2.5">Team</th>
                              <th className="px-2 py-2.5 text-center">P</th>
                              <th className="px-2 py-2.5 text-center">W</th>
                              <th className="px-2 py-2.5 text-center">D</th>
                              <th className="px-2 py-2.5 text-center">L</th>
                              <th className="hidden px-2 py-2.5 text-center sm:table-cell">Goals</th>
                              <th className="px-2 py-2.5 text-center">DIFF</th>
                              <th className="px-3.5 py-2.5 text-right">PTS</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
                            {sec.rows.map((row, rIdx) => {
                              const highlight =
                                row.team.toLowerCase() === match.homeTeam.toLowerCase() ||
                                row.team.toLowerCase() === match.awayTeam.toLowerCase();
                              return (
                                <tr
                                  key={`${sec.group}-${row.teamId || row.team}-${row.pos}-${rIdx}`}
                                  className={
                                    highlight
                                      ? "bg-[#EEF1FE]/85 dark:bg-[#242B4D]/65"
                                      : "hover:bg-[#F7F9FC] dark:hover:bg-[#222636]"
                                  }
                                >
                                  <td className="px-3 py-2.5">
                                    <span
                                      title={row.promotion || undefined}
                                      className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 font-odds text-[11px] font-bold ${rankBadgeClass(row)}`}
                                    >
                                      {row.pos}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-2.5">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <TeamBadge src={row.teamBadge} name={row.team} size="md" />
                                      <span
                                        className={`truncate ${
                                          highlight
                                            ? "font-extrabold text-[#374DF5] dark:text-[#8090FF]"
                                            : "font-bold text-[#12141C] dark:text-white"
                                        }`}
                                      >
                                        {row.team}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="px-2 py-2.5 text-center font-odds text-[#5A6270] dark:text-[#9AA1AE]">{row.played}</td>
                                  <td className="px-2 py-2.5 text-center font-odds text-[#5A6270] dark:text-[#9AA1AE]">{row.won}</td>
                                  <td className="px-2 py-2.5 text-center font-odds text-[#5A6270] dark:text-[#9AA1AE]">{row.drawn}</td>
                                  <td className="px-2 py-2.5 text-center font-odds text-[#5A6270] dark:text-[#9AA1AE]">{row.lost}</td>
                                  <td className="hidden px-2 py-2.5 text-center font-odds text-[#5A6270] sm:table-cell dark:text-[#9AA1AE]">
                                    {row.gf ?? 0}:{row.ga ?? 0}
                                  </td>
                                  <td className="px-2 py-2.5 text-center font-odds font-semibold text-[#12141C] dark:text-[#E5E9F0]">
                                    {row.gd}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-odds font-extrabold text-[#12141C] dark:text-white">
                                    {row.pts}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )
          )}

          {/* TAB 6: HEAD-TO-HEAD */}
          {tab === "h2h" && (
            <div className="space-y-3.5">
              {h2hSummary && h2hSummary.total > 0 && (
                <section className="sofa-card p-4 space-y-3">
                  <div className="text-xs font-extrabold text-[#12141C] dark:text-white">
                    Head-to-Head Summary (Last {h2hSummary.total})
                  </div>
                  <div className="flex items-center justify-between font-odds text-xs font-bold">
                    <span className="text-[#374DF5] dark:text-[#6C7EFF]">
                      {match.homeTeam}: {h2hSummary.homeWins}W
                    </span>
                    <span className="text-[#7A8291]">Draws: {h2hSummary.draws}</span>
                    <span className="text-[#0F9D58] dark:text-emerald-400">
                      {match.awayTeam}: {h2hSummary.awayWins}W
                    </span>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#EDF1F6] gap-0.5 dark:bg-[#242838]">
                    <div
                      style={{ width: `${(h2hSummary.homeWins / h2hSummary.total) * 100}%` }}
                      className="bg-[#374DF5]"
                    />
                    <div
                      style={{ width: `${(h2hSummary.draws / h2hSummary.total) * 100}%` }}
                      className="bg-[#9AA1AE]"
                    />
                    <div
                      style={{ width: `${(h2hSummary.awayWins / h2hSummary.total) * 100}%` }}
                      className="bg-[#0F9D58]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                    <div className="rounded-xl bg-[#F3F5F9] p-2.5 dark:bg-[#242838]">
                      <div className="text-[10px] font-bold uppercase text-[#8A92A0]">Avg Goals</div>
                      <div className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">{h2hSummary.avgGoals}</div>
                    </div>
                    <div className="rounded-xl bg-[#F3F5F9] p-2.5 dark:bg-[#242838]">
                      <div className="text-[10px] font-bold uppercase text-[#8A92A0]">Over 2.5</div>
                      <div className="font-odds text-sm font-extrabold text-[#374DF5] dark:text-[#6C7EFF]">{h2hSummary.over25Pct}%</div>
                    </div>
                    <div className="rounded-xl bg-[#F3F5F9] p-2.5 dark:bg-[#242838]">
                      <div className="text-[10px] font-bold uppercase text-[#8A92A0]">BTTS</div>
                      <div className="font-odds text-sm font-extrabold text-[#12141C] dark:text-white">{h2hSummary.bttsPct}%</div>
                    </div>
                  </div>
                </section>
              )}

              <div className="sofa-card divide-y divide-[#ECEFF4] dark:divide-[#262B3D]">
                {match.h2h.length === 0 ? (
                  <p className="p-5 text-center text-xs text-[#8A92A0]">No historical H2H meetings recorded.</p>
                ) : (
                  match.h2h.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between px-4 py-3 text-xs">
                      <div>
                        <div className="text-[11px] text-[#8A92A0]">{item.date} · {item.competition}</div>
                        <div className="mt-0.5 font-bold text-[#12141C] dark:text-white">{item.home} vs {item.away}</div>
                      </div>
                      <span className="rounded-lg bg-[#F3F5F9] px-2.5 py-1 font-odds text-xs font-extrabold text-[#12141C] dark:bg-[#242838] dark:text-white">
                        {item.score}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 7: LINEUPS */}
          {tab === "lineups" && (
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="sofa-card p-4">
                <div className="mb-3 flex items-center justify-between border-b border-[#ECEFF4] pb-2.5 dark:border-[#262B3D]">
                  <div className="flex items-center gap-2">
                    <TeamBadge src={match.teamHomeBadge} name={match.homeTeam} size="md" />
                    <span className="text-xs font-extrabold text-[#12141C] dark:text-white">{match.homeTeam}</span>
                  </div>
                  <span className="rounded-full bg-[#EEF1FE] px-2.5 py-0.5 font-odds text-[11px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                    {match.lineups.homeFormation}
                  </span>
                </div>
                {match.lineups.homeXI.length === 0 ? (
                  <p className="text-xs text-[#8A92A0]">Confirmed starting XI not announced yet.</p>
                ) : (
                  <ul className="divide-y divide-[#F1F4F9] text-xs dark:divide-[#23283A]">
                    {match.lineups.homeXI.map((p, i) => (
                      <li key={p} className="flex items-center gap-2.5 py-1.5 font-medium text-[#12141C] dark:text-[#E5E9F0]">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EEF1FE] font-odds text-[10px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                          {i + 1}
                        </span>
                        <span className="truncate">{p}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="sofa-card p-4">
                <div className="mb-3 flex items-center justify-between border-b border-[#ECEFF4] pb-2.5 dark:border-[#262B3D]">
                  <div className="flex items-center gap-2">
                    <TeamBadge src={match.teamAwayBadge} name={match.awayTeam} size="md" />
                    <span className="text-xs font-extrabold text-[#12141C] dark:text-white">{match.awayTeam}</span>
                  </div>
                  <span className="rounded-full bg-[#EAFBF1] px-2.5 py-0.5 font-odds text-[11px] font-bold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
                    {match.lineups.awayFormation}
                  </span>
                </div>
                {match.lineups.awayXI.length === 0 ? (
                  <p className="text-xs text-[#8A92A0]">Confirmed starting XI not announced yet.</p>
                ) : (
                  <ul className="divide-y divide-[#F1F4F9] text-xs dark:divide-[#23283A]">
                    {match.lineups.awayXI.map((p, i) => (
                      <li key={p} className="flex items-center gap-2.5 py-1.5 font-medium text-[#12141C] dark:text-[#E5E9F0]">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EAFBF1] font-odds text-[10px] font-bold text-[#0F9D58] dark:bg-emerald-500/15 dark:text-emerald-400">
                          {i + 1}
                        </span>
                        <span className="truncate">{p}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
