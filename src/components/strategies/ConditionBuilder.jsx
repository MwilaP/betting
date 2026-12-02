import { Plus, Sparkles, Target, Trash2 } from "lucide-react";

const TARGETS = [
  { id: "home", label: "Home Team" },
  { id: "away", label: "Away Team" },
  { id: "combined", label: "Combined Match" },
];

const PERIODS = [
  { id: "l3", label: "Last 3 matches" },
  { id: "l5", label: "Last 5 matches" },
  { id: "l10", label: "Last 10 matches" },
  { id: "l15", label: "Last 15 matches" },
  { id: "season", label: "Season" },
];

const OPERATORS = [
  { id: ">=", label: "≥" },
  { id: ">", label: ">" },
  { id: "<=", label: "≤" },
  { id: "<", label: "<" },
];

export default function ConditionBuilder({
  templates = [],
  objectives = [],
  statCatalog = { team: [], combined: [] },
  activeTemplateId = "",
  objective,
  setObjective,
  conditions,
  setConditions,
  onSelectTemplate,
}) {
  const objectiveGroups = objectives.reduce((acc, o) => {
    if (!acc[o.group]) acc[o.group] = [];
    acc[o.group].push(o);
    return acc;
  }, {});

  const groupStats = (target) => {
    const list = target === "combined" ? statCatalog.combined || [] : statCatalog.team || [];
    return list.reduce((acc, s) => {
      if (!acc[s.group]) acc[s.group] = [];
      acc[s.group].push(s);
      return acc;
    }, {});
  };

  const findStatMeta = (target, statId) => {
    const list = target === "combined" ? statCatalog.combined || [] : statCatalog.team || [];
    return list.find((s) => s.id === statId) || list[0] || { defaultVal: 60, step: 5, unit: "%" };
  };

  const updateCond = (idx, patch) => {
    setConditions((prev) =>
      prev.map((c, i) => {
        if (i !== idx) return c;
        const next = { ...c, ...patch };
        if (patch.target && patch.target !== c.target) {
          const list = patch.target === "combined" ? statCatalog.combined || [] : statCatalog.team || [];
          const first = list[0];
          if (first) {
            next.stat = first.id;
            next.value = first.defaultVal;
          }
        } else if (patch.stat && patch.stat !== c.stat) {
          const meta = findStatMeta(next.target, patch.stat);
          next.value = meta.defaultVal;
        }
        return next;
      })
    );
  };

  const addCondition = () => {
    const defaultStat = (statCatalog.team || []).find((s) => s.id === "btts_pct") || {
      id: "over_25_pct",
      defaultVal: 60,
    };
    setConditions((prev) => [
      ...prev,
      {
        target: prev.length % 2 === 0 ? "home" : "away",
        stat: defaultStat.id,
        period: "l10",
        op: ">=",
        value: defaultStat.defaultVal,
      },
    ]);
  };

  const removeCond = (idx) => {
    setConditions((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  return (
    <div className="space-y-4">
      {/* 6 Strategy Templates Strip */}
      {templates.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-[#12141C] dark:text-white">
            <Sparkles className="h-3.5 w-3.5 text-[#374DF5]" />
            <span>Strategy Templates</span>
            <span className="text-[11px] font-medium text-[#8A92A0]">
              · Start from a proven blueprint and customize
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((tpl) => {
              const active = activeTemplateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onSelectTemplate?.(tpl)}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                    active
                      ? "border-[#374DF5] bg-[#EEF1FE]/85 ring-1 ring-[#374DF5]/40 dark:bg-[#242B4D]/75"
                      : "border-[#E5E9F0] bg-[#F7F9FC] hover:border-[#374DF5]/50 hover:bg-white dark:border-[#2B3042] dark:bg-[#202434] dark:hover:bg-[#242838]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#12141C] dark:text-white">
                      {tpl.name}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-odds text-[10px] font-bold text-[#374DF5] ring-1 ring-[#DCE2EC] dark:bg-[#1B1E2B] dark:text-[#8090FF] dark:ring-[#32384E]">
                      {tpl.conditions.length} rules
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#5A6270] dark:text-[#9AA1AE]">
                    {tpl.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Visual WHEN / AND / THEN Logical Formula */}
      <div className="space-y-2.5 rounded-2xl border border-[#DCE2EC] bg-[#F7F9FC] p-3 sm:p-4 dark:border-[#2B3042] dark:bg-[#161925]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wide text-[#5A6270] dark:text-[#9AA1AE]">
            Logical Strategy Formula
          </span>
          <button
            type="button"
            onClick={addCondition}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#EEF1FE] px-2.5 text-xs font-extrabold text-[#374DF5] hover:bg-[#374DF5] hover:text-white dark:bg-[#242B4D] dark:text-[#8090FF]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Condition
          </button>
        </div>

        <div className="space-y-2">
          {conditions.map((c, idx) => {
            const grouped = groupStats(c.target);
            const meta = findStatMeta(c.target, c.stat);
            return (
              <div
                key={idx}
                className="flex flex-col gap-2 rounded-xl border border-[#E5E9F0] bg-white p-2.5 sm:flex-row sm:flex-wrap sm:items-center dark:border-[#2B3042] dark:bg-[#1B1E2B]"
              >
                {idx === 0 ? (
                  <span className="inline-flex h-7 w-14 shrink-0 items-center justify-center rounded-lg bg-[#374DF5] font-odds text-[11px] font-extrabold text-white">
                    WHEN
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateCond(idx, { combinator: c.combinator === "OR" ? "AND" : "OR" })}
                    title="Click to toggle AND / OR matching branch"
                    className={`inline-flex h-7 w-14 shrink-0 items-center justify-center rounded-lg font-odds text-[11px] font-extrabold transition ${
                      c.combinator === "OR"
                        ? "bg-amber-400/25 text-amber-800 ring-1 ring-amber-400/50 dark:text-amber-300"
                        : "bg-[#EDF1F6] text-[#12141C] hover:bg-[#DCE2EC] dark:bg-[#242838] dark:text-white"
                    }`}
                  >
                    {c.combinator === "OR" ? "OR" : "AND"}
                  </button>
                )}

                <select
                  value={c.target}
                  aria-label={`Condition ${idx + 1} target`}
                  onChange={(e) => updateCond(idx, { target: e.target.value })}
                  className="h-9 rounded-lg border border-[#DCE2EC] bg-[#F3F5F9] px-2.5 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                >
                  {TARGETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>

                <select
                  value={c.stat}
                  aria-label={`Condition ${idx + 1} statistic`}
                  onChange={(e) => updateCond(idx, { stat: e.target.value })}
                  className="h-9 min-w-[170px] flex-1 rounded-lg border border-[#DCE2EC] bg-[#F3F5F9] px-2.5 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                >
                  {Object.entries(grouped).map(([grpName, list]) => (
                    <optgroup key={grpName} label={grpName}>
                      {list.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <select
                  value={c.period}
                  aria-label={`Condition ${idx + 1} period`}
                  onChange={(e) => updateCond(idx, { period: e.target.value })}
                  className="h-9 rounded-lg border border-[#DCE2EC] bg-[#F3F5F9] px-2.5 text-xs font-bold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                >
                  {PERIODS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1.5">
                  <select
                    value={c.op}
                    aria-label={`Condition ${idx + 1} operator`}
                    onChange={(e) => updateCond(idx, { op: e.target.value })}
                    className="h-9 w-16 rounded-lg border border-[#DCE2EC] bg-[#F3F5F9] px-2 text-center font-odds text-sm font-extrabold text-[#374DF5] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-[#8090FF]"
                  >
                    {OPERATORS.map((op) => (
                      <option key={op.id} value={op.id}>
                        {op.label}
                      </option>
                    ))}
                  </select>

                  <div className="relative flex items-center">
                    <input
                      type="number"
                      step={meta.step || 1}
                      value={c.value}
                      aria-label={`Condition ${idx + 1} value`}
                      onChange={(e) => updateCond(idx, { value: Number(e.target.value) })}
                      className="h-9 w-22 rounded-lg border border-[#DCE2EC] bg-white pr-6 pl-2.5 font-odds text-xs font-extrabold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#242838] dark:text-white"
                    />
                    {meta.unit && (
                      <span className="pointer-events-none absolute right-2 font-odds text-[10px] font-bold text-[#8A92A0]">
                        {meta.unit}
                      </span>
                    )}
                  </div>

                  {conditions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeCond(idx)}
                      aria-label={`Remove condition ${idx + 1}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#8A92A0] hover:bg-[#FDECEC] hover:text-[#D92D20]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* THEN Target Objective */}
        <div className="flex flex-col gap-2 rounded-xl border border-[#374DF5]/35 bg-[#EEF1FE]/65 p-2.5 sm:flex-row sm:items-center dark:border-[#5E72FF]/40 dark:bg-[#242B4D]/60">
          <span className="inline-flex h-7 w-14 shrink-0 items-center justify-center rounded-lg bg-[#0F9D58] font-odds text-[11px] font-extrabold text-white">
            THEN
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#12141C] dark:text-white">
            <Target className="h-4 w-4 text-[#374DF5] dark:text-[#8090FF]" />
            <span>Target Outcome Objective:</span>
          </span>
          <select
            value={objective}
            aria-label="Target outcome objective"
            onChange={(e) => setObjective(e.target.value)}
            className="h-9 flex-1 rounded-lg border border-[#374DF5]/30 bg-white px-3 text-xs font-extrabold text-[#12141C] outline-none focus:border-[#374DF5] dark:border-[#343A4F] dark:bg-[#1B1E2B] dark:text-white"
          >
            {Object.entries(objectiveGroups).map(([grp, list]) => (
              <optgroup key={grp} label={grp}>
                {list.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
