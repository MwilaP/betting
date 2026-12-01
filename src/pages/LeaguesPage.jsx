import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, ChevronRight, Globe, Search, Star } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiFetch, peekApiCache } from "../lib/api.js";
import { EmptyState, LoadingList } from "../components/UI.jsx";

export default function LeaguesPage() {
  const { pushToast } = useAuth();
  const navigate = useNavigate();

  const [leagues, setLeagues] = useState(() => peekApiCache("/api/leagues")?.leagues || []);
  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [activeOnly, setActiveOnly] = useState(true);
  const [loading, setLoading] = useState(() => !peekApiCache("/api/leagues"));

  useEffect(() => {
    apiFetch("/api/leagues")
      .then((d) => setLeagues(d.leagues || []))
      .catch((e) => pushToast(e.message || "Failed to load leagues", "error"))
      .finally(() => setLoading(false));
  }, [pushToast]);

  const toggleFav = async (league) => {
    try {
      const data = await apiFetch(`/api/leagues/${league.id}/favorite`, { method: "POST" });
      setLeagues((prev) =>
        prev.map((l) => (l.id === league.id ? { ...l, isFavorite: data.isFavorite } : l))
      );
      pushToast(
        data.isFavorite
          ? `Pinned ${league.name} to favourites`
          : `Removed ${league.name} from favourites`,
        "info"
      );
    } catch (err) {
      pushToast(err.message || "Could not update favourite.", "error");
    }
  };

  const hasAnyActive = useMemo(() => leagues.some((l) => (l.matchCount || 0) > 0), [leagues]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leagues.filter((l) => {
      if (favOnly && !l.isFavorite) return false;
      if (activeOnly && hasAnyActive && !(l.matchCount > 0) && !q) return false;
      if (!q) return true;
      return l.name.toLowerCase().includes(q) || l.countryName.toLowerCase().includes(q);
    });
  }, [leagues, favOnly, activeOnly, hasAnyActive, query]);

  return (
    <div className="space-y-3.5">
      <div className="sofa-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-extrabold text-[#12141C] sm:text-lg dark:text-white">
              Competitions Directory
            </h1>
            <p className="text-xs text-[#7A8291] dark:text-[#9AA1AE]">
              Pin favourite competitions or select any league to inspect its fixtures
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveOnly((a) => !a)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                activeOnly
                  ? "bg-[#374DF5] text-white"
                  : "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Active
            </button>

            <button
              type="button"
              onClick={() => setFavOnly((f) => !f)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                favOnly
                  ? "bg-amber-400 text-[#12141C]"
                  : "bg-[#EDF1F6] text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]"
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${favOnly ? "fill-[#12141C]" : ""}`} />
              Favourites
            </button>
          </div>
        </div>

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8A92A0]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search competition or country..."
            className="h-10 w-full rounded-xl border border-[#E2E6EE] bg-[#F3F5F9] pr-4 pl-10 text-sm outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838]"
          />
        </div>
      </div>

      {loading ? (
        <LoadingList rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No competitions found"
          description="Try clearing your search or turning off Active / Favourites filters to browse the full catalog."
          action={
            (favOnly || activeOnly || query) && (
              <button
                type="button"
                onClick={() => {
                  setFavOnly(false);
                  setActiveOnly(false);
                  setQuery("");
                }}
                className="h-9 rounded-full bg-[#374DF5] px-4 text-xs font-bold text-white"
              >
                Show All Competitions
              </button>
            )
          }
        />
      ) : (
        <div className="sofa-card divide-y divide-[#ECEFF4] overflow-hidden dark:divide-[#262B3D]">
          {filtered.map((l) => {
            const logo = l.leagueLogo || l.countryLogo || "";
            const count = Number(l.matchCount) || 0;
            return (
              <div
                key={l.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-[#F7F9FC] dark:hover:bg-[#222636]"
              >
                <button
                  type="button"
                  onClick={() => navigate(`/app?day=all&league=${l.id}`)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  {logo ? (
                    <img
                      src={logo}
                      alt=""
                      loading="lazy"
                      className="h-8 w-8 shrink-0 rounded-lg bg-white object-contain p-0.5 ring-1 ring-[#E5E9F0] dark:ring-[#2B3042]"
                    />
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF1FE] font-odds text-[11px] font-extrabold text-[#374DF5] dark:bg-[#242838] dark:text-[#6C7EFF]">
                      {l.countryCode}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-bold text-[#12141C] dark:text-white">{l.name}</div>
                    <div className="flex items-center gap-2 text-[11px] text-[#7A8291] dark:text-[#9AA1AE]">
                      <span className="truncate">{l.countryName}</span>
                      {count > 0 ? (
                        <span className="shrink-0 rounded-full bg-[#EEF1FE] px-2 py-0.2 font-odds text-[10px] font-bold text-[#374DF5] dark:bg-[#242B4D] dark:text-[#8090FF]">
                          {count} {count === 1 ? "fixture" : "fixtures"}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] text-[#9AA1AE]">Off-schedule</span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => toggleFav(l)}
                    aria-label={l.isFavorite ? `Unfavorite ${l.name}` : `Favorite ${l.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E5E9F0] hover:bg-[#F3F5F9] dark:border-[#2F354A] dark:hover:bg-[#242838]"
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        l.isFavorite ? "fill-amber-400 text-amber-400" : "text-[#8A92A0]"
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/app?day=all&league=${l.id}`)}
                    aria-label={`View ${l.name} matches`}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#8A92A0] hover:bg-[#F3F5F9] dark:hover:bg-[#242838]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
