import { useEffect, useId, useRef } from "react";
import { Link } from "react-router-dom";
import { X, AlertTriangle, CheckCircle2, Info, Sparkles } from "lucide-react";

export function BrandLogo({ compact = false, onCobalt = false, to = null }) {
  const content = (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-odds text-sm font-extrabold ${
          onCobalt
            ? "bg-white text-[#2C3EC4] shadow-2xs"
            : "bg-[#374DF5] text-white shadow-xs shadow-[#374DF5]/25"
        }`}
      >
        <Sparkles className="h-4 w-4" />
      </div>
      {!compact && (
        <div className="leading-none">
          <div
            className={`font-odds text-[17px] font-extrabold tracking-tight ${
              onCobalt ? "text-white" : "text-[#12141C] dark:text-white"
            }`}
          >
            AlphaSport
            <span className={onCobalt ? "ml-1 font-bold text-indigo-200" : "ml-1 text-[#374DF5] dark:text-[#6C7EFF]"}>
              AI
            </span>
          </div>
        </div>
      )}
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/80"
      >
        {content}
      </Link>
    );
  }
  return content;
}

/**
 * SofaScore-style compact toggle switch (e.g. "Odds [ o ]").
 */
export function SofaSwitch({ checked, onChange, label, id }) {
  const autoId = useId();
  const switchId = id || autoId;
  return (
    <label htmlFor={switchId} className="inline-flex cursor-pointer items-center gap-2 select-none">
      {label && (
        <span className="text-xs font-bold text-[#12141C] dark:text-[#E5E9F0]">{label}</span>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked
            ? "bg-[#374DF5] dark:bg-[#5E72FF]"
            : "bg-[#C4CAD4] dark:bg-[#3A4056]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-0.5"
          }`}
        />
      </button>
    </label>
  );
}

const activeOverlays = [];
let overlayHistorySlotActive = false;
let ignoreNextPopCount = 0;
let globalOverlayListenersBound = false;

function syncBodyScrollLock() {
  if (typeof document === "undefined") return;
  document.body.style.overflow = activeOverlays.length > 0 ? "hidden" : "";
}

function bindGlobalOverlayListeners() {
  if (globalOverlayListenersBound || typeof window === "undefined") return;
  globalOverlayListenersBound = true;

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activeOverlays.length > 0) {
      const top = activeOverlays[activeOverlays.length - 1];
      top.onCloseRef.current?.();
    }
  });

  window.addEventListener("popstate", () => {
    if (ignoreNextPopCount > 0) {
      ignoreNextPopCount -= 1;
      return;
    }
    if (activeOverlays.length > 0) {
      overlayHistorySlotActive = false;
      const top = activeOverlays.pop();
      syncBodyScrollLock();
      top.onCloseRef.current?.();
    }
  });
}

function useOverlayDismiss(open, onClose) {
  const overlayId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    bindGlobalOverlayListeners();

    const entry = { id: overlayId, onCloseRef };
    activeOverlays.push(entry);
    syncBodyScrollLock();

    if (!overlayHistorySlotActive) {
      const prevState = window.history.state || {};
      window.history.pushState({ ...prevState, __alphasportOverlay: true }, "");
      overlayHistorySlotActive = true;
    }

    return () => {
      const idx = activeOverlays.indexOf(entry);
      if (idx !== -1) activeOverlays.splice(idx, 1);
      syncBodyScrollLock();

      setTimeout(() => {
        if (activeOverlays.length === 0 && overlayHistorySlotActive) {
          overlayHistorySlotActive = false;
          if (window.history.state?.__alphasportOverlay) {
            ignoreNextPopCount += 1;
            window.history.back();
          }
        }
      }, 0);
    };
  }, [open, overlayId]);
}

export function OutcomeBadge({ outcome }) {
  const styles = {
    won: "bg-[#EAFBF1] text-[#0F9D58] ring-[#0F9D58]/25 dark:bg-emerald-500/15 dark:text-emerald-400",
    lost: "bg-[#FDECEC] text-[#D92D20] ring-[#D92D20]/25 dark:bg-rose-500/15 dark:text-rose-400",
    push: "bg-amber-500/15 text-amber-700 ring-amber-500/25 dark:text-amber-400",
    pending: "bg-[#EDF1F6] text-[#5A6270] ring-[#D6DCE6] dark:bg-[#242838] dark:text-[#9AA1AE] dark:ring-[#343A4F]",
  };
  const dot = {
    won: "bg-[#0F9D58]",
    lost: "bg-[#D92D20]",
    push: "bg-amber-500",
    pending: "bg-[#8A92A0]",
  };
  const key = styles[outcome] ? outcome : "pending";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ${styles[key]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot[key]}`} />
      {key}
    </span>
  );
}

export function ProbabilityBar({ home, draw, away }) {
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#EDF1F6] gap-0.5 dark:bg-[#242838]">
        <div style={{ width: `${home}%` }} className="rounded-l-full bg-[#374DF5] transition-all dark:bg-[#5E72FF]" />
        <div style={{ width: `${draw}%` }} className="bg-[#9AA1AE] transition-all dark:bg-[#5A6270]" />
        <div style={{ width: `${away}%` }} className="rounded-r-full bg-[#0F9D58] transition-all dark:bg-emerald-400" />
      </div>
      <div className="flex justify-between font-odds text-[11px] font-bold">
        <span className="text-[#374DF5] dark:text-[#6C7EFF]">1 · {home}%</span>
        <span className="text-[#5A6270] dark:text-[#9AA1AE]">X · {draw}%</span>
        <span className="text-[#0F9D58] dark:text-emerald-400">2 · {away}%</span>
      </div>
    </div>
  );
}

export function LoadingList({ rows = 4 }) {
  return (
    <div className="sofa-card divide-y divide-[#E5E9F0] overflow-hidden dark:divide-[#2B3042]" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 p-4">
          <div className="h-8 w-11 animate-pulse rounded-md bg-[#EDF1F6] dark:bg-[#242838]" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#EDF1F6] dark:bg-[#242838]" />
            <div className="h-3.5 w-1/2 animate-pulse rounded bg-[#EDF1F6] dark:bg-[#242838]" />
          </div>
          <div className="h-8 w-16 animate-pulse rounded-lg bg-[#EDF1F6] dark:bg-[#242838]" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="sofa-card flex flex-col items-center justify-center px-6 py-12 text-center">
      {Icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF1FE] text-[#374DF5] dark:bg-[#242838] dark:text-[#6C7EFF]">
          <Icon className="h-6 w-6" />
        </div>
      )}
      <h3 className="text-base font-bold text-[#12141C] dark:text-white">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#5A6270] dark:text-[#9AA1AE]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function BottomSheet({ open, onClose, title, children }) {
  useOverlayDismiss(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-[#12141C]/55 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 flex max-h-[88vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl ring-1 ring-[#E5E9F0] sm:max-w-lg sm:rounded-2xl dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#D6DCE6] sm:hidden dark:bg-[#343A4F]" />
        <div className="flex items-center justify-between border-b border-[#E5E9F0] px-5 py-3.5 dark:border-[#2B3042]">
          <h2 className="text-[15px] font-bold text-[#12141C] dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EDF1F6] text-[#5A6270] hover:bg-[#E2E7F0] dark:bg-[#242838] dark:text-[#9AA1AE]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 pb-safe">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirm",
  destructive = false,
  loading = false,
  children,
}) {
  useOverlayDismiss(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true">
      <div className="fixed inset-0 bg-[#12141C]/55 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-[#E5E9F0] dark:bg-[#1B1E2B] dark:ring-[#2B3042]">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              destructive ? "bg-[#FDECEC] text-[#D92D20]" : "bg-[#EEF1FE] text-[#374DF5]"
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#12141C] dark:text-white">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#5A6270] dark:text-[#9AA1AE]">{message}</p>
          </div>
        </div>
        {children && <div className="mt-4">{children}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="h-10 rounded-xl border border-[#D6DCE6] px-4 text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`h-10 rounded-xl px-4 text-xs font-bold text-white transition ${
              destructive ? "bg-[#D92D20] hover:bg-red-700" : "bg-[#374DF5] hover:bg-[#2C3EC4]"
            } disabled:opacity-50`}
          >
            {loading ? "Please wait..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-[60] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg ring-1 ${
            t.type === "error"
              ? "bg-[#D92D20] text-white ring-red-400/40"
              : t.type === "info"
                ? "bg-[#12141C] text-white ring-slate-700"
                : "bg-[#0F9D58] text-white ring-emerald-400/40"
          }`}
        >
          {t.type === "error" ? (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          ) : t.type === "info" ? (
            <Info className="h-4 w-4 shrink-0 text-indigo-300" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{t.message}</span>
          <button type="button" onClick={() => onDismiss(t.id)} className="opacity-75 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
