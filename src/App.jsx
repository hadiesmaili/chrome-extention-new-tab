import { useEffect, useState } from "react";
import Bookmarks from "./components/Bookmarks";
import { ChatProvider } from "./chat";
import Dashboard from "./components/Dashboard";
import LocalAI from "./components/LocalAI";
import Settings from "./components/Settings";
import Tools from "./components/Tools";
import Welcome from "./components/Welcome";
import { Icons, ToastProvider, useToast } from "./components/ui";
import { useStore } from "./store";

const TABS = [
  {
    id: "dashboard",
    label: "داشبورد و تمرکز",
    key: "1",
    icon: Icons.grid,
    Panel: Dashboard,
  },
  {
    id: "tools",
    label: "ابزارهای فوری",
    key: "2",
    icon: Icons.bolt,
    Panel: Tools,
  },
  {
    id: "bookmarks",
    label: "تب‌ها و نشانک‌ها",
    key: "3",
    icon: Icons.bookmark,
    Panel: Bookmarks,
  },
  {
    id: "localai",
    label: "هوش لوکال",
    key: "4",
    icon: Icons.spark,
    Panel: LocalAI,
  },
  {
    id: "settings",
    label: "تنظیمات",
    key: "5",
    icon: Icons.gear,
    Panel: Settings,
  },
];

function Shell() {
  const { state } = useStore();
  const toast = useToast();
  const [active, setActive] = useState("dashboard");

  useEffect(() => {
    document.documentElement.dataset.theme = state.settings.theme;
  }, [state.settings.theme]);

  // Number keys jump between tabs, unless the user is typing.
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const hit = TABS.find((t) => t.key === e.key);
      if (hit) {
        setActive(hit.id);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (id) => {
    setActive(id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const Panel = TABS.find((t) => t.id === active).Panel;

  return (
    <div className="min-h-screen flex flex-col antialiased selection:bg-emerald-500 selection:text-white">
      <Welcome />
      <header className="w-full px-4 sm:px-8 py-3.5 flex items-center justify-between gap-3 border-b border-borderDark/80 sticky top-0 z-40 bg-canvas/90 backdrop-blur-xl">
        <button
          type="button"
          className="flex items-center gap-2.5 group focus:outline-none shrink-0"
          onClick={() => go("dashboard")}
        >
          <div className="w-9 h-9  rounded-full bg-emerald-600 flex items-center justify-center text-fg  group-hover:scale-105 transition">
            <Icons.logo className="w-5 h-5" />
          </div>
          {/* <span className="text-xl sm:text-2xl font-black text-brand tracking-tight hidden sm:flex items-center gap-1.5">
            DevTab
            <span className="bg-emerald-500/20 border border-emerald-500/40 text-brand text-[10px] font-bold px-1.5 py-0.5 rounded-md">
              PRO
            </span>
          </span> */}
        </button>

        <nav className="flex items-center bg-surface border border-borderDark rounded-full p-1 shadow-inner text-xs sm:text-sm font-medium overflow-x-auto">
          {TABS.map((t) => {
            const on = active === t.id;
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => go(t.id)}
                aria-current={on ? "page" : undefined}
                className={`flex items-center h-11 gap-1.5 px-3 sm:px-4 py-1.5 rounded-full transition whitespace-nowrap ${
                  on
                    ? "bg-emerald-500 text-emerald-950 font-bold shadow-sm"
                    : "text-fgMuted hover:text-fg hover:bg-elevated"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="hidden md:inline">{t.label}</span>
                {/* <kbd
                  className={`hidden xl:inline-block font-mono text-[9px] px-1 rounded ${
                    on
                      ? "bg-emerald-900/30 text-emerald-950"
                      : "bg-canvas text-fgMuted"
                  }`}
                >
                  {t.key}
                </kbd> */}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {/* <div className="hidden lg:flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 text-brand text-xs px-3 py-1 rounded-full font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{isExtension ? "کلاینت لوکال (آفلاین)" : "حالت توسعه"}</span>
          </div> */}
          <button
            type="button"
            className="w-9 h-9 rounded-full bg-surface border border-borderDark flex items-center justify-center text-fgBody hover:text-fg hover:border-slate-500 transition"
            title="وضعیت ذخیره‌سازی"
            onClick={() => toast("همه تغییرات در حافظه محلی ذخیره شده‌اند")}
          >
            <Icons.bell />
          </button>
          {/* <button
            type="button"
            className="w-9 h-9 rounded-full bg-gradient-to-tr from-emerald-500 to-cyan-500 p-0.5"
            onClick={() => go('settings')}
            title="پروفایل توسعه‌دهنده"
          >
            <span className="w-full h-full rounded-full bg-surface flex items-center justify-center text-[11px] font-bold text-fg">
              {initials}
            </span>
          </button> */}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        <Panel key={active} onNavigate={go} />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      {/* Above <Shell>, so switching tabs cannot unmount a running stream. */}
      <ChatProvider>
        <Shell />
      </ChatProvider>
    </ToastProvider>
  );
}
