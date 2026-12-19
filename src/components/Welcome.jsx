import { useRef, useState } from "react";
import { useT } from "../i18n/react.jsx";
import { FILE_EXT, isEncryptedBackup } from "../lib/crypto";
import { toFa } from "../lib/datetime";
import { isLightSwatch, themeInfo } from "../lib/themes";
import { WALLPAPER_PRESETS } from "../lib/wallpapers";
import { CITIES, cityLabel, DEFAULT_CITY, locateCity } from "../lib/weather";
import { useStore } from "../store";
import ThemeThumb from "./ThemeThumb";
import { Button, Icons, Input, Select, Switch, useToast } from "./ui";
import { openBackupText, useBackupRestore } from "./useBackupRestore";

/**
 * First-run wizard. Shown once: `settings.onboarded` flips to true when the
 * last step is passed, or when the whole thing is dismissed, and it never
 * renders again.
 *
 * Every step holds a draft and writes it only on "Confirm and continue". "Skip"
 * moves on without writing, so a skipped step leaves the default in place —
 * which is exactly what the user had before the wizard existed.
 *
 * The first step keeps its old job of earning trust: nothing leaves the
 * machine, and local-only data dies with the browser profile, so the export
 * is framed as protecting the user's own work.
 */

/** The two choices the theme step offers; the rest are in settings. */
const MODES = [
	{
		key: "obsidian",
		labelKey: "welcome.theme.dark",
		hintKey: "welcome.theme.darkHint",
	},
	{
		key: "obsidian-light",
		labelKey: "welcome.theme.light",
		hintKey: "welcome.theme.lightHint",
	},
];

/** Enough presets to choose a mood without turning the step into a gallery. */
const WIZARD_WALLPAPERS = WALLPAPER_PRESETS.filter(
	(p) => p.kind === "gradient",
).slice(0, 6);

// Restore comes after the picks rather than first, and the name after it:
// a restored backup carries its own name, theme and lock settings and closes
// the wizard, so the name is only asked of someone starting fresh.
const STEPS = [
	{ key: "intro", titleKey: "welcome.steps.intro" },
	{ key: "theme", titleKey: "welcome.steps.theme" },
	{ key: "lock", titleKey: "welcome.steps.lock" },
	{ key: "restore", titleKey: "welcome.steps.restore" },
	{ key: "name", titleKey: "welcome.steps.name" },
];

export default function Welcome() {
	const t = useT();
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

	const { key, titleKey } = STEPS[step];
	const title = t(titleKey);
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
			toast(t("welcome.lock.locateFailed"), "error");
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
								{t("welcome.stepOf", {
									step: toFa(step + 1),
									total: toFa(STEPS.length),
								})}
							</p>
						</div>
						{!last && (
							<button
								type="button"
								onClick={() => setSettings({ onboarded: true })}
								className="text-[11px] text-fgSubtle hover:text-fgBody"
							>
								{t("welcome.close")}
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
					{step > 0 && (
						<Button onClick={() => setStep(step - 1)}>
							{t("welcome.back")}
						</Button>
					)}
					<span className="flex-1" />
					{!last && key !== "restore" && (
						<Button onClick={next}>{t("welcome.skip")}</Button>
					)}
					<Button variant="primary" className="px-6 py-2.5" onClick={confirm}>
						{last
							? t("welcome.finish")
							: key === "restore"
								? t("welcome.continueWithoutRestore")
								: t("welcome.confirm")}
						<Icons.arrow className="w-4 h-4 -scale-x-100 rtl:scale-x-100" />
					</Button>
				</div>
			</div>
		</div>
	);
}

/* ---------------------------------------------------------------- steps -- */

function IntroStep() {
	const t = useT();
	return (
		<>
			<div className="space-y-2.5">
				<Row icon="🔒" title={t("welcome.intro.privateTitle")}>
					{t("welcome.intro.privateBody")}
				</Row>
				<Row icon="💾" title={t("welcome.intro.backupTitle")}>
					{t("welcome.intro.backupBody")}
				</Row>
			</div>
			<Row icon="🧭" title={t("welcome.intro.stepsTitle")}>
				{t("welcome.intro.stepsBody")}
			</Row>
		</>
	);
}

function NameStep({ name, setName, onEnter }) {
	const t = useT();
	return (
		<div className="pt-1">
			<label
				htmlFor="welcome-name"
				className="block text-xs text-fgMuted mb-1.5"
			>
				{t("welcome.name.label")}
			</label>
			<Input
				id="welcome-name"
				autoFocus
				value={name}
				maxLength={24}
				onChange={(e) => setName(e.target.value)}
				onKeyDown={(e) => e.key === "Enter" && onEnter()}
				placeholder={t("welcome.name.placeholder")}
			/>
			<p className="text-[11px] text-fgSubtle mt-1.5">
				{t("welcome.name.hint")}
			</p>
		</div>
	);
}

function ThemeStep({ mode, setMode }) {
	const t = useT();
	return (
		<fieldset className="space-y-3">
			<legend className="text-xs text-fgMuted mb-3">
				{t("welcome.theme.pick")}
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
							className={`rounded-2xl overflow-hidden text-start transition ${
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
									{t(m.labelKey)}
								</span>
								<span className="text-[10px] text-fgSubtle">
									{t(m.hintKey)}
								</span>
							</span>
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}

function LockStep({ lock, setLock, locating, onLocate }) {
	const t = useT();
	const patch = (p) => setLock((l) => ({ ...l, ...p }));
	return (
		<div className="space-y-4">
			<Switch
				label={t("welcome.lock.onOpen")}
				hint={t("welcome.lock.onOpenHint")}
				checked={lock.lockOnOpen}
				onChange={(v) => patch({ lockOnOpen: v })}
			/>
			<Switch
				label={t("welcome.lock.weather")}
				hint={t("welcome.lock.weatherHint")}
				checked={lock.showWeather}
				onChange={(v) => patch({ showWeather: v })}
			/>
			{lock.showWeather && (
				<div>
					<p className="text-xs text-fgMuted mb-1.5">
						{t("welcome.lock.city")}
					</p>
					<div className="flex items-center gap-2">
						<Select
							className="flex-1"
							aria-label={t("welcome.lock.city")}
							value={lock.weatherCity}
							onChange={(e) =>
								patch({ weatherCity: e.target.value, weatherCoords: null })
							}
						>
							{!CITIES.some((c) => c.name === lock.weatherCity) && (
								<option value={lock.weatherCity}>
									{cityLabel(lock.weatherCity)}
								</option>
							)}
							{CITIES.map((city) => (
								<option key={city.name} value={city.name}>
									{cityLabel(city.name)}
								</option>
							))}
						</Select>
						<Button onClick={onLocate} disabled={locating}>
							{locating
								? t("welcome.lock.locating")
								: t("welcome.lock.myLocation")}
						</Button>
					</div>
				</div>
			)}
			<fieldset>
				<legend className="text-xs text-fgMuted mb-1.5">
					{t("welcome.lock.wallpaper")}
				</legend>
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
								<span className="absolute bottom-1 end-1.5 text-[10px] text-white/90 drop-shadow">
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
	const t = useT();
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
					? t("welcome.restore.doneWith", {
							notes: notes.join(t("welcome.restore.separator")),
						})
					: t("welcome.restore.done"),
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
			() => toast(t("welcome.restore.readFailed"), "error"),
		);
	};

	const sealed = file && isEncryptedBackup(file.text);

	return (
		<div className="space-y-3">
			<p className="text-xs text-fgMuted leading-relaxed">
				{t("welcome.restore.intro")}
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
				{file
					? t("welcome.restore.file", { name: file.name })
					: t("welcome.restore.choose")}
			</Button>
			{sealed && (
				<div className="space-y-2">
					<label htmlFor="welcome-pw" className="block text-xs text-fgMuted">
						{t("welcome.restore.passwordPrompt")}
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
							{busy
								? t("welcome.restore.opening")
								: t("welcome.restore.restore")}
						</Button>
					</div>
				</div>
			)}
			<p className="text-[11px] text-fgSubtle">
				{t("welcome.restore.noBackup")}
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
