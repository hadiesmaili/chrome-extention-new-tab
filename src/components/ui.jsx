import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

/* ---------------------------------------------------------------- icons -- */

const I = ({ children, className = "w-4 h-4", strokeWidth = 1.8 }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const Icons = {
  bolt: (p) => (
    <I {...p}>
      <path d="M13 10V3L4 14h7v7l9-11h-7z" />
    </I>
  ),
  logo: (p) => (
    <I strokeWidth={2.5} {...p}>
      <path d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
    </I>
  ),
  grid: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
    </I>
  ),
  bookmark: (p) => (
    <I {...p}>
      <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
    </I>
  ),
  gear: (p) => (
    <I {...p}>
      <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </I>
  ),
  refresh: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
    </I>
  ),
  plus: (p) => (
    <I strokeWidth={2.5} {...p}>
      <path d="M12 4v16m8-8H4" />
    </I>
  ),
  trash: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </I>
  ),
  check: (p) => (
    <I strokeWidth={2.5} {...p}>
      <path d="M5 13l4 4L19 7" />
    </I>
  ),
  close: (p) => (
    <I strokeWidth={2.2} {...p}>
      <path d="M6 6l12 12M18 6L6 18" />
    </I>
  ),
  bell: (p) => (
    <I {...p}>
      <path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
    </I>
  ),
  arrow: (p) => (
    <I strokeWidth={2.5} {...p}>
      <path d="M15 19l-7-7 7-7" />
    </I>
  ),
  copy: (p) => (
    <I strokeWidth={1.9} {...p}>
      <path d="M8 7V5a2 2 0 012-2h9a2 2 0 012 2v9a2 2 0 01-2 2h-2" />
      <rect x="3" y="7" width="14" height="14" rx="2" />
    </I>
  ),
  download: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
    </I>
  ),
  upload: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M12 21V9m0 0L8 13m4-4l4 4M4 7V5a2 2 0 012-2h12a2 2 0 012 2v2" />
    </I>
  ),
  lock: (p) => (
    <I strokeWidth={1.9} {...p}>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 118 0v3" />
    </I>
  ),
  play: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M7 4.5v15l12-7.5-12-7.5z" />
    </I>
  ),
  pause: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M9 5v14M15 5v14" />
    </I>
  ),
  external: (p) => (
    <I strokeWidth={1.9} {...p}>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5" />
    </I>
  ),
  tab: (p) => (
    <I strokeWidth={1.8} {...p}>
      <rect x="3" y="5" width="18" height="15" rx="2" />
      <path d="M3 9h18" />
    </I>
  ),
  shield: (p) => (
    <I strokeWidth={1.8} {...p}>
      <path d="M12 3l8 3v6c0 4.5-3.2 7.9-8 9-4.8-1.1-8-4.5-8-9V6l8-3z" />
    </I>
  ),
  spark: (p) => (
    <I strokeWidth={1.8} {...p}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z" />
    </I>
  ),
  alignRight: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M4 6h16M8 12h12M10 18h10" />
    </I>
  ),
  alignCenter: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M4 6h16M6 12h12M8 18h8" />
    </I>
  ),
  alignLeft: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M4 6h16M4 12h12M4 18h10" />
    </I>
  ),
  listBullet: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </I>
  ),
  listNumber: (p) => (
    <I strokeWidth={2} {...p}>
      <path d="M10 6h10M10 12h10M10 18h10M4 5h1v4M4 13h2l-2 3h2" />
    </I>
  ),
  eraser: (p) => (
    <I strokeWidth={1.9} {...p}>
      <path d="M8 20H5l-2-2a1.4 1.4 0 010-2l9-9a1.4 1.4 0 012 0l5 5a1.4 1.4 0 010 2l-6 6H8z" />
      <path d="M8.5 11.5l5 5" />
    </I>
  ),
  note: (p) => (
    <I strokeWidth={1.8} {...p}>
      <path d="M5 4h9l5 5v11a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z" />
      <path d="M14 4v5h5M8 13h8M8 17h5" />
    </I>
  ),
  pencil: (p) => (
    <I strokeWidth={1.9} {...p}>
      <path d="M4 20h4l10-10-4-4L4 16v4z" />
      <path d="M14.5 5.5l4 4" />
    </I>
  ),
  chevron: (p) => (
    <I strokeWidth={2.2} {...p}>
      <path d="M6 9l6 6 6-6" />
    </I>
  ),
  filter: (p) => (
    <I strokeWidth={1.9} {...p}>
      <path d="M4 5h16l-6 7v6l-4 2v-8L4 5z" />
    </I>
  ),
  tag: (p) => (
    <I strokeWidth={1.8} {...p}>
      <path d="M12.5 3H20a1 1 0 011 1v7.5a2 2 0 01-.6 1.4l-7 7a2 2 0 01-2.8 0l-6.5-6.5a2 2 0 010-2.8l7-7A2 2 0 0112.5 3z" />
      <path d="M16.5 7.5h.01" />
    </I>
  ),
  timer: (p) => (
    <I strokeWidth={1.9} {...p}>
      <circle cx="12" cy="13.5" r="8" />
      <path d="M12 9.5v4l2.5 2M9 2h6" />
    </I>
  ),
};

/* ---------------------------------------------------------------- toast -- */

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);

  const show = useCallback((message, tone = "ok") => {
    setToast({ message, tone, key: Date.now() });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  const tones = {
    ok: "border-emerald-500/40 text-brandSoft",
    error: "border-rose-500/40 text-dangerSoft",
    info: "border-cyan-500/40 text-infoSoft",
  };

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className={`fixed top-16 left-1/2 -translate-x-1/2 z-[60] bg-surfaceCard border px-4 py-2 rounded-xl text-xs shadow-2xl flex items-center gap-2 transition-all duration-300 ${
          toast ? "opacity-100" : "opacity-0 pointer-events-none -translate-y-2"
        } ${tones[toast?.tone ?? "ok"]}`}
      >
        {toast?.tone === "error" ? (
          <Icons.close className="w-4 h-4 shrink-0" />
        ) : (
          <Icons.check className="w-4 h-4 shrink-0" />
        )}
        <span>{toast?.message ?? ""}</span>
      </div>
    </ToastContext.Provider>
  );
}

/* ----------------------------------------------------------- primitives -- */

export const Card = ({ className = "", children, ...rest }) => (
  <section className={`glass-card rounded-3xl  ${className}`} {...rest}>
    {children}
  </section>
);

export const CardHead = ({ icon, title, subtitle, aside, className = "" }) => (
  <div
    className={`flex items-center justify-between gap-3 pb-3 border-b border-borderDark/60 ${className}`}
  >
    <div className="flex items-center gap-2.5 min-w-0">
      {icon && (
        <div className="w-8 h-8 shrink-0 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-brand text-xs font-bold">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <h2 className="text-sm sm:text-base font-bold text-fg truncate">
          {title}
        </h2>
        {subtitle && (
          <p className="text-[11px] text-fgMuted truncate">{subtitle}</p>
        )}
      </div>
    </div>
    {aside}
  </div>
);

const VARIANTS = {
  primary:
    "bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shadow-sm",
  amber:
    "bg-accentAmber hover:bg-amber-600 text-slate-950 font-bold shadow-amber-glow",
  ghost:
    "bg-elevated hover:brightness-125 text-fgBody border border-borderDark",
  subtle: "bg-canvas hover:bg-elevated text-fgBody border border-borderDark",
  danger:
    "bg-rose-500/10 hover:bg-rose-500/20 text-dangerSoft border border-rose-500/30",
};

export const Button = ({
  variant = "ghost",
  className = "",
  children,
  ...rest
}) => (
  <button
    type="button"
    className={`px-3.5 py-2 rounded-xl text-xs transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 ${VARIANTS[variant]} ${className}`}
    {...rest}
  >
    {children}
  </button>
);

export const Input = ({ className = "", ...rest }) => (
  <input
    className={`w-full bg-canvas border border-borderDark text-xs text-fg rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-500 placeholder:text-fgSubtle transition ${className}`}
    {...rest}
  />
);

export const Textarea = ({ className = "", ...rest }) => (
  <textarea
    className={`w-full bg-canvas border border-borderDark text-xs text-fg rounded-xl px-3 py-2.5 leading-relaxed focus:outline-none focus:border-emerald-500 placeholder:text-fgSubtle transition resize-y ${className}`}
    {...rest}
  />
);

export const Select = ({ className = "", children, ...rest }) => (
  <select
    className={`w-full bg-canvas border border-borderDark rounded-xl text-xs text-fgBody px-3 py-2.5 focus:outline-none focus:border-emerald-500 ${className}`}
    {...rest}
  >
    {children}
  </select>
);

// Tailwind scans source statically, so accent classes are spelled out in full
// rather than interpolated.
export const ACCENTS = {
  emerald: {
    dot: "bg-emerald-400",
    text: "text-brand",
    pill: "bg-emerald-500/15 text-brandSoft border-emerald-500/30",
    chip: "bg-emerald-500/10 text-brand",
    hover: "hover:border-emerald-500/50",
  },
  cyan: {
    dot: "bg-cyan-400",
    text: "text-info",
    pill: "bg-cyan-500/15 text-infoSoft border-cyan-500/30",
    chip: "bg-cyan-500/10 text-info",
    hover: "hover:border-cyan-500/50",
  },
  amber: {
    dot: "bg-amber-400",
    text: "text-warn",
    pill: "bg-amber-500/15 text-warnSoft border-amber-500/30",
    chip: "bg-amber-500/10 text-warn",
    hover: "hover:border-amber-500/50",
  },
  blue: {
    dot: "bg-blue-400",
    text: "text-accentBlue",
    pill: "bg-blue-500/15 text-accentBlueSoft border-blue-500/30",
    chip: "bg-blue-500/10 text-accentBlue",
    hover: "hover:border-blue-500/50",
  },
  purple: {
    dot: "bg-purple-400",
    text: "text-insight",
    pill: "bg-purple-500/15 text-insightSoft border-purple-500/30",
    chip: "bg-purple-500/10 text-insight",
    hover: "hover:border-purple-500/50",
  },
  rose: {
    dot: "bg-rose-400",
    text: "text-danger",
    pill: "bg-rose-500/15 text-dangerSoft border-rose-500/30",
    chip: "bg-rose-500/10 text-danger",
    hover: "hover:border-rose-500/50",
  },
};

export const accent = (name) => ACCENTS[name] ?? ACCENTS.emerald;

export const Pill = ({ tone = "emerald", children, className = "" }) => (
  <span
    className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${accent(tone).pill} ${className}`}
  >
    {children}
  </span>
);

export const Switch = ({ checked, onChange, label, hint }) => (
  <label className="flex items-center justify-between gap-3 cursor-pointer group">
    <span className="min-w-0">
      <span className="block text-fgBody font-semibold text-xs">{label}</span>
      {hint && (
        <span className="block text-[11px] text-fgMuted mt-0.5">{hint}</span>
      )}
    </span>
    <span
      className={`relative w-10 h-5 shrink-0 rounded-full transition ${
        checked ? "bg-emerald-500" : "bg-elevated border border-borderDark"
      }`}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
          checked ? "right-[1.375rem]" : "right-0.5"
        }`}
      />
    </span>
  </label>
);

/* ---------------------------------------------------------------- modal -- */

const MODAL_WIDTHS = { md: "max-w-md", lg: "max-w-2xl" };

export function Modal({ open, title, onClose, children, footer, size = "md" }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  // Portalled to <body> so no ancestor can affect it — the task card that
  // opens this dialog is itself dimmed and click-blocked by focus mode.
  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`glass-card rounded-3xl shadow-bento w-full fade-in flex flex-col max-h-[90vh] ${
          MODAL_WIDTHS[size] ?? MODAL_WIDTHS.md
        }`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-borderDark/60 shrink-0">
          <h3 className="text-sm font-bold text-fg">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-fgMuted hover:text-fg transition p-1 rounded-lg"
            aria-label="بستن"
          >
            <Icons.close />
          </button>
        </div>
        {/* A tall body scrolls inside the dialog so the footer stays reachable. */}
        <div className="px-5 py-4 space-y-3 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-5 py-4 border-t border-borderDark/60 flex items-center gap-2 justify-end shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export const Field = ({ label, children, hint }) => (
  <label className="block space-y-1.5">
    <span className="block text-xs text-fgMuted">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-fgSubtle">{hint}</span>}
  </label>
);
