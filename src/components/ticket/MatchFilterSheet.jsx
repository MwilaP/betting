import { useMemo, useState } from "react";
import { BarChart3, Check, Globe, RotateCcw, Search, Star, X } from "lucide-react";
import { BottomSheet } from "../UI.jsx";
import { PROB_MATRIX_GROUPS, findProbMatrixMeta, getMatchProbValue } from "./ticketUtils.js";

const PRESET_PCTS = [0, 50, 60, 65, 70, 75, 80, 85];

export function ActiveFilterBar({
  probKey,
  minProb,
  selectedLeagues,
  leagueLookup,
  filteredCount,
  totalCount,
  onOpenSheet,
  onClearProb,
  onRemoveLeague,
  onResetAll,
}) {
  const hasProb = Number(minProb) > 0;
  const hasLeagues = selectedLeagues.length > 0;
  if (!hasProb && !hasLeagues) return null;

  const probMeta = findProbMatrixMeta(probKey);

  return (
    <div className="rounded-xl bg-[#F3F5F9] px-3 py-2 ring-1 ring-[#E5E9F0] dark:bg-[#242838] dark:ring-[#32384E]">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-[#5A6270] dark:text-[#9AA1AE]">
          Showing <strong className="font-odds text-[#374DF5] dark:text-[#6C7EFF]">{filteredCount}</strong> of{" "}
          <span className="font-odds">{totalCount}</span> matches
        </span>
        <button
          type="button"
          onClick={onResetAll}
          className="inline-flex items-center gap-1 font-bold text-[#5A6270] hover:text-[#D92D20] dark:text-[#9AA1AE]"
        >
          <RotateCcw className="h-3 w-3" />
          Reset filters
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {hasProb && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#374DF5] px-2.5 py-1 text-[11px] font-bold text-white">
            <button type="button" onClick={onOpenSheet} className="inline-flex items-center gap-1">
              <BarChart3 className="h-3 w-3" />
              <span>
                {probMeta.short} ≥ <span className="font-odds">{minProb}%</span>
              </span>
            </button>
            <button
              type="button"
              onClick={onClearProb}
              aria-label="Clear probability filter"
              className="ml-0.5 rounded-full p-0.5 hover:bg-white/20"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}

        {selectedLeagues.slice(0, 4).map((lid) => {
          const info = leagueLookup.get(lid);
          return (
            <span
              key={lid}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#12141C] ring-1 ring-[#DCE2EC] dark:bg-[#1B1E2B] dark:text-white dark:ring-[#343A4F]"
            >
              <Globe className="h-3 w-3 text-[#374DF5] dark:text-[#6C7EFF]" />
              <span className="max-w-[140px] truncate">{info ? info.name : `League #${lid}`}</span>
              <button
                type="button"
                onClick={() => onRemoveLeague(lid)}
                aria-label={`Remove ${info?.name || lid}`}
                className="rounded-full p-0.5 hover:bg-[#EDF1F6] dark:hover:bg-[#242838]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}

        {selectedLeagues.length > 4 && (
          <button
            type="button"
            onClick={onOpenSheet}
            className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#5A6270] ring-1 ring-[#DCE2EC] dark:bg-[#1B1E2B] dark:text-[#9AA1AE]"
          >
            +{selectedLeagues.length - 4} more
          </button>
        )}
      </div>
    </div>
  );
}

export default function MatchFilterSheet({
  open,
  onClose,
  allMatches,
  catalogLeagues = [],
  favoriteLeagues = [],
  probKey,
  minProb,
  selectedLeagues,
  onApply,
}) {
  const [draftProbKey, setDraftProbKey] = useState(probKey || "ai_confidence");
  const [draftMinProb, setDraftMinProb] = useState(Number(minProb) || 0);
  const [draftLeagues, setDraftLeagues] = useState(selectedLeagues || []);
  const [leagueSearch, setLeagueSearch] = useState("");
  const [favOnlyLeagues, setFavOnlyLeagues] = useState(false);

  const [prevOpen, setPrevOpen] = useState(false);
  if (open && !prevOpen) {
    setPrevOpen(true);
    setDraftProbKey(probKey || "ai_confidence");
    setDraftMinProb(Number(minProb) || 0);
    setDraftLeagues(selectedLeagues || []);
    setLeagueSearch("");
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }

  const availableLeagues = useMemo(() => {
    const byId = new Map();
    for (const m of allMatches) {
      if (!byId.has(m.leagueId)) {
        byId.set(m.leagueId, {
          id: m.leagueId,
          name: m.leagueName,
          countryName: m.countryName,
          countryCode: m.countryCode,
          logo: m.leagueLogo || m.countryLogo || "",
          starRating: m.starRating || 3,
          count: 0,
          isFavorite: favoriteLeagues.includes(m.leagueId),
        });
      }
      byId.get(m.leagueId).count += 1;
    }
    for (const c of catalogLeagues) {
      if (draftLeagues.includes(c.id) && !byId.has(c.id)) {
        byId.set(c.id, {
          id: c.id,
          name: c.name,
          countryName: c.countryName,
          countryCode: c.countryCode,
          logo: c.leagueLogo || c.countryLogo || "",
          starRating: c.starRating || 3,
          count: 0,
          isFavorite: favoriteLeagues.includes(c.id),
        });
      }
    }
    return [...byId.values()].sort((a, b) => {
      const fa = a.isFavorite ? 1 : 0;
      const fb = b.isFavorite ? 1 : 0;
      return fb - fa || b.starRating - a.starRating || b.count - a.count || a.name.localeCompare(b.name);
    });
  }, [allMatches, catalogLeagues, favoriteLeagues, draftLeagues]);

  const visibleLeagues = useMemo(() => {
    const q = leagueSearch.trim().toLowerCase();
    return availableLeagues.filter((l) => {
      if (favOnlyLeagues && !l.isFavorite) return false;
      if (!q) return true;
      return l.name.toLowerCase().includes(q) || l.countryName.toLowerCase().includes(q);
    });
  }, [availableLeagues, leagueSearch, favOnlyLeagues]);

  const previewCount = useMemo(() => {
    const leagueSet = new Set(draftLeagues);
    return allMatches.filter((m) => {
      if (leagueSet.size > 0 && !leagueSet.has(m.leagueId)) return false;
      if (draftMinProb > 0 && getMatchProbValue(m, draftProbKey) < draftMinProb) return false;
      return true;
    }).length;
  }, [allMatches, draftLeagues, draftProbKey, draftMinProb]);

  const toggleDraftLeague = (id) => {
    setDraftLeagues((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSelectProbKey = (key) => {
    setDraftProbKey(key);
    if (draftMinProb === 0) setDraftMinProb(60);
  };

  const handlePercentageInput = (raw) => {
    if (raw === "") {
      setDraftMinProb(0);
      return;
    }
    const n = Math.max(0, Math.min(99, Math.round(Number(raw) || 0)));
    setDraftMinProb(n);
  };

  const handleReset = () => {
    setDraftProbKey("ai_confidence");
    setDraftMinProb(0);
    setDraftLeagues([]);
    setLeagueSearch("");
    setFavOnlyLeagues(false);
  };

  const handleApply = () => {
    const meta = findProbMatrixMeta(draftProbKey);
    onApply({
      probKey: draftProbKey,
      minProb: draftMinProb,
      selectedLeagues: draftLeagues,
      suggestedTabId: draftMinProb > 0 ? meta.tabId : undefined,
      suggestedLine: draftMinProb > 0 ? meta.line : undefined,
    });
    onClose();
  };

  const activeMeta = findProbMatrixMeta(draftProbKey);

  return (
    <BottomSheet open={open} onClose={onClose} title="AI Probability Matrix & League Filters">
      <div className="space-y-4">
        {/* SECTION 1: AI MODEL PROBABILITY MATRIX */}
        <section className="overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white dark:border-[#2B3042] dark:bg-[#1B1E2B]">
          <div className="flex items-center justify-between border-b border-[#ECEFF4] px-4 py-2.5 dark:border-[#262B3D]">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
              <BarChart3 className="h-4 w-4 text-[#374DF5] dark:text-[#6C7EFF]" />
              AI Model Probability Matrix
            </span>
            {draftMinProb > 0 ? (
              <span className="rounded-full bg-[#374DF5] px-2.5 py-0.5 font-odds text-[10px] font-extrabold text-white">
                {activeMeta.short} ≥ {draftMinProb}%
              </span>
            ) : (
              <span className="text-[11px] font-medium text-[#8A92A0]">No minimum %</span>
            )}
          </div>

          <div className="space-y-3.5 p-3.5">
            <div className="rounded-xl bg-[#F3F5F9] p-3 dark:bg-[#242838]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#12141C] dark:text-white">
                    Minimum Probability (%)
                  </div>
                  <div className="text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                    {draftMinProb > 0
                      ? `Matches with ${activeMeta.label} ≥ ${draftMinProb}%`
                      : "Slide or pick a percentage threshold"}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-lg border border-[#D6DCE6] bg-white px-2 py-1 dark:border-[#343A4F] dark:bg-[#1B1E2B]">
                  <input
                    type="number"
                    min="0"
                    max="99"
                    aria-label="Minimum probability percentage"
                    value={draftMinProb}
                    onChange={(e) => handlePercentageInput(e.target.value)}
                    className="w-10 bg-transparent text-right font-odds text-sm font-extrabold text-[#374DF5] outline-none dark:text-[#6C7EFF]"
                  />
                  <span className="font-odds text-xs font-bold text-[#7A8291]">%</span>
                </div>
              </div>

              <input
                type="range"
                min="0"
                max="95"
                step="1"
                aria-label="Probability threshold slider"
                value={Math.min(95, draftMinProb)}
                onChange={(e) => setDraftMinProb(Number(e.target.value))}
                className="mt-3 h-2 w-full cursor-pointer accent-[#374DF5]"
              />

              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESET_PCTS.map((pctVal) => {
                  const active = draftMinProb === pctVal;
                  return (
                    <button
                      key={pctVal}
                      type="button"
                      onClick={() => setDraftMinProb(pctVal)}
                      className={`h-7 rounded-full px-2.5 font-odds text-[11px] font-bold transition ${
                        active
                          ? "bg-[#374DF5] text-white"
                          : "bg-white text-[#5A6270] ring-1 ring-[#DCE2EC] hover:text-[#374DF5] dark:bg-[#1B1E2B] dark:text-[#9AA1AE] dark:ring-[#343A4F]"
                      }`}
                    >
                      {pctVal === 0 ? "Off" : `${pctVal}%+`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              {PROB_MATRIX_GROUPS.map((group) => (
                <div key={group.category}>
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#8A92A0]">
                    {group.category}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.items.map((item) => {
                      const active = draftProbKey === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectProbKey(item.key)}
                          className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-bold transition ${
                            active
                              ? "border-[#374DF5] bg-[#374DF5] text-white"
                              : "border-[#E2E6EE] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5]/50 dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 2: MULTI-LEAGUE FILTER */}
        <section className="overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white dark:border-[#2B3042] dark:bg-[#1B1E2B]">
          <div className="flex items-center justify-between border-b border-[#ECEFF4] px-4 py-2.5 dark:border-[#262B3D]">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
              <Globe className="h-4 w-4 text-[#374DF5] dark:text-[#6C7EFF]" />
              Filter by Competitions
            </span>
            <span className="font-odds text-[11px] font-bold text-[#374DF5] dark:text-[#6C7EFF]">
              {draftLeagues.length === 0 ? "All Competitions" : `${draftLeagues.length} Selected`}
            </span>
          </div>

          <div className="space-y-2.5 p-3.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8A92A0]" />
                <input
                  type="search"
                  value={leagueSearch}
                  onChange={(e) => setLeagueSearch(e.target.value)}
                  placeholder="Search country or competition..."
                  aria-label="Search leagues to filter"
                  className="h-9 w-full rounded-xl border border-[#E2E6EE] bg-[#F3F5F9] pr-3 pl-8 text-xs outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838]"
                />
              </div>

              {favoriteLeagues.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFavOnlyLeagues((v) => !v)}
                  className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition ${
                    favOnlyLeagues
                      ? "border-[#374DF5] bg-[#374DF5] text-white"
                      : "border-[#E2E6EE] bg-[#F3F5F9] text-[#5A6270] dark:border-[#343A4F] dark:bg-[#242838] dark:text-slate-300"
                  }`}
                >
                  <Star className="h-3.5 w-3.5" />
                  Saved
                </button>
              )}

              {draftLeagues.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftLeagues([])}
                  className="h-9 shrink-0 rounded-lg px-2 text-xs font-bold text-[#374DF5] hover:underline dark:text-[#6C7EFF]"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="max-h-52 divide-y divide-[#ECEFF4] overflow-y-auto rounded-xl border border-[#E5E9F0] dark:divide-[#262B3D] dark:border-[#2B3042]">
              {visibleLeagues.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#8A92A0]">
                  No competitions match your search on this date.
                </div>
              ) : (
                visibleLeagues.map((l) => {
                  const checked = draftLeagues.includes(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => toggleDraftLeague(l.id)}
                      className={`flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left transition ${
                        checked
                          ? "bg-[#EEF1FE] dark:bg-[#242B4D]"
                          : "bg-white hover:bg-[#F6F8FC] dark:bg-[#1B1E2B] dark:hover:bg-[#222636]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                            checked
                              ? "border-[#374DF5] bg-[#374DF5] text-white"
                              : "border-[#C4CAD4] bg-white dark:border-[#3A4056] dark:bg-[#242838]"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                        {l.logo ? (
                          <img src={l.logo} alt="" className="h-4 w-4 shrink-0 rounded-full bg-white object-contain" />
                        ) : (
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF1FE] text-[8px] font-bold text-[#374DF5]">
                            {l.countryCode}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-[#12141C] dark:text-white">
                            {l.name}
                            {l.isFavorite && <span className="ml-1 text-amber-400">★</span>}
                          </div>
                          <div className="truncate text-[10px] text-[#7A8291] dark:text-[#9AA1AE]">
                            {l.countryName}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#EDF1F6] px-2 py-0.5 font-odds text-[10px] font-bold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
                        {l.count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleReset}
            className="h-11 rounded-xl border border-[#D6DCE6] px-4 text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="h-11 flex-1 rounded-xl bg-[#374DF5] px-4 text-sm font-extrabold text-white hover:bg-[#2C3EC4]"
          >
            Show {previewCount} {previewCount === 1 ? "Match" : "Matches"}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
