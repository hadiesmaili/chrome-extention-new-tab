import { useCallback, useEffect, useMemo, useState } from "react";
import { useT } from "../i18n/react.jsx";
import {
	hasPermission,
	LOCALHOST_ORIGINS,
	openUrl,
	probePort,
	requestPermission,
} from "../lib/browser";
import { cardsOn, normalizeDashboard } from "../lib/dashboard";
import {
	clockParts,
	greetingFa,
	persianDate,
	relativeFa,
	toFa,
	weekdayFa,
} from "../lib/datetime";
import { blobLayout, normalizeHero } from "../lib/hero";
import {
	isNoteEmpty,
	noteColor,
	notePreview,
	noteTitle,
} from "../lib/noteboard";
import { sessionQuote } from "../lib/quotes";
import { dueLabelFa, formatAmount } from "../lib/schedules";
import { dueBucket, sortTasks, dueLabelFa as taskDueLabel } from "../lib/tasks";
import { nanoId } from "../lib/tools";
import { cityLabel, describeWeather, fetchWeather } from "../lib/weather";
import { useSchedules } from "../schedules";
import { useStore } from "../store";
import { useTasks } from "../tasks";
import {
	accent,
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	Modal,
	Select,
	useToast,
	writeStickyState,
} from "./ui";
import WeatherGlyph from "./WeatherGlyph";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* ---------------------------------------------------------- hero weather -- */

/* Which accent a temperature reads in. Picked by band rather than by a
   gradient so two days a degree apart never land on visibly different colours
   for no reason. */
const tempTone = (c) => {
	if (!Number.isFinite(c)) return "emerald";
	if (c >= 35) return "rose";
	if (c >= 27) return "amber";
	if (c >= 17) return "emerald";
	if (c >= 6) return "cyan";
	return "blue";
};

/** "Yesterday" / "Today" for the two days that have their own name. */
const dayLabel = (day, t) => {
	if (day.isToday) return t("dashboard.weather.today");
	if (day.isPast) return t("dashboard.weather.yesterday");
	return weekdayFa(new Date(day.date));
};

/** One cell of the five-day strip. Today's is the selected one. */
function WeatherDay({ day, fa }) {
	const t = useT();
	const max = accent(tempTone(day.max));
	const min = accent(tempTone(day.min));
	return (
		// Frosted glass rather than a solid fill, like the lock screen's widgets:
		// the backdrop blur samples the hero's aurora behind the cell, so the glow
		// still reads through it. The tint stays on a theme token, not `white/…`,
		// because the light themes have no dark wallpaper to brighten against.
		<div
			className={`rounded-xl border px-1.5 py-2 flex flex-col items-center gap-1 transition backdrop-blur-xl backdrop-saturate-150 ${
				day.isToday
					? "bg-emerald-500/15 border-emerald-500/40 ring-1 ring-emerald-500/30"
					: `bg-surface/40 border-borderDark/80 ${day.isPast ? "opacity-60" : ""}`
			}`}
			title={describeWeather(day.code).label}
		>
			<span
				className={`text-[10px] truncate max-w-full ${
					day.isToday ? "text-brand font-bold" : "text-fgMuted"
				}`}
			>
				{dayLabel(day, t)}
			</span>
			<WeatherGlyph
				icon={day.icon}
				className={`w-5 h-5 ${day.isToday ? "text-brand" : "text-fgMuted"}`}
			/>
			<span className="flex items-baseline gap-1 tabular-nums">
				<span className={`text-sm font-bold ${max.text}`}>
					{num(day.max, fa)}°
				</span>
				<span className={`text-[10px] ${min.text}`}>{num(day.min, fa)}°</span>
			</span>
		</div>
	);
}

/**
 * The weather footer at the foot of the hero: the current reading on one line,
 * then yesterday, today and the next three days side by side with today
 * selected. Decoration only — a failed lookup renders nothing rather than
 * putting an error next to the clock. Whether it shows at all is the hero's own
 * switch (Settings > Dashboard), independent of the lock-screen chip.
 */
function HeroWeather({ showForecast = true }) {
	const { state } = useStore();
	const { faDigits } = state.settings;
	// The city lives under `lockScreen`: the hero strip and the lock-screen
	// chip are the same reading, so they share one source.
	const { weatherCity = "", weatherCoords = null } =
		state.settings.lockScreen ?? {};
	const [weather, setWeather] = useState(null);

	// Depended on as primitives: `weatherCoords` is a fresh object on each
	// store update and would re-fire the effect forever.
	const lat = weatherCoords?.lat;
	const lon = weatherCoords?.lon;
	useEffect(() => {
		// Cleared up front: the chip must never keep showing the previous city's
		// reading while the new one loads, or if the new lookup fails.
		setWeather(null);
		const controller = new AbortController();
		fetchWeather({ name: weatherCity, lat, lon }, { signal: controller.signal })
			.then(setWeather)
			.catch((error) => {
				if (error.name !== "AbortError")
					console.error("Unable to load the dashboard weather", error);
			});
		return () => controller.abort();
	}, [weatherCity, lat, lon]);

	if (!weather) return null;

	const days = showForecast ? (weather.days ?? []) : [];

	return (
		// `mt-auto` is what makes this a footer: the card lays its content out from
		// the top, and this block is pushed to the bottom edge of whatever height
		// the hero ends up with.
		<div className="mt-auto pt-3.5 border-t border-borderDark/50 space-y-2.5 relative z-10">
			<div className="flex items-center flex-wrap gap-x-3 gap-y-1">
				<span className="flex items-center gap-2 text-fgBody">
					<WeatherGlyph
						icon={weather.icon}
						className="w-6 h-6 text-brandSoft"
					/>
					<span className="text-2xl font-black tabular-nums">
						{num(weather.temperature, faDigits)}°
					</span>
				</span>
				<span className="text-xs text-fgMuted">
					{describeWeather(weather.code).label}
				</span>
				<span className="w-1 h-1 rounded-full bg-borderDark" />
				<span className="text-xs text-fgMuted">{cityLabel(weather.city)}</span>
			</div>

			{days.length > 0 && (
				<div className="grid grid-cols-5 gap-1.5 sm:gap-2">
					{days.map((day) => (
						<WeatherDay key={day.date} day={day} fa={faDigits} />
					))}
				</div>
			)}
		</div>
	);
}

/* ---------------------------------------------------------- hero aurora -- */

/**
 * The hero's backdrop: one soft radial blob per configured colour, each
 * drifting on its own loop. Count, colours, speed, softness and strength all
 * come from Settings > Dashboard; decorative, so it never takes pointer events.
 */
function HeroAurora({ hero }) {
	const n = hero.colors.length;
	if (n === 0) return null;
	const alpha = Math.round((hero.intensity / 100) * 255)
		.toString(16)
		.padStart(2, "0");
	return (
		<div
			aria-hidden="true"
			className="absolute -inset-16 pointer-events-none"
			style={{ filter: `blur(${hero.blur}px)` }}
		>
			{hero.colors.map((color, i) => {
				const at = blobLayout(i, n, hero.speed);
				return (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: blobs are positional
						key={i}
						className="hero-blob"
						style={{
							left: `${at.left}%`,
							top: `${at.top}%`,
							background: `radial-gradient(closest-side, ${color}${alpha}, transparent)`,
							animationDuration: `${at.duration}s`,
							animationDelay: `${at.delay}s`,
							animationDirection: at.reverse
								? "alternate-reverse"
								: "alternate",
							animationPlayState: hero.animate ? "running" : "paused",
						}}
					/>
				);
			})}
		</div>
	);
}

/* ------------------------------------------------------------- hero card -- */

function HeroCard() {
	const t = useT();
	const { state } = useStore();
	const [now, setNow] = useState(() => new Date());
	// One line per page load, not per render: the clock ticks this component
	// every second, and `sessionQuote` holds the pick for the life of the module.
	const quote = sessionQuote();
	const hero = normalizeHero(state.settings.dashboardHero);

	useEffect(() => {
		const id = setInterval(() => setNow(new Date()), 1000);
		return () => clearInterval(id);
	}, []);

	return (
		<Card className="w-full h-full p-5 lg:p-8 flex flex-col justify-start gap-6 relative overflow-hidden">
			<HeroAurora hero={hero} />
			<div className="space-y-3 relative z-10">
				{hero.showDate && (
					<div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-brand text-xs font-semibold">
						<span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
						<span>{persianDate(now)}</span>
					</div>
				)}

				{(hero.showClock || hero.showGreeting) && (
					<div className="flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-5 pt-1">
						{/* `text-fg` is the strongest foreground token: white on the dark
					    themes, near-black on the light themes (obsidian-light, sandstone), where a
					    literal `text-white` clock would vanish into the card. */}
						{hero.showClock && (
							<span className="  text-5xl sm:text-6xl lg:text-7xl font-black text-fg tracking-tight tabular-nums leading-none">
								{toFa(clockParts(now))}
							</span>
						)}
						{hero.showGreeting && (
							<span className="text-fgBody text-base sm:text-xl font-medium">
								{t("dashboard.hero.greeting", {
									greeting: greetingFa(now),
									name:
										state.settings.displayName ||
										t("dashboard.hero.defaultName"),
								})}
							</span>
						)}
					</div>
				)}

				{hero.showQuote && quote && (
					<div className="max-w-xl space-y-1">
						{/* `whitespace-pre-line` keeps the `\n` between a couplet's two
						    halves as a line break; prose entries carry no newline. */}
						<p className="text-xs sm:text-sm text-fgMuted leading-relaxed whitespace-pre-line">
							{quote.text}
						</p>
						{quote.by && (
							<p className="text-[11px] text-fgSubtle">— {quote.by}</p>
						)}
					</div>
				)}
			</div>

			{hero.showWeather && <HeroWeather showForecast={hero.showForecast} />}
		</Card>
	);
}

/* ------------------------------------------------------------ today card -- */

/**
 * A single figure in the side cards. Laid out as a row — dot and label on one
 * side, the number on the other — because those columns are narrow: a stacked
 * label would truncate long ones like "Focus sessions" at readable sizes.
 */
const Stat = ({ label, value, hint, tone = "emerald" }) => {
	const a = accent(tone);
	return (
		<div className="bg-canvas border border-borderDark rounded-xl px-2.5 py-2 flex items-center gap-2">
			<span className={`w-1.5 h-1.5 rounded-full shrink-0 ${a.dot}`} />
			<span className="min-w-0 flex-1">
				<span className="block text-[11px] text-fgMuted truncate">{label}</span>
				{hint && (
					<span className="block text-[10px] text-fgSubtle truncate">
						{hint}
					</span>
				)}
			</span>
			<span className={`text-lg font-black tabular-nums shrink-0 ${a.text}`}>
				{value}
			</span>
		</div>
	);
};

/** Read-only snapshot; the controls for everything it counts live on the Focus tab. */
function TodayCard({ onGoFocus }) {
	const t = useT();
	const { state } = useStore();
	const { stats } = useTasks();
	const fa = state.settings.faDigits;
	const { pomodoroSessions, focusMinutes, lastSessionAt } = state.stats;

	return (
		<Card className="w-full h-full p-4 flex flex-col justify-between">
			<div className="space-y-3">
				<CardHead
					icon="📊"
					title={t("dashboard.today.title")}
					subtitle={t("dashboard.today.subtitle")}
				/>

				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
					<Stat
						tone="amber"
						label={t("dashboard.today.sessions")}
						value={num(pomodoroSessions, fa)}
						hint={
							lastSessionAt
								? relativeFa(lastSessionAt)
								: t("dashboard.today.noSessions")
						}
					/>
					<Stat
						tone="emerald"
						label={t("dashboard.today.minutes")}
						value={num(focusMinutes, fa)}
						hint={t("dashboard.today.minutesHint")}
					/>
					<Stat
						tone={stats.overdue > 0 ? "rose" : "cyan"}
						label={t("dashboard.today.openTasks")}
						value={num(stats.open, fa)}
						hint={
							stats.overdue > 0
								? t("dashboard.today.overdueToday", {
										overdue: num(stats.overdue, fa),
										today: num(stats.today, fa),
									})
								: t("dashboard.today.dueToday", {
										count: stats.today,
										n: num(stats.today, fa),
									})
						}
					/>
					<Stat
						tone="purple"
						label={t("dashboard.today.services")}
						value={num(state.ports.length, fa)}
						hint={t("dashboard.today.servicesHint")}
					/>
				</div>

				<div className="space-y-1.5">
					<div className="flex items-center justify-between text-[11px] text-fgMuted">
						<span>
							{t("dashboard.today.progress", {
								done: num(stats.done, fa),
								total: num(stats.total, fa),
							})}
						</span>
						<span className="  text-brand font-bold">
							{num(stats.pct, fa)}
							{t("dashboard.today.percent")}
						</span>
					</div>
					<div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden">
						<div
							className="bg-gradient-to-r rtl:bg-gradient-to-l from-emerald-400 to-cyan-400 h-1.5 rounded-full transition-all duration-300"
							style={{ width: `${stats.pct}%` }}
						/>
					</div>
				</div>
			</div>

			<div className="pt-3 border-t border-borderDark/50 mt-3">
				<Button variant="primary" className="w-full py-2" onClick={onGoFocus}>
					<Icons.timer className="w-4 h-4 shrink-0" />
					<span className="truncate">{t("dashboard.today.start")}</span>
				</Button>
			</div>
		</Card>
	);
}

/* ------------------------------------------------------------- schedules -- */

/**
 * The "due" summary: what is overdue, what is due next, and the month's
 * total. Deliberately read-only — paying an instalment is a deliberate act and
 * belongs on the tab itself, not one click from the dashboard.
 */
function DueCard({ onGoSchedules }) {
	const t = useT();
	const { state } = useStore();
	const { stats, plans } = useSchedules();
	const fa = state.settings.faDigits;
	const currency = state.settings.currency ?? "toman";
	const planById = useMemo(
		() => new Map(plans.map((plan) => [plan.id, plan])),
		[plans],
	);
	const upcoming = stats.upcoming.slice(0, 3);

	return (
		<Card className="w-full h-full p-4 flex flex-col gap-3">
			{/*
			 * No `aside` action here: in a column this narrow a "Manage" button next
			 * to the heading left so little room that `CardHead`'s `truncate` ate the
			 * title. The action sits in the footer instead.
			 */}
			<CardHead
				icon={<Icons.calendar className="w-4 h-4" />}
				title={t("dashboard.due.title")}
				subtitle={
					stats.planCount
						? t("dashboard.due.plans", {
								count: stats.planCount,
								n: num(stats.planCount, fa),
							})
						: t("dashboard.due.noPlans")
				}
			/>

			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
				<Stat
					tone={stats.overdueCount > 0 ? "rose" : "emerald"}
					label={t("dashboard.due.overdue")}
					value={num(stats.overdueCount, fa)}
					hint={
						stats.overdueAmount
							? formatAmount(stats.overdueAmount, { currency, fa })
							: t("dashboard.due.noOverdue")
					}
				/>
				<Stat
					tone="amber"
					label={t("dashboard.due.thisMonth")}
					value={num(stats.monthCount, fa)}
					hint={
						stats.monthAmount
							? formatAmount(stats.monthAmount, { currency, fa })
							: t("dashboard.due.noPayments")
					}
				/>
			</div>

			{upcoming.length > 0 ? (
				<div className="space-y-1.5">
					{upcoming.map((row) => {
						const plan = planById.get(row.planId);
						const late = row.dueAt < Date.now();
						return (
							// Two lines rather than one: the title, the due label and the
							// amount do not fit side by side in this column.
							<div
								key={row.id}
								className={`rounded-xl border px-2.5 py-2 ${
									late
										? "bg-rose-500/5 border-rose-500/30"
										: "bg-canvas border-borderDark"
								}`}
							>
								<span className="block text-xs text-fg truncate">
									{plan?.title ?? "—"}
								</span>
								<span className="flex items-center justify-between gap-2 mt-0.5">
									<span
										className={`text-[10px] truncate ${late ? "text-dangerSoft" : "text-fgMuted"}`}
									>
										{dueLabelFa(row, Date.now(), fa)}
									</span>
									{row.amount > 0 && (
										<span className="text-[10px] text-fgBody shrink-0 tabular-nums">
											{formatAmount(row.amount, { currency, fa })}
										</span>
									)}
								</span>
							</div>
						);
					})}
				</div>
			) : (
				<p className="text-xs text-fgMuted text-center py-3">
					{t("dashboard.due.empty")}
				</p>
			)}

			<div className="mt-auto pt-3 border-t border-borderDark/50">
				<Button
					variant="subtle"
					className="w-full py-2"
					onClick={onGoSchedules}
				>
					<span className="truncate">{t("dashboard.due.manage")}</span>
					{/* `arrow` points left, which is "forward" in RTL; flip it in LTR. */}
					<Icons.arrow className="w-3.5 h-3.5 shrink-0 -scale-x-100 rtl:scale-x-100" />
				</Button>
			</div>
		</Card>
	);
}

/* ----------------------------------------------------------------- tasks -- */

const TASKS_SHOWN = 5;

/**
 * The open tasks most worth seeing: the same priority-then-due order the
 * Focus tab defaults to. Read-only like the other side cards — ticking a task
 * off belongs on the tab that shows its subtasks and notes.
 */
function TasksCard({ onGoTasks }) {
	const t = useT();
	const { state } = useStore();
	const { tasks, priorities, stats } = useTasks();
	const fa = state.settings.faDigits;
	const rows = useMemo(
		() =>
			sortTasks(
				tasks.filter((task) => task.status !== "done"),
				"priority",
				priorities,
			).slice(0, TASKS_SHOWN),
		[tasks, priorities],
	);
	const priorityById = useMemo(
		() => new Map(priorities.map((p) => [p.id, p])),
		[priorities],
	);
	const now = Date.now();

	return (
		<Card className="w-full h-full p-4 flex flex-col gap-3">
			<CardHead
				icon={<Icons.check className="w-4 h-4" />}
				title={t("dashboard.tasks.title")}
				subtitle={
					stats.open
						? t("dashboard.tasks.open", {
								count: stats.open,
								n: num(stats.open, fa),
							})
						: t("dashboard.tasks.noneOpen")
				}
			/>

			{rows.length > 0 ? (
				<div className="space-y-1.5">
					{rows.map((task) => {
						const late = dueBucket(task, now) === "overdue";
						const priority = priorityById.get(task.priorityId);
						return (
							<div
								key={task.id}
								className={`rounded-xl border px-2.5 py-2 ${
									late
										? "bg-rose-500/5 border-rose-500/30"
										: "bg-canvas border-borderDark"
								}`}
							>
								<span className="flex items-center gap-2">
									<span
										className={`w-1.5 h-1.5 rounded-full shrink-0 ${accent(priority?.color ?? "cyan").dot}`}
									/>
									<span className="block text-xs text-fg truncate">
										{task.title}
									</span>
								</span>
								{(task.dueAt || priority) && (
									<span className="flex items-center justify-between gap-2 mt-0.5 ps-3.5">
										<span
											className={`text-[10px] truncate ${late ? "text-dangerSoft" : "text-fgMuted"}`}
										>
											{taskDueLabel(task, now, fa)}
										</span>
										{priority && (
											<span className="text-[10px] text-fgSubtle shrink-0">
												{priority.name}
											</span>
										)}
									</span>
								)}
							</div>
						);
					})}
				</div>
			) : (
				<p className="text-xs text-fgMuted text-center py-3">
					{t("dashboard.tasks.allDone")}
				</p>
			)}

			<div className="mt-auto pt-3 border-t border-borderDark/50">
				<Button variant="subtle" className="w-full py-2" onClick={onGoTasks}>
					<span className="truncate">{t("dashboard.tasks.manage")}</span>
					<Icons.arrow className="w-3.5 h-3.5 shrink-0 -scale-x-100 rtl:scale-x-100" />
				</Button>
			</div>
		</Card>
	);
}

/* ----------------------------------------------------------------- notes -- */

const NOTES_SHOWN = 4;

/** Pinned notes first, then the most recently edited — read-only previews. */
function NotesCard({ onGoNotes }) {
	const t = useT();
	const { state } = useStore();
	const fa = state.settings.faDigits;
	const board = state.noteBoard;
	const live = useMemo(
		() => board.notes.filter((note) => !note.archived && !isNoteEmpty(note)),
		[board.notes],
	);
	const rows = useMemo(
		() =>
			[...live]
				.sort(
					(a, b) =>
						Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt,
				)
				.slice(0, NOTES_SHOWN),
		[live],
	);

	return (
		<Card className="w-full h-full p-4 flex flex-col gap-3">
			<CardHead
				icon={<Icons.note className="w-4 h-4" />}
				title={t("dashboard.notes.title")}
				subtitle={
					live.length
						? t("dashboard.notes.count", {
								count: live.length,
								n: num(live.length, fa),
							})
						: t("dashboard.notes.none")
				}
			/>

			{rows.length > 0 ? (
				<div className="space-y-1.5">
					{rows.map((note) => {
						const color = noteColor(note.color);
						const preview = notePreview(note);
						return (
							<div
								key={note.id}
								className="rounded-xl border px-2.5 py-2"
								style={{ background: color.bg, borderColor: color.border }}
							>
								<span className="flex items-center gap-1.5">
									{note.pinned && (
										<Icons.pin className="w-3 h-3 shrink-0 text-brand" />
									)}
									<span className="block text-xs text-fg truncate" dir="auto">
										{noteTitle(note) || t("dashboard.notes.untitled")}
									</span>
								</span>
								{preview && (
									<span
										className="block text-[10px] text-fgMuted mt-0.5 line-clamp-2 whitespace-pre-line"
										dir="auto"
									>
										{preview}
									</span>
								)}
							</div>
						);
					})}
				</div>
			) : (
				<p className="text-xs text-fgMuted text-center py-3">
					{t("dashboard.notes.empty")}
				</p>
			)}

			<div className="mt-auto pt-3 border-t border-borderDark/50">
				<Button variant="subtle" className="w-full py-2" onClick={onGoNotes}>
					<span className="truncate">{t("dashboard.notes.all")}</span>
					<Icons.arrow className="w-3.5 h-3.5 shrink-0 -scale-x-100 rtl:scale-x-100" />
				</Button>
			</div>
		</Card>
	);
}

/* ----------------------------------------------------------------- ports -- */

const emptyPort = () => ({
	id: nanoId(),
	label: "",
	url: "http://localhost:3000",
	accent: "emerald",
});

function PortsCard() {
	const t = useT();
	const { state, update } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const [health, setHealth] = useState({});
	const [checking, setChecking] = useState(false);
	const [granted, setGranted] = useState(false);
	const [editing, setEditing] = useState(null);

	useEffect(() => {
		hasPermission({ origins: LOCALHOST_ORIGINS }).then(setGranted);
	}, []);

	const checkAll = useCallback(async (ports) => {
		setChecking(true);
		const results = await Promise.all(
			ports.map(async (p) => [
				p.id,
				{ ...(await probePort(p.url)), at: Date.now() },
			]),
		);
		setHealth(Object.fromEntries(results));
		setChecking(false);
	}, []);

	// Only on mount / permission change — probing every port on each edit to the
	// list would be wasteful, and manual refresh covers the rest.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (granted && state.settings.autoProbePorts) checkAll(state.ports);
	}, [granted, state.settings.autoProbePorts]);

	const grant = async () => {
		const ok = await requestPermission({ origins: LOCALHOST_ORIGINS });
		setGranted(ok);
		if (ok) {
			toast(t("dashboard.ports.granted"));
			checkAll(state.ports);
		} else toast(t("dashboard.ports.denied"), "error");
	};

	const savePort = (port) => {
		if (!port.label.trim() || !port.url.trim())
			return toast(t("dashboard.ports.required"), "error");
		update((prev) => ({
			...prev,
			ports: prev.ports.some((p) => p.id === port.id)
				? prev.ports.map((p) => (p.id === port.id ? port : p))
				: [...prev.ports, port],
		}));
		setEditing(null);
		toast(t("dashboard.ports.saved"));
	};

	const removePort = (id) => {
		update((prev) => ({
			...prev,
			ports: prev.ports.filter((p) => p.id !== id),
		}));
		toast(t("dashboard.ports.removed"));
	};

	const portOf = (url) => {
		try {
			const u = new URL(url);
			return u.port || (u.protocol === "https:" ? "443" : "80");
		} catch {
			return "—";
		}
	};

	return (
		<Card className="p-6 lg:p-7 space-y-4">
			<CardHead
				icon="⚡"
				title={t("dashboard.ports.title")}
				subtitle={t("dashboard.ports.subtitle")}
				aside={
					<div className="flex items-center gap-2 shrink-0">
						<Button
							className="px-2.5 py-1.5"
							onClick={() => setEditing(emptyPort())}
							title={t("dashboard.ports.add")}
						>
							<Icons.plus className="w-3.5 h-3.5" />
						</Button>
						<Button
							className="px-2.5 py-1.5"
							onClick={() => (granted ? checkAll(state.ports) : grant())}
							disabled={checking}
						>
							<Icons.refresh
								className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`}
							/>
							<span className="hidden sm:inline">
								{granted
									? t("dashboard.ports.check")
									: t("dashboard.ports.enable")}
							</span>
						</Button>
					</div>
				}
			/>

			{!granted && (
				<p className="text-[11px] text-warnSoft/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					{t("dashboard.ports.permissionBefore")}{" "}
					<code className=" ">localhost</code>{" "}
					{t("dashboard.ports.permissionAfter")}
				</p>
			)}

			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
				{state.ports.map((p) => {
					const h = health[p.id];
					const a = accent(p.accent);
					return (
						<div
							key={p.id}
							className={`p-3.5 rounded-2xl bg-canvas border border-borderDark transition group ${a.hover}`}
						>
							<div className="flex items-center justify-between gap-3">
								<button
									type="button"
									onClick={() => openUrl(p.url)}
									className="flex items-center gap-2.5 min-w-0 text-start"
								>
									<span
										className={`w-9 h-9 shrink-0 rounded-xl  text-[11px] font-bold flex items-center justify-center group-hover:scale-105 transition ${a.chip}`}
									>
										{portOf(p.url)}
									</span>
									<span className="min-w-0">
										<span className="block text-xs font-bold text-fg truncate">
											{p.label}
										</span>
										<span
											className="block text-[10px] text-fgMuted  truncate"
											dir="ltr"
										>
											{p.url}
										</span>
									</span>
								</button>
								<span
									className={`text-[10px]  px-2 py-0.5 rounded-full border shrink-0 ${
										!h
											? "bg-slate-500/15 text-fgMuted border-slate-500/30"
											: h.up
												? "bg-emerald-500/20 text-brandSoft border-emerald-500/30"
												: "bg-rose-500/15 text-dangerSoft border-rose-500/30"
									}`}
								>
									{!h
										? "UNKNOWN"
										: h.up
											? `${h.status}`
											: h.aborted
												? "TIMEOUT"
												: "DOWN"}
								</span>
							</div>
							<div className="mt-3 pt-2 border-t border-borderDark/60 flex items-center justify-between text-[10px] text-fgMuted ">
								<span>
									{h
										? `${num(h.latency, fa)}ms`
										: t("dashboard.ports.unchecked")}
								</span>
								<div className="flex items-center gap-2">
									<span>{relativeFa(h?.at)}</span>
									<button
										type="button"
										onClick={() => setEditing(p)}
										className="text-fgSubtle hover:text-brand transition"
										title={t("dashboard.ports.edit")}
									>
										<Icons.gear className="w-3.5 h-3.5" />
									</button>
									<button
										type="button"
										onClick={() => removePort(p.id)}
										className="text-fgSubtle hover:text-danger transition"
										title={t("dashboard.ports.remove")}
									>
										<Icons.trash className="w-3.5 h-3.5" />
									</button>
								</div>
							</div>
						</div>
					);
				})}
				{state.ports.length === 0 && (
					<p className="text-xs text-fgSubtle col-span-full text-center py-6">
						{t("dashboard.ports.empty")}
					</p>
				)}
			</div>

			<PortModal
				port={editing}
				onClose={() => setEditing(null)}
				onSave={savePort}
			/>
		</Card>
	);
}

function PortModal({ port, onClose, onSave }) {
	const t = useT();
	const [draft, setDraft] = useState(port);
	useEffect(() => setDraft(port), [port]);
	if (!draft) return null;

	return (
		<Modal
			open={Boolean(port)}
			title={t("dashboard.ports.modalTitle")}
			onClose={onClose}
			footer={
				<>
					<Button onClick={onClose}>{t("dashboard.ports.cancel")}</Button>
					<Button variant="primary" onClick={() => onSave(draft)}>
						{t("dashboard.ports.save")}
					</Button>
				</>
			}
		>
			<Field label={t("dashboard.ports.name")}>
				<Input
					value={draft.label}
					autoFocus
					onChange={(e) => setDraft({ ...draft, label: e.target.value })}
					placeholder="Next.js Client"
				/>
			</Field>
			<Field
				label={t("dashboard.ports.url")}
				hint={t("dashboard.ports.urlHint")}
			>
				<Input
					dir="ltr"
					className="code-font"
					value={draft.url}
					onChange={(e) => setDraft({ ...draft, url: e.target.value })}
					placeholder="http://localhost:3000"
				/>
			</Field>
			<Field label={t("dashboard.ports.color")}>
				<Select
					value={draft.accent}
					onChange={(e) => setDraft({ ...draft, accent: e.target.value })}
				>
					<option value="emerald">{t("dashboard.ports.colors.emerald")}</option>
					<option value="cyan">{t("dashboard.ports.colors.cyan")}</option>
					<option value="blue">{t("dashboard.ports.colors.blue")}</option>
					<option value="amber">{t("dashboard.ports.colors.amber")}</option>
					<option value="purple">{t("dashboard.ports.colors.purple")}</option>
					<option value="rose">{t("dashboard.ports.colors.rose")}</option>
				</Select>
			</Field>
		</Modal>
	);
}

/* ------------------------------------------------------------------ tab -- */

/* Grid units on the wide layout: the hero always takes six, each side card
   two. With one card a side that is the original 20% / 60% / 20% split. */
const HERO_UNITS = 6;
const CARD_UNITS = 2;

export default function Dashboard({ onNavigate }) {
	const t = useT();
	const { state } = useStore();
	const layout = normalizeDashboard(state.settings.dashboard);
	const start = cardsOn(layout, "start");
	const end = cardsOn(layout, "end");

	/*
	 * The column count depends on how many cards are shown, so the grid is sized
	 * through CSS variables read by fixed arbitrary-value classes (Tailwind only
	 * ships classes written literally in the source). Line 1 is the leading
	 * edge of the reading direction, which is the `start` column.
	 */
	const startUnits = start.length * CARD_UNITS;
	const endUnits = end.length * CARD_UNITS;
	const gridVars = {
		"--cols": startUnits + HERO_UNITS + endUnits,
	};
	const placement = {
		start: `1 / span ${startUnits || 1}`,
		hero: `${startUnits + 1} / span ${HERO_UNITS}`,
		end: `${startUnits + HERO_UNITS + 1} / span ${endUnits || 1}`,
	};

	const renderCard = (id) => {
		switch (id) {
			case "today":
				return <TodayCard onGoFocus={() => onNavigate("focus")} />;
			case "due":
				return <DueCard onGoSchedules={() => onNavigate("schedules")} />;
			case "tasks":
				return <TasksCard onGoTasks={() => onNavigate("focus")} />;
			case "notes":
				return <NotesCard onGoNotes={() => onNavigate("notes")} />;
			default:
				return null;
		}
	};

	/* The dashboard is display-only; arranging it is done in Settings.
	   `writeStickyState` picks the "dashboard" section before the tab mounts. */
	const openDashboardSettings = () => {
		writeStickyState("settings:section", "dashboard");
		onNavigate("settings");
	};

	/*
	 * One row on a wide screen: the hero takes six grid units and every side
	 * card two, so with one card a side it is the 20% / 60% / 20% split and the
	 * focus sits in the middle while the side cards frame it. Several cards on
	 * one side sit next to each other, not stacked; a side with no cards takes
	 * no room at all. The row is sized by its tallest card rather than by the
	 * viewport, and sits vertically centred in the space the shell gives it.
	 *
	 * Stacked on narrow screens the hero comes first — the clock and greeting are
	 * what the tab is opened for — and the side columns follow underneath.
	 */
	return (
		<div className="lg:min-h-[calc(100vh-8rem)] flex flex-col justify-center">
			<div
				className="grid grid-cols-1 sm:grid-cols-2 lg:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))] gap-3 lg:gap-4 fade-in items-stretch"
				style={gridVars}
			>
				{/*
				 * The hero sets the row height; the side columns are inset by
				 * `lg:py-7` so they end up shorter than it on both edges, which is
				 * what makes the middle read as the focus instead of one card among
				 * three.
				 */}
				<div
					className="sm:col-span-2 lg:[grid-column:var(--gc)] lg:row-start-1 flex order-first lg:order-none lg:min-h-[min(34rem,72vh)]"
					style={{ "--gc": placement.hero }}
				>
					<HeroCard />
				</div>
				{[
					["start", start],
					["end", end],
				].map(
					([side, cards]) =>
						cards.length > 0 && (
							<div
								key={side}
								className={`lg:[grid-column:var(--gc)] ${
									// Alone on its row below `lg`, a column takes the full
									// width rather than half of it.
									start.length && end.length ? "" : "sm:col-span-2"
								} lg:row-start-1 flex flex-col gap-3 lg:grid lg:[grid-template-columns:repeat(var(--n),minmax(0,1fr))] lg:gap-4 lg:py-7`}
								style={{ "--gc": placement[side], "--n": cards.length }}
							>
								{cards.map((card) => (
									<div key={card.id} className="flex flex-1">
										{renderCard(card.id)}
									</div>
								))}
							</div>
						),
				)}
			</div>
			{/* <PortsCard /> */}

			{/* The counterpart of the header's lock button, in the opposite corner. */}
			<button
				type="button"
				className="fixed bottom-4 end-4 sm:bottom-6 sm:end-8 z-30 w-9 h-9 rounded-full bg-surface border border-borderDark flex items-center justify-center text-fgBody hover:text-fg hover:border-slate-500 transition shadow-sm"
				title={t("dashboard.layoutButton")}
				aria-label={t("dashboard.layoutButton")}
				onClick={openDashboardSettings}
			>
				<Icons.pencil className="w-4 h-4" />
			</button>
		</div>
	);
}
