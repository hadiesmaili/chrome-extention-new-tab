import { useCallback, useEffect, useRef, useState } from "react";
import { ChatProvider } from "./chat";
import Bookmarks from "./components/Bookmarks";
import Dashboard from "./components/Dashboard";
import Focus from "./components/Focus";
import LockScreen from "./components/LockScreen";
import Notes from "./components/Notes";
import Schedules from "./components/Schedules";
import Settings from "./components/Settings";
import Tools from "./components/Tools";
import {
	Icons,
	ToastProvider,
	useToast,
	writeStickyState,
} from "./components/ui";
import Welcome from "./components/Welcome";
import { useT } from "./i18n/react";
import { toFa } from "./lib/datetime";
import { applyAppFont } from "./lib/fonts";
import {
	readLockedStateSync,
	removeLockBackdrop,
	saveLockedState,
	subscribeLockedState,
	writeLockPaint,
} from "./lib/lockscreen";
import { writeShellSync } from "./lib/storage";
import { wallpaperCss } from "./lib/wallpapers";
import { SchedulesProvider, useSchedules } from "./schedules";
import { useStore } from "./store";
import { TasksProvider } from "./tasks";

const TABS = [
	{
		id: "dashboard",
		labelKey: "app.tabs.dashboard",
		key: "1",
		icon: Icons.grid,
		Panel: Dashboard,
	},
	{
		id: "focus",
		labelKey: "app.tabs.focus",
		key: "2",
		icon: Icons.timer,
		Panel: Focus,
	},
	{
		id: "notes",
		labelKey: "app.tabs.notes",
		key: "3",
		icon: Icons.note,
		Panel: Notes,
	},
	{
		id: "tools",
		labelKey: "app.tabs.tools",
		key: "4",
		icon: Icons.bolt,
		Panel: Tools,
	},
	{
		id: "schedules",
		labelKey: "app.tabs.schedules",
		key: "5",
		icon: Icons.calendar,
		Panel: Schedules,
		// Drives the count on the tab button; see `badgeFor` below.
		badge: "schedules",
	},
	{
		id: "bookmarks",
		labelKey: "app.tabs.bookmarks",
		key: "6",
		icon: Icons.bookmark,
		Panel: Bookmarks,
	},
	// {
	// 	id: "localai",
	// 	labelKey: "app.tabs.localai",
	// 	key: "6",
	// 	icon: Icons.spark,
	// 	Panel: LocalAI,
	// },
	{
		id: "settings",
		labelKey: "app.tabs.settings",
		key: "7",
		icon: Icons.gear,
		Panel: Settings,
	},
];

function Shell() {
	const { state, setSettings } = useStore();
	const toast = useToast();
	const t = useT();
	// Overdue + near-due instalments, shown as a count on the Schedules tab so a
	// missed payment is visible from any other tab.
	const { stats: scheduleStats } = useSchedules();
	const scheduleAttention = scheduleStats.attentionCount;
	const faDigits = state.settings.faDigits;
	/* Whether a new tab opens on the lock screen is `lockScreen.lockOnOpen`.
	   On — the default — every tab opens locked: unlocking is a per-tab act and
	   deliberately not carried over, so a tab unlocked a minute ago has no say
	   over this one. Off, the stored state is read back here instead, and the
	   tab reopens however the last one was left.

	   Read in a lazy initialiser rather than an effect: the lock screen has to
	   be there on the first render or the dashboard shows through for a frame
	   before it arrives. */
	const lockOnOpen = state.settings.lockScreen.lockOnOpen !== false;
	const [locked, setLocked] = useState(() =>
		lockOnOpen ? true : readLockedStateSync(),
	);

	/* `paintLockBackdrop` runs before the store is readable and can only guess
	   from the mirror in localStorage. When it guessed wrong — a tab opening
	   unlocked — nothing else would ever take its stand-in down, because the
	   lock screen that normally removes it is not going to mount. */
	useEffect(() => {
		if (!locked) removeLockBackdrop();
	}, [locked]);
	// Reopens on the tab last used. Validated against TABS, so a tab that was
	// renamed or removed between versions falls back instead of blanking.
	const [active, setActive] = useState(() =>
		TABS.some((t) => t.id === state.settings.activeTab)
			? state.settings.activeTab
			: "dashboard",
	);

	useEffect(() => {
		document.documentElement.dataset.theme = state.settings.theme;
	}, [state.settings.theme]);

	useEffect(() => {
		applyAppFont(state.settings.appFont);
	}, [state.settings.appFont]);

	// What main.jsx reads before React mounts: see lib/storage.js.
	useEffect(() => {
		writeShellSync({
			theme: state.settings.theme,
			appFont: state.settings.appFont,
			locale: state.settings.locale,
		});
	}, [state.settings.theme, state.settings.appFont, state.settings.locale]);

	/* And what the pre-React lock backdrop reads. Written from here rather than
	   from the lock screen, which is only mounted while the tab is locked and so
	   would miss a wallpaper changed in the settings. */
	const lockScreenSettings = state.settings.lockScreen;
	useEffect(() => {
		writeLockPaint({
			css: wallpaperCss(lockScreenSettings.wallpaper),
			opacity: lockScreenSettings.wallpaperOpacity,
			blur: lockScreenSettings.wallpaperBlur,
			// Carried in the same record so the pre-React paint can read it; see
			// `paintLockBackdrop`.
			lockOnOpen,
		});
	}, [
		lockScreenSettings.wallpaper,
		lockScreenSettings.wallpaperOpacity,
		lockScreenSettings.wallpaperBlur,
		lockOnOpen,
	]);

	/* A lock pressed in one open tab still reaches the others. The stored state
	   is only ever written, never read on open — see `locked` above. */
	useEffect(() => subscribeLockedState(setLocked), []);

	/* The lock screen outlives `locked` by the length of its exit animation: it
	   slides back down before it goes. `mounted` is what renders it, and it is
	   cleared by the screen itself once that animation has ended. Locking from
	   another tab arrives through `subscribeLockedState`, which is why this is an
	   effect on `locked` rather than something the unlock button does.

	   The slide-up only belongs to a lock that happens while the tab is open. The
	   lock every tab opens on is already there, and animating it would drag the
	   dashboard into view behind it first — so the flag below is false for that
	   first appearance and true for every later one. */
	const [lockMounted, setLockMounted] = useState(false);
	const [lockAnimated, setLockAnimated] = useState(false);
	const lockOpenedRef = useRef(false);
	useEffect(() => {
		if (!locked) return;
		setLockMounted(true);
		setLockAnimated(lockOpenedRef.current);
	}, [locked]);
	// Declared after the effect above so the tab's opening lock is not animated.
	useEffect(() => {
		lockOpenedRef.current = true;
	}, []);

	const setGlobalLock = useCallback(
		async (next) => {
			try {
				await saveLockedState(next);
				setLocked(next);
			} catch (error) {
				console.error("Unable to save the shared lock state", error);
				toast(t("app.lockSaveFailed"), "error");
			}
		},
		[toast, t],
	);

	const go = useCallback(
		(id) => {
			setActive(id);
			setSettings({ activeTab: id });
			window.scrollTo({ top: 0, behavior: "smooth" });
		},
		[setSettings],
	);

	/* Where the lock screen's "Add link" tile goes. The lock screen has no
	   editing of its own, so the tile unlocks, opens Settings and selects the
	   Widgets section — `writeStickyState` is what picks that section, whether
	   the settings tab is being mounted now or was already the active one. */
	const openWidgetSettings = useCallback(() => {
		writeStickyState("settings:section", "widgets");
		go("settings");
		setGlobalLock(false);
	}, [go, setGlobalLock]);

	// Number keys jump between tabs, unless the user is typing.
	useEffect(() => {
		const onKey = (e) => {
			if (e.ctrlKey || e.metaKey || e.altKey) return;
			const tag = document.activeElement?.tagName.toLowerCase();
			if (tag === "input" || tag === "textarea" || tag === "select") return;
			const hit = TABS.find((t) => t.key === e.key);
			if (hit) go(hit.id);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [go]);

	const Panel = TABS.find((tab) => tab.id === active).Panel;

	return (
		<>
			<div className="min-h-screen flex flex-col antialiased selection:bg-primary selection:text-onPrimary">
				<Welcome />
				<header className="w-full px-4 sm:px-8 py-3.5 flex items-center justify-between gap-3 border-b border-borderDark/80 sticky top-0 z-40 bg-canvas/90 backdrop-blur-xl">
					<button
						type="button"
						className="flex items-center gap-2.5 group focus:outline-none shrink-0"
						onClick={() => go("dashboard")}
					>
						{/* The cut-out logo, so no white block shows on a dark theme. It
						    is a wide mark, so the height is fixed and the width follows
						    rather than the old square tile. `public/` lands at the
						    extension root, so the path is relative like `base: "./"`. */}
						<img
							src="images/H_M_S-transparent.png"
							alt="DevTab"
							className="h-9 w-auto group-hover:scale-105 transition"
						/>
						{/* <span className="text-xl sm:text-2xl font-black text-brand tracking-tight hidden sm:flex items-center gap-1.5">
            DevTab
            <span className="bg-emerald-500/20 border border-emerald-500/40 text-brand text-[10px] font-bold px-1.5 py-0.5 rounded-md">
              PRO
            </span>
          </span> */}
					</button>

					{/* Six tabs no longer fit with labels at `md`, so the labels appear a
            breakpoint later and the rail scrolls below that. */}
					<nav className="flex items-center min-w-0 bg-surface border border-borderDark rounded-full p-1 gap-x-1 shadow-inner text-xs sm:text-sm font-medium overflow-x-auto">
						{TABS.map((tab) => {
							const on = active === tab.id;
							const Icon = tab.icon;
							const count = tab.badge === "schedules" ? scheduleAttention : 0;
							return (
								<button
									key={tab.id}
									type="button"
									onClick={() => go(tab.id)}
									aria-current={on ? "page" : undefined}
									className={`relative flex items-center h-11 gap-1.5 px-3 sm:px-4 py-1.5 rounded-full transition whitespace-nowrap ${
										on
											? "bg-primary text-onPrimary font-bold shadow-sm"
											: "text-fgMuted hover:text-fg hover:bg-elevated"
									}`}
								>
									<Icon className="w-4 h-4 shrink-0" />
									<span className="hidden lg:inline">{t(tab.labelKey)}</span>
									{/* Overdue and near-due count. Sits on the icon rather than
									    after the label, which is hidden below `lg`. */}
									{count > 0 && (
										<span
											className={`absolute top-1 start-1 min-w-[1.05rem] h-[1.05rem] px-1 rounded-full text-[9px] font-bold flex items-center justify-center ${
												on
													? "bg-emerald-950 text-emerald-300"
													: "bg-rose-500 text-white"
											}`}
											title={t("app.attention", { count })}
										>
											{faDigits ? toFa(count) : count}
										</span>
									)}
									{/* <kbd
                  className={`hidden xl:inline-block  text-[9px] px-1 rounded ${
                    on
                      ? "bg-emerald-900/30 text-white"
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
            <span>{isExtension ? "Local client (offline)" : "Development mode"}</span>
          </div> */}
						<button
							type="button"
							className="w-9 h-9 rounded-full bg-surface border border-borderDark flex items-center justify-center text-fgBody hover:text-fg hover:border-slate-500 transition"
							title={t("app.lockPage")}
							aria-label={t("app.lockPage")}
							onClick={() => setGlobalLock(true)}
						>
							<Icons.lock className="w-4 h-4" />
						</button>
						{/* <button
            type="button"
            className="w-9 h-9 rounded-full bg-gradient-to-tr from-emerald-500 to-cyan-500 p-0.5"
            onClick={() => go('settings')}
            title="Developer profile"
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
			{lockMounted && (
				<LockScreen
					settings={state.settings}
					onUnlock={() => setGlobalLock(false)}
					onOpenWidgetSettings={openWidgetSettings}
					entering={lockAnimated}
					exiting={!locked}
					onExited={() => setLockMounted(false)}
				/>
			)}
		</>
	);
}

export default function App() {
	return (
		<ToastProvider>
			{/* All three providers sit above <Shell>: switching tabs must not
          unmount a running stream, nor re-read the task or schedule stores.
          `Shell` itself reads the schedule totals for the tab badge, so
          SchedulesProvider has to be outside it. */}
			<TasksProvider>
				<SchedulesProvider>
					<ChatProvider>
						<Shell />
					</ChatProvider>
				</SchedulesProvider>
			</TasksProvider>
		</ToastProvider>
	);
}
