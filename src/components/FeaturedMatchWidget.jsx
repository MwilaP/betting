import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, Trophy } from "lucide-react";
import { ProbabilityBar } from "./UI.jsx";
import { TeamBadge } from "./ticket/OddsButton.jsx";

/**
 * SofaScore-inspired Right-Rail "Featured Match & Who Will Win?" AI Spotlight Carousel (Tip-focused).
 */
export default function FeaturedMatchWidget({ matches = [] }) {
  const location = useLocation();
  const [slideIdx, setSlideIdx] = useState(0);

  const featured = useMemo(() => {
    const candidates = matches.filter((m) => m.state !== "finished");
    const pool = candidates.length > 0 ? candidates : matches;
    return [...pool]
      .sort((a, b) => {
        const va = a.isVip ? 1 : 0;
        const vb = b.isVip ? 1 : 0;
        return vb - va || b.starRating - a.starRating || b.confidence - a.confidence;
      })
      .slice(0, 5);
  }, [matches]);

  if (featured.length === 0) return null;

  const safeIdx = slideIdx % featured.length;
  const match = featured[safeIdx];
  const originState = {
    from: `${location.pathname}${location.search}`,
    fromLabel: "Matches",
  };

  return (
    <aside className="sofa-card overflow-hidden p-4" aria-label="Featured match spotlight">
      {/* Competition Header */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {match.leagueLogo || match.countryLogo ? (
            <img
              src={match.leagueLogo || match.countryLogo}
              alt=""
              className="h-5 w-5 shrink-0 rounded-full bg-white object-contain"
            />
          ) : null}
          <span className="truncate font-bold text-[#5A6270] dark:text-[#9AA1AE]">
            {match.leagueName}
          </span>
        </div>
        <span className="shrink-0 rounded-full bg-[#EEF1FE] px-2 py-0.5 text-[10px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
          Featured
        </span>
      </div>

      {/* SofaScore 3-Column Crest Matchup */}
      <Link
        to={`/app/match/${match.id}?tab=analysis`}
        state={originState}
        className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center group"
      >
        <div className="flex flex-col items-center">
          <TeamBadge src={match.teamHomeBadge} name={match.homeTeam} size="lg" />
          <span className="mt-2 line-clamp-1 text-xs font-bold text-[#12141C] group-hover:text-[#374DF5] dark:text-white dark:group-hover:text-[#6C7EFF]">
            {match.homeTeam}
          </span>
        </div>

        <div className="px-2">
          {match.homeScore !== null ? (
            <div className="font-odds text-xl font-extrabold text-[#12141C] dark:text-white">
              {match.homeScore} - {match.awayScore}
            </div>
          ) : (
            <div className="font-odds text-base font-extrabold text-[#12141C] dark:text-white">
              {match.kickoffTime}
            </div>
          )}
          <div
            className={`mt-0.5 text-[11px] font-semibold ${
              match.state === "live" ? "text-[#D92D20]" : "text-[#8A92A0]"
            }`}
          >
            {match.state === "live" ? match.status : match.matchDate}
          </div>
        </div>

        <div className="flex flex-col items-center">
          <TeamBadge src={match.teamAwayBadge} name={match.awayTeam} size="lg" />
          <span className="mt-2 line-clamp-1 text-xs font-bold text-[#12141C] group-hover:text-[#374DF5] dark:text-white dark:group-hover:text-[#6C7EFF]">
            {match.awayTeam}
          </span>
        </div>
      </Link>

      {/* SofaScore "Who will win?" / AI Tip Box */}
      <div className="mt-4 rounded-xl bg-[#F3F5F9] p-3.5 dark:bg-[#242838]">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold text-[#12141C] dark:text-white">Who will win?</div>
            <div className="text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
              AI Model Probability Split
            </div>
          </div>
          <Trophy className="h-4 w-4 text-[#374DF5] dark:text-[#6C7EFF]" />
        </div>

        <div className="mt-3">
          <ProbabilityBar home={match.probHome} draw={match.probDraw} away={match.probAway} />
        </div>

        <div className="mt-3 flex items-center justify-between rounded-lg bg-white px-2.5 py-2 text-xs ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
          <span className="inline-flex items-center gap-1 font-extrabold text-[#374DF5] dark:text-[#8090FF]">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>{match.aiPick}</span>
          </span>
          <span className="rounded bg-[#EEF1FE] px-1.5 py-0.5 font-odds text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
            {match.confidence}% conf
          </span>
        </div>
      </div>

      <Link
        to={`/app/match/${match.id}?tab=analysis`}
        state={originState}
        className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#EEF1FE] text-xs font-extrabold text-[#374DF5] transition hover:bg-[#374DF5] hover:text-white dark:bg-[#242B4D] dark:text-[#8090FF] dark:hover:bg-[#374DF5] dark:hover:text-white"
      >
        <span>Open Match Analysis</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>

      {/* Carousel Controls */}
      {featured.length > 1 && (
        <div className="mt-3.5 flex items-center justify-between border-t border-[#ECEFF4] pt-2.5 text-xs dark:border-[#262B3D]">
          <button
            type="button"
            onClick={() => setSlideIdx((i) => (i - 1 + featured.length) % featured.length)}
            className="inline-flex items-center gap-0.5 font-bold text-[#374DF5] hover:underline dark:text-[#6C7EFF]"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Previous
          </button>

          <div className="flex items-center gap-1.5">
            {featured.map((f, idx) => (
              <button
                key={f.id}
                type="button"
                aria-label={`Featured match ${idx + 1}`}
                onClick={() => setSlideIdx(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === safeIdx ? "w-4 bg-[#374DF5]" : "w-1.5 bg-[#C4CAD4] dark:bg-[#3A4056]"
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSlideIdx((i) => (i + 1) % featured.length)}
            className="inline-flex items-center gap-0.5 font-bold text-[#374DF5] hover:underline dark:text-[#6C7EFF]"
          >
            Next <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </aside>
  );
}
