import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import { DEFAULT_LOCALE, isLocale } from "./i18n/index.js";
import { defaultDashboard, normalizeDashboard } from "./lib/dashboard";
import { DEFAULT_APP_FONT, isAppFont } from "./lib/fonts";
import { defaultHero, normalizeHero } from "./lib/hero";
import {
	migrateClockWidget,
	migrateGridColumns,
	normalizeWidgets,
} from "./lib/lockwidgets";
import { emptyBoard, migrateLegacyNote, normalizeBoard } from "./lib/noteboard";
import { DEFAULT_ENDPOINT, DEFAULT_SYSTEM_PROMPT } from "./lib/ollama";
import { loadState, saveState } from "./lib/storage";
import { nanoId } from "./lib/tools";
import { DEFAULT_WALLPAPER, isWallpaperPreset } from "./lib/wallpapers";
import { DEFAULT_CITY } from "./lib/weather";

/** Keeps the persisted transcript from growing without bound. */
export const MAX_HISTORY = 80;

export const SCHEMA_VERSION = 1;

export const defaultState = () => ({
	version: SCHEMA_VERSION,
	settings: {
		// UI language (see src/i18n). English is the default for new installs.
		locale: DEFAULT_LOCALE,
		theme: "obsidian",
		// The app-wide typeface, stored as a font-family name. A name that is
		// not installed falls back through the stack in lib/fonts.js.
		appFont: DEFAULT_APP_FONT,
		displayName: "DV",
		// Flipped by the first-run modal. A backup taken after this field existed
		// carries its own value; one taken before it will show the intro once.
		onboarded: false,
		focusMode: true,
		faDigits: true,
		autoProbePorts: true,
		// Whether the three cloud backup paths seal their file with a password
		// (lib/backupenvelope.js). Off by default, which is the behaviour every
		// install had before the switch existed; the password itself is never
		// stored, so turning this on means being asked on every push and pull.
		backupSecure: false,
		pomodoro: { focus: 25, short: 5, long: 15 },
		// Which tab the next new tab opens on; written on every tab click.
		activeTab: "dashboard",
		focusTaskId: null,
		// The Focus tab: which layout the task card opens in — the linear list or the
		// kanban board — and whether the Pomodoro card is collapsed into the
		// corner dock. The board always docks it; this flag is what the linear
		// view's collapse button writes.
		tasksView: "list",
		pomodoroDocked: false,
		// The Schedules tab: the unit amounts are labelled with, the view the tab reopens
		// on, and the alert offset a new plan starts with. Amounts themselves are
		// stored as plain numbers, so changing this only relabels them.
		currency: "toman",
		schedulesView: "cards",
		dueAlertDefault: { days: 3, hour: 10, minute: 0 },
		// The Dashboard tab: which side cards show beside the hero, on which side and in
		// what order. Shape and repair live in lib/dashboard.js.
		dashboard: defaultDashboard(),
		// The hero card's parts and aurora backdrop. Shape in lib/hero.js.
		dashboardHero: defaultHero(),
		lockScreen: {
			// Whether a new tab always opens on the lock screen, or reopens
			// however the last tab was left. On by default, which is what every
			// tab did before the switch existed; off makes the stored lock state
			// a startup state as well as a shared one (see lib/lockscreen.js).
			lockOnOpen: true,
			wallpaper: DEFAULT_WALLPAPER,
			// The weather chip on the clock card. Turning it off stops the
			// network call too. `weatherCoords` is set when the city came from
			// the browser's location, and lets lib/weather.js skip geocoding.
			showWeather: true,
			weatherCity: DEFAULT_CITY,
			weatherCoords: null,
			wallpaperOpacity: 100,
			wallpaperBlur: 0,
			glassOpacity: 18,
			glassBlur: 24,
			// Widgets laid out on the lock screen's grid; shape, placement rules
			// and repair live in lib/lockwidgets.js. Empty here because the clock
			// widget every screen starts with is added by `migrateClockWidget`,
			// which is also what gives one to an install from before the clock
			// became a widget.
			widgets: [],
			// Set once the clock widget has been handed out, so a user who
			// deletes the clock does not get it back on the next reload.
			clockMigrated: false,
		},
	},
	// Tasks live in IndexedDB (see lib/tasksdb.js). This field is kept only so
	// an install from before that move — or a backup taken then — can have its
	// flat checklist migrated once, after which TasksProvider empties it.
	tasks: [],
	ports: [
		{
			id: nanoId(),
			label: "Next.js Client",
			url: "http://localhost:3000",
			accent: "emerald",
		},
		{
			id: nanoId(),
			label: "FastAPI Swagger",
			url: "http://localhost:8000/docs",
			accent: "cyan",
		},
		{
			id: nanoId(),
			label: "PostgreSQL Adminer",
			url: "http://localhost:8080",
			accent: "blue",
		},
		{
			id: nanoId(),
			label: "Supabase Studio",
			url: "http://localhost:54323",
			accent: "emerald",
		},
	],
	// The rich-text scratchpad under the pomodoro timer. `html` is sanitized on
	// the way in and out (lib/richtext.js); font, size and dir are
	// document-level settings the toolbar writes.
	// The scratchpad that used to sit under the pomodoro timer. The Notes
	// tab replaced it; the field stays so an install from before that move — or
	// a backup taken then — can have its text migrated into `noteBoard` once.
	note: { html: "", font: "sans", size: "md", dir: "rtl", updatedAt: null },
	// The sticky-note wall behind the Notes tab. Shape and invariants
	// live in lib/noteboard.js, which also repairs a restored backup.
	noteBoard: emptyBoard(),
	scratch: {
		json: JSON.stringify(
			{
				workspace: "DevTab Studio",
				developer: "Frontend Engineer",
				activeSessions: [
					{ port: 3000, project: "Next.js App", status: "running" },
					{ port: 8000, project: "Python API", status: "idle" },
				],
				preferences: { offlineMode: true, theme: "nordic-obsidian" },
			},
			null,
			2,
		),
		notes: "",
	},
	stats: { pomodoroSessions: 0, focusMinutes: 0, lastSessionAt: null },
	// The pomodoro timer survives a tab switch, which unmounts its component.
	// Only the three facts a remount can't recompute are stored, never the
	// per-tick countdown: `endsAt` is an absolute epoch so the remaining time is
	// derived from the wall clock, and `left` holds the paused remainder.
	timer: { mode: "focus", endsAt: null, left: null },
	ollama: {
		endpoint: DEFAULT_ENDPOINT,
		model: "",
		systemPrompt: DEFAULT_SYSTEM_PROMPT,
		showThinking: true,
		showEvents: false,
		temperature: 0.3,
		// Kept only so an old install's plaintext transcript can be migrated into
		// the encrypted vault on first load; see ChatProvider.
		history: [],
	},
});

const normalizeLockScreenSettings = (value, defaults) => {
	const settings = { ...defaults, ...value };
	const clamp = (key, min, max) => {
		const number = Number(settings[key]);
		settings[key] = Number.isFinite(number)
			? Math.min(max, Math.max(min, Math.round(number)))
			: defaults[key];
	};
	clamp("wallpaperOpacity", 10, 100);
	clamp("wallpaperBlur", 0, 24);
	clamp("glassOpacity", 4, 70);
	clamp("glassBlur", 0, 40);
	if (!isWallpaperPreset(settings.wallpaper))
		settings.wallpaper = defaults.wallpaper;
	settings.showWeather = settings.showWeather !== false;
	// Absent in a backup from before the switch, which is the behaviour it had.
	settings.lockOnOpen = settings.lockOnOpen !== false;
	settings.weatherCity =
		typeof settings.weatherCity === "string" && settings.weatherCity.trim()
			? settings.weatherCity.trim()
			: defaults.weatherCity;
	// Half a coordinate pair is worse than none: it would send the forecast
	// request to a garbage location rather than falling back to the city name.
	const { lat, lon } = settings.weatherCoords ?? {};
	settings.weatherCoords =
		Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
	// The grid has been made finer twice; an older layout is rescaled first.
	const rescaled = migrateGridColumns(settings);
	settings.gridCols = rescaled.gridCols;
	settings.gridRows = rescaled.gridRows;
	settings.widgets = normalizeWidgets(rescaled.widgets);
	// The clock became a widget; an install from before that has none in its
	// list and is given one here, once.
	return migrateClockWidget(settings);
};

/** Fills in anything a backup or an older install is missing. */
export function mergeState(incoming) {
	const base = defaultState();
	if (!incoming || typeof incoming !== "object") return base;
	return {
		...base,
		...incoming,
		version: SCHEMA_VERSION,
		settings: {
			...base.settings,
			...incoming.settings,
			// A backup from before the picker existed carries no name at all. A
			// name for a font this machine lacks is kept, not rewritten: the user
			// may be restoring onto a machine that has it, and the CSS stack
			// already falls back on its own.
			appFont: isAppFont(incoming.settings?.appFont)
				? incoming.settings.appFont
				: base.settings.appFont,
			locale: isLocale(incoming.settings?.locale)
				? incoming.settings.locale
				: base.settings.locale,
			pomodoro: { ...base.settings.pomodoro, ...incoming.settings?.pomodoro },
			dueAlertDefault: {
				...base.settings.dueAlertDefault,
				...incoming.settings?.dueAlertDefault,
			},
			dashboard: normalizeDashboard(incoming.settings?.dashboard),
			dashboardHero: normalizeHero(incoming.settings?.dashboardHero),
			lockScreen: normalizeLockScreenSettings(
				incoming.settings?.lockScreen,
				base.settings.lockScreen,
			),
		},
		note: { ...base.note, ...incoming.note },
		// Normalizing before the migration matters: the migration checks the
		// board for the legacy id, which only a repaired board reports reliably.
		noteBoard: migrateLegacyNote(normalizeBoard(incoming.noteBoard), {
			...base.note,
			...incoming.note,
		}),
		scratch: { ...base.scratch, ...incoming.scratch },
		stats: { ...base.stats, ...incoming.stats },
		timer: { ...base.timer, ...incoming.timer },
		ollama: {
			...base.ollama,
			...incoming.ollama,
			history: Array.isArray(incoming.ollama?.history)
				? incoming.ollama.history.slice(-MAX_HISTORY)
				: [],
		},
		tasks: Array.isArray(incoming.tasks) ? incoming.tasks : base.tasks,
		ports: Array.isArray(incoming.ports) ? incoming.ports : base.ports,
	};
}

const StoreContext = createContext(null);

export function StoreProvider({ children }) {
	const [state, setState] = useState(null);
	const saveTimer = useRef(null);

	useEffect(() => {
		loadState().then((saved) =>
			setState(saved ? mergeState(saved) : defaultState()),
		);
	}, []);

	// Debounced write-back: typing in the JSON editor shouldn't hammer storage.
	useEffect(() => {
		if (!state) return;
		clearTimeout(saveTimer.current);
		saveTimer.current = setTimeout(() => saveState(state), 250);
		return () => clearTimeout(saveTimer.current);
	}, [state]);

	const update = useCallback((patch) => {
		setState((prev) =>
			typeof patch === "function" ? patch(prev) : { ...prev, ...patch },
		);
	}, []);

	const setSettings = useCallback(
		(patch) =>
			update((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } })),
		[update],
	);

	const replaceAll = useCallback((next) => setState(mergeState(next)), []);

	if (!state) return null;

	return (
		<StoreContext.Provider value={{ state, update, setSettings, replaceAll }}>
			{children}
		</StoreContext.Provider>
	);
}

export const useStore = () => {
	const ctx = useContext(StoreContext);
	if (!ctx) throw new Error("useStore must be used inside <StoreProvider>");
	return ctx;
};
