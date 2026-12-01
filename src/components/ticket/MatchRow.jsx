import { Check, ChevronDown, ChevronUp, Crown, ExternalLink, Plus, Sparkles } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { formatOdds } from "../../lib/api.js";
import { OutcomeBadge } from "../UI.jsx";
import { OddsButton, TeamBadge } from "./OddsButton.jsx";
import { aiPickOption, allMarketGroups, getMatchProbValue, isSelected, rowOptions } from "./ticketUtils.js";

function renderStatusCell(match) {
  if (match.state === "live") {
    const raw = match.status.replace(/^LIVE\s*/i, "").trim() || "LIVE";
    const hasMinute = /^\d+/.test(raw);
    const cleanMin = raw.replace(/'$/, "");
    return (
      <span className="font-odds text-[11px] font-extrabold text-[#D92D20] dark:text-rose-400">
        {hasMinute ? (
          <>
            {cleanMin}
            <span className="sofa-live-tick">&apos;</span>
          </>
        ) : (
          raw
        )}
      </span>
    );
  }

  if (match.state === "finished") {
    const cancelled = /cancel|postp|abandon/i.test(match.rawStatus || match.status || "");
    return (
      <span className="font-odds text-[11px] font-semibold text-[#7A8291] dark:text-[#8A92A0]">
        {cancelled ? "Postp." : "FT"}
      </span>
    );
  }

  return <span className="font-odds text-[11px] text-[#9AA1AE]">-</span>;
}

export default function MatchRow({
  match,
  tabId = "x2",
  line = "2.5",
  legs = [],
  oddsFmt = "decimal",
  expanded = false,
  onToggleExpand,
  onPick,
  activeProbFilter = null,
  showOdds = true,
  tipOnly = false,
}) {
  const selectable = match.state !== "finished";
  const location = useLocation();
  const originState = {
    from: `${location.pathname}${location.search}`,
    fromLabel: location.pathname.startsWith("/app/generator") ? "Ticket Builder" : "Matches",
  };

  const selectedLeg = legs.find((l) => l.matchId === match.id);
  const options = rowOptions(match, tabId, line);
  const marketGroups = allMarketGroups(match);
  const hasAnyOdds = marketGroups.length > 0;
  const isLive = match.state === "live";
  const isFinished = match.state === "finished";

  const hScore = match.homeScore;
  const aScore = match.awayScore;
  const homeWon = isFinished && hScore !== null && aScore !== null && hScore > aScore;
  const awayWon = isFinished && hScore !== null && aScore !== null && aScore > hScore;

  const aiOption = aiPickOption(match);
  const aiSelected = isSelected(legs, match.id, aiOption);
  const insights = match.insights || {};

  const showCustomMatrixBadge =
    activeProbFilter &&
    activeProbFilter.minProb > 0 &&
    activeProbFilter.key !== "ai_confidence";
  const customMatrixVal = showCustomMatrixBadge
    ? getMatchProbValue(match, activeProbFilter.key)
    : null;

  if (tipOnly) {
    return (
      <Link
        to={`/app/match/${match.id}?tab=analysis`}
        state={originState}
        className="flex items-center gap-2.5 bg-white px-3 py-2.5 text-left transition-colors hover:bg-[#F7F9FC] outline-none focus-visible:ring-2 focus-visible:ring-[#374DF5] sm:px-3.5 dark:bg-[#1B1E2B] dark:hover:bg-[#212536]"
      >
        {/* Zone 1: Kickoff & Live/FT Status */}
        <div className="flex w-[46px] shrink-0 flex-col items-center justify-center border-r border-[#ECEFF4] pr-2 text-center sm:w-[52px] dark:border-[#282D3E]">
          <span className="font-odds text-[11px] leading-tight font-medium text-[#7A8291] dark:text-[#9AA1AE]">
            {match.kickoffTime}
          </span>
          <div className="mt-0.5 leading-tight">{renderStatusCell(match)}</div>
        </div>

        {/* Zone 2: Stacked Home & Away Teams + Scores */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <TeamBadge src={match.teamHomeBadge} name={match.homeTeam} />
              <span
                className={`truncate text-[13px] leading-snug ${
                  homeWon
                    ? "font-bold text-[#12141C] dark:text-white"
                    : isFinished && awayWon
                      ? "font-normal text-[#7A8291] dark:text-[#8A92A0]"
                      : "font-medium text-[#12141C] dark:text-[#F3F5F9]"
                }`}
              >
                {match.homeTeam}
              </span>
            </div>
            {hScore !== null && (
              <span
                className={`font-odds text-[13px] leading-snug ${
                  isLive
                    ? "font-extrabold text-[#D92D20] dark:text-rose-400"
                    : homeWon
                      ? "font-extrabold text-[#12141C] dark:text-white"
                      : "font-semibold text-[#7A8291] dark:text-[#9AA1AE]"
                }`}
              >
                {hScore}
              </span>
            )}
          </div>

          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <TeamBadge src={match.teamAwayBadge} name={match.awayTeam} />
              <span
                className={`truncate text-[13px] leading-snug ${
                  awayWon
                    ? "font-bold text-[#12141C] dark:text-white"
                    : isFinished && homeWon
                      ? "font-normal text-[#7A8291] dark:text-[#8A92A0]"
                      : "font-medium text-[#12141C] dark:text-[#F3F5F9]"
                }`}
              >
                {match.awayTeam}
              </span>
            </div>
            {aScore !== null && (
              <span
                className={`font-odds text-[13px] leading-snug ${
                  isLive
                    ? "font-extrabold text-[#D92D20] dark:text-rose-400"
                    : awayWon
                      ? "font-extrabold text-[#12141C] dark:text-white"
                      : "font-semibold text-[#7A8291] dark:text-[#9AA1AE]"
                }`}
              >
                {aScore}
              </span>
            )}
          </div>
        </div>

        {/* Zone 3: Dedicated AI Tip Column (No 1X2 Odds) */}
        <div className="flex shrink-0 flex-col items-end justify-center text-right">
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#EEF1FE] px-2.5 py-1 text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
            <Sparkles className="h-3 w-3 shrink-0" />
            <span>{match.aiPick}</span>
          </span>

          <div className="mt-1 flex flex-wrap items-center justify-end gap-1">
            {match.isVip && (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.2 text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
                <Crown className="h-2.5 w-2.5" /> VIP
              </span>
            )}
            <span className="font-odds text-[10px] font-bold text-[#7A8291] dark:text-[#9AA1AE]">
              {match.confidence}%
            </span>
            {showCustomMatrixBadge && (
              <span className="rounded bg-[#374DF5] px-1.5 py-0.2 font-odds text-[10px] font-extrabold text-white">
                {activeProbFilter.short} {customMatrixVal}%
              </span>
            )}
            {match.outcome && match.outcome !== "pending" && (
              <OutcomeBadge outcome={match.outcome} />
            )}
          </div>
        </div>
      </Link>
    );
  }

  return (
    <div
      className={`transition-colors ${
        selectedLeg
          ? "bg-[#EEF1FE]/65 dark:bg-[#232946]/55"
          : "bg-white hover:bg-[#F7F9FC] dark:bg-[#1B1E2B] dark:hover:bg-[#212536]"
      }`}
    >
      {/* SofaScore 4-Zone Compact Match Row */}
      <div className="flex items-center gap-2 px-2.5 py-2 sm:px-3.5">
        {/* Clickable Zone 1 + Zone 2 (Time/Status + Stacked Teams + AI Tip -> Opens Match Details) */}
        <Link
          to={`/app/match/${match.id}?tab=analysis`}
          state={originState}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#374DF5]"
        >
          {/* Zone 1: Left 48px Kickoff & Live/FT Status Column */}
          <div className="flex w-[46px] shrink-0 flex-col items-center justify-center border-r border-[#ECEFF4] pr-2 text-center sm:w-[52px] dark:border-[#282D3E]">
            <span className="font-odds text-[11px] leading-tight font-medium text-[#7A8291] dark:text-[#9AA1AE]">
              {match.kickoffTime}
            </span>
            <div className="mt-0.5 leading-tight">{renderStatusCell(match)}</div>
          </div>

          {/* Zone 2: Stacked Home & Away Teams + Compact AI Prediction Pill */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <TeamBadge src={match.teamHomeBadge} name={match.homeTeam} />
                <span
                  className={`truncate text-[13px] leading-snug ${
                    homeWon
                      ? "font-bold text-[#12141C] dark:text-white"
                      : isFinished && awayWon
                        ? "font-normal text-[#7A8291] dark:text-[#8A92A0]"
                        : "font-medium text-[#12141C] dark:text-[#F3F5F9]"
                  }`}
                >
                  {match.homeTeam}
                </span>
              </div>
              {hScore !== null && (
                <span
                  className={`font-odds text-[13px] leading-snug ${
                    isLive
                      ? "font-extrabold text-[#D92D20] dark:text-rose-400"
                      : homeWon
                        ? "font-extrabold text-[#12141C] dark:text-white"
                        : "font-semibold text-[#7A8291] dark:text-[#9AA1AE]"
                  }`}
                >
                  {hScore}
                </span>
              )}
            </div>

            <div className="mt-0.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <TeamBadge src={match.teamAwayBadge} name={match.awayTeam} />
                <span
                  className={`truncate text-[13px] leading-snug ${
                    awayWon
                      ? "font-bold text-[#12141C] dark:text-white"
                      : isFinished && homeWon
                        ? "font-normal text-[#7A8291] dark:text-[#8A92A0]"
                        : "font-medium text-[#12141C] dark:text-[#F3F5F9]"
                  }`}
                >
                  {match.awayTeam}
                </span>
              </div>
              {aScore !== null && (
                <span
                  className={`font-odds text-[13px] leading-snug ${
                    isLive
                      ? "font-extrabold text-[#D92D20] dark:text-rose-400"
                      : awayWon
                        ? "font-extrabold text-[#12141C] dark:text-white"
                        : "font-semibold text-[#7A8291] dark:text-[#9AA1AE]"
                  }`}
                >
                  {aScore}
                </span>
              )}
            </div>

            {/* Subtle SofaScore-styled AI Prediction & Confidence Strip */}
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {match.isVip && (
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1 py-0.2 text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
                  <Crown className="h-2.5 w-2.5" /> VIP
                </span>
              )}
              <span className="inline-flex max-w-full items-center gap-1 rounded bg-[#EEF1FE] px-1.5 py-0.5 text-[10px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                <Sparkles className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{match.aiPick}</span>
                <span className="font-odds font-extrabold">· {match.confidence}%</span>
              </span>

              {showCustomMatrixBadge && (
                <span className="rounded bg-[#374DF5] px-1.5 py-0.5 font-odds text-[10px] font-extrabold text-white">
                  {activeProbFilter.short} {customMatrixVal}%
                </span>
              )}

              {!showCustomMatrixBadge && insights.valueEdge >= 5 && (
                <span className="hidden rounded bg-[#EAFBF1] px-1.5 py-0.5 font-odds text-[10px] font-bold text-[#0F9D58] sm:inline-flex dark:bg-emerald-500/15 dark:text-emerald-400">
                  +{insights.valueEdge}% EV
                </span>
              )}

              {match.outcome && match.outcome !== "pending" && (
                <OutcomeBadge outcome={match.outcome} />
              )}
            </div>
          </div>
        </Link>

        {/* Zone 3: Odds Cells on >=sm (when Odds switch ON) OR Quick 1-Tap AI Odd Pill (when Odds switch OFF) */}
        {showOdds ? (
          <div className="hidden shrink-0 items-center gap-1 sm:flex">
            {options.map((o) => (
              <OddsButton
                key={o.pick}
                option={o}
                oddsFmt={oddsFmt}
                disabled={!selectable}
                selected={isSelected(legs, match.id, o)}
                onClick={() => onPick?.(match, o)}
              />
            ))}
          </div>
        ) : selectable && aiOption.odd ? (
          <button
            type="button"
            onClick={() => onPick?.(match, aiOption)}
            aria-label={`Add AI pick ${match.aiPick} to slip`}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 font-odds text-xs font-extrabold transition ${
              aiSelected
                ? "border-[#374DF5] bg-[#374DF5] text-white"
                : "border-[#D6DCE6] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5] hover:text-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
            }`}
          >
            {aiSelected ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5 text-[#374DF5] dark:text-[#6C7EFF]" />}
            <span>{formatOdds(aiOption.odd, oddsFmt)}</span>
          </button>
        ) : (
          <span className="shrink-0 font-odds text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
            @{formatOdds(aiOption.odd || match.aiOdds, oddsFmt)}
          </span>
        )}

        {/* Zone 4: SofaScore Circular Expand-Markets Action Button */}
        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            disabled={!hasAnyOdds}
            aria-expanded={expanded}
            aria-label={expanded ? "Hide markets" : "More markets and probabilities"}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-35 ${
              expanded
                ? "border-[#374DF5] bg-[#EEF1FE] text-[#374DF5] dark:border-[#5E72FF] dark:bg-[#242B4D] dark:text-[#8090FF]"
                : "border-[#E2E6EE] text-[#7A8291] hover:bg-[#F3F5F9] hover:text-[#12141C] dark:border-[#2F354A] dark:text-[#9AA1AE] dark:hover:bg-[#242838]"
            }`}
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {/* Mobile SofaScore Full-Width Inline Odds Bar (gives Team Names 100% readable width above) */}
      {showOdds && options.length > 0 && (
        <div
          className={`grid gap-1.5 pr-2.5 pb-2.5 pl-[62px] sm:hidden ${
            options.length === 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {options.map((o) => (
            <OddsButton
              key={o.pick}
              option={o}
              label={o.short}
              inlineLabel
              oddsFmt={oddsFmt}
              disabled={!selectable}
              selected={isSelected(legs, match.id, o)}
              onClick={() => onPick?.(match, o)}
            />
          ))}
        </div>
      )}

      {/* Expandable All-Markets & Quick AI Probability Drawer */}
      {expanded && (
        <div className="space-y-3 border-t border-[#ECEFF4] bg-[#F6F8FC] px-3.5 py-3 dark:border-[#262B3D] dark:bg-[#151824]">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-2.5 ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
            <div className="flex flex-wrap items-center gap-3 font-odds text-[11px]">
              <span className="font-sans font-bold text-[#12141C] dark:text-white">
                1X2:{" "}
                <strong className="font-odds text-[#374DF5] dark:text-[#6C7EFF]">
                  {match.probHome}% / {match.probDraw}% / {match.probAway}%
                </strong>
              </span>
              <span className="text-[#5A6270] dark:text-[#9AA1AE]">
                O1.5: <strong>{insights.over15 || 0}%</strong> · O2.5: <strong>{insights.over25 || 0}%</strong>
              </span>
              <span className="text-[#5A6270] dark:text-[#9AA1AE]">
                BTTS: <strong>{insights.btts || 0}%</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {selectable && aiOption.odd && (
                <button
                  type="button"
                  onClick={() => onPick?.(match, aiOption)}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 font-odds text-[11px] font-bold transition ${
                    aiSelected
                      ? "bg-[#374DF5] text-white"
                      : "bg-[#EEF1FE] text-[#374DF5] hover:bg-[#374DF5] hover:text-white dark:bg-[#242B4D] dark:text-[#8090FF]"
                  }`}
                >
                  {aiSelected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                  AI Tip @{formatOdds(aiOption.odd, oddsFmt)}
                </button>
              )}
              <Link
                to={`/app/match/${match.id}?tab=analysis`}
                state={originState}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#374DF5] hover:underline dark:text-[#6C7EFF]"
              >
                Match Details <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {marketGroups.map((g) => (
            <div key={g.title}>
              <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-[#7A8291] dark:text-[#9AA1AE]">
                {g.title}
              </div>
              <div className={`grid gap-1.5 ${g.cols === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                {g.options.map((o) => (
                  <OddsButton
                    key={o.pick}
                    option={o}
                    label={o.short}
                    wide
                    oddsFmt={oddsFmt}
                    disabled={!selectable}
                    selected={isSelected(legs, match.id, o)}
                    onClick={() => onPick?.(match, o)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
