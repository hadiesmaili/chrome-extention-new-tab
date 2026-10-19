import { useCallback, useEffect, useMemo, useState } from "react";
import {
	hasPermission,
	LOCALHOST_ORIGINS,
	openUrl,
	probePort,
	requestPermission,
} from "../lib/browser";
import {
	clockParts,
	greetingFa,
	persianDate,
	relativeFa,
	timeZoneLabel,
	toFa,
	weekdayFa,
} from "../lib/datetime";
import { JALALI_MONTHS, toJalali } from "../lib/jalali";
import { dueLabelFa, formatAmount } from "../lib/schedules";
import { nanoId } from "../lib/tools";
import { fetchWeather } from "../lib/weather";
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
} from "./ui";
import WeatherGlyph from "./WeatherGlyph";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* ---------------------------------------------------------- hero weather -- */

/**
 * The minimal weather strip at the foot of the hero: condition glyph, degrees,
 * label, city and the Jalali weekday + date. Decoration only — a failed lookup
 * renders nothing rather than putting an error next to the clock, and the
 * settings switch that hides the lock-screen chip hides this too.
 */
function HeroWeather({ now }) {
	const { state } = useStore();
	const { faDigits } = state.settings;
	// The weather settings live under `lockScreen`: the hero strip and the
	// lock-screen chip are the same reading, so they share one source.
	const {
		showWeather = true,
		weatherCity = "",
		weatherCoords = null,
	} = state.settings.lockScreen ?? {};
	const [weather, setWeather] = useState(null);

	// Depended on as primitives: `weatherCoords` is a fresh object on each
	// store update and would re-fire the effect forever.
	const lat = weatherCoords?.lat;
	const lon = weatherCoords?.lon;
	useEffect(() => {
		// Cleared up front: the chip must never keep showing the previous city's
		// reading while the new one loads, or if the new lookup fails.
		setWeather(null);
		if (!showWeather) return;
		const controller = new AbortController();
		fetchWeather({ name: weatherCity, lat, lon }, { signal: controller.signal })
			.then(setWeather)
			.catch((error) => {
				if (error.name !== "AbortError")
					console.error("Unable to load the dashboard weather", error);
			});
		return () => controller.abort();
	}, [showWeather, weatherCity, lat, lon]);

	const jalali = toJalali(now);

	if (!showWeather || !weather) return null;

	return (
		<div className="flex items-center flex-wrap gap-x-3 gap-y-1.5 pt-4 border-t border-borderDark/50 mt-4 relative z-10">
			<span className="flex items-center gap-2 text-fgBody">
				<WeatherGlyph icon={weather.icon} className="w-6 h-6 text-brandSoft" />
				<span className="text-2xl font-black tabular-nums">
					{num(weather.temperature, faDigits)}°
				</span>
			</span>
			<span className="text-xs text-fgMuted">{weather.label}</span>
			<span className="w-1 h-1 rounded-full bg-borderDark" />
			<span className="text-xs text-fgMuted">{weather.city}</span>
			<span className="w-1 h-1 rounded-full bg-borderDark" />
			<span className="text-xs text-fgSubtle">
				{weekdayFa(now)} {num(jalali.day, faDigits)}{" "}
				{JALALI_MONTHS[jalali.month - 1]} {num(jalali.year, faDigits)}
			</span>
		</div>
	);
}

/* ------------------------------------------------------------- hero card -- */

function HeroCard() {
	const { state } = useStore();
	const [now, setNow] = useState(() => new Date());

	useEffect(() => {
		const id = setInterval(() => setNow(new Date()), 1000);
		return () => clearInterval(id);
	}, []);

	return (
		<Card className="w-full h-full p-4 lg:p-5 flex flex-col justify-between relative overflow-hidden">
			<div
				aria-hidden="true"
				className="aurora absolute -inset-16 pointer-events-none"
			/>
			<div className="space-y-2.5 relative z-10">
				<div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-brand text-xs font-semibold">
					<span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
					<span>
						{persianDate(now)} • {timeZoneLabel()}
					</span>
				</div>

				<div className="flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-4 pt-1">
					<span className="  text-4xl sm:text-5xl font-black text-brand tracking-tight tabular-nums">
						{toFa(clockParts(now))}
					</span>
					<span className="text-fgBody text-base sm:text-lg font-medium">
						{greetingFa(now)}، {state.settings.displayName || "برنامه‌نویس"}!
					</span>
				</div>

				<p className="text-xs sm:text-sm text-fgMuted max-w-xl leading-relaxed">
					«کدنویسی تمیز مانند شعری است که ماشین آن را می‌فهمد و انسان از خواندنش
					لذت می‌برد.» تمام ابزارهای لوکال شما آماده و بدون تاخیر هستند.
				</p>
			</div>

			<HeroWeather now={now} />
		</Card>
	);
}

/* ------------------------------------------------------------ today card -- */

const Stat = ({ label, value, hint, tone = "emerald" }) => {
	const a = accent(tone);
	return (
		<div className="bg-canvas border border-borderDark rounded-xl p-2.5">
			<span className="flex items-center gap-1.5 text-[10px] text-fgMuted">
				<span className={`w-1.5 h-1.5 rounded-full shrink-0 ${a.dot}`} />
				<span className="truncate">{label}</span>
			</span>
			<span
				className={`block  text-xl font-black tabular-nums mt-0.5 ${a.text}`}
			>
				{value}
			</span>
			{hint && (
				<span className="block text-[10px] text-fgSubtle mt-0.5 truncate">
					{hint}
				</span>
			)}
		</div>
	);
};

/** Read-only snapshot; the controls for everything it counts live on «تمرکز». */
function TodayCard({ onGoFocus }) {
	const { state } = useStore();
	const { stats } = useTasks();
	const fa = state.settings.faDigits;
	const { pomodoroSessions, focusMinutes, lastSessionAt } = state.stats;

	return (
		<Card className="h-full p-4 lg:p-5 flex flex-col justify-between">
			<div className="space-y-3">
				<CardHead
					icon="📊"
					title="نمای امروز"
					subtitle="جمع‌بندی تمرکز و کارهای روزانه"
				/>

				<div className="grid grid-cols-2 gap-2.5">
					<Stat
						tone="amber"
						label="جلسه‌های تمرکز"
						value={num(pomodoroSessions, fa)}
						hint={lastSessionAt ? relativeFa(lastSessionAt) : "بدون جلسه"}
					/>
					<Stat
						tone="emerald"
						label="دقیقه تمرکز"
						value={num(focusMinutes, fa)}
						hint="مجموع جلسه‌های کامل‌شده"
					/>
					<Stat
						tone={stats.overdue > 0 ? "rose" : "cyan"}
						label="تسک‌های باز"
						value={num(stats.open, fa)}
						hint={
							stats.overdue > 0
								? `${num(stats.overdue, fa)} عقب‌افتاده • ${num(stats.today, fa)} امروز`
								: `${num(stats.today, fa)} سررسید امروز`
						}
					/>
					<Stat
						tone="purple"
						label="سرویس‌های لوکال"
						value={num(state.ports.length, fa)}
						hint="ثبت‌شده برای پایش"
					/>
				</div>

				<div className="space-y-1.5">
					<div className="flex items-center justify-between text-[11px] text-fgMuted">
						<span>
							پیشرفت تسک‌ها — {num(stats.done, fa)} از {num(stats.total, fa)}
						</span>
						<span className="  text-brand font-bold">
							{num(stats.pct, fa)}٪
						</span>
					</div>
					<div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden">
						<div
							className="bg-gradient-to-l from-emerald-400 to-cyan-400 h-1.5 rounded-full transition-all duration-300"
							style={{ width: `${stats.pct}%` }}
						/>
					</div>
				</div>
			</div>

			<div className="pt-3 border-t border-borderDark/50 mt-3">
				<Button variant="primary" className="w-full py-2" onClick={onGoFocus}>
					<Icons.timer className="w-4 h-4" />
					<span>شروع یک جلسه تمرکز</span>
				</Button>
			</div>
		</Card>
	);
}

/* ------------------------------------------------------------- schedules -- */

/**
 * The «سررسید» summary: what is overdue, what is due next, and the month's
 * total. Deliberately read-only — paying an instalment is a deliberate act and
 * belongs on the tab itself, not one click from the dashboard.
 */
function DueCard({ onGoSchedules }) {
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
		<Card className="h-full p-4 lg:p-5 flex flex-col gap-3">
			<CardHead
				icon={<Icons.calendar className="w-4 h-4" />}
				title="سررسیدهای نزدیک"
				subtitle={
					stats.planCount
						? `${num(stats.planCount, fa)} طرح فعال`
						: "طرحی ثبت نشده"
				}
				aside={
					<Button variant="subtle" onClick={onGoSchedules}>
						<span>مدیریت</span>
						{/* `arrow` points left, which is "forward" in an RTL layout. */}
						<Icons.arrow className="w-3.5 h-3.5" />
					</Button>
				}
			/>

			<div className="grid grid-cols-2 gap-2.5">
				<Stat
					tone={stats.overdueCount > 0 ? "rose" : "emerald"}
					label="عقب‌افتاده"
					value={num(stats.overdueCount, fa)}
					hint={
						stats.overdueAmount
							? formatAmount(stats.overdueAmount, { currency, fa })
							: "بدون بدهی گذشته"
					}
				/>
				<Stat
					tone="amber"
					label="این ماه"
					value={num(stats.monthCount, fa)}
					hint={
						stats.monthAmount
							? formatAmount(stats.monthAmount, { currency, fa })
							: "پرداختی ندارد"
					}
				/>
			</div>

			{upcoming.length > 0 ? (
				<div className="space-y-1.5">
					{upcoming.map((row) => {
						const plan = planById.get(row.planId);
						const late = row.dueAt < Date.now();
						return (
							<div
								key={row.id}
								className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
									late
										? "bg-rose-500/5 border-rose-500/30"
										: "bg-canvas border-borderDark"
								}`}
							>
								<span className="text-xs text-fg truncate flex-1 min-w-0">
									{plan?.title ?? "—"}
								</span>
								<span
									className={`text-[11px] shrink-0 ${late ? "text-dangerSoft" : "text-fgMuted"}`}
								>
									{dueLabelFa(row, Date.now(), fa)}
								</span>
								{row.amount > 0 && (
									<span className="text-[11px] text-fgBody shrink-0 tabular-nums">
										{formatAmount(row.amount, { currency, fa })}
									</span>
								)}
							</div>
						);
					})}
				</div>
			) : (
				<p className="text-xs text-fgMuted text-center py-3">
					سررسید پرداخت‌نشده‌ای نیست.
				</p>
			)}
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
			toast("دسترسی به localhost داده شد");
			checkAll(state.ports);
		} else toast("دسترسی داده نشد", "error");
	};

	const savePort = (port) => {
		if (!port.label.trim() || !port.url.trim())
			return toast("نام و آدرس الزامی است", "error");
		update((prev) => ({
			...prev,
			ports: prev.ports.some((p) => p.id === port.id)
				? prev.ports.map((p) => (p.id === port.id ? port : p))
				: [...prev.ports, port],
		}));
		setEditing(null);
		toast("سرویس ذخیره شد");
	};

	const removePort = (id) => {
		update((prev) => ({
			...prev,
			ports: prev.ports.filter((p) => p.id !== id),
		}));
		toast("سرویس حذف شد");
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
				title="سرورهای لوکال فعال"
				subtitle="پایش واقعی پورت‌ها با درخواست HTTP"
				aside={
					<div className="flex items-center gap-2 shrink-0">
						<Button
							className="px-2.5 py-1.5"
							onClick={() => setEditing(emptyPort())}
							title="افزودن سرویس"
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
								{granted ? "بررسی سلامت" : "فعال‌سازی پایش"}
							</span>
						</Button>
					</div>
				}
			/>

			{!granted && (
				<p className="text-[11px] text-warnSoft/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					برای بررسی واقعی وضعیت پورت‌ها، DevTab به اجازه دسترسی به{" "}
					<code className=" ">localhost</code> نیاز دارد. این اجازه اختیاری است
					و هر زمان از بخش تنظیمات قابل لغو است.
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
									className="flex items-center gap-2.5 min-w-0 text-right"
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
								<span>{h ? `${num(h.latency, fa)}ms` : "بررسی نشده"}</span>
								<div className="flex items-center gap-2">
									<span>{relativeFa(h?.at)}</span>
									<button
										type="button"
										onClick={() => setEditing(p)}
										className="text-fgSubtle hover:text-brand transition"
										title="ویرایش"
									>
										<Icons.gear className="w-3.5 h-3.5" />
									</button>
									<button
										type="button"
										onClick={() => removePort(p.id)}
										className="text-fgSubtle hover:text-danger transition"
										title="حذف"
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
						هنوز سرویسی اضافه نشده است.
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
	const [draft, setDraft] = useState(port);
	useEffect(() => setDraft(port), [port]);
	if (!draft) return null;

	return (
		<Modal
			open={Boolean(port)}
			title="سرویس لوکال"
			onClose={onClose}
			footer={
				<>
					<Button onClick={onClose}>انصراف</Button>
					<Button variant="primary" onClick={() => onSave(draft)}>
						ذخیره
					</Button>
				</>
			}
		>
			<Field label="نام سرویس">
				<Input
					value={draft.label}
					autoFocus
					onChange={(e) => setDraft({ ...draft, label: e.target.value })}
					placeholder="Next.js Client"
				/>
			</Field>
			<Field label="آدرس" hint="برای پایش سلامت باید آدرس HTTP باشد.">
				<Input
					dir="ltr"
					className="code-font"
					value={draft.url}
					onChange={(e) => setDraft({ ...draft, url: e.target.value })}
					placeholder="http://localhost:3000"
				/>
			</Field>
			<Field label="رنگ">
				<Select
					value={draft.accent}
					onChange={(e) => setDraft({ ...draft, accent: e.target.value })}
				>
					<option value="emerald">سبز</option>
					<option value="cyan">فیروزه‌ای</option>
					<option value="blue">آبی</option>
					<option value="amber">کهربایی</option>
					<option value="purple">بنفش</option>
					<option value="rose">سرخ</option>
				</Select>
			</Field>
		</Modal>
	);
}

/* ------------------------------------------------------------------ tab -- */

export default function Dashboard({ onNavigate }) {
	/*
	 * One row of three on a wide screen: the hero gets half the width and the
	 * two summaries a quarter each. The row is sized by its tallest card rather
	 * than by the viewport, and sits vertically centred in the space the shell
	 * gives it. Narrower screens stack it back into a column.
	 */
	return (
		<div className="lg:min-h-[calc(100vh-8rem)] flex flex-col justify-center">
			<div className="grid grid-cols-1 lg:grid-cols-4 gap-4 fade-in items-stretch">
				<TodayCard onGoFocus={() => onNavigate("focus")} />
				<div className="lg:col-span-2 flex">
					<HeroCard />
				</div>
				<DueCard onGoSchedules={() => onNavigate("schedules")} />
			</div>
			{/* <PortsCard /> */}
		</div>
	);
}
