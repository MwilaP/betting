import { Lock } from "lucide-react";
import { formatOdds } from "../../lib/api.js";

export function OddsButton({
  option,
  selected,
  disabled,
  onClick,
  oddsFmt,
  label,
  wide = false,
  inlineLabel = false,
}) {
  const unavailable = !option.odd;
  const off = disabled || unavailable;
  return (
    <button
      type="button"
      disabled={off}
      aria-pressed={selected}
      aria-label={`${option.pick}${option.odd ? ` at ${option.odd.toFixed(2)}` : " unavailable"}`}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
      className={`flex shrink-0 rounded-lg border transition ${
        inlineLabel
          ? "h-8 w-full flex-row items-center justify-between px-2.5"
          : wide
            ? "h-10 w-full flex-col items-center justify-center px-2 text-center"
            : "h-10 w-[52px] flex-col items-center justify-center text-center sm:w-[56px]"
      } ${
        selected
          ? "border-[#374DF5] bg-[#374DF5] text-white shadow-2xs dark:border-[#5E72FF] dark:bg-[#5E72FF]"
          : off
            ? "cursor-not-allowed border-[#E5E9F0] bg-[#F3F5F9]/60 text-[#9AA1AE] dark:border-[#262B3D] dark:bg-[#202434] dark:text-[#5A6270]"
            : "border-[#E2E6EE] bg-[#F3F5F9] text-[#12141C] hover:border-[#374DF5]/50 hover:bg-[#E8ECFA] active:bg-[#DCE3FA] dark:border-[#2F354A] dark:bg-[#242838] dark:text-[#F3F5F9] dark:hover:border-[#5E72FF]/60 dark:hover:bg-[#2C3248]"
      }`}
    >
      {label && (
        <span
          className={`leading-none font-bold ${
            inlineLabel ? "text-[11px]" : "text-[9px]"
          } ${selected ? "text-indigo-100" : "text-[#7A8291] dark:text-[#9AA1AE]"}`}
        >
          {label}
        </span>
      )}
      {unavailable ? (
        <Lock className="h-3 w-3 opacity-55" />
      ) : (
        <span className="font-odds text-[12px] leading-tight font-extrabold">
          {formatOdds(option.odd, oddsFmt)}
        </span>
      )}
    </button>
  );
}

export function TeamBadge({ src, name, size = "sm" }) {
  const dim = size === "lg" ? "h-11 w-11" : size === "md" ? "h-6 w-6" : "h-4 w-4";
  if (src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={(e) => {
          e.currentTarget.style.visibility = "hidden";
        }}
        className={`${dim} shrink-0 rounded-full bg-white object-contain`}
      />
    );
  }
  return (
    <span
      className={`flex ${dim} shrink-0 items-center justify-center rounded-full bg-[#EEF1FE] font-odds text-[9px] font-bold text-[#374DF5] dark:bg-[#242838] dark:text-[#6C7EFF]`}
    >
      {String(name || "?").slice(0, 1)}
    </span>
  );
}
