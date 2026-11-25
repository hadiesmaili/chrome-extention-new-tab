import { useRef, useState } from "react";
import { FILE_EXT, isEncryptedBackup } from "../lib/crypto";
import { isLightSwatch, themeInfo } from "../lib/themes";
import { WALLPAPER_PRESETS } from "../lib/wallpapers";
import { CITIES, DEFAULT_CITY, locateCity } from "../lib/weather";
import { useStore } from "../store";
import ThemeThumb from "./ThemeThumb";
import { Button, Icons, Input, Select, Switch, useToast } from "./ui";
import { openBackupText, useBackupRestore } from "./useBackupRestore";

/**
 * First-run wizard. Shown once: `settings.onboarded` flips to true when the
 * last step is passed, or when the whole thing is dismissed, and it never
 * renders again.
 *
 * Every step holds a draft and writes it only on «تایید و ادامه». «رد کردن»
 * moves on without writing, so a skipped step leaves the default in place —
 * which is exactly what the user had before the wizard existed.
 *
 * The first step keeps its old job of earning trust: nothing leaves the
 * machine, and local-only data dies with the browser profile, so the export
 * is framed as protecting the user's own work.
 */

/** The two choices the theme step offers; the rest are in settings. */
const MODES = [
	{ key: "obsidian", label: "تیره", hint: "مناسب شب و نور کم" },
	{ key: "obsidian-light", label: "روشن", hint: "مناسب روز و محیط روشن" },
];

/** Enough presets to choose a mood without turning the step into a gallery. */
const WIZARD_WALLPAPERS = WALLPAPER_PRESETS.filter(
	(p) => p.kind === "gradient",
).slice(0, 6);

// Restore comes after the picks rather than first, and the name after it:
// a restored backup carries its own name, theme and lock settings and closes
// the wizard, so the name is only asked of someone starting fresh.
const STEPS = [
	{ key: "intro", title: "به DevTab خوش آمدید" },
	{ key: "theme", title: "پوستهٔ برنامه" },
	{ key: "lock", title: "صفحهٔ قفل و آب‌وهوا" },
	{ key: "restore", title: "پشتیبان قبلی دارید؟" },
	{ key: "name", title: "شما را چه صدا کنیم؟" },
];

export default function Welcome() {
	const { state, setSettings } = useStore();
	const toast = useToast();
	const s = state.settings;
	const [step, setStep] = useState(0);

	// 'DV' is the seed placeholder, not something the user chose — start empty
	// so the field reads as a question rather than a pre-filled answer.
	const [name, setName] = useState(
		s.displayName && s.displayName !== "DV" ? s.displayName : "",
	);
	const current = themeInfo(s.theme);
	const [mode, setMode] = useState(
		current && isLightSwatch(current.swatch) ? "obsidian-light" : "obsidian",
	);
	const [lock, setLock] = useState(() => ({
		lockOnOpen: s.lockScreen.lockOnOpen,
		showWeather: s.lockScreen.showWeather,
		weatherCity: s.lockScreen.weatherCity ?? DEFAULT_CITY,
		weatherCoords: s.lockScreen.weatherCoords ?? null,
		wallpaper: s.lockScreen.wallpaper,
	}));
	const [locating, setLocating] = useState(false);

	if (s.onboarded) return null;

	const { key, title } = STEPS[step];
	const last = step === STEPS.length - 1;

	const next = () =>
		last ? setSettings({ onboarded: true }) : setStep(step + 1);

	const confirm = () => {
		if (key === "name")
			// One write with `onboarded`, so the name is in the state the very
			// first backup is taken from.
			return setSettings({
				displayName: name.trim().slice(0, 24) || "DV",
				onboarded: true,
			});
		if (key === "theme") setSettings({ theme: mode });
		if (key === "lock")
			setSettings({ lockScreen: { ...state.settings.lockScreen, ...lock } });
		next();
	};

	const useMyLocation = async () => {
		setLocating(true);
		try {
			const place = await locateCity();
			setLock((l) => ({
				...l,
				weatherCity: place.name,
				weatherCoords: { lat: place.lat, lon: place.lon },
			}));
		} catch {
			toast("دسترسی به موقعیت مکانی ممکن نشد", "error");
		} finally {
			setLocating(false);
		}
	};

	return (
		<div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="welcome-title"
				className="glass-card rounded-3xl shadow-bento w-full max-w-lg fade-in overflow-hidden"
			>
				<div className="px-6 pt-6 pb-5 space-y-4 max-h-[75vh] overflow-y-auto">
					<div className="flex items-center gap-3">
						<div className="w-11 h-11 shrink-0 rounded-2xl bg-emerald-600 flex items-center justify-center text-white shadow-lg shadow-emerald-950/40">
							<Icons.logo className="w-6 h-6" />
						</div>
						<div className="min-w-0 flex-1">
							<h2 id="welcome-title" className="text-lg font-black text-fg">
								{title}
							</h2>
							<p className="text-xs text-fgMuted">
								مرحلهٔ {(step + 1).toLocaleString("fa-IR")} از{" "}
								{STEPS.length.toLocaleString("fa-IR")}
							</p>
						</div>
						{!last && (
							<button
								type="button"
								onClick={() => setSettings({ onboarded: true })}
								className="text-[11px] text-fgSubtle hover:text-fgBody"
							>
								بستن راهنما
							</button>
						)}
					</div>

					<div className="flex gap-1.5" aria-hidden="true">
						{STEPS.map((item, i) => (
							<span
								key={item.key}
								className={`h-1 flex-1 rounded-full transition ${
									i <= step ? "bg-primary" : "bg-borderDark"
								}`}
							/>
						))}
					</div>

					{key === "intro" && <IntroStep />}
					{key === "name" && (
						<NameStep name={name} setName={setName} onEnter={confirm} />
					)}
					{key === "restore" && <RestoreStep />}
					{key === "theme" && <ThemeStep mode={mode} setMode={setMode} />}
					{key === "lock" && (
						<LockStep
							lock={lock}
							setLock={setLock}
							locating={locating}
							onLocate={useMyLocation}
						/>
					)}
				</div>

				<div className="px-6 py-4 border-t border-borderDark/60 flex items-center gap-3">
					{step > 0 && <Button onClick={() => setStep(step - 1)}>قبلی</Button>}
					<span className="flex-1" />
					{!last && key !== "restore" && (
						<Button onClick={next}>رد کردن</Button>
					)}
					<Button variant="primary" className="px-6 py-2.5" onClick={confirm}>
						{last
							? "شروع کنیم"
							: key === "restore"
								? "ادامه بدون بازیابی"
								: "تایید و ادامه"}
						<Icons.arrow className="w-4 h-4" />
					</Button>
				</div>
			</div>
		</div>
	);
}

/* ---------------------------------------------------------------- steps -- */

function IntroStep() {
	return (
		<>
			<div className="space-y-2.5">
				<Row icon="🔒" title="هیچ داده‌ای از دستگاه شما خارج نمی‌شود">
					نه حسابی در کار است، نه سروری. تسک‌ها، نشانک‌ها و گفت‌وگوهایتان فقط در
					حافظهٔ همین مرورگر ذخیره می‌شوند و گفت‌وگوهای هوش لوکال رمزنگاری‌شده
					نگهداری می‌شوند.
				</Row>
				<Row icon="💾" title="پس پشتیبان گرفتن با خودتان است">
					چون چیزی روی ابر نیست، اگر پروفایل کروم را پاک کنید داده‌ها هم می‌روند.
					از بخش تنظیمات یک فایل خروجی بگیرید؛ با رمز عبور شما رمزنگاری می‌شود و
					هر وقت خواستید همان‌جا بازیابی‌اش کنید.
				</Row>
			</div>
			<Row icon="🧭" title="چند قدم کوتاه">
				پوسته و صفحهٔ قفل را انتخاب کنید یا پشتیبان قبلی‌تان را بازیابی کنید. هر
				مرحله را می‌شود رد کرد و همه چیز بعداً از تنظیمات قابل تغییر است.
			</Row>
		</>
	);
}

function NameStep({ name, setName, onEnter }) {
	return (
		<div className="pt-1">
			<label
				htmlFor="welcome-name"
				className="block text-xs text-fgMuted mb-1.5"
			>
				نام نمایشی
			</label>
			<Input
				id="welcome-name"
				autoFocus
				value={name}
				maxLength={24}
				onChange={(e) => setName(e.target.value)}
				onKeyDown={(e) => e.key === "Enter" && onEnter()}
				placeholder="مثلاً: هادی"
			/>
			<p className="text-[11px] text-fgSubtle mt-1.5">
				فقط برای سلام صفحهٔ اصلی — بعداً از تنظیمات قابل تغییر است.
			</p>
		</div>
	);
}

function ThemeStep({ mode, setMode }) {
	return (
		<fieldset className="space-y-3">
			<legend className="text-xs text-fgMuted mb-3">
				یکی را انتخاب کنید. تم‌های بیشتر در تنظیمات ← پوسته و ظاهر هست.
			</legend>
			<div className="grid grid-cols-2 gap-3">
				{MODES.map((m) => {
					const on = mode === m.key;
					return (
						<button
							key={m.key}
							type="button"
							aria-pressed={on}
							onClick={() => setMode(m.key)}
							className={`rounded-2xl overflow-hidden text-right transition ${
								on
									? "ring-2 ring-primary border border-primary"
									: "border border-borderDark hover:border-fgSubtle"
							}`}
						>
							<ThemeThumb swatch={themeInfo(m.key).swatch} />
							<span className="flex items-center justify-between gap-2 px-3 py-2 bg-surface">
								<span
									className={`text-xs ${on ? "text-fg font-bold" : "text-fgBody"}`}
								>
									{m.label}
								</span>
								<span className="text-[10px] text-fgSubtle">{m.hint}</span>
							</span>
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}

function LockStep({ lock, setLock, locating, onLocate }) {
	const patch = (p) => setLock((l) => ({ ...l, ...p }));
	return (
		<div className="space-y-4">
			<Switch
				label="باز شدن تب جدید روی صفحهٔ قفل"
				hint="خاموش باشد، تب جدید همان‌طور باز می‌شود که آخرین بار رها شده بود."
				checked={lock.lockOnOpen}
				onChange={(v) => patch({ lockOnOpen: v })}
			/>
			<Switch
				label="نمایش آب‌وهوا"
				hint="تنها بخشی که به اینترنت وصل می‌شود؛ خاموش باشد هیچ درخواستی ارسال نمی‌شود."
				checked={lock.showWeather}
				onChange={(v) => patch({ showWeather: v })}
			/>
			{lock.showWeather && (
				<div>
					<p className="text-xs text-fgMuted mb-1.5">شهر</p>
					<div className="flex items-center gap-2">
						<Select
							className="flex-1"
							aria-label="شهر"
							value={lock.weatherCity}
							onChange={(e) =>
								patch({ weatherCity: e.target.value, weatherCoords: null })
							}
						>
							{!CITIES.some((c) => c.name === lock.weatherCity) && (
								<option value={lock.weatherCity}>{lock.weatherCity}</option>
							)}
							{CITIES.map((city) => (
								<option key={city.name} value={city.name}>
									{city.name}
								</option>
							))}
						</Select>
						<Button onClick={onLocate} disabled={locating}>
							{locating ? "در حال یافتن…" : "موقعیت من"}
						</Button>
					</div>
				</div>
			)}
			<fieldset>
				<legend className="text-xs text-fgMuted mb-1.5">پس‌زمینهٔ قفل</legend>
				<div className="grid grid-cols-3 gap-2">
					{WIZARD_WALLPAPERS.map((w) => {
						const on = lock.wallpaper === w.id;
						return (
							<button
								key={w.id}
								type="button"
								aria-pressed={on}
								onClick={() => patch({ wallpaper: w.id })}
								className={`relative h-14 rounded-xl overflow-hidden transition ${
									on
										? "ring-2 ring-primary"
										: "ring-1 ring-borderDark hover:ring-fgSubtle"
								}`}
								style={{ background: w.css }}
							>
								<span className="absolute bottom-1 right-1.5 text-[10px] text-white/90 drop-shadow">
									{w.label}
								</span>
							</button>
						);
					})}
				</div>
			</fieldset>
		</div>
	);
}

/**
 * Restores a backup file picked from disk — the local sealed `.he-tlg`, or a
 * plain envelope downloaded from Drive or a Gist. A sealed file asks for its
 * password inline; a successful restore closes the wizard, because the
 * backup brings its own name, theme and lock settings.
 */
function RestoreStep() {
	const restore = useBackupRestore();
	const toast = useToast();
	const fileRef = useRef(null);
	const [file, setFile] = useState(null);
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);

	const run = async (text, pw) => {
		setBusy(true);
		try {
			const opened = await openBackupText(text, pw);
			const notes = await restore(opened, { onboarded: true });
			toast(
				notes.length
					? `بازیابی انجام شد — ${notes.join("، ")}`
					: "اطلاعات با موفقیت بازیابی شد",
				notes.length ? "info" : "ok",
			);
		} catch (err) {
			if (!err?.locked) toast(err.message, "error");
		} finally {
			setBusy(false);
		}
	};

	const pick = (e) => {
		const picked = e.target.files?.[0];
		e.target.value = "";
		if (!picked) return;
		picked.text().then(
			(text) => {
				setFile({ name: picked.name, text });
				setPassword("");
				run(text, "");
			},
			() => toast("خواندن فایل ناموفق بود", "error"),
		);
	};

	const sealed = file && isEncryptedBackup(file.text);

	return (
		<div className="space-y-3">
			<p className="text-xs text-fgMuted leading-relaxed">
				اگر از قبل فایل پشتیبان DevTab دارید، همین‌جا بازیابی‌اش کنید. نام، پوسته،
				صفحهٔ قفل، ویجت‌ها، داشبورد، یادداشت‌ها، تسک‌ها و سررسیدها برمی‌گردند و جای
				انتخاب‌های مراحل قبل را می‌گیرند.
			</p>
			<input
				ref={fileRef}
				type="file"
				accept={`.${FILE_EXT},.json`}
				className="hidden"
				onChange={pick}
			/>
			<Button
				className="w-full justify-center py-3"
				disabled={busy}
				onClick={() => fileRef.current?.click()}
			>
				<Icons.upload className="w-4 h-4" />
				{file ? `فایل: ${file.name}` : "انتخاب فایل پشتیبان"}
			</Button>
			{sealed && (
				<div className="space-y-2">
					<label htmlFor="welcome-pw" className="block text-xs text-fgMuted">
						این پشتیبان رمزنگاری شده است — رمز عبور را وارد کنید
					</label>
					<div className="flex gap-2">
						<Input
							id="welcome-pw"
							type="password"
							dir="ltr"
							autoFocus
							className="flex-1"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							onKeyDown={(e) =>
								e.key === "Enter" && password && run(file.text, password)
							}
						/>
						<Button
							variant="primary"
							disabled={!password || busy}
							onClick={() => run(file.text, password)}
						>
							{busy ? "در حال بازگشایی…" : "بازیابی"}
						</Button>
					</div>
				</div>
			)}
			<p className="text-[11px] text-fgSubtle">
				پشتیبان ندارید؟ «ادامه بدون بازیابی» را بزنید.
			</p>
		</div>
	);
}

const Row = ({ icon, title, children }) => (
	<div className="flex items-start gap-3 bg-canvas border border-borderDark rounded-2xl px-3.5 py-3">
		<span className="text-base leading-none mt-0.5 shrink-0">{icon}</span>
		<div className="min-w-0">
			<p className="text-xs font-bold text-fgBody">{title}</p>
			<p className="text-[11px] text-fgMuted leading-relaxed mt-1">
				{children}
			</p>
		</div>
	</div>
);
