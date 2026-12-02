import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Minus, Plus, RotateCcw, Search, Sparkles, Star } from "lucide-react";
import { BottomSheet } from "../UI.jsx";
import { isoDate } from "./ticketUtils.js";

const DATE_OPTIONS = [
  { id: "today", label: "Today", dates: () => [isoDate(0)] },
  { id: "tomorrow", label: "Tomorrow", dates: () => [isoDate(1)] },
  { id: "both", label: "Today + Tomorrow", dates: () => [isoDate(0), isoDate(1)] },
];
const PREDICTION_TYPES = [
  { id: "all", label: "All" },
  { id: "1X2", label: "1X2" },
  { id: "Double Chance", label: "Double Chance" },
  { id: "Over/Under", label: "Over/Under" },
  { id: "BTTS", label: "BTTS" },
];
const ODDS_PRESETS = [
  { label: "Safe", min: "1.5", max: "3" },
  { label: "Balanced", min: "3", max: "8" },
  { label: "Bold", min: "8", max: "30" },
];

const SOURCE_MODES = [
  { id: "strategies", label: "Approved Strategies" },
  { id: "screener", label: "High-Hit Screener" },
  { id: "ai", label: "AI Classic" },
];
const DEFAULTS = { sourceMode: "strategies", maxOnePerLeague: true, date: "today", leagues: [], type: "all", games: 3, min: "2", max: "10" };

export default function AutoGenSheet({ open, onClose, leagues, onGenerate }) {
  const [f, setF] = useState(DEFAULTS);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [leagueQuery, setLeagueQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));

  const visibleLeagues = useMemo(() => {
    const q = leagueQuery.trim().toLowerCase();
    return leagues
      .filter((l) => !q || l.name.toLowerCase().includes(q) || l.countryName.toLowerCase().includes(q))
      .slice(0, 120);
  }, [leagues, leagueQuery]);

  const toggleLeague = (id) =>
    set({ leagues: f.leagues.includes(id) ? f.leagues.filter((x) => x !== id) : [...f.leagues, id] });

  const favoriteIds = leagues.filter((l) => l.isFavorite).map((l) => l.id);

  const reset = () => {
    setF(DEFAULTS);
    setError("");
    setLeagueQuery("");
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const min = Number(f.min);
    const max = Number(f.max);
    if (!(min >= 1) || !(max >= 1)) return setError("Enter a valid odds range (minimum 1.00).");
    if (min > max) return setError("Minimum total odds cannot be higher than the maximum.");
    setBusy(true);
    try {
      await onGenerate({
        sourceMode: f.sourceMode,
        maxOnePerLeague: f.maxOnePerLeague,
        dates: DATE_OPTIONS.find((d) => d.id === f.date).dates(),
        leagues: f.leagues,
        predictionType: f.type,
        numberOfGames: f.games,
        minOdds: min,
        maxOdds: max,
      });
    } catch (err) {
      setError(err.message || "Could not generate a ticket.");
    } finally {
      setBusy(false);
    }
  };

  const label = "mb-1.5 block text-[11px] font-bold tracking-wide text-[#7A8291] uppercase dark:text-[#9AA1AE]";
  const chip = (active) =>
    `h-8 rounded-full px-3.5 text-xs font-bold transition ${
      active
        ? "bg-[#374DF5] text-white"
        : "bg-[#F3F5F9] text-[#12141C] hover:bg-[#E7ECFA] dark:bg-[#242838] dark:text-[#E5E9F0]"
    }`;

  return (
    <BottomSheet open={open} onClose={onClose} title="Auto-generate Ticket">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <span className={label}>Generation source</span>
          <div className="flex flex-wrap gap-1.5">
            {SOURCE_MODES.map((m) => (
              <button key={m.id} type="button" onClick={() => set({ sourceMode: m.id })} className={chip(f.sourceMode === m.id)}>
                {m.label}
              </button>
            ))}
          </div>
          <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#5A6270] dark:text-[#9AA1AE]">
            <input
              type="checkbox"
              checked={f.maxOnePerLeague}
              onChange={(e) => set({ maxOnePerLeague: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-[#374DF5]"
            />
            <span>Max 1 leg per competition (reduce correlated risk)</span>
          </label>
        </div>

        <div>
          <span className={label}>Date</span>
          <div className="flex flex-wrap gap-1.5">
            {DATE_OPTIONS.map((d) => (
              <button key={d.id} type="button" onClick={() => set({ date: d.id })} className={chip(f.date === d.id)}>
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className={label}>Competitions</span>
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            aria-expanded={pickerOpen}
            className="flex h-10 w-full items-center justify-between rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] px-3.5 text-xs font-bold text-[#12141C] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
          >
            <span>{f.leagues.length === 0 ? "All competitions" : `${f.leagues.length} selected`}</span>
            {pickerOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {pickerOpen && (
            <div className="mt-2 overflow-hidden rounded-xl border border-[#E5E9F0] dark:border-[#2B3042]">
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[#ECEFF4] bg-[#F7F9FC] p-2 dark:border-[#262B3D] dark:bg-[#171A26]">
                <div className="relative min-w-[8rem] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8A92A0]" />
                  <input
                    type="search"
                    value={leagueQuery}
                    onChange={(e) => setLeagueQuery(e.target.value)}
                    placeholder="Search leagues"
                    aria-label="Search leagues"
                    className="h-8 w-full rounded-lg border border-[#D6DCE6] bg-white pr-2 pl-8 text-xs dark:border-[#343A4F] dark:bg-[#242838]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => set({ leagues: favoriteIds })}
                  disabled={favoriteIds.length === 0}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-400/20 px-2.5 text-xs font-bold text-amber-700 disabled:opacity-40 dark:text-amber-300"
                >
                  <Star className="h-3 w-3" /> Favorites
                </button>
                <button
                  type="button"
                  onClick={() => set({ leagues: visibleLeagues.map((l) => l.id) })}
                  className="h-8 rounded-lg bg-[#EDF1F6] px-2.5 text-xs font-bold dark:bg-[#242838]"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => set({ leagues: [] })}
                  className="h-8 rounded-lg bg-[#EDF1F6] px-2.5 text-xs font-bold dark:bg-[#242838]"
                >
                  Clear
                </button>
              </div>
              <ul className="max-h-52 divide-y divide-[#ECEFF4] overflow-y-auto dark:divide-[#262B3D]">
                {visibleLeagues.map((l) => (
                  <li key={l.id}>
                    <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs hover:bg-[#F6F8FC] dark:hover:bg-[#222636]">
                      <input
                        type="checkbox"
                        checked={f.leagues.includes(l.id)}
                        onChange={() => toggleLeague(l.id)}
                        className="h-4 w-4 rounded accent-[#374DF5]"
                      />
                      <span className="min-w-0 flex-1 truncate font-bold text-[#12141C] dark:text-white">{l.name}</span>
                      <span className="shrink-0 text-[#7A8291] dark:text-[#9AA1AE]">{l.countryName}</span>
                    </label>
                  </li>
                ))}
                {visibleLeagues.length === 0 && (
                  <li className="px-3 py-4 text-center text-xs text-[#8A92A0]">No competitions found</li>
                )}
              </ul>
            </div>
          )}
        </div>

        <div>
          <span className={label}>Market type</span>
          <div className="flex flex-wrap gap-1.5">
            {PREDICTION_TYPES.map((t) => (
              <button key={t.id} type="button" onClick={() => set({ type: t.id })} className={chip(f.type === t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className={label}>Number of games</span>
            <div className="flex h-10 items-center justify-between rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] dark:border-[#343A4F] dark:bg-[#242838]">
              <button
                type="button"
                onClick={() => set({ games: Math.max(1, f.games - 1) })}
                aria-label="Fewer games"
                className="flex h-10 w-10 items-center justify-center text-[#5A6270] dark:text-[#9AA1AE]"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="font-odds text-base font-extrabold text-[#12141C] dark:text-white" aria-live="polite">
                {f.games}
              </span>
              <button
                type="button"
                onClick={() => set({ games: Math.min(10, f.games + 1) })}
                aria-label="More games"
                className="flex h-10 w-10 items-center justify-center text-[#5A6270] dark:text-[#9AA1AE]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div>
            <span className={label}>Total odds range</span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="1"
                value={f.min}
                onChange={(e) => set({ min: e.target.value })}
                aria-label="Minimum total odds"
                className="h-10 w-full min-w-0 rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] px-2 text-center font-odds text-sm font-bold dark:border-[#343A4F] dark:bg-[#242838]"
              />
              <span className="text-[#8A92A0]">–</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="1"
                value={f.max}
                onChange={(e) => set({ max: e.target.value })}
                aria-label="Maximum total odds"
                className="h-10 w-full min-w-0 rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] px-2 text-center font-odds text-sm font-bold dark:border-[#343A4F] dark:bg-[#242838]"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ODDS_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => set({ min: p.min, max: p.max })}
              className={chip(f.min === p.min && f.max === p.max)}
            >
              {p.label} {p.min}–{p.max}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-[#FDECEC] px-3.5 py-2.5 text-xs font-semibold text-[#D92D20]">
            {error}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D6DCE6] text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
          <button
            type="submit"
            disabled={busy}
            className="flex h-11 flex-[2] items-center justify-center gap-2 rounded-xl bg-[#374DF5] text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-indigo-200" />}
            {busy ? "Generating..." : "Generate selections"}
          </button>
        </div>
        <p className="text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
          Selections are added to your ticket so you can review, swap or remove any of them before saving.
        </p>
      </form>
    </BottomSheet>
  );
}
