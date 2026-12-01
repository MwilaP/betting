import { ChevronDown, ChevronUp } from "lucide-react";

function TournamentCrest({ group }) {
  const src = group.leagueLogo || group.countryLogo;
  if (src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={(e) => {
          e.currentTarget.style.visibility = "hidden";
        }}
        className="h-7 w-7 shrink-0 rounded-lg bg-white object-contain p-0.5 ring-1 ring-[#E5E9F0] dark:ring-[#2B3042]"
      />
    );
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EEF1FE] font-odds text-[10px] font-extrabold text-[#374DF5] dark:bg-[#242838] dark:text-[#6C7EFF]">
      {group.countryCode}
    </span>
  );
}

export default function LeagueGroup({
  group,
  open,
  onToggle,
  selectedCount = 0,
  cols = [],
  showCols = true,
  children,
}) {
  const liveInGroup = group.items.filter((m) => m.state === "live").length;

  return (
    <section className="bg-white dark:bg-[#1B1E2B]">
      {/* SofaScore Clean White Competition Header */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-[#F6F8FC] dark:hover:bg-[#222636]"
      >
        <TournamentCrest group={group} />

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] leading-tight font-bold text-[#12141C] dark:text-white">
            {group.leagueName}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-[#7A8291] dark:text-[#9AA1AE]">
            {group.countryLogo && (
              <img
                src={group.countryLogo}
                alt=""
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className="h-3.5 w-3.5 shrink-0 rounded-full object-cover"
              />
            )}
            <span className="truncate">{group.countryName}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {selectedCount > 0 && (
            <span className="rounded-full bg-[#374DF5] px-2 py-0.5 font-odds text-[10px] font-extrabold text-white">
              {selectedCount} in slip
            </span>
          )}

          {liveInGroup > 0 ? (
            <span className="rounded-full bg-[#FDECEC] px-2 py-0.5 font-odds text-[11px] font-bold text-[#D92D20] dark:bg-rose-500/20 dark:text-rose-400">
              {liveInGroup}/{group.items.length}
            </span>
          ) : (
            <span className="rounded-full bg-[#EDF1F6] px-2 py-0.5 font-odds text-[11px] font-bold text-[#5A6270] dark:bg-[#242838] dark:text-[#9AA1AE]">
              {group.items.length}
            </span>
          )}

          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E2E6EE] text-[#5A6270] dark:border-[#2F354A] dark:text-[#9AA1AE]">
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </div>
      </button>

      {open && showCols && cols?.length > 0 && (
        <div className="hidden items-center justify-between border-y border-[#ECEFF4] bg-[#F7F9FC] px-3.5 py-1 sm:flex dark:border-[#262B3D] dark:bg-[#171A26]">
          <span className="text-[10px] font-bold uppercase tracking-wide text-[#8A92A0]">
            Fixture · AI Tip
          </span>
          <div className="flex shrink-0 items-center gap-1 pr-8" aria-hidden="true">
            {cols.map((c) => (
              <span
                key={c}
                className="w-[56px] text-center font-odds text-[10px] font-bold text-[#5A6270] dark:text-[#9AA1AE]"
              >
                {c}
              </span>
            ))}
          </div>
        </div>
      )}

      {open && (
        <div className="divide-y divide-[#ECEFF4] border-t border-[#ECEFF4] dark:divide-[#262B3D] dark:border-[#262B3D]">
          {children}
        </div>
      )}
    </section>
  );
}
