import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BACKUP_FILE_NAME } from "../lib/backupenvelope";
import { applyExtras, collectExtras } from "../lib/backupextras";
import {
	faviconUrl,
	hasPermission,
	isExtension,
	LOCALHOST_ORIGINS,
	listBookmarks,
	listOpenTabs,
	listTopSites,
	removePermission,
	requestPermission,
} from "../lib/browser";
import {
	autoSyncState,
	canCloudSync,
	cloudBytes,
	getLastSync,
	markPulled,
	pullFromCloud,
	pushToCloud,
	setAutoSync,
} from "../lib/cloudsync";
import {
	backupFileName,
	decryptBackup,
	downloadText,
	encryptBackup,
	FILE_EXT,
} from "../lib/crypto";
import {
	cardInfo,
	cardsOn,
	hiddenCards,
	hideCard,
	moveCard,
	normalizeDashboard,
	showCard,
} from "../lib/dashboard";
import { relativeFa, toFa } from "../lib/datetime";
import {
	backupToDrive,
	canDriveBackup,
	deleteDriveBackup,
	disconnectDrive,
	findBackupFile,
	getLastDrive,
	isDriveConnected,
	markDriveRestored,
	restoreFromDrive,
} from "../lib/drivebackup";
import {
	backupToFolder,
	clearBackupFolder,
	ensureBackupPermission,
	getLastFolder,
	loadBackupFolder,
	markFolderRestored,
	pickBackupFolder,
	readFolderFileInfo,
	restoreFromFolder,
	supportsFolderBackup,
} from "../lib/foldersync";
import {
	appFontCss,
	canQueryLocalFonts,
	detectFonts,
	queryInstalledFonts,
} from "../lib/fonts";
import {
	backupToGist,
	deleteGist,
	disconnectGist,
	findGist,
	GIST_ORIGINS,
	getLastGist,
	gistAccount,
	hasGistToken,
	markGistRestored,
	restoreFromGist,
	setGistToken,
} from "../lib/gistsync";
import {
	addHeroBlob,
	defaultHero,
	HERO_BLOBS,
	HERO_BLUR,
	HERO_INTENSITY,
	HERO_PARTS,
	HERO_SPEED,
	normalizeHero,
	removeHeroBlob,
	setHeroBlob,
} from "../lib/hero";
import {
	clearLockWallpaper,
	ensureFolderPermission,
	listFolderImages,
	loadImageFolderHandle,
	loadLockWallpaper,
	pickImageFolder,
	saveLockWallpaper,
	supportsImageFolder,
} from "../lib/lockscreen";
import {
	CLOCK_COLORS,
	createWidget,
	fits,
	GRID_COLS,
	GRID_ROWS,
	hostLabel,
	LOCK_GRID_GAP,
	LOCK_GRID_PAD,
	MAX_LINKS,
	nearestFreeSlot,
	placeWidget,
	resizeFromCorner,
	SEARCH_ENGINES,
	safeUrl,
	WIDGET_TYPES,
} from "../lib/lockwidgets";
import { CURRENCIES } from "../lib/schedules";
import { storageBytes } from "../lib/storage";
import { SYNC_QUOTA_BYTES } from "../lib/synccodec";
import { fromLegacyTasks } from "../lib/tasks";
import { copyToClipboard, nanoId } from "../lib/tools";
import { WALLPAPER_PRESETS, wallpaperCss } from "../lib/wallpapers";
import { CITIES, DEFAULT_CITY, locateCity } from "../lib/weather";
import { useSchedules } from "../schedules";
import { defaultState, useStore } from "../store";
import { useTasks } from "../tasks";
import { useLockWeather } from "./LockScreen";
import { cellStyle, WidgetBody, WidgetGrid, widgetLabel } from "./LockWidgets";
import {
	Button,
	Card,
	CardHead,
	Field,
	GitHubGlyph,
	GoogleGlyph,
	Icons,
	Input,
	Modal,
	Select,
	Switch,
	useStickyState,
	useToast,
} from "./ui";

// `swatch` previews the theme itself: page background, a card on top of it and
// the accent — so the button looks like the theme it applies.
//
// Dark first, then every light theme, because this is a new-tab page: most of
// the list is dark and a light tile in the middle of it reads as a mistake.
const THEMES = [
	{
		key: "obsidian",
		label: "Obsidian",
		mode: "تیره",
		swatch: ["#12161a", "#1f2630", "#34d399"],
	},
	{
		key: "obsidian-dark",
		label: "Obsidian Dark",
		mode: "تیره",
		swatch: ["#111417", "#1f2528", "#31dc7e"],
	},
	{
		key: "nordic",
		label: "Nordic",
		mode: "تیره",
		swatch: ["#242933", "#333a47", "#88c0d0"],
	},
	{
		key: "oled",
		label: "OLED",
		mode: "تیره",
		swatch: ["#000000", "#0e1114", "#34d399"],
	},
	{
		key: "borderless",
		label: "Borderless",
		mode: "تیره بی‌بردر",
		swatch: ["#0f1216", "#212832", "#34d399"],
	},
	{
		key: "soft-edge",
		label: "Soft Edge",
		mode: "تیره بردر محو",
		swatch: ["#111417", "#1f2528", "#31dc7e"],
	},
	/* ------------------------------------------------------ light themes -- */
	{
		key: "obsidian-light",
		label: "Obsidian Light",
		mode: "روشن",
		swatch: ["#f5f7f7", "#ffffff", "#047857"],
	},
	{
		key: "sandstone",
		label: "Sandstone",
		mode: "روشن گرم",
		swatch: ["#faf7f2", "#fffdfa", "#a16207"],
	},
	// The Material 3 Expressive set: pastel light themes whose neutrals are all
	// tinted with one source hue. See the block of the same name in index.css.
	// Each dot is the accent closest to that source hue rather than the brand
	// green every one of them shares, so the four tiles stay apart in the grid.
	{
		key: "m3-clay",
		label: "M3 Clay",
		mode: "روشن قهوه‌ای",
		swatch: ["#f8efe7", "#fffbf7", "#8a5b10"],
	},
	{
		key: "m3-sage",
		label: "M3 Sage",
		mode: "روشن سبز",
		swatch: ["#eef5ee", "#fbfdfa", "#246b4c"],
	},
	{
		key: "m3-mist",
		label: "M3 Mist",
		mode: "روشن آبی",
		swatch: ["#ecf2fa", "#fafcff", "#245aa5"],
	},
	{
		key: "m3-cream",
		label: "M3 Cream",
		mode: "روشن کرمی",
		swatch: ["#fbf6e9", "#fffdf6", "#86590e"],
	},
];

const OPTIONAL = [
	{
		key: "tabs",
		label: "تب‌های باز مرورگر",
		hint: "نمایش، فعال‌سازی و بستن تب‌ها",
	},
	{ key: "bookmarks", label: "نشانک‌های کروم", hint: "خواندن نشانک‌های اخیر" },
	{
		key: "topSites",
		label: "سایت‌های پربازدید",
		hint: "فهرست پربازدیدترین سایت‌ها",
	},
	{
		key: "notifications",
		label: "اعلان سیستمی",
		hint: "اطلاع پایان پومودورو و یادآوری تسک‌ها",
	},
	{
		key: "alarms",
		label: "زمان‌بندی یادآوری تسک",
		hint: "زمان‌بندی اعلان سررسید تسک‌ها",
	},
];

/* ---------------------------------------------------------- permissions -- */

function PermissionsCard() {
	const toast = useToast();
	const { syncReminders } = useTasks();
	const [granted, setGranted] = useState({});

	const refresh = useCallback(async () => {
		const entries = await Promise.all(
			OPTIONAL.map(async (p) => [
				p.key,
				await hasPermission({ permissions: [p.key] }),
			]),
		);
		entries.push([
			"localhost",
			await hasPermission({ origins: LOCALHOST_ORIGINS }),
		]);
		setGranted(Object.fromEntries(entries));
	}, []);

	useEffect(() => {
		refresh();
	}, [refresh]);

	const toggle = async (key, next) => {
		const request =
			key === "localhost"
				? { origins: LOCALHOST_ORIGINS }
				: { permissions: [key] };
		const ok = next
			? await requestPermission(request)
			: await removePermission(request);
		if (!ok) toast(next ? "دسترسی داده نشد" : "لغو دسترسی ناموفق بود", "error");
		if (key === "alarms" || key === "notifications") await syncReminders();
		refresh();
	};

	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
			<h3 className="text-sm font-bold text-fg flex items-center gap-2">
				<span className="w-2 h-2 rounded-full bg-purple-400" />
				دسترسی‌های اختیاری
			</h3>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				DevTab با کمترین دسترسی ممکن نصب می‌شود. هر قابلیت فقط وقتی فعال می‌شود که
				شما اجازه بدهید و هر لحظه قابل لغو است.
			</p>
			<div className="space-y-3 pt-1">
				{[
					...OPTIONAL,
					{
						key: "localhost",
						label: "پایش پورت‌های لوکال",
						hint: "localhost و 127.0.0.1",
					},
				].map((p) => (
					<Switch
						key={p.key}
						label={p.label}
						hint={p.hint}
						checked={Boolean(granted[p.key])}
						onChange={(next) => toggle(p.key, next)}
					/>
				))}
			</div>
			{!isExtension && (
				<p className="text-[11px] text-warnSoft/90">
					این بخش فقط وقتی اکستنشن در کروم نصب شده باشد کار می‌کند.
				</p>
			)}
		</div>
	);
}

/* -------------------------------------------------------- storage cards -- */

/**
 * The shell both storage cards sit in: one tinted panel with a glyph badged
 * into its top corner.
 *
 * The two live side by side and do opposite things — one writes a file only
 * this machine can read, the other writes to an account every machine can read
 * — so each gets its own hue and its own glyph. A reader picking the wrong one
 * either leaks data to Google or loses it to a dead laptop, and that is too
 * expensive a mistake to leave resting on two similar headings.
 *
 * `tint` is the colour pair as Tailwind classes rather than a palette key: the
 * two cards are the only users, and threading a lookup table through for a
 * border and a wash would be more indirection than it saves.
 */
function StorageCard({ title, subtitle, tint, badge, children }) {
	return (
		<section
			className={`relative flex h-full flex-col overflow-hidden rounded-2xl border p-5 gap-4 ${tint.shell}`}
		>
			{/* The wash sits behind the content, inset from the badge corner, so the
			    card reads as tinted without washing out the text on it. */}
			<div
				aria-hidden="true"
				className={`pointer-events-none absolute -top-16 start-[-3rem] h-40 w-40 rounded-full blur-2xl ${tint.glow}`}
			/>
			{/* In RTL the "corner" is the top left. `end-0` follows the direction, so
			    the badge stays in the corner opposite the heading either way. Only
			    the inner corner is rounded — the outer two are the card's own, and
			    rounding them again would leave a notch against the border. */}
			<div
				className={`absolute top-0 end-0 flex items-center gap-1.5 rounded-br-2xl px-2.5 py-1.5 ${tint.badge}`}
			>
				{badge}
			</div>
			<div className="relative space-y-1 pe-16">
				<h3 className="text-sm font-bold text-fg flex items-center gap-2">
					<span className={`w-2 h-2 rounded-full ${tint.dot}`} />
					{title}
				</h3>
				<p className="text-[11px] text-fgMuted leading-relaxed">{subtitle}</p>
			</div>
			{/* `flex-1` lets the taller card set the pair's height while this one's
			    own rows stay at their natural size. A column rather than a stack
			    of margins, so the slack a short card has left over can be sent
			    somewhere deliberate — see `CardActions`. */}
			<div className="relative flex flex-1 flex-col gap-4">{children}</div>
		</section>
	);
}

/**
 * The buttons at the foot of a storage card.
 *
 * `mt-auto` drops this to the bottom of the card's column, which puts the
 * slack of the shorter card *above* the buttons instead of under them. Two
 * cards sit side by side in each row and one is always taller; without this
 * their button rows land at different heights, and the pair reads as two
 * unrelated cards rather than a choice between two.
 */
function CardActions({ children }) {
	return <div className="mt-auto space-y-2">{children}</div>;
}

/**
 * Cyan for the file on this disk; Google's own blue for the shared space.
 *
 * The border carries most of the distinction, so it is held at a high enough
 * alpha to read against both the dark and the light themes — a 25% tint
 * disappears into the grey of every other card on the page, which defeats the
 * whole point of giving the two cards separate hues.
 */
// Washes and borders stay Tailwind alpha tints, which read over a light and a
// dark canvas alike; the glyph *ink* uses the theme tokens, because a fixed
// `cyan-300` is unreadable on the light themes' near-white card. That split is
// the rule index.css states for every accent on the page.
const LOCAL_TINT = {
	shell: "bg-cyan-500/[0.04] border-cyan-500/40",
	glow: "bg-cyan-400/20",
	badge: "bg-cyan-500/20 text-infoSoft",
	dot: "bg-cyan-400",
};

const CLOUD_TINT = {
	shell: "bg-blue-500/[0.04] border-blue-500/40",
	glow: "bg-blue-400/20",
	badge: "bg-blue-500/20 text-accentBlueSoft",
	dot: "bg-blue-400",
};

/* ------------------------------------------------- shared backup plumbing -- */

/**
 * The four sources a backup is assembled from, and the four it is applied to.
 *
 * Settings live in the store, tasks and «سررسید» in an IndexedDB database
 * each, and the binaries — the «کلیپ‌بورد» history and the lock-screen photo —
 * in two more (see lib/backupextras.js). Every backend needs all four, so
 * collecting them lives here rather than four times over.
 */
function useBackupTransfer() {
	const { state, replaceAll } = useStore();
	const { snapshot, replaceAll: replaceTasks } = useTasks();
	const { snapshot: scheduleSnapshot, replaceAll: replaceSchedules } =
		useSchedules();

	/** The profile as a backend wants it, plus whatever had to be left behind. */
	const collect = useCallback(async () => {
		const { extras, notes } = await collectExtras();
		return {
			parts: {
				state,
				tasks: snapshot(),
				schedules: scheduleSnapshot(),
				extras,
			},
			notes,
		};
	}, [state, snapshot, scheduleSnapshot]);

	/**
	 * Replaces the local profile with a restored one.
	 *
	 * Settings first, then the databases: `replaceAll` is synchronous state and
	 * the rest are awaited writes, so a failure in one of them leaves the
	 * settings already restored rather than nothing at all. `extras` is applied
	 * last because it is the only part an old backup can legitimately lack.
	 */
	const apply = useCallback(
		async ({ payload, extras }) => {
			replaceAll(payload.state ?? payload);
			if (payload.tasks) await replaceTasks(payload.tasks);
			if (payload.schedules) await replaceSchedules(payload.schedules);
			return applyExtras(extras);
		},
		[replaceAll, replaceTasks, replaceSchedules],
	);

	return { collect, apply };
}

/**
 * The secure/normal switch, shared by all three cloud backends.
 *
 * One setting rather than one per backend: it is a statement about how much the
 * user trusts whatever holds their backup, not about Drive versus Gist, and a
 * profile where two of the three are sealed is a profile with a hole in it.
 *
 * Sync storage is deliberately not covered — see the note on the sync card.
 */
function SecureBackupSwitch({ settings, setSettings }) {
	return (
		<div className="space-y-2 bg-surface border border-borderDark rounded-xl px-3 py-2.5">
			<Switch
				checked={Boolean(settings.backupSecure)}
				onChange={(value) => setSettings({ backupSecure: value })}
				label="حالت امن (رمزنگاری با رمز عبور)"
				hint={
					settings.backupSecure
						? "هر پشتیبان‌گیری و هر بازیابی رمز عبور می‌پرسد. فایل با AES-256-GCM رمز می‌شود و میزبان آن نمی‌تواند محتوایش را بخواند."
						: "فایل پشتیبان به‌صورت JSON خوانا ذخیره می‌شود — میزبان آن (گوگل، گیت‌هاب یا سرویس همگام‌سازی پوشه) می‌تواند یادداشت‌ها و تنظیمات را بخواند."
				}
			/>
		</div>
	);
}

/**
 * The password prompt both directions share.
 *
 * `mode: "seal"` asks twice, because a typo in a password that is never stored
 * anywhere produces a backup nobody can open — including the person who just
 * made it. `mode: "open"` asks once: a wrong one is caught by the GCM tag and
 * reported, so there is nothing a confirmation field would add.
 */
function BackupPasswordModal({ open, mode, busy, onClose, onSubmit }) {
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");

	// Cleared on every open rather than on close, so a cancelled prompt cannot
	// leave the previous password sitting in a React state for the next one.
	useEffect(() => {
		if (open) {
			setPassword("");
			setConfirm("");
		}
	}, [open]);

	const sealing = mode === "seal";
	const ready = sealing
		? password.length >= 4 && password === confirm
		: password.length > 0;
	const submit = () => ready && !busy && onSubmit(password);

	return (
		<Modal
			open={open}
			title={sealing ? "رمز عبور پشتیبان" : "این پشتیبان رمزنگاری شده است"}
			onClose={onClose}
			footer={
				<>
					<Button onClick={onClose}>انصراف</Button>
					<Button variant="primary" onClick={submit} disabled={!ready || busy}>
						{busy
							? sealing
								? "در حال رمزنگاری…"
								: "در حال بازگشایی…"
							: sealing
								? "رمزنگاری و ذخیره"
								: "بازگشایی و بازیابی"}
					</Button>
				</>
			}
		>
			{sealing ? (
				<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					<Icons.lock className="w-4 h-4 shrink-0 mt-0.5" />
					<span>
						این رمز هیچ‌جا ذخیره نمی‌شود. اگر آن را فراموش کنید، این پشتیبان قابل
						بازیابی نیست — حتی توسط ما.
					</span>
				</div>
			) : (
				<p className="text-[11px] text-fgMuted leading-relaxed">
					این پشتیبان در حالت امن ساخته شده است. همان رمزی را وارد کنید که هنگام
					پشتیبان‌گیری انتخاب کرده بودید.
				</p>
			)}
			<Field
				label="رمز عبور"
				hint={
					sealing ? "حداقل ۴ کاراکتر — ترجیحاً عبارت بلند و یکتا." : undefined
				}
			>
				<Input
					type="password"
					autoFocus
					dir="ltr"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
					onKeyDown={(e) => e.key === "Enter" && !sealing && submit()}
				/>
			</Field>
			{sealing && (
				<Field label="تکرار رمز عبور">
					<Input
						type="password"
						dir="ltr"
						value={confirm}
						onChange={(e) => setConfirm(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && submit()}
					/>
				</Field>
			)}
		</Modal>
	);
}

/**
 * Drives the two password prompts a backend needs.
 *
 * A push in secure mode has to ask before it runs; a pull has to ask only once
 * it has seen that the remote file is sealed, which it cannot know in advance —
 * a second machine may have pushed in either mode. So the pull runs
 * optimistically, and `BackupLockedError` is the signal to prompt and retry
 * rather than an error to report.
 */
function usePasswordGate() {
	const [prompt, setPrompt] = useState(null);

	/** Runs `job(password)`, asking for a password first when sealing. */
	const push = useCallback((secure, job) => {
		if (!secure) return job("");
		setPrompt({ mode: "seal", job });
		return undefined;
	}, []);

	/** Runs `job(password)`, asking only if the remote turns out to be sealed. */
	const pull = useCallback(async (job) => {
		try {
			return await job("");
		} catch (err) {
			if (!err?.locked) throw err;
			setPrompt({ mode: "open", job });
			return undefined;
		}
	}, []);

	const close = useCallback(() => setPrompt(null), []);

	return { prompt, push, pull, close };
}

function BackupCard() {
	const { state, replaceAll } = useStore();
	// Tasks are no longer part of `state`, so the envelope has to collect them
	// from IndexedDB itself — otherwise a backup would quietly omit them.
	const { snapshot, replaceAll: replaceTasks, tasks: taskList } = useTasks();
	// Schedules live in their own IndexedDB database too, so the envelope has to
	// collect them the same way.
	const {
		snapshot: scheduleSnapshot,
		replaceAll: replaceSchedules,
		plans: planList,
	} = useSchedules();
	const taskCount = taskList.length;
	const planCount = planList.length;
	const toast = useToast();
	const fileRef = useRef(null);
	const [exportOpen, setExportOpen] = useState(false);
	const [importOpen, setImportOpen] = useState(false);
	const [password, setPassword] = useState("");
	const [confirmPw, setConfirmPw] = useState("");
	const [pendingFile, setPendingFile] = useState(null);
	const [busy, setBusy] = useState(false);
	const [bytes, setBytes] = useState(0);

	// `storageBytes` reads storage rather than `state`, so `state` is not a true
	// dependency — it is the trigger for re-measuring after anything changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		storageBytes().then(setBytes);
	}, [state]);

	const doExport = async () => {
		if (password !== confirmPw)
			return toast("رمز عبور و تکرار آن یکسان نیستند", "error");
		setBusy(true);
		try {
			// The binaries — clipboard history and the lock-screen photo — are
			// read here rather than taken from `state`, which holds neither.
			const { extras, notes } = await collectExtras();
			const file = await encryptBackup(
				{
					app: "DevTab",
					version: state.version,
					state,
					tasks: snapshot(),
					schedules: scheduleSnapshot(),
					extras,
				},
				password,
			);
			downloadText(backupFileName(), file);
			toast(
				notes.length
					? `فایل پشتیبان ساخته شد — ${notes.join("، ")}`
					: "فایل پشتیبان رمزنگاری‌شده ساخته شد",
				notes.length ? "info" : "ok",
			);
			setExportOpen(false);
			setPassword("");
			setConfirmPw("");
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy(false);
		}
	};

	const pickFile = (e) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			setPendingFile({ name: file.name, text: String(reader.result) });
			setPassword("");
			setImportOpen(true);
		};
		reader.onerror = () => toast("خواندن فایل ناموفق بود", "error");
		reader.readAsText(file);
	};

	const doImport = async () => {
		setBusy(true);
		try {
			const payload = await decryptBackup(pendingFile.text, password);
			const incoming = payload?.state ?? payload;
			replaceAll(incoming);

			if (payload?.tasks) {
				await replaceTasks(payload.tasks);
			} else if (Array.isArray(incoming?.tasks) && incoming.tasks.length) {
				// A backup taken before the move: a flat checklist and no taxonomies,
				// so the labels and priorities already in this profile are kept.
				const current = snapshot();
				await replaceTasks({
					tasks: fromLegacyTasks(incoming.tasks),
					labels: current.labels,
					priorities: current.priorities,
				});
			}
			// Absent from a backup taken before «سررسید» existed, in which case the
			// schedules already in this profile are left untouched.
			if (payload?.schedules) {
				await replaceSchedules(payload.schedules);
			}
			// Also absent from an older backup, in which case the clipboard and
			// the lock-screen photo already on this device are left alone.
			const notes = await applyExtras(payload?.extras);

			toast(
				notes.length
					? `بازیابی انجام شد — ${notes.join("، ")}`
					: "اطلاعات با موفقیت بازیابی شد",
				notes.length ? "info" : "ok",
			);
			setImportOpen(false);
			setPendingFile(null);
			setPassword("");
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy(false);
		}
	};

	return (
		<StorageCard
			tint={LOCAL_TINT}
			title="ذخیرهٔ محلی و رمزنگاری‌شده"
			subtitle="یک فایل روی همین دستگاه، با رمز عبور خودتان — فقط شما می‌توانید بازش کنید."
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<Icons.disk className="w-4 h-4" />
					<Icons.key className="w-3.5 h-3.5" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				خروجی با الگوریتم <span className=" ">AES-256-GCM</span> و کلید مشتق‌شده
				از رمز عبور شما (<span className=" ">PBKDF2-SHA256</span>، ۳۱۰٬۰۰۰
				تکرار) رمز می‌شود. بدون رمز عبور، فایل قابل بازگشایی نیست — حتی توسط ما.
			</p>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				محتوای فایل: همهٔ تنظیمات، تم و فونت، سرویس‌های محلی، یادداشت‌ها، تسک‌ها و
				سررسیدها، لاک‌اسکرین با همهٔ ویجت‌هایش (ساعت و لینک‌ها) و عکس انتخابی‌اش، و
				تاریخچهٔ کلیپ‌بورد. گفت‌وگوهای هوش مصنوعی روی همین دستگاه می‌مانند.
			</p>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>حجم تنظیمات و نشانک‌ها</span>
				<span className="text-brand">
					{toFa((bytes / 1024).toFixed(1))} کیلوبایت
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>تسک‌ها در IndexedDB</span>
				<span className="text-brand">{toFa(taskCount)} تسک</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>سررسیدها در IndexedDB</span>
				<span className="text-brand">{toFa(planCount)} طرح</span>
			</div>
			<p className="text-[10px] text-fgSubtle" dir="ltr">
				export-YYYY-MM-DD_HH-mm-ss.{FILE_EXT}
			</p>
			<CardActions>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
					<Button variant="primary" onClick={() => setExportOpen(true)}>
						<Icons.download className="w-3.5 h-3.5" />
						خروجی رمزنگاری‌شده
					</Button>
					<Button onClick={() => fileRef.current?.click()}>
						<Icons.upload className="w-3.5 h-3.5" />
						بازیابی از فایل
					</Button>
				</div>
				<input
					ref={fileRef}
					type="file"
					accept={`.${FILE_EXT}`}
					className="hidden"
					onChange={pickFile}
				/>
			</CardActions>

			<Modal
				open={exportOpen}
				title="رمز عبور فایل پشتیبان"
				onClose={() => setExportOpen(false)}
				footer={
					<>
						<Button onClick={() => setExportOpen(false)}>انصراف</Button>
						<Button
							variant="primary"
							onClick={doExport}
							disabled={busy || password.length < 4}
						>
							{busy ? "در حال رمزنگاری…" : "ساخت فایل"}
						</Button>
					</>
				}
			>
				<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					<Icons.lock className="w-4 h-4 shrink-0 mt-0.5" />
					<span>
						این رمز هیچ‌جا ذخیره نمی‌شود. اگر آن را فراموش کنید، فایل قابل بازیابی
						نیست.
					</span>
				</div>
				<Field
					label="رمز عبور"
					hint="حداقل ۴ کاراکتر — ترجیحاً عبارت بلند و یکتا."
				>
					<Input
						type="password"
						autoFocus
						dir="ltr"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
					/>
				</Field>
				<Field label="تکرار رمز عبور">
					<Input
						type="password"
						dir="ltr"
						value={confirmPw}
						onChange={(e) => setConfirmPw(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && doExport()}
					/>
				</Field>
			</Modal>

			<Modal
				open={importOpen}
				title="بازگشایی فایل پشتیبان"
				onClose={() => setImportOpen(false)}
				footer={
					<>
						<Button onClick={() => setImportOpen(false)}>انصراف</Button>
						<Button
							variant="primary"
							onClick={doImport}
							disabled={busy || !password}
						>
							{busy ? "در حال بازگشایی…" : "بازیابی و جایگزینی"}
						</Button>
					</>
				}
			>
				<p className="text-[11px] text-fgMuted  truncate" dir="ltr">
					{pendingFile?.name}
				</p>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					بازیابی، تمام داده‌های فعلی (تسک‌ها، نشانک‌ها، سرویس‌ها و تنظیمات) را
					جایگزین می‌کند.
				</div>
				<Field label="رمز عبور فایل">
					<Input
						type="password"
						autoFocus
						dir="ltr"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && doImport()}
					/>
				</Field>
			</Modal>
		</StorageCard>
	);
}

/* ----------------------------------------------------- cloud sync card -- */

function CloudSyncCard() {
	const { state, replaceAll } = useStore();
	// Same three sources the encrypted backup draws on: settings live in
	// `state`, tasks and «سررسید» in their own IndexedDB databases.
	const { snapshot, replaceAll: replaceTasks } = useTasks();
	const { snapshot: scheduleSnapshot, replaceAll: replaceSchedules } =
		useSchedules();
	const toast = useToast();
	const [busy, setBusy] = useState("");
	const [bytes, setBytes] = useState(0);
	const [last, setLast] = useState(null);
	const [auto, setAuto] = useState({ allowed: false, on: false });
	const [pullOpen, setPullOpen] = useState(false);

	const refresh = useCallback(async () => {
		const [used, record, schedule] = await Promise.all([
			cloudBytes(),
			getLastSync(),
			autoSyncState(),
		]);
		setBytes(used);
		setLast(record);
		setAuto(schedule);
	}, []);

	useEffect(() => {
		refresh();
	}, [refresh]);

	const doPush = async () => {
		setBusy("push");
		try {
			const result = await pushToCloud({
				state,
				tasks: snapshot(),
				schedules: scheduleSnapshot(),
			});
			toast(
				`ذخیره شد — ${toFa((result.bytes / 1024).toFixed(1))} کیلوبایت در ${toFa(result.chunks)} بخش`,
			);
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doPull = async () => {
		setBusy("pull");
		try {
			const result = await pullFromCloud();
			if (!result) {
				toast("هنوز چیزی در فضای مشترک ذخیره نشده است", "error");
				return;
			}
			const { payload, manifest } = result;
			replaceAll(payload.state ?? payload);
			if (payload.tasks) await replaceTasks(payload.tasks);
			if (payload.schedules) await replaceSchedules(payload.schedules);
			await markPulled(manifest.at);
			toast("داده‌های فضای مشترک بازیابی شد");
			setPullOpen(false);
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const toggleAuto = async (next) => {
		try {
			const on = await setAutoSync(next);
			// A declined permission prompt leaves the switch where it was, which is
			// the honest state: without `alarms` there is nothing to schedule.
			if (next && !on) toast("دسترسی زمان‌بندی داده نشد", "error");
			if (next && on) {
				// The first automatic push is a minute out, so a profile that has
				// never synced does not sit empty in the cloud for an hour.
				toast("هر یک ساعت به‌طور خودکار ذخیره می‌شود");
			}
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		}
	};

	const quotaPercent = Math.min(
		100,
		Math.round((bytes / SYNC_QUOTA_BYTES) * 100),
	);

	return (
		<StorageCard
			tint={CLOUD_TINT}
			title="ذخیره در فضای مشترک گوگل"
			subtitle="روی حساب گوگل شما — در هر کرومی که با همان حساب وارد شده‌اید در دسترس است."
			// `dir="ltr"` on the badge: the glyph pair is a logo, not a sentence,
			// and under the page's RTL it would otherwise render mirrored — the
			// cloud before the G.
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<GoogleGlyph className="w-4 h-4" />
					<Icons.cloud className="w-4 h-4" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				تنظیمات، نشانک‌ها، تسک‌ها و سررسیدها در فضای همگام‌سازی حساب گوگل ذخیره
				می‌شوند. داده‌ها برای جا شدن در سهمیهٔ{" "}
				<span dir="ltr">{toFa(SYNC_QUOTA_BYTES / 1024)}</span> کیلوبایتی گوگل
				فشرده و تکه‌تکه ذخیره می‌شوند. همین سهمیه است که تاریخچهٔ کلیپ‌بورد و عکس
				لاک‌اسکرین را از این مسیر بیرون می‌گذارد — یک تصویر از کل سهمیه بزرگ‌تر
				است؛ آن‌ها فقط در پشتیبان فایلی و سه مسیر ابری پایین می‌آیند.
			</p>
			<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
				<Icons.shield className="w-4 h-4 shrink-0 mt-0.5" />
				<span>
					کلید این فضا دست گوگل است، نه شما؛ پس گفت‌وگوهای هوش مصنوعی و داده‌های
					رمزنگاری‌شده عمداً ارسال نمی‌شوند. برای نگه‌داشتن نسخهٔ مطمئن و
					رمزنگاری‌شده، همان فایل پشتیبان را بگیرید.
				</span>
			</div>

			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>حجم اشغال‌شده در فضای مشترک</span>
				<span className={quotaPercent > 85 ? "text-dangerSoft" : "text-brand"}>
					{toFa((bytes / 1024).toFixed(1))} از {toFa(SYNC_QUOTA_BYTES / 1024)}{" "}
					کیلوبایت ({toFa(quotaPercent)}٪)
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>آخرین ذخیره</span>
				<span className="text-brand">
					{last?.at
						? `${relativeFa(last.at)}${last.direction === "pull" ? " (بازیابی)" : ""}`
						: "هنوز انجام نشده"}
				</span>
			</div>

			<div className="pt-1">
				<Switch
					label="ذخیرهٔ خودکار هر یک ساعت"
					hint="در پس‌زمینه و بدون باز بودن تب — به دسترسی «زمان‌بندی» نیاز دارد"
					checked={auto.on}
					onChange={toggleAuto}
				/>
			</div>

			{!canCloudSync && (
				<p className="text-[11px] text-warnSoft/90">
					این بخش فقط وقتی اکستنشن در کروم نصب شده باشد کار می‌کند.
				</p>
			)}
			<CardActions>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
					<Button variant="primary" onClick={doPush} disabled={Boolean(busy)}>
						<Icons.cloud className="w-3.5 h-3.5" />
						{busy === "push" ? "در حال ذخیره…" : "ذخیره در فضای مشترک"}
					</Button>
					<Button onClick={() => setPullOpen(true)} disabled={Boolean(busy)}>
						<Icons.refresh className="w-3.5 h-3.5" />
						بازیابی از فضای مشترک
					</Button>
				</div>
			</CardActions>

			<Modal
				open={pullOpen}
				title="بازیابی از فضای مشترک"
				onClose={() => setPullOpen(false)}
				footer={
					<>
						<Button onClick={() => setPullOpen(false)}>انصراف</Button>
						<Button variant="primary" onClick={doPull} disabled={Boolean(busy)}>
							{busy === "pull" ? "در حال بازیابی…" : "بازیابی و جایگزینی"}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					داده‌های این مرورگر با نسخهٔ ذخیره‌شده در حساب گوگل جایگزین می‌شود. اگر
					تغییرات این دستگاه تازه‌تر است، اول «ذخیره در فضای مشترک» را بزنید.
				</div>
			</Modal>
		</StorageCard>
	);
}

/* --------------------------------------------------- drive backup card -- */

/**
 * Green rather than Google's blue: the card beside it is already blue, and two
 * adjacent Google-branded cards in the same hue read as one feature split in
 * half instead of the two separate choices they are.
 */
const DRIVE_TINT = {
	shell: "bg-emerald-500/[0.04] border-emerald-500/40",
	glow: "bg-emerald-400/20",
	badge: "bg-emerald-500/20 text-brandSoft",
	dot: "bg-emerald-400",
};

/**
 * Manual backup and restore through Google Drive's application data folder.
 *
 * The card beside this one is Chrome's own sync: continuous, but capped at
 * 102,400 bytes and propagated whenever Chrome feels like it. This one is a
 * button the user presses, with no practical size limit, which is what makes
 * it the answer for a profile that has outgrown the sync quota.
 */
function DriveBackupCard() {
	const { state, setSettings } = useStore();
	const { collect, apply } = useBackupTransfer();
	const gate = usePasswordGate();
	const secure = Boolean(state.settings.backupSecure);
	const toast = useToast();
	const [busy, setBusy] = useState("");
	const [connected, setConnected] = useState(false);
	const [last, setLast] = useState(null);
	const [remote, setRemote] = useState(null);
	const [restoreOpen, setRestoreOpen] = useState(false);

	/**
	 * Re-reads the local note and, only when a token is already granted, the
	 * remote file's metadata. The connection check is deliberately silent:
	 * opening Settings must never raise Google's account chooser.
	 */
	const refresh = useCallback(async () => {
		if (!canDriveBackup) return;
		const [online, record] = await Promise.all([
			isDriveConnected(),
			getLastDrive(),
		]);
		setConnected(online);
		setLast(record);
		if (!online) {
			setRemote(null);
			return;
		}
		try {
			setRemote(await findBackupFile());
		} catch {
			// A metadata read that fails is not worth a toast on mount — the
			// push or pull the user actually asks for will report it properly.
			setRemote(null);
		}
	}, []);

	useEffect(() => {
		refresh();
	}, [refresh]);

	const push = async (password) => {
		setBusy("backup");
		try {
			const { parts, notes } = await collect();
			const result = await backupToDrive({ ...parts, password });
			const size = `${toFa((result.bytes / 1024).toFixed(1))} کیلوبایت`;
			toast(
				notes.length
					? `در گوگل درایو ذخیره شد (${size}) — ${notes.join("، ")}`
					: `در گوگل درایو ذخیره شد — ${size}`,
				notes.length ? "info" : "ok",
			);
			gate.close();
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const pull = async (password) => {
		setBusy("restore");
		try {
			const result = await restoreFromDrive(password);
			if (!result) {
				toast("هنوز پشتیبانی در گوگل درایو ذخیره نشده است", "error");
				return;
			}
			const notes = await apply(result);
			await markDriveRestored(result.updatedAt);
			toast(
				notes.length
					? `بازیابی از گوگل درایو انجام شد — ${notes.join("، ")}`
					: "داده‌ها از گوگل درایو بازیابی شد",
				notes.length ? "info" : "ok",
			);
			gate.close();
			setRestoreOpen(false);
			await refresh();
		} catch (err) {
			// A locked file is not a failure: `gate.pull` turns it into the
			// password prompt, so it has to travel out of here untouched. The
			// confirmation modal closes on the way, or the prompt would open
			// over it and the page would carry two stacked dialogs.
			if (err?.locked) {
				setRestoreOpen(false);
				throw err;
			}
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doBackup = () => gate.push(secure, push);
	const doRestore = () => gate.pull(pull);

	const doConnect = async () => {
		setBusy("connect");
		try {
			// `findBackupFile` goes through the interactive token path, so this
			// both signs in and tells the user whether anything is already there
			// — which is the question someone on a second machine is asking.
			const file = await findBackupFile();
			setRemote(file);
			setConnected(true);
			toast(
				file
					? "به گوگل درایو وصل شد — یک پشتیبان موجود پیدا شد"
					: "به گوگل درایو وصل شد — هنوز پشتیبانی ذخیره نشده است",
			);
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doDisconnect = async () => {
		setBusy("disconnect");
		try {
			await disconnectDrive();
			toast("اتصال این مرورگر به گوگل درایو قطع شد");
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doDelete = async () => {
		setBusy("delete");
		try {
			const removed = await deleteDriveBackup();
			toast(
				removed ? "فایل پشتیبان از گوگل درایو حذف شد" : "فایلی برای حذف نبود",
			);
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	return (
		<StorageCard
			tint={DRIVE_TINT}
			title="پشتیبان‌گیری در گوگل درایو"
			subtitle="یک فایل پشتیبان در فضای اختصاصی افزونه روی درایو شما — بدون محدودیت ۱۰۰ کیلوبایتی."
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<GoogleGlyph className="w-4 h-4" />
					<Icons.archive className="w-4 h-4" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				همهٔ تنظیمات، نشانک‌ها، تسک‌ها و سررسیدها در یک فایل JSON داخل پوشهٔ
				<span dir="ltr" className="px-1 font-mono">
					appDataFolder
				</span>
				حساب گوگل شما ذخیره می‌شوند. این پوشه در رابط عادی گوگل درایو دیده نمی‌شود
				و فقط همین افزونه به آن دسترسی دارد.
			</p>
			{!secure && (
				<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					<Icons.shield className="w-4 h-4 shrink-0 mt-0.5" />
					<span>
						در حالت معمولی فایل رمزنگاری نمی‌شود و کلید آن دست گوگل است؛ پس
						گفت‌وگوهای هوش مصنوعی و دادهٔ رمزنگاری‌شده در آن قرار نمی‌گیرند.
					</span>
				</div>
			)}
			<SecureBackupSwitch settings={state.settings} setSettings={setSettings} />

			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>وضعیت اتصال</span>
				<span className={connected ? "text-brand" : "text-fgMuted"}>
					{connected ? "متصل به حساب گوگل" : "متصل نیست"}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>پشتیبان روی درایو</span>
				<span className="text-brand">
					{remote
						? `${relativeFa(Date.parse(remote.modifiedTime))} — ${toFa(((Number(remote.size) || 0) / 1024).toFixed(1))} کیلوبایت`
						: "یافت نشد"}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>آخرین کار این دستگاه</span>
				<span className="text-brand">
					{last?.at
						? `${relativeFa(last.at)}${last.direction === "pull" ? " (بازیابی)" : ""}`
						: "هنوز انجام نشده"}
				</span>
			</div>

			{!canDriveBackup && (
				<p className="text-[11px] text-warnSoft/90">
					این بخش فقط وقتی اکستنشن در کروم نصب شده باشد کار می‌کند.
				</p>
			)}
			<CardActions>
				{!connected ? (
					<Button
						variant="primary"
						onClick={doConnect}
						disabled={Boolean(busy) || !canDriveBackup}
					>
						<GoogleGlyph className="w-3.5 h-3.5" />
						{busy === "connect" ? "در حال اتصال…" : "اتصال به حساب گوگل"}
					</Button>
				) : (
					<>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button
								variant="primary"
								onClick={doBackup}
								disabled={Boolean(busy)}
							>
								<Icons.upload className="w-3.5 h-3.5" />
								{busy === "backup" ? "در حال ذخیره…" : "پشتیبان‌گیری"}
							</Button>
							<Button
								onClick={() => setRestoreOpen(true)}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.download className="w-3.5 h-3.5" />
								بازیابی
							</Button>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button onClick={doDisconnect} disabled={Boolean(busy)}>
								<Icons.close className="w-3.5 h-3.5" />
								قطع اتصال
							</Button>
							<Button
								variant="danger"
								onClick={doDelete}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.trash className="w-3.5 h-3.5" />
								حذف پشتیبان
							</Button>
						</div>
					</>
				)}
			</CardActions>

			<Modal
				open={restoreOpen}
				title="بازیابی از گوگل درایو"
				onClose={() => setRestoreOpen(false)}
				footer={
					<>
						<Button onClick={() => setRestoreOpen(false)}>انصراف</Button>
						<Button
							variant="primary"
							onClick={doRestore}
							disabled={Boolean(busy)}
						>
							{busy === "restore" ? "در حال بازیابی…" : "بازیابی و جایگزینی"}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					داده‌های این مرورگر با فایل پشتیبان گوگل درایو جایگزین می‌شود. اگر
					تغییرات این دستگاه تازه‌تر است، اول «پشتیبان‌گیری» را بزنید.
				</div>
			</Modal>

			<BackupPasswordModal
				open={Boolean(gate.prompt)}
				mode={gate.prompt?.mode}
				busy={Boolean(busy)}
				onClose={gate.close}
				onSubmit={(password) => gate.prompt?.job(password)}
			/>
		</StorageCard>
	);
}

/* ----------------------------------------------------- gist sync card -- */

const GIST_TINT = {
	shell: "bg-violet-500/[0.04] border-violet-500/40",
	glow: "bg-violet-400/20",
	badge: "bg-violet-500/20 text-insightSoft",
	dot: "bg-violet-400",
};

/**
 * Backup and restore through a secret GitHub Gist.
 *
 * The only cloud path here that costs the person shipping the extension
 * nothing at all: no OAuth client, no Cloud project, no verification review.
 * The price is a token the user makes by hand, which is a fair ask of the
 * audience a developer new-tab page has.
 */
function GistSyncCard() {
	const { state, setSettings } = useStore();
	const { collect, apply } = useBackupTransfer();
	const gate = usePasswordGate();
	const secure = Boolean(state.settings.backupSecure);
	const toast = useToast();
	const [busy, setBusy] = useState("");
	const [token, setToken] = useState("");
	const [connected, setConnected] = useState(false);
	const [account, setAccount] = useState(null);
	const [remote, setRemote] = useState(null);
	const [last, setLast] = useState(null);
	const [restoreOpen, setRestoreOpen] = useState(false);

	const refresh = useCallback(async () => {
		const [stored, record] = await Promise.all([hasGistToken(), getLastGist()]);
		setConnected(stored);
		setLast(record);
		if (!stored) {
			setAccount(null);
			setRemote(null);
			return;
		}
		// A stored token is not the same as a working one, so the account read
		// doubles as the liveness check. Failing it only clears the badges —
		// the error belongs to the button the user actually presses.
		try {
			setAccount(await gistAccount());
			setRemote(await findGist());
		} catch {
			setAccount(null);
			setRemote(null);
		}
	}, []);

	useEffect(() => {
		refresh();
	}, [refresh]);

	const doSaveToken = async () => {
		const trimmed = token.trim();
		if (!trimmed) {
			toast("توکن را وارد کنید", "error");
			return;
		}
		setBusy("token");
		try {
			// The host permission is asked for here rather than at install time,
			// so somebody who never uses this card is never prompted for GitHub
			// access. The request must stay inside the click to be allowed.
			const granted = await requestPermission(GIST_ORIGINS);
			if (!granted) {
				toast("دسترسی به api.github.com داده نشد", "error");
				return;
			}
			await setGistToken(trimmed);
			const who = await gistAccount();
			setAccount(who);
			setConnected(true);
			setToken("");
			toast(`به گیت‌هاب وصل شد — ${who.login}`);
			await refresh();
		} catch (err) {
			// A token that does not work must not stay stored, or every later
			// action fails against a credential the user thinks was accepted.
			await setGistToken("");
			setConnected(false);
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const push = async (password) => {
		setBusy("backup");
		try {
			const { parts, notes } = await collect();
			const result = await backupToGist({ ...parts, password });
			const size = `${toFa((result.bytes / 1024).toFixed(1))} کیلوبایت`;
			toast(
				notes.length
					? `در گیست ذخیره شد (${size}) — ${notes.join("، ")}`
					: `در گیست ذخیره شد — ${size}`,
				notes.length ? "info" : "ok",
			);
			gate.close();
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const pull = async (password) => {
		setBusy("restore");
		try {
			const result = await restoreFromGist(password);
			if (!result) {
				toast("هنوز پشتیبانی در گیست ذخیره نشده است", "error");
				return;
			}
			const notes = await apply(result);
			await markGistRestored(result.updatedAt);
			toast(
				notes.length
					? `بازیابی از گیست انجام شد — ${notes.join("، ")}`
					: "داده‌ها از گیست بازیابی شد",
				notes.length ? "info" : "ok",
			);
			gate.close();
			setRestoreOpen(false);
			await refresh();
		} catch (err) {
			// See the Drive card: a locked file has to reach `gate.pull`, and the
			// confirmation modal closes before the prompt opens.
			if (err?.locked) {
				setRestoreOpen(false);
				throw err;
			}
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doBackup = () => gate.push(secure, push);
	const doRestore = () => gate.pull(pull);

	const doDisconnect = async () => {
		setBusy("disconnect");
		try {
			await disconnectGist();
			toast("توکن از این مرورگر پاک شد — گیست روی گیت‌هاب دست‌نخورده ماند");
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doDelete = async () => {
		setBusy("delete");
		try {
			const removed = await deleteGist();
			toast(removed ? "گیست پشتیبان حذف شد" : "گیستی برای حذف نبود");
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	return (
		<StorageCard
			tint={GIST_TINT}
			title="همگام‌سازی با گیست گیت‌هاب"
			subtitle="یک گیست محرمانه روی حساب گیت‌هاب شما — بدون سقف حجم و بدون هیچ هزینه‌ای."
			// `dir="ltr"` for the same reason the Drive card's badge has it: the
			// pair is a logo, not a sentence, and RTL would put the braces first.
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<GitHubGlyph className="w-4 h-4" />
					<Icons.braces className="w-4 h-4" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				یک توکن شخصی با دامنهٔ <span dir="ltr">gist</span> بسازید و اینجا وارد
				کنید. افزونه یک گیست محرمانه به نام{" "}
				<span dir="ltr" className="font-mono">
					{BACKUP_FILE_NAME}
				</span>{" "}
				می‌سازد و از آن به بعد همان را به‌روز می‌کند. روی سیستم دوم فقط همین توکن
				را وارد کنید تا پشتیبان پیدا شود.
			</p>
			<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
				<Icons.shield className="w-4 h-4 shrink-0 mt-0.5" />
				<span>
					«محرمانه» یعنی فهرست‌نشده، نه خصوصی: هرکس نشانی گیست را بداند می‌تواند
					بخواند. به توکن فقط دامنهٔ <span dir="ltr">gist</span> را بدهید و نه
					چیز دیگری — همین دامنه به مخازن شما دسترسی ندارد.
					{!secure && " روی این مسیر، حالت امن را روشن کنید."}
				</span>
			</div>
			<SecureBackupSwitch settings={state.settings} setSettings={setSettings} />

			{!connected ? (
				<>
					<Field label="توکن شخصی گیت‌هاب">
						<Input
							type="password"
							dir="ltr"
							placeholder="ghp_…"
							value={token}
							onChange={(event) => setToken(event.target.value)}
						/>
					</Field>
					<p className="text-[11px] text-fgMuted leading-relaxed">
						ساخت توکن:{" "}
						<span dir="ltr">
							github.com ← Settings ← Developer settings ← Personal access
							tokens ← Tokens (classic) ← Generate new token
						</span>
						. فقط تیک <span dir="ltr">gist</span> را بزنید.
					</p>
					<CardActions>
						<Button
							variant="primary"
							onClick={doSaveToken}
							disabled={Boolean(busy)}
						>
							<Icons.key className="w-3.5 h-3.5" />
							{busy === "token" ? "در حال بررسی…" : "ذخیره و اتصال"}
						</Button>
					</CardActions>
				</>
			) : (
				<>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>حساب گیت‌هاب</span>
						<span dir="ltr" className="text-brand">
							{account?.login ?? "بررسی نشد"}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>گیست پشتیبان</span>
						<span className="text-brand">
							{remote ? relativeFa(Date.parse(remote.updated_at)) : "یافت نشد"}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>آخرین کار این دستگاه</span>
						<span className="text-brand">
							{last?.at
								? `${relativeFa(last.at)}${last.direction === "pull" ? " (بازیابی)" : ""}`
								: "هنوز انجام نشده"}
						</span>
					</div>

					<CardActions>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button
								variant="primary"
								onClick={doBackup}
								disabled={Boolean(busy)}
							>
								<Icons.upload className="w-3.5 h-3.5" />
								{busy === "backup" ? "در حال ذخیره…" : "پشتیبان‌گیری"}
							</Button>
							<Button
								onClick={() => setRestoreOpen(true)}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.download className="w-3.5 h-3.5" />
								بازیابی
							</Button>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button onClick={doDisconnect} disabled={Boolean(busy)}>
								<Icons.close className="w-3.5 h-3.5" />
								پاک‌کردن توکن
							</Button>
							<Button
								variant="danger"
								onClick={doDelete}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.trash className="w-3.5 h-3.5" />
								حذف گیست
							</Button>
						</div>
					</CardActions>
				</>
			)}

			<Modal
				open={restoreOpen}
				title="بازیابی از گیست"
				onClose={() => setRestoreOpen(false)}
				footer={
					<>
						<Button onClick={() => setRestoreOpen(false)}>انصراف</Button>
						<Button
							variant="primary"
							onClick={doRestore}
							disabled={Boolean(busy)}
						>
							{busy === "restore" ? "در حال بازیابی…" : "بازیابی و جایگزینی"}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					داده‌های این مرورگر با محتوای گیست جایگزین می‌شود. اگر تغییرات این
					دستگاه تازه‌تر است، اول «پشتیبان‌گیری» را بزنید.
				</div>
			</Modal>

			<BackupPasswordModal
				open={Boolean(gate.prompt)}
				mode={gate.prompt?.mode}
				busy={Boolean(busy)}
				onClose={gate.close}
				onSubmit={(password) => gate.prompt?.job(password)}
			/>
		</StorageCard>
	);
}

/* --------------------------------------------------- folder sync card -- */

const FOLDER_TINT = {
	shell: "bg-orange-500/[0.04] border-orange-500/40",
	glow: "bg-orange-400/20",
	badge: "bg-orange-500/20 text-warnSoft",
	dot: "bg-orange-400",
};

/**
 * Backup into a folder that some other program keeps in sync.
 *
 * The extension only writes a file; Google Drive for desktop, Dropbox,
 * Nextcloud or Syncthing does the carrying. That is what makes this the one
 * path with no account, no token and no network code at all — and the one
 * that works for whichever service the user already happens to run.
 */
function FolderSyncCard() {
	const { state, setSettings } = useStore();
	const { collect, apply } = useBackupTransfer();
	const gate = usePasswordGate();
	const secure = Boolean(state.settings.backupSecure);
	const toast = useToast();
	const [busy, setBusy] = useState("");
	const [handle, setHandle] = useState(null);
	const [permission, setPermission] = useState("prompt");
	const [file, setFile] = useState(null);
	const [last, setLast] = useState(null);
	const [restoreOpen, setRestoreOpen] = useState(false);

	const refresh = useCallback(async () => {
		if (!supportsFolderBackup) return;
		const [stored, record] = await Promise.all([
			loadBackupFolder(),
			getLastFolder(),
		]);
		setHandle(stored);
		setLast(record);
		// Silent: a permission prompt outside a click is rejected by the
		// browser anyway, so "prompt" here is the honest answer, not a failure.
		setPermission(
			stored ? await ensureBackupPermission(stored, false) : "prompt",
		);
		setFile(await readFolderFileInfo(stored));
	}, []);

	useEffect(() => {
		refresh();
	}, [refresh]);

	const doPick = async () => {
		setBusy("pick");
		try {
			await pickBackupFolder();
			toast("پوشه انتخاب شد");
			await refresh();
		} catch (err) {
			// An abort is the user closing the picker, which is not an error.
			if (err.name !== "AbortError") toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doGrant = async () => {
		setBusy("grant");
		try {
			const granted = await ensureBackupPermission(handle, true);
			if (granted !== "granted") toast("دسترسی داده نشد", "error");
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const push = async (password) => {
		setBusy("backup");
		try {
			const { parts, notes } = await collect();
			const result = await backupToFolder(handle, { ...parts, password });
			const size = `${toFa((result.bytes / 1024).toFixed(1))} کیلوبایت`;
			toast(
				notes.length
					? `در پوشه ذخیره شد (${size}) — ${notes.join("، ")}`
					: `در پوشه ذخیره شد — ${size}`,
				notes.length ? "info" : "ok",
			);
			gate.close();
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const pull = async (password) => {
		setBusy("restore");
		try {
			const result = await restoreFromFolder(handle, password);
			if (!result) {
				toast("در این پوشه فایل پشتیبانی نیست", "error");
				return;
			}
			const notes = await apply(result);
			await markFolderRestored(result.updatedAt);
			toast(
				notes.length
					? `بازیابی از پوشه انجام شد — ${notes.join("، ")}`
					: "داده‌ها از پوشه بازیابی شد",
				notes.length ? "info" : "ok",
			);
			gate.close();
			setRestoreOpen(false);
			await refresh();
		} catch (err) {
			// See the Drive card: a locked file has to reach `gate.pull`, and the
			// confirmation modal closes before the prompt opens.
			if (err?.locked) {
				setRestoreOpen(false);
				throw err;
			}
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const doBackup = () => gate.push(secure, push);
	const doRestore = () => gate.pull(pull);

	const doForget = async () => {
		setBusy("forget");
		try {
			await clearBackupFolder();
			toast("پوشه فراموش شد — فایل روی دیسک دست‌نخورده ماند");
			await refresh();
		} catch (err) {
			toast(err.message, "error");
		} finally {
			setBusy("");
		}
	};

	const granted = permission === "granted";

	return (
		<StorageCard
			tint={FOLDER_TINT}
			title="پشتیبان در پوشهٔ همگام‌شده"
			subtitle="فایل پشتیبان در پوشه‌ای که خودتان انتخاب می‌کنید — بدون هیچ حساب و توکنی."
			badge={<Icons.disk className="w-4 h-4" />}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				افزونه فقط فایل{" "}
				<span dir="ltr" className="font-mono">
					{BACKUP_FILE_NAME}
				</span>{" "}
				را در پوشهٔ انتخابی می‌نویسد؛ رساندن آن به سیستم دوم کار همان همگام‌سازی
				است که از قبل دارید — Google Drive، Dropbox، OneDrive، Nextcloud یا
				Syncthing. روی سیستم دوم همان پوشه را انتخاب کنید و «بازیابی» را بزنید.
			</p>
			<SecureBackupSwitch settings={state.settings} setSettings={setSettings} />

			{!supportsFolderBackup ? (
				<p className="text-[11px] text-warnSoft/90">
					این مرورگر از انتخاب پوشه پشتیبانی نمی‌کند.
				</p>
			) : (
				<>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>پوشهٔ انتخابی</span>
						<span dir="ltr" className={handle ? "text-brand" : ""}>
							{handle?.name ?? "انتخاب نشده"}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>فایل پشتیبان در پوشه</span>
						<span className="text-brand">
							{file
								? `${relativeFa(file.at)} — ${toFa((file.bytes / 1024).toFixed(1))} کیلوبایت`
								: "یافت نشد"}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>آخرین کار این دستگاه</span>
						<span className="text-brand">
							{last?.at
								? `${relativeFa(last.at)}${last.direction === "pull" ? " (بازیابی)" : ""}`
								: "هنوز انجام نشده"}
						</span>
					</div>

					{handle && !granted && (
						<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
							<Icons.unlock className="w-4 h-4 shrink-0 mt-0.5" />
							<span>
								کروم اجازهٔ پوشه را بعد از بستن مرورگر نگه نمی‌دارد. یک‌بار روی
								«اجازهٔ دسترسی» بزنید — پوشه فراموش نشده است.
							</span>
						</div>
					)}

					<CardActions>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button
								variant={handle ? "ghost" : "primary"}
								onClick={doPick}
								disabled={Boolean(busy)}
							>
								<Icons.disk className="w-3.5 h-3.5" />
								{handle ? "تغییر پوشه" : "انتخاب پوشه"}
							</Button>
							{handle && !granted ? (
								<Button
									variant="primary"
									onClick={doGrant}
									disabled={Boolean(busy)}
								>
									<Icons.unlock className="w-3.5 h-3.5" />
									اجازهٔ دسترسی
								</Button>
							) : (
								<Button onClick={doForget} disabled={Boolean(busy) || !handle}>
									<Icons.close className="w-3.5 h-3.5" />
									فراموش‌کردن پوشه
								</Button>
							)}
						</div>

						{handle && granted && (
							<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
								<Button
									variant="primary"
									onClick={doBackup}
									disabled={Boolean(busy)}
								>
									<Icons.upload className="w-3.5 h-3.5" />
									{busy === "backup" ? "در حال ذخیره…" : "پشتیبان‌گیری"}
								</Button>
								<Button
									onClick={() => setRestoreOpen(true)}
									disabled={Boolean(busy) || !file}
								>
									<Icons.download className="w-3.5 h-3.5" />
									بازیابی
								</Button>
							</div>
						)}
					</CardActions>
				</>
			)}

			<Modal
				open={restoreOpen}
				title="بازیابی از پوشه"
				onClose={() => setRestoreOpen(false)}
				footer={
					<>
						<Button onClick={() => setRestoreOpen(false)}>انصراف</Button>
						<Button
							variant="primary"
							onClick={doRestore}
							disabled={Boolean(busy)}
						>
							{busy === "restore" ? "در حال بازیابی…" : "بازیابی و جایگزینی"}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					داده‌های این مرورگر با فایل داخل پوشه جایگزین می‌شود. اگر تغییرات این
					دستگاه تازه‌تر است، اول «پشتیبان‌گیری» را بزنید.
				</div>
			</Modal>

			<BackupPasswordModal
				open={Boolean(gate.prompt)}
				mode={gate.prompt?.mode}
				busy={Boolean(busy)}
				onClose={gate.close}
				onSubmit={(password) => gate.prompt?.job(password)}
			/>
		</StorageCard>
	);
}

/**
 * The five storage backends, as tiles.
 *
 * Each card carries its own token field, warning box and button row, so all
 * five open at once filled the tab with controls that belong to backends the
 * reader is not using. The tile is the choice — hue, glyph, one line of what it
 * is, and whether it is already wired up — and the card itself moves into a
 * modal opened from it.
 *
 * Order puts the two backends that can actually round-trip on this install
 * first (the Gist and the synced folder), then the three manual ones.
 */
const STORAGE_TILES = [
	{
		key: "gist",
		title: "گیست گیت‌هاب",
		subtitle: "یک گیست محرمانه روی حساب گیت‌هاب — بدون سقف حجم.",
		tint: GIST_TINT,
		Card: GistSyncCard,
		badge: (
			<span dir="ltr" className="flex items-center gap-1.5">
				<GitHubGlyph className="w-5 h-5" />
				<Icons.braces className="w-5 h-5" />
			</span>
		),
	},
	{
		key: "folder",
		title: "پوشهٔ همگام‌شده",
		subtitle: "فایل پشتیبان در پوشه‌ای روی همین سیستم — بدون حساب و توکن.",
		tint: FOLDER_TINT,
		Card: FolderSyncCard,
		badge: <Icons.disk className="w-5 h-5" />,
	},
	{
		key: "local",
		title: "فایل محلی رمزنگاری‌شده",
		subtitle: "گرفتن و بازگرداندن فایل پشتیبان روی همین مرورگر.",
		tint: LOCAL_TINT,
		Card: BackupCard,
		badge: <Icons.lock className="w-5 h-5" />,
	},
	{
		key: "cloud",
		title: "فضای مشترک گوگل",
		subtitle: "فضای همگام‌سازی حساب کروم — سهمیهٔ کوچک و محدود.",
		tint: CLOUD_TINT,
		Card: CloudSyncCard,
		badge: <Icons.cloud className="w-5 h-5" />,
	},
	{
		key: "drive",
		title: "گوگل درایو",
		subtitle: "پشتیبان دستی در پوشهٔ دادهٔ برنامه روی درایو.",
		tint: DRIVE_TINT,
		Card: DriveBackupCard,
		badge: <Icons.cloud className="w-5 h-5" />,
	},
];

/**
 * Which backends are wired up right now, for the green badge on the tile.
 *
 * Both checks are silent reads of what is already stored — no token prompt and
 * no permission request — because they run on mount, before the reader has
 * pressed anything. The folder's handle survives a restart even when its
 * permission does not, so a stored handle counts as configured; the card
 * itself is where the re-grant button lives.
 */
function useStorageReady() {
	const [ready, setReady] = useState({});

	useEffect(() => {
		let alive = true;
		(async () => {
			const [gist, folder] = await Promise.all([
				hasGistToken().catch(() => false),
				supportsFolderBackup
					? loadBackupFolder().catch(() => null)
					: Promise.resolve(null),
			]);
			if (alive) setReady({ gist, folder: Boolean(folder) });
		})();
		return () => {
			alive = false;
		};
	}, []);

	return ready;
}

function StorageTile({ tile, ready, onOpen }) {
	return (
		<button
			type="button"
			onClick={onOpen}
			className={`relative flex h-full flex-col items-start gap-2 overflow-hidden rounded-2xl border p-5 text-start transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 ${tile.tint.shell}`}
		>
			<div
				aria-hidden="true"
				className={`pointer-events-none absolute -top-16 start-[-3rem] h-40 w-40 rounded-full blur-2xl ${tile.tint.glow}`}
			/>
			<div
				className={`relative flex items-center justify-center rounded-xl p-2.5 ${tile.tint.badge}`}
			>
				{tile.badge}
			</div>
			{/* The green pill, not a recoloured glyph: the card's own hue is how
			    the reader tells the five apart, and tinting it on connect would
			    take that apart. */}
			{ready && (
				<span className="absolute top-3 end-3 flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2 py-0.5 text-[10px] text-brandSoft">
					<Icons.refresh className="w-3 h-3" />
					همگام
				</span>
			)}
			<h3 className="relative text-sm font-bold text-fg flex items-center gap-2">
				<span className={`w-2 h-2 rounded-full ${tile.tint.dot}`} />
				{tile.title}
			</h3>
			<p className="relative text-[11px] text-fgMuted leading-relaxed">
				{tile.subtitle}
			</p>
		</button>
	);
}

function StorageSection() {
	const ready = useStorageReady();
	const [openKey, setOpenKey] = useState("");
	const active = STORAGE_TILES.find((tile) => tile.key === openKey);

	return (
		<>
			<div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
				{STORAGE_TILES.map((tile) => (
					<StorageTile
						key={tile.key}
						tile={tile}
						ready={Boolean(ready[tile.key])}
						onOpen={() => setOpenKey(tile.key)}
					/>
				))}
			</div>
			{/* One modal for whichever tile is open, so only the chosen card is
			    mounted — each card reads its backend on mount, and mounting all
			    five behind a closed dialog would do five of those reads for a
			    card nobody opened. */}
			<Modal
				open={Boolean(active)}
				title={active?.title ?? ""}
				onClose={() => setOpenKey("")}
				size="xl"
			>
				{active && <active.Card />}
			</Modal>
		</>
	);
}

/* The Android 16 volume-mixer row: icon, label, value and the thin slider.
   `.a16-slider` in index.css paints the track; the fill width rides along as a
   custom property so the filled half always stops exactly at the thumb. */
const MixerIcons = {
	image: (p) => (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
			<path d="M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z" />
		</svg>
	),
	blur: (p) => (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
			<path d="M6 13a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm0-4a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm0-4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM10 4a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0-5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0-4a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4 9a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm0-4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />
		</svg>
	),
	glass: (p) => (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
			<path d="M5 3h14l-1.4 15.1A3 3 0 0 1 14.6 21H9.4a3 3 0 0 1-3-2.9L5 3zm2.2 2 .3 3h9l.3-3h-9.6z" />
		</svg>
	),
	droplet: (p) => (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
			<path d="M12 2.7l4.9 6.1a6.3 6.3 0 1 1-9.8 0L12 2.7z" />
		</svg>
	),
};

function MixerSlider({ icon: Icon, label, value, min, max, suffix, onChange }) {
	const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
	return (
		<div className="flex items-end gap-3">
			<Icon className="w-5 h-5 shrink-0 mb-1.5 text-fgMuted" />
			<div className="flex-1 min-w-0 space-y-1">
				<div className="flex items-baseline justify-between gap-2">
					<span className="text-[12px] font-medium text-fgMuted">{label}</span>
					<span className="text-[11px] text-fgSubtle tabular-nums">
						{value}
						{suffix}
					</span>
				</div>
				<div className="a16-slider" style={{ "--a16-fill": `${percent}%` }}>
					<input
						type="range"
						min={min}
						max={max}
						value={value}
						aria-label={label}
						onChange={(event) => onChange(event.target.value)}
					/>
				</div>
			</div>
		</div>
	);
}

/* The user's photo is a Blob in IndexedDB, not a value in settings, so every
   preview that wants to look like the real lock screen has to load it itself —
   otherwise it falls back to the preset gradient and shows the wrong
   background. `show` hands the hook a newly picked file so the object URL stays
   owned in one place and the previous one is always revoked. */
function useLockWallpaperUrl(onError) {
	const urlRef = useRef("");
	const [url, setUrl] = useState("");

	const show = useCallback((blob) => {
		if (urlRef.current) URL.revokeObjectURL(urlRef.current);
		urlRef.current = blob ? URL.createObjectURL(blob) : "";
		setUrl(urlRef.current);
	}, []);

	useEffect(() => {
		let active = true;
		loadLockWallpaper()
			.then((blob) => {
				if (!active || !blob) return;
				show(blob);
			})
			.catch((error) => {
				console.error("Unable to load lock-screen wallpaper", error);
				onError?.();
			});
		return () => {
			active = false;
			if (urlRef.current) URL.revokeObjectURL(urlRef.current);
			urlRef.current = "";
		};
	}, [show, onError]);

	return [url, show];
}

function LockScreenSettings({ settings, faDigits, setSettings }) {
	const toast = useToast();
	const onWallpaperError = useCallback(
		() => toast("تصویر قفل بارگذاری نشد", "error"),
		[toast],
	);
	const [wallpaperUrl, showWallpaper] = useLockWallpaperUrl(onWallpaperError);
	const [pickerOpen, setPickerOpen] = useState(false);
	const folderRef = useRef(null);
	const folderThumbsRef = useRef([]);
	const singleThumbRef = useRef("");
	const singleInputRef = useRef(null);
	const [folderName, setFolderName] = useState("");
	const [folderImages, setFolderImages] = useState([]);
	const [folderState, setFolderState] = useState("idle");
	const [activeFolderImage, setActiveFolderImage] = useState("");
	/* Nothing in the picker is written until «تأیید»: a click only records the
	   pending choice, so closing the modal leaves the saved wallpaper untouched.
	   `kind` is "preset" | "file"; `file` carries the blob for the latter. */
	const [draft, setDraft] = useState(null);
	const [saving, setSaving] = useState(false);
	/* The file picked through «انتخاب عکس» keeps its own tile whether or not it
	   is the current draft, so clicking a preset does not make it disappear. */
	const [singleImage, setSingleImage] = useState(null);

	/* Thumbnails are object URLs over real files on disk; each refresh of the
	   list has to revoke the previous batch or the page leaks one URL per file. */
	const releaseThumbs = useCallback(() => {
		for (const url of folderThumbsRef.current) URL.revokeObjectURL(url);
		folderThumbsRef.current = [];
	}, []);

	const readFolder = useCallback(
		async (handle, interactive) => {
			const permission = await ensureFolderPermission(handle, interactive);
			if (permission !== "granted") {
				setFolderState("blocked");
				setFolderImages([]);
				return false;
			}
			setFolderState("loading");
			const entries = await listFolderImages(handle);
			const items = [];
			for (const entry of entries) {
				const file = await entry.getFile();
				items.push({ name: entry.name, url: URL.createObjectURL(file), file });
			}
			releaseThumbs();
			folderThumbsRef.current = items.map((item) => item.url);
			setFolderImages(items);
			setFolderState(items.length ? "ready" : "empty");
			return true;
		},
		[releaseThumbs],
	);

	useEffect(() => {
		let active = true;
		loadImageFolderHandle()
			.then((handle) => {
				if (!active || !handle) return;
				folderRef.current = handle;
				setFolderName(handle.name);
				return readFolder(handle, false);
			})
			.catch((error) => {
				console.error("Unable to restore the wallpaper folder", error);
			});
		return () => {
			active = false;
		};
	}, [readFolder]);

	useEffect(() => releaseThumbs, [releaseThumbs]);

	const chooseFolder = async () => {
		try {
			const handle = await pickImageFolder();
			folderRef.current = handle;
			setFolderName(handle.name);
			setActiveFolderImage("");
			await readFolder(handle, true);
		} catch (error) {
			if (error?.name === "AbortError") return;
			console.error("Unable to open the wallpaper folder", error);
			toast("انتخاب پوشه ناموفق بود", "error");
		}
	};

	const setOption = (key, value) =>
		setSettings({
			lockScreen: { ...settings, [key]: Number(value) },
		});

	/* The coordinates are stored alongside the city name and sent to Open-Meteo
	   with the forecast request; they are not kept anywhere else. */
	const useMyLocation = async () => {
		try {
			const place = await locateCity();
			setSettings({
				lockScreen: {
					...settings,
					weatherCity: place.name,
					weatherCoords: { lat: place.lat, lon: place.lon },
				},
			});
			toast(`موقعیت شما: ${place.name}`);
		} catch (error) {
			console.error("Unable to read the device location", error);
			toast("دسترسی به موقعیت مکانی ممکن نشد", "error");
		}
	};

	/* The lone picked file is not in `folderImages`, so it needs its own object
	   URL — and its own revoke, or re-picking leaks one URL per attempt. */
	const releaseSingleThumb = useCallback(() => {
		if (singleThumbRef.current) URL.revokeObjectURL(singleThumbRef.current);
		singleThumbRef.current = "";
	}, []);

	useEffect(() => releaseSingleThumb, [releaseSingleThumb]);

	const chooseSingleImage = (event) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		if (file.size > 8 * 1024 * 1024)
			return toast("حجم تصویر باید کمتر از ۸ مگابایت باشد", "error");
		releaseSingleThumb();
		singleThumbRef.current = URL.createObjectURL(file);
		const picked = {
			kind: "file",
			id: `single:${file.name}`,
			name: file.name,
			file,
			url: singleThumbRef.current,
		};
		setSingleImage(picked);
		setDraft(picked);
	};

	/* Presets and a user photo are two layers of the same choice: the photo wins
     while it exists, so committing a preset has to drop it, not just record an
     id the lock screen would ignore. */
	const applyDraft = async () => {
		if (!draft) return setPickerOpen(false);
		setSaving(true);
		try {
			if (draft.kind === "preset") {
				await clearLockWallpaper();
				showWallpaper(null);
				setActiveFolderImage("");
				setSettings({ lockScreen: { ...settings, wallpaper: draft.id } });
			} else {
				/* Folder and disk files live outside the extension, so the pick is
				   copied into the same IndexedDB slot a system upload uses —
				   otherwise the lock screen would need a grant it cannot ask for. */
				await saveLockWallpaper(draft.file);
				showWallpaper(draft.file);
				setActiveFolderImage(draft.name);
			}
			setDraft(null);
			setSingleImage(null);
			releaseSingleThumb();
			setPickerOpen(false);
			toast("پس‌زمینهٔ صفحهٔ قفل ذخیره شد");
		} catch (error) {
			console.error("Unable to apply the lock-screen wallpaper", error);
			toast("اعمال پس‌زمینه ناموفق بود", "error");
		} finally {
			setSaving(false);
		}
	};

	const closePicker = () => {
		setDraft(null);
		setSingleImage(null);
		releaseSingleThumb();
		setPickerOpen(false);
	};

	const controls = [
		{
			key: "wallpaperOpacity",
			label: "شفافیت تصویر",
			min: 10,
			max: 100,
			suffix: "%",
			icon: MixerIcons.image,
		},
		{
			key: "wallpaperBlur",
			label: "ماتی تصویر",
			min: 0,
			max: 24,
			suffix: "px",
			icon: MixerIcons.blur,
		},
		{
			key: "glassOpacity",
			label: "شفافیت شیشه",
			min: 4,
			max: 70,
			suffix: "%",
			icon: MixerIcons.glass,
		},
		{
			key: "glassBlur",
			label: "ماتی شیشه",
			min: 0,
			max: 40,
			suffix: "px",
			icon: MixerIcons.droplet,
		},
	];
	const defaults = {
		wallpaperOpacity: 100,
		wallpaperBlur: 0,
		glassOpacity: 18,
		glassBlur: 24,
	};

	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
			<h3 className="text-sm font-bold text-fg flex items-center gap-2">
				<span className="w-2 h-2 rounded-full bg-cyan-400" />
				صفحهٔ قفل
			</h3>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				وضعیت قفل بین تب‌های DevTab مشترک است؛ تب جدید هم تا زمان بازکردن قفل،
				صفحهٔ قفل را نشان می‌دهد.
			</p>

			{/* Preview and mixer sit side by side so a slider's effect is visible
			    without scrolling; the preview takes the wider share of the row. */}
			<div className="grid gap-3 lg:grid-cols-5 lg:items-stretch">
				{/* The whole lock screen, live: every widget as it is placed, so a
				    wallpaper or glass change is seen on the real layout. */}
				<div className="lg:col-span-3">
					<LockPreview
						settings={settings}
						faDigits={faDigits}
						wallpaperUrl={wallpaperUrl}
					>
						<Button
							variant="primary"
							onClick={() => setPickerOpen(true)}
							title="تغییر  پس‌زمینه"
							className="absolute top-2 end-2 z-20 shadow-lg "
						>
							<Icons.pencil className="w-4 h-4 shrink-0" />
							<span>تغییر پس‌زمینه</span>
						</Button>
					</LockPreview>
				</div>

				<div className="lg:col-span-2 rounded-2xl bg-elevated/60 border border-borderDark/70 px-4 py-4 space-y-5">
					{controls.map((control) => (
						<MixerSlider
							key={control.key}
							icon={control.icon}
							label={control.label}
							min={control.min}
							max={control.max}
							suffix={control.suffix}
							value={settings[control.key] ?? defaults[control.key]}
							onChange={(value) => setOption(control.key, value)}
						/>
					))}
				</div>
			</div>

			<Modal
				open={pickerOpen}
				title="پس‌زمینهٔ صفحهٔ قفل"
				onClose={closePicker}
				size="xl"
				footer={
					<>
						<Button onClick={closePicker}>بستن</Button>
						<Button onClick={() => singleInputRef.current?.click()}>
							<Icons.upload className="w-4 h-4" />
							انتخاب عکس
						</Button>
						{supportsImageFolder &&
							(folderState === "blocked" && folderRef.current ? (
								/* A restored folder keeps its handle but loses the read grant on
								   every reload, and the browser only re-asks from a click. */
								<Button onClick={() => readFolder(folderRef.current, true)}>
									<MixerIcons.image className="w-4 h-4" />
									تأیید دسترسی پوشه
								</Button>
							) : (
								<Button onClick={chooseFolder}>
									<MixerIcons.image className="w-4 h-4" />
									{folderName ? "تغییر پوشه" : "انتخاب پوشه"}
								</Button>
							))}
						<Button
							variant="primary"
							onClick={applyDraft}
							disabled={!draft || saving}
						>
							<Icons.check className="w-4 h-4" />
							{saving ? "در حال ذخیره…" : "تأیید"}
						</Button>
					</>
				}
			>
				<input
					ref={singleInputRef}
					type="file"
					accept="image/*"
					className="hidden"
					onChange={chooseSingleImage}
				/>
				<p className="text-[11px] text-fgMuted leading-relaxed">
					یکی از پس‌زمینه‌های آماده را انتخاب کنید، یا با «انتخاب عکس» یک تصویر و
					با «انتخاب پوشه» یک پوشهٔ تصاویر از سیستم خودتان بیاورید. انتخاب شما پس
					از زدن «تأیید» اعمال می‌شود.
				</p>

				<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
					{WALLPAPER_PRESETS.map((preset) => {
						/* While a draft is pending it alone shows as selected, so the
						   highlight tracks what «تأیید» would save, not what is saved. */
						const on = draft
							? draft.kind === "preset" && draft.id === preset.id
							: !wallpaperUrl && settings.wallpaper === preset.id;
						return (
							<button
								key={preset.id}
								type="button"
								onClick={() => setDraft({ kind: "preset", id: preset.id })}
								title={preset.label}
								aria-pressed={on}
								className={`relative aspect-[4/3] rounded-xl overflow-hidden border transition ${
									on
										? "border-brand ring-2 ring-primary/40"
										: "border-borderDark hover:border-slate-500"
								}`}
								style={{ background: preset.css }}
							>
								{on && (
									<span className="absolute top-1.5 end-1.5 w-5 h-5 rounded-full bg-primary text-onPrimary flex items-center justify-center">
										<Icons.check className="w-3 h-3" />
									</span>
								)}
								<span className="absolute inset-x-0 bottom-0 bg-black/45 py-1 text-[10px] text-white">
									{preset.label}
								</span>
							</button>
						);
					})}
				</div>

				{/* A single picked file gets the same tile treatment as a folder
				    image, in its own row under the presets — it is one more
				    candidate for «تأیید», not a separate kind of choice. */}
				{singleImage && (
					<div className="space-y-2.5 border-t border-borderDark/70 pt-3">
						<p className="text-[11px] text-fgMuted leading-relaxed">
							تصویر انتخاب‌شده از سیستم
						</p>
						<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
							<button
								type="button"
								onClick={() => setDraft(singleImage)}
								title={singleImage.name}
								aria-pressed={draft?.id === singleImage.id}
								className={`relative aspect-[4/3] rounded-xl overflow-hidden border transition ${
									draft?.id === singleImage.id
										? "border-brand ring-2 ring-primary/40"
										: "border-borderDark hover:border-slate-500"
								}`}
								style={{
									background: `url("${singleImage.url}") center / cover`,
								}}
							>
								{draft?.id === singleImage.id && (
									<span className="absolute top-1.5 end-1.5 w-5 h-5 rounded-full bg-primary text-onPrimary flex items-center justify-center">
										<Icons.check className="w-3 h-3" />
									</span>
								)}
								<span className="absolute inset-x-0 bottom-0 bg-black/45 py-1 text-[10px] text-white truncate px-1">
									{singleImage.name}
								</span>
							</button>
						</div>
					</div>
				)}

				{supportsImageFolder && (
					<div className="space-y-2.5 border-t border-borderDark/70 pt-3">
						{folderState !== "ready" && (
							<p className="text-[11px] text-fgMuted leading-relaxed">
								{folderState === "blocked"
									? "برای نمایش تصاویر این پوشه، دسترسی را تأیید کنید."
									: folderState === "loading"
										? "در حال خواندن پوشه…"
										: folderState === "empty"
											? "در این پوشه تصویری پیدا نشد."
											: "یک پوشهٔ تصاویر انتخاب کنید تا فقط عکس‌های همان پوشه اینجا بیاید."}
							</p>
						)}

						{folderImages.length > 0 && (
							<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
								{folderImages.map((item) => {
									const on = draft
										? draft.kind === "file" &&
											draft.id === `folder:${item.name}`
										: Boolean(wallpaperUrl && activeFolderImage === item.name);
									return (
										<button
											key={item.name}
											type="button"
											onClick={() => {
												if (item.file.size > 8 * 1024 * 1024)
													return toast(
														"حجم تصویر باید کمتر از ۸ مگابایت باشد",
														"error",
													);
												setDraft({
													kind: "file",
													id: `folder:${item.name}`,
													name: item.name,
													file: item.file,
													url: item.url,
												});
											}}
											title={item.name}
											aria-pressed={on}
											className={`relative aspect-[4/3] rounded-xl overflow-hidden border transition ${
												on
													? "border-brand ring-2 ring-primary/40"
													: "border-borderDark hover:border-slate-500"
											}`}
											style={{
												background: `url("${item.url}") center / cover`,
											}}
										>
											{on && (
												<span className="absolute top-1.5 end-1.5 w-5 h-5 rounded-full bg-primary text-onPrimary flex items-center justify-center">
													<Icons.check className="w-3 h-3" />
												</span>
											)}
											<span className="absolute inset-x-0 bottom-0 bg-black/45 py-1 text-[10px] text-white truncate px-1">
												{item.name}
											</span>
										</button>
									);
								})}
							</div>
						)}
					</div>
				)}
			</Modal>

			{/* Two defensible answers, so it is a switch rather than a decision
			    made for the user: a shared machine wants the lock on every new
			    tab, and a personal one wants to stop unlocking it all day. */}
			<div className="rounded-2xl bg-elevated/60 border border-borderDark/70 px-4 py-4 space-y-3">
				<Switch
					label="قفل در هر تب جدید"
					hint="با هر تب جدید صفحهٔ قفل باز می‌شود"
					checked={settings.lockOnOpen !== false}
					onChange={(checked) =>
						setSettings({
							lockScreen: { ...settings, lockOnOpen: checked },
						})
					}
				/>
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					خاموش که باشد، تب جدید همان‌طور باز می‌شود که آخرین تب را رها کرده‌اید:
					اگر قفل کرده بودید قفل است، اگر باز بود باز. روشن که باشد — حالت
					پیش‌فرض — هر تب جدید قفل است و باز کردن قفل فقط به همان تب مربوط می‌شود.
				</p>
			</div>

			{/* The one part of the app that talks to the network, so the trade-off
			    is spelled out next to the switch that enables it. */}
			<div className="rounded-2xl bg-elevated/60 border border-borderDark/70 px-4 py-4 space-y-3">
				<Switch
					label="نمایش آب‌وهوا"
					checked={settings.showWeather !== false}
					onChange={(checked) =>
						setSettings({
							lockScreen: { ...settings, showWeather: checked },
						})
					}
				/>
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					برای گرفتن آب‌وهوا، مختصات شهر انتخابی شما به سرویس Open-Meteo فرستاده
					می‌شود. این تنها بخشی از برنامه است که به اینترنت وصل می‌شود؛ با
					خاموش‌کردن این گزینه هیچ درخواستی ارسال نمی‌شود. دکمهٔ «موقعیت من» مختصات
					دقیق دستگاه شما را جایگزین مختصات شهر می‌کند.
				</p>
				{settings.showWeather !== false && (
					<Field label="شهر">
						<div className="flex items-center gap-2">
							<Select
								className="flex-1"
								value={settings.weatherCity ?? DEFAULT_CITY}
								onChange={(event) =>
									setSettings({
										lockScreen: {
											...settings,
											weatherCity: event.target.value,
											// The preset carries its own coordinates, so any pair
											// left over from a location lookup has to go.
											weatherCoords: null,
										},
									})
								}
							>
								{/* A city restored from a backup, or found by location, may not
								    be one of the presets — it is listed so the Select has
								    something to show rather than silently reading as Tehran. */}
								{!CITIES.some((c) => c.name === settings.weatherCity) &&
									settings.weatherCity && (
										<option value={settings.weatherCity}>
											{settings.weatherCity}
										</option>
									)}
								{CITIES.map((city) => (
									<option key={city.name} value={city.name}>
										{city.name}
									</option>
								))}
							</Select>
							<Button onClick={useMyLocation}>موقعیت من</Button>
						</div>
					</Field>
				)}
			</div>

			<p className="text-[10px] text-fgSubtle">
				تصویر در IndexedDB همین مرورگر نگه‌داری می‌شود و داخل فایل پشتیبان تنظیمات
				قرار نمی‌گیرد.
			</p>
		</div>
	);
}

/* ------------------------------------------------------- lock widgets -- */

/* The layout editor.
 *
 * Placement is edited here and nowhere else: the lock screen itself stays a
 * display surface, so a stray drag there can never move a widget while the
 * screen is locked. The preview is the real grid at a smaller scale, which is
 * why a drop position means the same thing in both places.
 *
 * Dragging is done with pointer events rather than HTML5 drag-and-drop: the
 * grid needs the live pointer position to know which cell is under the
 * cursor, and the drag image would otherwise be an opaque screenshot over a
 * glass widget. */
/* The empty-cell overlay, built once: the grid's shape is a constant, so
   there is nothing per-render to recompute and nothing index-keyed. */
const GRID_CELLS = Array.from(
	{ length: GRID_COLS * GRID_ROWS },
	(_, index) => ({
		key: `cell-${index}`,
		x: index % GRID_COLS,
		y: Math.floor(index / GRID_COLS),
	}),
);

/* The four resize handles, by physical corner. */
const RESIZE_CORNERS = [
	{ key: "tr", className: "-top-1.5 -right-1.5 cursor-nesw-resize" },
	{ key: "tl", className: "-top-1.5 -left-1.5 cursor-nwse-resize" },
	{ key: "br", className: "-bottom-1.5 -right-1.5 cursor-nwse-resize" },
	{ key: "bl", className: "-bottom-1.5 -left-1.5 cursor-nesw-resize" },
];

/* How much smaller the preview is than the lock screen it models.
 *
 * The preview takes the window's own shape and one scale factor, so everything
 * inside it — the grid's inset and gap, a widget's icons, type and padding — is
 * that factor times the real thing rather than a size picked for the preview.
 * `viewport` is the lock screen's own box, since the screen covers the window.
 */
function usePreviewScale(boxRef) {
	const [viewport, setViewport] = useState(() => ({
		w: window.innerWidth,
		h: window.innerHeight,
	}));
	const [boxWidth, setBoxWidth] = useState(0);

	useEffect(() => {
		const onResize = () =>
			setViewport({ w: window.innerWidth, h: window.innerHeight });
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	// The box is as wide as the settings panel lets it be, which changes with the
	// window, the rail and whichever widget panel is open underneath it.
	useEffect(() => {
		const el = boxRef.current;
		if (!el) return undefined;
		const observer = new ResizeObserver(() => setBoxWidth(el.clientWidth));
		observer.observe(el);
		return () => observer.disconnect();
	}, [boxRef]);

	return {
		// 0 until the box has been measured, which is the first frame after mount:
		// the widgets wait for it rather than being drawn at the wrong size once.
		scale: boxWidth > 0 && viewport.w > 0 ? boxWidth / viewport.w : 0,
		aspectRatio: `${viewport.w} / ${viewport.h}`,
	};
}

/* The whole lock screen, drawn small and read-only from the saved settings:
 * the wallpaper as it is set, every widget where and as large as it is
 * placed, the time ticking and the real weather. It is the same model the
 * «ویجت‌ها» editor draws — the screen's own grid, scaled by one factor — so
 * what it shows is what locking will show. `children` are drawn over it. */
function LockPreview({ settings, faDigits, wallpaperUrl, children }) {
	const boxRef = useRef(null);
	const { scale, aspectRatio } = usePreviewScale(boxRef);
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(new Date()), 1000);
		return () => window.clearInterval(timer);
	}, []);
	const weather = useLockWeather(settings);
	const widgets = settings.widgets ?? [];
	const widgetSettings = { ...settings, faDigits };
	const data = { now, weather };

	return (
		<div
			ref={boxRef}
			className="relative w-full overflow-hidden rounded-2xl border border-borderDark bg-slate-950 text-white"
			style={{ aspectRatio }}
		>
			<div
				className="absolute inset-0"
				style={{
					background: wallpaperUrl
						? `url("${wallpaperUrl}") center / cover`
						: wallpaperCss(settings.wallpaper),
					opacity: (settings.wallpaperOpacity ?? 100) / 100,
					// The blur is in screen pixels, so it shrinks with the screen.
					filter: `blur(${(settings.wallpaperBlur ?? 0) * scale}px)`,
				}}
			/>
			<div className="absolute inset-0 bg-slate-950/20" />
			{scale > 0 && (
				<WidgetGrid
					className="pointer-events-none absolute inset-0"
					style={{
						gap: LOCK_GRID_GAP * scale,
						paddingTop: LOCK_GRID_PAD.top * scale,
						paddingBottom: LOCK_GRID_PAD.bottom * scale,
						paddingInline: LOCK_GRID_PAD.inline * scale,
						gridAutoRows: "minmax(0, 1fr)",
					}}
				>
					{widgets.map((widget) => (
						<div
							key={widget.id}
							className="relative min-w-0"
							style={cellStyle(widget)}
						>
							{/* Laid out at full size and scaled down whole, as in the
							    widget editor, so nothing inside is re-tuned for the
							    preview. */}
							<div
								className="absolute top-0 right-0 origin-top-right"
								style={{
									width: `${100 / scale}%`,
									height: `${100 / scale}%`,
									transform: `scale(${scale})`,
								}}
							>
								<WidgetBody
									widget={widget}
									settings={widgetSettings}
									interactive={false}
									data={data}
								/>
							</div>
						</div>
					))}
				</WidgetGrid>
			)}
			{children}
		</div>
	);
}

function WidgetsSection({ s, setSettings }) {
	const toast = useToast();
	const onWallpaperError = useCallback(
		() => toast("تصویر قفل بارگذاری نشد", "error"),
		[toast],
	);
	const [wallpaperUrl] = useLockWallpaperUrl(onWallpaperError);
	const settings = s.lockScreen ?? {};
	const widgets = settings.widgets ?? [];
	const boxRef = useRef(null);
	const gridRef = useRef(null);
	const { scale, aspectRatio } = usePreviewScale(boxRef);
	// `{ id, w, h, x, y }` while a drag is in flight: `x`/`y` are the cell the
	// pointer is over, so the ghost follows whole cells rather than pixels.
	const [drag, setDrag] = useState(null);
	const [editing, setEditing] = useState(null);
	// `{ id, corner, box }` while a corner handle is dragged; `box` is the live
	// size and position, drawn in place of the stored one until release.
	const [resize, setResize] = useState(null);

	// The real reading, as on the lock screen; `now` is taken once per render
	// rather than ticked, since this is a layout editor, not a running clock.
	const weather = useLockWeather(settings);
	const widgetData = { now: Date.now(), weather };
	const widgetSettings = { ...settings, faDigits: s.faDigits };
	// The widget whose panel is open. Read from the live list rather than held
	// in state, so an edit shows up in the panel it was made in.
	const selected = widgets.find((widget) => widget.id === editing) ?? null;

	const writeWidgets = (next) =>
		setSettings({ lockScreen: { ...settings, widgets: next } });

	const addWidget = (type) => {
		const widget = createWidget(type);
		const placed = widget && placeWidget(widget, widgets);
		if (!placed) return toast("جایی برای ویجت جدید نمانده است", "error");
		writeWidgets([...widgets, placed]);
		setEditing(placed.id);
	};

	const removeWidget = (id) => {
		writeWidgets(widgets.filter((widget) => widget.id !== id));
		setEditing((current) => (current === id ? null : current));
	};

	const patchWidget = (id, patch) =>
		writeWidgets(
			widgets.map((widget) =>
				widget.id === id ? { ...widget, ...patch } : widget,
			),
		);

	/* The physical cell under the pointer — `col` counted from the left, as
	   `resizeFromCorner` expects — clamped onto the grid. */
	const physicalCell = (event) => {
		const rect = gridRef.current?.getBoundingClientRect();
		if (!rect) return null;
		const padInline = LOCK_GRID_PAD.inline * scale;
		const colWidth = (rect.width - padInline * 2) / GRID_COLS;
		const rowHeight =
			(rect.height - (LOCK_GRID_PAD.top + LOCK_GRID_PAD.bottom) * scale) /
			GRID_ROWS;
		const col = Math.floor((event.clientX - rect.left - padInline) / colWidth);
		const row = Math.floor(
			(event.clientY - rect.top - LOCK_GRID_PAD.top * scale) / rowHeight,
		);
		return {
			col: Math.min(GRID_COLS - 1, Math.max(0, col)),
			row: Math.min(GRID_ROWS - 1, Math.max(0, row)),
		};
	};

	/* Resizing by a corner handle. The widget is redrawn at the live box while
	   the corner moves, so its content can be seen re-laying itself; the box is
	   written only on release, and only if it does not overlap a neighbour. The
	   handle's events stop here, so the press never also starts a move. */
	const startResize = (event, widget, corner) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		event.currentTarget.setPointerCapture?.(event.pointerId);
		setResize({ id: widget.id, corner, box: widget });
	};

	const moveResize = (event) => {
		if (!resize) return;
		event.stopPropagation();
		const widget = widgets.find((item) => item.id === resize.id);
		const cell = physicalCell(event);
		if (!widget || !cell) return;
		const box = resizeFromCorner(widget, resize.corner, cell);
		const prev = resize.box;
		if (
			box.x !== prev.x ||
			box.y !== prev.y ||
			box.w !== prev.w ||
			box.h !== prev.h
		)
			setResize({ ...resize, box });
	};

	const endResize = (event) => {
		if (!resize) return;
		event.stopPropagation();
		const { id, box } = resize;
		setResize(null);
		const peers = widgets.filter((item) => item.id !== id);
		if (!fits(box, peers))
			return toast("این اندازه روی ویجت دیگری می‌افتد", "error");
		patchWidget(id, { x: box.x, y: box.y, w: box.w, h: box.h });
	};

	/* The cell under the pointer. The grid is read from the DOM rather than
	   assumed, so it stays correct at every preview width, and the maths is
	   done left-to-right even though the page is RTL — `getBoundingClientRect`
	   is always physical, while `grid-column` counts from the right here. */
	const cellAt = (event, box) => {
		const rect = gridRef.current?.getBoundingClientRect();
		if (!rect) return null;
		// The grid is inset by the lock screen's own padding, scaled: the cells
		// span the content box, so the padding comes off before the division.
		const padInline = LOCK_GRID_PAD.inline * scale;
		const colWidth = (rect.width - padInline * 2) / GRID_COLS;
		const rowHeight =
			(rect.height - (LOCK_GRID_PAD.top + LOCK_GRID_PAD.bottom) * scale) /
			GRID_ROWS;
		// RTL: column 1 is the rightmost one.
		const fromRight = rect.right - padInline - event.clientX;
		const col = Math.floor(fromRight / colWidth - (box.w - 1) / 2);
		const row = Math.floor(
			(event.clientY - rect.top - LOCK_GRID_PAD.top * scale) / rowHeight -
				(box.h - 1) / 2,
		);
		return {
			x: Math.min(GRID_COLS - box.w, Math.max(0, col)),
			y: Math.min(GRID_ROWS - box.h, Math.max(0, row)),
		};
	};

	const startDrag = (event, widget) => {
		// Only the primary button drags; a right-click should not pick a widget up.
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture?.(event.pointerId);
		setDrag({
			id: widget.id,
			w: widget.w,
			h: widget.h,
			x: widget.x,
			y: widget.y,
			// Until the pointer reaches another cell this is still a click, which
			// opens the widget's panel rather than moving it.
			moved: false,
		});
	};

	const moveDrag = (event) => {
		if (!drag) return;
		const cell = cellAt(event, drag);
		if (cell && (cell.x !== drag.x || cell.y !== drag.y))
			setDrag({ ...drag, ...cell, moved: true });
	};

	const endDrag = () => {
		if (!drag) return;
		const widget = widgets.find((item) => item.id === drag.id);
		setDrag(null);
		if (!widget) return;
		// A press that never left its cell is a click: select the widget so its
		// panel opens, and move nothing.
		if (!drag.moved) {
			setEditing((current) => (current === widget.id ? null : widget.id));
			return;
		}
		const peers = widgets.filter((item) => item.id !== drag.id);
		// A drop onto an occupied cell is nudged to the nearest free one rather
		// than rejected, so a near-miss still lands.
		const slot = nearestFreeSlot({ ...widget, x: drag.x, y: drag.y }, peers);
		if (!slot) return toast("این جا پر است", "error");
		patchWidget(widget.id, slot);
	};

	// Only a press that has actually left its cell draws the grid lines and the
	// drop ghost; a plain click just opens a panel and should not flash them.
	const dragging =
		drag?.moved === true
			? (widgets.find((item) => item.id === drag.id) ?? null)
			: null;
	const resizeTaken = resize
		? !fits(
				resize.box,
				widgets.filter((item) => item.id !== resize.id),
			)
		: false;
	const ghostTaken = dragging
		? !fits(
				{ ...dragging, x: drag.x, y: drag.y },
				widgets.filter((item) => item.id !== drag.id),
			)
		: false;
	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
			<h3 className="text-sm font-bold text-fg flex items-center gap-2">
				<span className="w-2 h-2 rounded-full bg-cyan-400" />
				ویجت‌های صفحهٔ قفل
			</h3>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				روی هر ویجت در پیش‌نمایش کلیک کنید تا انتخاب شود و تنظیماتش باز شود؛
				گوشه‌های ویجت انتخاب‌شده را بکشید تا خانه‌به‌خانه روی شبکهٔ {toFa(GRID_COLS)}
				×{toFa(GRID_ROWS)} بزرگ یا کوچک شود، و خودِ ویجت را بکشید تا جابه‌جا شود.
				خودِ صفحهٔ قفل فقط نمایشی است و تنها لینک‌ها، نوار جست‌وجو و دکمهٔ قفل‌گشایی
				در آن کلیک‌شدنی‌اند.
			</p>

			{/* The preview: the lock screen itself, drawn small. The box takes the
			    window's own shape — not a fixed 16/9 — so one scale factor fits both
			    axes and a widget sits where it will really sit. Capped in width and
			    centred, or on a wide settings pane it would push the panel of
			    whichever widget is selected off the bottom of the screen. */}
			<div
				ref={boxRef}
				className="relative mx-auto w-full rounded-2xl border border-borderDark bg-slate-950 overflow-hidden text-white"
				// The cap is on width, not height: capping the height of an
				// aspect-ratio box leaves the width alone and stretches the shape,
				// which would stop the preview matching the real screen.
				style={{ aspectRatio, maxWidth: "39rem" }}
				// A press on the empty screen, outside every widget, clears the
				// selection; widgets (and their corner handles) are buttons, so a
				// press on one is told apart by its target.
				onPointerDown={(event) => {
					if (!event.target.closest("button")) setEditing(null);
				}}
			>
				<div
					className="absolute inset-0 bg-cover bg-center"
					style={{
						/* The photo wins over the preset, exactly as it does on the lock
						   screen itself, so the widgets are laid out over the real
						   background rather than a gradient the user replaced. */
						background: wallpaperUrl
							? `linear-gradient(rgba(0,0,0,.2),rgba(0,0,0,.2)),url("${wallpaperUrl}") center / cover`
							: wallpaperCss(settings.wallpaper),
						opacity: (settings.wallpaperOpacity ?? 100) / 100,
						filter: `blur(${settings.wallpaperBlur ?? 0}px)`,
					}}
				/>
				{/* <span
					className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-white/30 px-3 py-1.5 text-lg font-light"
					style={{
						backgroundColor: `rgba(255,255,255,${(settings.glassOpacity ?? 18) / 100})`,
						backdropFilter: `blur(${settings.glassBlur ?? 24}px)`,
						WebkitBackdropFilter: `blur(${settings.glassBlur ?? 24}px)`,
					}}
				>
					۱۲:۳۰
				</span> */}

				{/* The lock screen's own inset and gap, times the scale — so the cells
				    here are the real cells, shrunk. */}
				<WidgetGrid
					innerRef={gridRef}
					className="absolute inset-0 z-10"
					style={{
						gap: LOCK_GRID_GAP * scale,
						paddingTop: LOCK_GRID_PAD.top * scale,
						paddingBottom: LOCK_GRID_PAD.bottom * scale,
						paddingInline: LOCK_GRID_PAD.inline * scale,
						gridAutoRows: "minmax(0, 1fr)",
					}}
				>
					{/* The empty cells, drawn only while a drag is in flight so the
					    preview is not a permanent chequerboard. */}
					{(dragging || resize) &&
						GRID_CELLS.map((cell) => (
							<span
								key={cell.key}
								className="rounded-sm border border-dashed border-white/15"
								style={{
									gridColumn: `${cell.x + 1} / span 1`,
									gridRow: `${cell.y + 1} / span 1`,
								}}
								aria-hidden="true"
							/>
						))}
					{dragging && (
						<span
							className={`rounded-xl border-2 border-dashed ${
								ghostTaken ? "border-rose-400/80" : "border-emerald-300/80"
							}`}
							style={cellStyle({ ...dragging, x: drag.x, y: drag.y })}
							aria-hidden="true"
						/>
					)}
					{widgets.map((widget) => {
						// Mid-resize, the widget is drawn at the box being dragged out.
						const resizing = resize?.id === widget.id;
						const live = resizing ? resize.box : widget;
						const selected = editing === widget.id && !dragging;
						return (
							<button
								key={widget.id}
								type="button"
								onPointerDown={(event) => startDrag(event, widget)}
								onPointerMove={moveDrag}
								onPointerUp={endDrag}
								onPointerCancel={() => setDrag(null)}
								// A press whose release never arrives — the capture is taken
								// away, the window loses focus — would otherwise leave the grid
								// lines and the drop ghost on screen for good.
								onLostPointerCapture={() => setDrag(null)}
								title={`${widgetLabel(widget.type)} — کلیک برای انتخاب، کشیدن برای جابه‌جایی`}
								className={`relative min-w-0 cursor-grab rounded-xl text-start transition ${
									dragging?.id === widget.id
										? "opacity-40"
										: "hover:ring-2 hover:ring-primary/60"
								} ${
									selected
										? `ring-2 ring-offset-2 ring-offset-slate-950 ${
												resizing && resizeTaken
													? "ring-rose-400"
													: "ring-primary"
											}`
										: ""
								} ${resizing ? "z-20" : ""}`}
								style={{ ...cellStyle(live), touchAction: "none" }}
							>
								{/* The widget at its real size, scaled down whole. That is what
								    keeps the preview a model of the lock screen: the body is laid
								    out against a cell the size of the real one, so nothing inside
								    it is re-tuned for the preview. The box is `1/scale` of the
								    cell and shrinks back onto it exactly; the origin is the top
								    inline-start corner, which is the right one on this RTL page. */}
								{scale > 0 && (
									<div
										className="pointer-events-none absolute top-0 right-0 origin-top-right"
										style={{
											width: `${100 / scale}%`,
											height: `${100 / scale}%`,
											transform: `scale(${scale})`,
										}}
									>
										<WidgetBody
											widget={live}
											settings={widgetSettings}
											interactive={false}
											data={widgetData}
										/>
									</div>
								)}

								{/* The selected widget's four corner handles. Dragging one
								    resizes the widget a whole cell at a time, with the
								    opposite corner held where it is. */}
								{selected &&
									RESIZE_CORNERS.map((corner) => (
										<span
											key={corner.key}
											onPointerDown={(event) =>
												startResize(event, widget, corner.key)
											}
											onPointerMove={moveResize}
											onPointerUp={endResize}
											onPointerCancel={() => setResize(null)}
											onLostPointerCapture={() => setResize(null)}
											className={`absolute z-30 h-3.5 w-3.5 rounded-full border-2 border-white bg-primary shadow-md transition hover:scale-125 ${corner.className}`}
											style={{ touchAction: "none" }}
											aria-hidden="true"
										/>
									))}
							</button>
						);
					})}
				</WidgetGrid>
			</div>

			{/* The panel for whichever widget is selected in the preview. It sits
			    directly under the preview so the widget being edited and its
			    settings are in view together, and there is one panel rather than a
			    row per widget: the preview is the list. */}
			{selected ? (
				<WidgetPanel
					widget={selected}
					onClose={() => setEditing(null)}
					onRemove={() => removeWidget(selected.id)}
					onChange={(props) => patchWidget(selected.id, { props })}
				/>
			) : (
				<p className="rounded-xl border border-dashed border-borderDark bg-elevated/40 px-4 py-3 text-center text-[11px] text-fgSubtle">
					{widgets.length === 0
						? "هنوز ویجتی اضافه نشده است. از دکمه‌های زیر یکی اضافه کنید."
						: "روی یک ویجت در پیش‌نمایش بالا کلیک کنید تا تنظیماتش باز شود و گوشه‌هایش برای تغییر اندازه ظاهر شوند."}
				</p>
			)}

			<div className="space-y-2">
				<span className="block text-[11px] font-semibold text-fgMuted">
					افزودن ویجت
				</span>
				<div className="flex flex-wrap gap-2">
					{Object.entries(WIDGET_TYPES).map(([type, spec]) => (
						<button
							key={type}
							type="button"
							onClick={() => addWidget(type)}
							title={spec.hint}
							className="group flex items-center gap-1.5 rounded-xl border border-borderDark bg-elevated/60 px-3 py-2 text-xs font-medium text-fg transition hover:border-emerald-500/60 hover:bg-emerald-500/10 hover:text-emerald-300"
						>
							<Icons.plus className="w-3.5 h-3.5 text-fgSubtle transition group-hover:text-emerald-400" />
							{spec.label}
						</button>
					))}
				</div>
			</div>
		</div>
	);
}

/* One widget's settings, opened by clicking it in the preview: what it is,
   its own options, and the one button that removes it. */
function WidgetPanel({ widget, onClose, onRemove, onChange }) {
	const spec = WIDGET_TYPES[widget.type];
	return (
		<div className="rounded-xl border border-emerald-500/40 bg-elevated/60 p-4 space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
				<span className="min-w-0 flex-1">
					<span className="block text-xs font-bold text-fg truncate">
						{spec.label}
					</span>
					<span className="block text-[10px] text-fgSubtle truncate">
						{spec.hint}
					</span>
				</span>
				<Button variant="danger" onClick={onRemove} title="حذف ویجت">
					<Icons.trash className="w-3.5 h-3.5" />
				</Button>
				<Button onClick={onClose} title="بستن">
					<Icons.close className="w-3.5 h-3.5" />
				</Button>
			</div>

			{/* The size is set by dragging a corner of the widget in the preview,
			    so the panel holds only the type's own options. */}
			<WidgetEditor widget={widget} onChange={onChange} />
		</div>
	);
}

/* What the clock card may show, as one group: the label is what the chip says,
   the hint is its tooltip. `key` is the prop each chip writes. */
const CLOCK_PARTS = [
	{ key: "showTime", label: "ساعت", hint: "عددهای ساعت" },
	{ key: "showSeconds", label: "ثانیه", hint: "مثل ۱۲:۳۰:۴۵ به جای ۱۲:۳۰" },
	{
		key: "showDate",
		label: "تاریخ",
		hint: "روز هفته و تاریخ خورشیدی — در اندازهٔ کوچک کوتاه‌تر",
	},
	{ key: "showWeather", label: "آب‌وهوا", hint: "دما و وضعیت شهر انتخابی" },
];

/* The parts that make up what the clock shows. Seconds are a detail of the
   time rather than a part, so they do not count toward keeping one on. */
const CLOCK_MAIN_PARTS = ["showTime", "showDate", "showWeather"];

/* What the calendar may show beyond the Jalali date itself. */
const CALENDAR_PARTS = [
	{
		key: "showGregorian",
		label: "تاریخ میلادی",
		hint: "در اندازهٔ کوچک و بزرگ، زیر تاریخ خورشیدی",
	},
];

/* Why a part chip cannot be pressed right now, or null when it can. */
function partLock(type, props, key) {
	if (type !== "clock") return null;
	if (key === "showSeconds" && !props.showTime) return "اول ساعت را روشن کنید";
	const on = CLOCK_MAIN_PARTS.filter((item) => props[item]);
	if (props[key] && on.length === 1 && on[0] === key)
		return "دست‌کم یکی از ساعت، تاریخ یا آب‌وهوا باید روشن بماند";
	return null;
}

/* The options of one widget, beside the size picker. The links strip and the
   search bar have editors of their own; the clock and the calendar share this
   one — an accent colour and a row of part chips. Neither shows a heading, so
   neither is offered one. */
function WidgetEditor({ widget, onChange }) {
	const { props, type } = widget;
	const patch = (next) => onChange({ ...props, ...next });

	if (type === "links")
		return <LinksWidgetEditor widget={widget} onChange={onChange} />;
	if (type === "search")
		return <SearchWidgetEditor widget={widget} onChange={onChange} />;

	const calendar = type === "calendar";
	const parts = calendar ? CALENDAR_PARTS : CLOCK_PARTS;

	return (
		<div className="space-y-3">
			{/* Swatches alone, with the colour name in the tooltip: the colour is
			    the thing being chosen, and six named chips cost a whole row of
			    width to say what the circle already says. */}
			<Field label={calendar ? "رنگ روز جاری" : "رنگ عدد ساعت"}>
				<div className="flex flex-wrap gap-1.5">
					{Object.entries(CLOCK_COLORS).map(([key, tone]) => {
						const on = props.color === key;
						return (
							<button
								key={key}
								type="button"
								onClick={() => patch({ color: key })}
								aria-pressed={on}
								aria-label={tone.label}
								title={tone.label}
								className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
									on
										? "border-primary ring-2 ring-primary/40"
										: "border-borderDark hover:border-emerald-500/60"
								}`}
							>
								<span
									className="block h-4 w-4 rounded-full outline outline-1 -outline-offset-1 outline-black/20"
									style={{ backgroundColor: tone.css }}
									aria-hidden="true"
								/>
							</button>
						);
					})}
				</div>
			</Field>

			{/* The three parts of the card as toggle chips rather than switch rows:
			    a switch row spends the panel's whole width on one boolean, and
			    these three read as one group — what the clock shows. */}
			<Field label="چه چیزی نمایش داده شود">
				<div className="flex flex-wrap gap-1.5">
					{parts.map((part) => {
						const on = props[part.key] === true;
						const lock = partLock(type, props, part.key);
						return (
							<button
								key={part.key}
								type="button"
								onClick={() => patch({ [part.key]: !on })}
								disabled={lock !== null}
								aria-pressed={on}
								title={lock ?? part.hint}
								className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
									on
										? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
										: "border-borderDark bg-canvas text-fgMuted hover:border-emerald-500/50 hover:text-fg"
								}`}
							>
								<span
									className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border ${
										on
											? "border-primary bg-primary text-onPrimary"
											: "border-borderDark bg-elevated"
									}`}
									aria-hidden="true"
								>
									{on && <Icons.check className="h-2.5 w-2.5" />}
								</span>
								{part.label}
							</button>
						);
					})}
				</div>
			</Field>

			{/* The one caveat that is not obvious from the chip itself. */}
			{!calendar && props.showWeather && (
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					اگر آب‌وهوا در بخش «پس‌زمینه و شیشه» خاموش باشد، اینجا هم چیزی نمی‌آید.
				</p>
			)}
		</div>
	);
}

/* The search bar's engines: a chip per engine turns it on or off, and the
   star on an enabled one makes it the engine the bar starts on. One engine
   always stays on, since a bar with none could not search. */
function SearchWidgetEditor({ widget, onChange }) {
	const { props } = widget;
	const { engines, engine } = props;

	const toggle = (key) => {
		if (engines.includes(key)) {
			if (engines.length === 1) return;
			const next = engines.filter((item) => item !== key);
			onChange({
				...props,
				engines: next,
				engine: engine === key ? next[0] : engine,
			});
		} else {
			onChange({ ...props, engines: [...engines, key] });
		}
	};

	return (
		<div className="space-y-3">
			<Field label="موتورهای جست‌وجو">
				<div className="flex flex-wrap gap-1.5">
					{Object.entries(SEARCH_ENGINES).map(([key, spec]) => {
						const on = engines.includes(key);
						return (
							<button
								key={key}
								type="button"
								onClick={() => toggle(key)}
								aria-pressed={on}
								title={
									on && engines.length === 1
										? "دست‌کم یک موتور باید روشن بماند"
										: spec.label
								}
								className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
									on
										? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
										: "border-borderDark bg-canvas text-fgMuted hover:border-emerald-500/50 hover:text-fg"
								}`}
							>
								<span
									className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border ${
										on
											? "border-primary bg-primary text-onPrimary"
											: "border-borderDark bg-elevated"
									}`}
									aria-hidden="true"
								>
									{on && <Icons.check className="h-2.5 w-2.5" />}
								</span>
								{spec.label}
							</button>
						);
					})}
				</div>
			</Field>

			{engines.length > 1 && (
				<Field label="موتور پیش‌فرض">
					<div className="flex flex-wrap gap-1.5">
						{engines.map((key) => {
							const on = key === engine;
							return (
								<button
									key={key}
									type="button"
									onClick={() => onChange({ ...props, engine: key })}
									aria-pressed={on}
									className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
										on
											? "border-primary bg-primary/15 text-fg"
											: "border-borderDark bg-canvas text-fgMuted hover:border-emerald-500/50 hover:text-fg"
									}`}
								>
									{SEARCH_ENGINES[key].label}
								</button>
							);
						})}
					</div>
				</Field>
			)}

			<p className="text-[10px] text-fgSubtle leading-relaxed">
				نتیجه در همین تب باز می‌شود. با بیش از یک موتور، روی آیکون ابتدای نوار در
				صفحهٔ قفل بزنید تا بین آن‌ها جابه‌جا شوید.
			</p>
		</div>
	);
}

/* The three lists «مدیریت تب‌ها» shows, offered here as link sources so a
   favourite can be picked instead of typed. Each list sits behind its own
   optional permission, which the picker asks for only once that source is
   opened — picking a bookmark never costs the tabs permission. */
const LINK_SOURCES = [
	{
		key: "tabs",
		label: "تب‌های باز",
		icon: "tab",
		permission: "tabs",
		load: () => listOpenTabs(),
		locked: "برای خواندن تب‌های باز مرورگر، اجازه دسترسی لازم است.",
		empty: "تب بازی نیست.",
		search: "جست‌وجو در تب‌های باز…",
	},
	{
		key: "bookmarks",
		label: "نشانک‌ها",
		icon: "bookmark",
		permission: "bookmarks",
		load: () => listBookmarks(60),
		locked: "برای خواندن نشانک‌های مرورگر، اجازه دسترسی لازم است.",
		empty: "نشانکی یافت نشد.",
		search: "جست‌وجو در نشانک‌ها…",
	},
	{
		key: "topSites",
		label: "پربازدیدها",
		icon: "chart",
		permission: "topSites",
		load: () => listTopSites(30),
		locked: "برای خواندن سایت‌های پربازدید، اجازه دسترسی لازم است.",
		empty: "موردی یافت نشد.",
		search: "جست‌وجو در پربازدیدها…",
	},
];

/* A link's name is shown on one tile of the strip, so the picker trims a long
   page title to the same length the «نام» box accepts. */
const pickedLabel = (item, url) =>
	(item.title || "").trim().slice(0, 24) || hostLabel(url);

/* Picks links out of the browser's own lists instead of typing them.
   `mode` is "add" — several rows at once, capped by `remaining` — or "edit",
   where one click returns a single link and closes the dialog.
   `taken` holds the URLs the widget already has: those rows stay visible but
   unselectable, so the same site is never added twice. */
function LinkPicker({ open, mode, remaining, taken, onClose, onPick }) {
	const [sourceKey, setSourceKey] = useState(LINK_SOURCES[0].key);
	const [granted, setGranted] = useState(false);
	const [checking, setChecking] = useState(true);
	const [items, setItems] = useState([]);
	const [loading, setLoading] = useState(false);
	const [query, setQuery] = useState("");
	const [picked, setPicked] = useState([]);
	const source =
		LINK_SOURCES.find((item) => item.key === sourceKey) ?? LINK_SOURCES[0];

	const refresh = useCallback(async (src) => {
		setLoading(true);
		try {
			setItems(await src.load());
		} catch (error) {
			console.error("Unable to read the browser link list", error);
			setItems([]);
		} finally {
			setLoading(false);
		}
	}, []);

	// Re-runs whenever the dialog opens or the source tab changes, so each
	// source is read fresh — an open tab list goes stale in seconds.
	useEffect(() => {
		if (!open) return;
		let alive = true;
		setItems([]);
		setQuery("");
		setChecking(true);
		hasPermission({ permissions: [source.permission] }).then((ok) => {
			if (!alive) return;
			setGranted(ok);
			setChecking(false);
			if (ok) refresh(source);
		});
		return () => {
			alive = false;
		};
	}, [open, source, refresh]);

	// The selection belongs to one visit of the dialog; a cancelled pick must
	// not come back the next time it opens.
	useEffect(() => {
		if (!open) setPicked([]);
	}, [open]);

	const grant = async () => {
		const ok = await requestPermission({ permissions: [source.permission] });
		setGranted(ok);
		if (ok) refresh(source);
	};

	// One row per distinct safe URL: an open tab list repeats the same page in
	// several windows, and `javascript:` rows are dropped here rather than at
	// the moment of adding.
	const rows = useMemo(() => {
		const seen = new Set();
		const out = [];
		for (const item of items) {
			const url = safeUrl(item.url);
			if (!url || seen.has(url)) continue;
			seen.add(url);
			out.push({ url, label: pickedLabel(item, url) });
		}
		const needle = query.trim().toLowerCase();
		if (!needle) return out;
		return out.filter((row) =>
			`${row.label} ${row.url}`.toLowerCase().includes(needle),
		);
	}, [items, query]);

	const isPicked = (url) => picked.some((row) => row.url === url);

	const toggle = (row) => {
		if (mode === "edit") {
			onPick([row]);
			return;
		}
		if (isPicked(row.url)) {
			setPicked(picked.filter((item) => item.url !== row.url));
			return;
		}
		if (picked.length >= remaining) return;
		setPicked([...picked, row]);
	};

	const full = mode === "add" && picked.length >= remaining;

	return (
		<Modal
			open={open}
			onClose={onClose}
			size="lg"
			title={
				mode === "edit" ? "انتخاب نشانی از مرورگر" : "افزودن لینک از مرورگر"
			}
			footer={
				mode === "edit" ? (
					<Button onClick={onClose}>بستن</Button>
				) : (
					<>
						<span className="me-auto text-[11px] text-fgSubtle">
							{picked.length
								? `${toFa(picked.length)} لینک انتخاب شده`
								: `تا ${toFa(remaining)} لینک می‌توانید انتخاب کنید`}
						</span>
						<Button onClick={onClose}>انصراف</Button>
						<Button
							variant="primary"
							disabled={picked.length === 0}
							onClick={() => onPick(picked)}
						>
							<Icons.plus className="w-4 h-4" />
							افزودن
						</Button>
					</>
				)
			}
		>
			{/* The source is a row of chips rather than a dropdown: there are three,
			    and switching between them is the main move inside this dialog. */}
			<div className="flex flex-wrap gap-1.5">
				{LINK_SOURCES.map((item) => {
					const on = item.key === source.key;
					const Glyph = Icons[item.icon];
					return (
						<button
							key={item.key}
							type="button"
							onClick={() => setSourceKey(item.key)}
							aria-pressed={on}
							className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
								on
									? "border-primary bg-primary/15 text-fg"
									: "border-borderDark bg-canvas text-fgMuted hover:border-primary/50 hover:text-fg"
							}`}
						>
							<Glyph className="w-3.5 h-3.5" />
							{item.label}
						</button>
					);
				})}
			</div>

			{!isExtension ? (
				<p className="rounded-xl border border-borderDark bg-canvas px-3 py-6 text-center text-[11px] text-fgSubtle leading-relaxed">
					این فهرست‌ها فقط وقتی افزونه در مرورگر نصب باشد خوانده می‌شوند. فعلاً
					نشانی را دستی وارد کنید.
				</p>
			) : checking ? (
				<p className="px-3 py-6 text-center text-[11px] text-fgSubtle">
					در حال بررسی دسترسی…
				</p>
			) : !granted ? (
				<div className="flex flex-col items-center gap-2 rounded-xl border border-borderDark bg-canvas px-3 py-6 text-center">
					<Icons.lock className="w-5 h-5 text-fgSubtle" />
					<p className="text-[11px] text-fgSubtle leading-relaxed">
						{source.locked}
					</p>
					<Button onClick={grant}>اجازه دادن</Button>
				</div>
			) : (
				<div className="space-y-2">
					<div className="flex items-center gap-2">
						<Input
							value={query}
							placeholder={source.search}
							onChange={(event) => setQuery(event.target.value)}
						/>
						<Button onClick={() => refresh(source)} title="بازخوانی">
							<Icons.refresh
								className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
							/>
						</Button>
					</div>

					{mode === "add" && full && (
						<p className="text-[10px] text-amber-300">
							به سقف {toFa(MAX_LINKS)} لینک رسیدید؛ برای انتخاب بیشتر، یکی را از
							حالت انتخاب خارج کنید.
						</p>
					)}

					{rows.length === 0 ? (
						<p className="px-3 py-6 text-center text-[11px] text-fgSubtle">
							{loading
								? "در حال خواندن…"
								: items.length === 0
									? source.empty
									: "با این جست‌وجو چیزی نبود."}
						</p>
					) : (
						<ul className="max-h-72 space-y-1.5 overflow-y-auto pe-1">
							{rows.map((row) => {
								const already = taken.includes(row.url);
								const on = isPicked(row.url);
								return (
									<li key={row.url}>
										<button
											type="button"
											onClick={() => toggle(row)}
											disabled={already || (!on && full)}
											aria-pressed={on}
											className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-right transition disabled:cursor-not-allowed disabled:opacity-40 ${
												on
													? "border-primary bg-primary/10"
													: "border-borderDark bg-canvas hover:border-primary/50"
											}`}
										>
											<img
												src={faviconUrl(row.url, 32)}
												alt=""
												width={16}
												height={16}
												className="h-4 w-4 shrink-0 rounded"
												onError={(event) => {
													event.currentTarget.style.visibility = "hidden";
												}}
											/>
											<span className="min-w-0 flex-1">
												<span className="block truncate text-xs font-bold text-fg">
													{row.label}
												</span>
												<span
													className="block truncate text-[10px] text-fgSubtle"
													dir="ltr"
												>
													{row.url}
												</span>
											</span>
											{already ? (
												<span className="shrink-0 text-[10px] text-fgSubtle">
													افزوده شده
												</span>
											) : mode === "edit" ? (
												<Icons.check className="w-3.5 h-3.5 shrink-0 text-fgSubtle" />
											) : (
												<span
													className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border ${
														on
															? "border-primary bg-primary text-onPrimary"
															: "border-borderDark bg-elevated"
													}`}
													aria-hidden="true"
												>
													{on && <Icons.check className="h-2.5 w-2.5" />}
												</span>
											)}
										</button>
									</li>
								);
							})}
						</ul>
					)}
				</div>
			)}
		</Modal>
	);
}

/* The link list of one «لینک‌های مورد علاقه» widget. A row is only written
   once its URL passes `safeUrl`, so a half-typed address never reaches the
   lock screen, and `javascript:` never reaches it at all.

   A row is filled in either way: typed into the two boxes, or picked out of
   the browser's own tab, bookmark and top-site lists through `LinkPicker`.
   An existing row opens the same two boxes in place, with the picker beside
   them, so a wrong address is corrected rather than deleted and retyped.

   Rows are reordered by dragging; the order is the display order on the lock
   screen, so the move is written to the widget props straight away. */
function LinksWidgetEditor({ widget, onChange }) {
	const toast = useToast();
	const { title, links } = widget.props;
	const [label, setLabel] = useState("");
	const [url, setUrl] = useState("");
	const dragId = useRef(null);
	const [dragging, setDragging] = useState(null);
	// The row being edited in place, with its own draft so a cancelled edit
	// leaves the saved row untouched.
	const [editId, setEditId] = useState(null);
	const [draft, setDraft] = useState({ label: "", url: "" });
	// "add" picks several links for the end of the list; "edit" picks one
	// address for the row being edited.
	const [picker, setPicker] = useState(null);
	const remaining = MAX_LINKS - links.length;
	const takenUrls = links.map((link) => link.url);

	// Moves the dragged row to the hovered row's slot. Dropping on itself or
	// on an unknown id is a no-op, so a stray dragover cannot drop a link.
	const moveOver = (overId) => {
		const from = dragId.current;
		if (!from || from === overId) return;
		const next = [...links];
		const fromIndex = next.findIndex((item) => item.id === from);
		const toIndex = next.findIndex((item) => item.id === overId);
		if (fromIndex < 0 || toIndex < 0) return;
		next.splice(toIndex, 0, next.splice(fromIndex, 1)[0]);
		onChange({ title, links: next });
	};

	const addLink = () => {
		const safe = safeUrl(url);
		if (!safe) return toast("نشانی باید با http یا https باشد", "error");
		// The strip shows nine tiles and keeps its tenth slot for «افزودن لینک»,
		// so a tenth link would be added and never seen.
		if (links.length >= MAX_LINKS)
			return toast(`حداکثر ${toFa(MAX_LINKS)} لینک`, "error");
		if (takenUrls.includes(safe))
			return toast("این نشانی از قبل در فهرست است", "error");
		onChange({
			title,
			links: [
				...links,
				{ id: nanoId(), label: label.trim() || hostLabel(safe), url: safe },
			],
		});
		setLabel("");
		setUrl("");
	};

	// Appends what the picker returned. The picker already caps the selection
	// at `remaining` and hides the URLs already present, so this only has to
	// re-check both before writing.
	const addPicked = (rows) => {
		const fresh = rows.filter((row) => !takenUrls.includes(row.url));
		if (fresh.length === 0) return setPicker(null);
		onChange({
			title,
			links: [
				...links,
				...fresh
					.slice(0, remaining)
					.map((row) => ({ id: nanoId(), label: row.label, url: row.url })),
			],
		});
		setPicker(null);
		toast(`${toFa(Math.min(fresh.length, remaining))} لینک افزوده شد`);
	};

	const startEdit = (link) => {
		setEditId(link.id);
		setDraft({ label: link.label, url: link.url });
	};

	const cancelEdit = () => {
		setEditId(null);
		setDraft({ label: "", url: "" });
	};

	const saveEdit = () => {
		const safe = safeUrl(draft.url);
		if (!safe) return toast("نشانی باید با http یا https باشد", "error");
		if (links.some((link) => link.id !== editId && link.url === safe))
			return toast("این نشانی از قبل در فهرست است", "error");
		onChange({
			title,
			links: links.map((link) =>
				link.id === editId
					? {
							...link,
							label: draft.label.trim() || hostLabel(safe),
							url: safe,
						}
					: link,
			),
		});
		cancelEdit();
	};

	return (
		/* One column beside the size matrix: the list first, then the form that
		   appends to it, so adding a link reads as the end of the list. */
		<div className="space-y-2.5">
			<div className="space-y-1.5">
				{links.length > 1 && (
					<p className="text-[10px] text-fgSubtle">
						برای جابه‌جایی، هر لینک را بکشید و رها کنید.
					</p>
				)}
				{links.length === 0 ? (
					<p className="text-[10px] text-fgSubtle">
						هنوز لینکی افزوده نشده است.
					</p>
				) : (
					<ul className="space-y-1.5">
						{links.map((link) =>
							link.id === editId ? (
								/* The row turns into its own form in place, so the list keeps
								   its order and nothing jumps while an address is corrected. */
								<li
									key={link.id}
									className="space-y-2 rounded-lg border border-primary bg-canvas px-2.5 py-2"
								>
									<div className="flex flex-wrap items-end gap-2">
										<Field label="نام">
											<Input
												value={draft.label}
												maxLength={24}
												onChange={(event) =>
													setDraft({ ...draft, label: event.target.value })
												}
											/>
										</Field>
										<Field label="نشانی">
											<Input
												value={draft.url}
												dir="ltr"
												onChange={(event) =>
													setDraft({ ...draft, url: event.target.value })
												}
												onKeyDown={(event) => {
													if (event.key === "Enter") saveEdit();
													if (event.key === "Escape") cancelEdit();
												}}
											/>
										</Field>
									</div>
									<div className="flex flex-wrap items-center gap-2">
										<Button variant="primary" onClick={saveEdit}>
											<Icons.check className="w-3.5 h-3.5" />
											ذخیره
										</Button>
										<Button onClick={() => setPicker("edit")}>
											<Icons.bookmark className="w-3.5 h-3.5" />
											انتخاب از مرورگر
										</Button>
										<Button onClick={cancelEdit}>انصراف</Button>
									</div>
								</li>
							) : (
								<li
									key={link.id}
									draggable
									onDragStart={(event) => {
										dragId.current = link.id;
										setDragging(link.id);
										event.dataTransfer.effectAllowed = "move";
									}}
									onDragOver={(event) => {
										event.preventDefault();
										moveOver(link.id);
									}}
									onDragEnd={() => {
										dragId.current = null;
										setDragging(null);
									}}
									className={`flex items-center gap-2 rounded-lg bg-canvas border border-borderDark px-2.5 py-1.5 ${
										dragging === link.id ? "opacity-40" : ""
									}`}
								>
									<Icons.grip className="w-3.5 h-3.5 shrink-0 cursor-grab text-fgSubtle" />
									<img
										src={faviconUrl(link.url, 32)}
										alt=""
										width={16}
										height={16}
										className="h-4 w-4 shrink-0 rounded"
										onError={(event) => {
											event.currentTarget.style.visibility = "hidden";
										}}
									/>
									<span className="flex-1 min-w-0">
										<span className="block text-xs text-fg font-bold truncate">
											{link.label}
										</span>
										<span
											className="block text-[10px] text-fgSubtle truncate"
											dir="ltr"
										>
											{link.url}
										</span>
									</span>
									<Button onClick={() => startEdit(link)} title="ویرایش لینک">
										<Icons.pencil className="w-3.5 h-3.5" />
									</Button>
									<Button
										variant="danger"
										onClick={() =>
											onChange({
												title,
												links: links.filter((item) => item.id !== link.id),
											})
										}
										title="حذف لینک"
									>
										<Icons.trash className="w-3.5 h-3.5" />
									</Button>
								</li>
							),
						)}
					</ul>
				)}
			</div>

			{/* Two ways to fill one row, side by side rather than behind a mode
			    switch: the boxes for an address at hand, the picker for one that
			    is already open in the browser. */}
			<div className="space-y-2.5 border-t border-borderDark/70 pt-2.5">
				<div className="flex flex-wrap items-end gap-2">
					<Field label="نام">
						<Input
							value={label}
							maxLength={24}
							placeholder="گیت‌هاب"
							onChange={(event) => setLabel(event.target.value)}
						/>
					</Field>
					<Field label="نشانی">
						<Input
							value={url}
							dir="ltr"
							placeholder="https://github.com"
							onChange={(event) => setUrl(event.target.value)}
							onKeyDown={(event) => event.key === "Enter" && addLink()}
						/>
					</Field>
					<Button variant="primary" onClick={addLink} disabled={remaining <= 0}>
						<Icons.plus className="w-4 h-4" />
						افزودن
					</Button>
					<Button
						onClick={() => setPicker("add")}
						disabled={remaining <= 0}
						title="انتخاب از تب‌های باز، نشانک‌ها و پربازدیدها"
					>
						<Icons.bookmark className="w-4 h-4" />
						انتخاب از مرورگر
					</Button>
				</div>
				{remaining <= 0 && (
					<p className="text-[10px] text-amber-300">
						فهرست پر است؛ برای افزودن لینک تازه یکی را حذف کنید.
					</p>
				)}
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					آیکون هر سایت از سرویس فاوآیکون گوگل گرفته می‌شود؛ یعنی دامنهٔ هر لینک
					به گوگل فرستاده می‌شود. اگر دریافت نشود، حرف اول نام نمایش داده می‌شود.
				</p>
			</div>

			{/* In "edit" mode the picked row only replaces the draft, so the edit
			    is still saved — or dropped — by the row's own buttons. */}
			<LinkPicker
				open={picker !== null}
				mode={picker ?? "add"}
				remaining={remaining}
				taken={
					picker === "edit"
						? links.filter((link) => link.id !== editId).map((link) => link.url)
						: takenUrls
				}
				onClose={() => setPicker(null)}
				onPick={(rows) => {
					if (picker === "edit") {
						const [row] = rows;
						setDraft((current) => ({
							label: current.label.trim() || row.label,
							url: row.url,
						}));
						setPicker(null);
						return;
					}
					addPicked(rows);
				}}
			/>
		</div>
	);
}

/* ----------------------------------------------------------- font picker -- */

/* Only fonts installed on this machine are offered, so a preview always shows
   the real face.

   The full list comes from the Local Font Access API, which needs a one-time
   permission and therefore a user gesture — hence the button. Until it is
   granted (or where the API is missing) the measured list stands in; it finds
   far fewer families, but needs no permission at all. */
function FontPicker({ value, setSettings }) {
	const toast = useToast();
	const [fonts, setFonts] = useState([]);
	const [full, setFull] = useState(false);
	const [persianOnly, setPersianOnly] = useState(true);
	const [query, setQuery] = useState("");

	useEffect(() => {
		setFonts(detectFonts());
	}, []);

	const grantAccess = async () => {
		try {
			setFonts(await queryInstalledFonts());
			setFull(true);
		} catch (error) {
			console.error("Unable to read the local font list", error);
			toast("دسترسی به فونت‌های سیستم داده نشد", "error");
		}
	};

	const needle = query.trim().toLowerCase();
	const shown = fonts.filter((font) => {
		if (font.family === value) return true;
		if (persianOnly && !font.persian) return false;
		return !needle || font.label.toLowerCase().includes(needle);
	});
	const missing = value && !fonts.some((font) => font.family === value);

	return (
		<Field
			label="فونت برنامه"
			hint="فقط فونت‌های نصب‌شده روی همین سیستم؛ روی همهٔ تب‌ها و صفحهٔ قفل اعمال می‌شود."
		>
			<div className="space-y-2.5">
				<Switch
					label="فقط فونت‌های فارسی"
					checked={persianOnly}
					onChange={setPersianOnly}
				/>

				{!full && canQueryLocalFonts() && (
					<div className="flex items-center gap-2 rounded-xl border border-borderDark bg-elevated/60 px-3 py-2.5">
						<span className="flex-1 text-[10px] text-fgMuted leading-relaxed">
							برای دیدن همهٔ فونت‌های نصب‌شده، به فهرست فونت‌های سیستم دسترسی بدهید.
							فهرست فقط در همین مرورگر خوانده می‌شود و جایی ارسال نمی‌شود.
						</span>
						<Button onClick={grantAccess}>اجازه دادن</Button>
					</div>
				)}

				<Input
					value={query}
					placeholder="جست‌وجوی فونت…"
					onChange={(event) => setQuery(event.target.value)}
				/>

				<div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto pe-1">
					{missing && (
						<button
							type="button"
							aria-pressed="true"
							style={{ fontFamily: appFontCss(value) }}
							className="rounded-xl px-3 py-2.5 text-right transition bg-surface ring-2 ring-primary border border-primary"
						>
							<span className="block text-xs truncate text-fg font-bold">
								{value}
							</span>
							<span className="block text-[10px] text-fgSubtle truncate mt-0.5">
								شناسایی نشد
							</span>
						</button>
					)}
					{shown.map((font) => {
						const on = value === font.family;
						return (
							<button
								key={font.family}
								type="button"
								onClick={() => setSettings({ appFont: font.family })}
								aria-pressed={on}
								style={{ fontFamily: appFontCss(font.family) }}
								className={`rounded-xl px-3 py-2.5 text-right transition bg-surface ${
									on
										? "ring-2 ring-primary border border-primary"
										: "border border-borderDark hover:border-fgSubtle"
								}`}
							>
								<span
									className={`block text-xs truncate ${on ? "text-fg font-bold" : "text-fgBody"}`}
								>
									{font.label}
								</span>
								<span className="block text-[10px] text-fgSubtle truncate mt-0.5">
									{font.persian ? "آزمایش ۱۲۳" : "Sample 123"}
								</span>
							</button>
						);
					})}
					{!shown.length && (
						<p className="col-span-full py-6 text-center text-[11px] text-fgSubtle">
							فونتی پیدا نشد.
						</p>
					)}
				</div>
			</div>
		</Field>
	);
}

/* ------------------------------------------------------------- sections -- */

/* Every category is its own component and one entry in `SECTIONS`, so the rail
   shows exactly one at a time and a new feature gets a full-width panel of its
   own instead of another card competing for room in one long page. */

function SectionCard({ dot, title, children }) {
	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
			<h3 className="text-sm font-bold text-fg flex items-center gap-2">
				<span className={`w-2 h-2 rounded-full ${dot}`} />
				{title}
			</h3>
			{children}
		</div>
	);
}

function AppearanceSection({ s, setSettings }) {
	return (
		<SectionCard dot="bg-emerald-400" title="پوسته و ظاهر">
			{/* A plain <div>, not <Field>: that renders a <label>, and a label with
			    no `for` targets its first labelable child — so hovering any theme
			    button also hovered (and clicking could activate) the first one. */}
			<fieldset className="block space-y-1.5">
				<legend className="block text-xs text-fgMuted">تم رنگی</legend>
				<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
					{THEMES.map((t) => {
						const on = s.theme === t.key;
						return (
							<button
								key={t.key}
								type="button"
								onClick={() => setSettings({ theme: t.key })}
								aria-pressed={on}
								className={`rounded-xl overflow-hidden text-right transition ${
									on
										? "ring-2 ring-primary border border-primary"
										: "border border-borderDark hover:border-fgSubtle"
								}`}
							>
								<span
									className="flex items-center gap-1.5 px-2.5 py-3"
									style={{ background: t.swatch[0] }}
								>
									<span
										className="h-6 flex-1 rounded-md"
										style={{
											background: t.swatch[1],
											border: `1px solid ${t.swatch[2]}33`,
										}}
									/>
									<span
										className="w-2.5 h-2.5 rounded-full shrink-0"
										style={{ background: t.swatch[2] }}
									/>
								</span>
								<span className="flex items-center justify-between gap-1 px-2.5 py-1.5 bg-surface">
									<span
										className={`text-[11px] truncate ${on ? "text-fg font-bold" : "text-fgBody"}`}
									>
										{t.label}
									</span>
									<span className="text-[9px] text-fgSubtle shrink-0">
										{t.mode}
									</span>
								</span>
							</button>
						);
					})}
				</div>
			</fieldset>

			<Field
				label="نام نمایشی"
				hint="در سلام صفحه اصلی و آواتار استفاده می‌شود."
			>
				<Input
					value={s.displayName}
					maxLength={24}
					onChange={(e) => setSettings({ displayName: e.target.value })}
					placeholder="DV"
				/>
			</Field>

			<div className="space-y-3 pt-1">
				<Switch
					label="حالت مینیمال فوکوس"
					hint="تا وقتی تایمر در حال اجراست (تمرکز یا استراحت) فقط تایمر روشن می‌ماند و کارت تسک‌ها کم‌رنگ می‌شود"
					checked={s.focusMode}
					onChange={(v) => setSettings({ focusMode: v })}
				/>
				<Switch
					label="اعداد فارسی"
					hint="نمایش شمارنده‌ها با ارقام فارسی"
					checked={s.faDigits}
					onChange={(v) => setSettings({ faDigits: v })}
				/>
				<Switch
					label="پایش خودکار پورت‌ها"
					hint="بررسی سلامت سرویس‌ها هنگام باز شدن تب"
					checked={s.autoProbePorts}
					onChange={(v) => setSettings({ autoProbePorts: v })}
				/>
			</div>
		</SectionCard>
	);
}

/* The two side columns as the user sees them: `start` is the right edge in
   this RTL layout, `end` the left. */
const DASHBOARD_COLUMNS = [
	{ side: "start", label: "ستون راست" },
	{ side: "end", label: "ستون چپ" },
];

const DASHBOARD_ICONS = {
	today: Icons.chart,
	due: Icons.calendar,
	tasks: Icons.check,
	notes: Icons.note,
};

/** A small square action button on a dashboard card row. */
function RowAction({ title, onClick, disabled, children, danger }) {
	return (
		<button
			type="button"
			title={title}
			aria-label={title}
			disabled={disabled}
			onClick={onClick}
			className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center transition text-fgMuted disabled:opacity-30 disabled:pointer-events-none ${
				danger
					? "hover:bg-rose-500/10 hover:text-danger"
					: "hover:bg-elevated hover:text-fg"
			}`}
		>
			{children}
		</button>
	);
}

/**
 * Arranges the dashboard's side cards. Laid out like the dashboard itself — a
 * column on each side of a stand-in for the hero — so where a card lands here
 * is where it lands there. Cards not on the dashboard wait below.
 */
function DashboardSection(props) {
	return (
		<>
			<HeroSection {...props} />
			<DashboardLayoutSection {...props} />
		</>
	);
}

function DashboardLayoutSection({ s, setSettings }) {
	const layout = normalizeDashboard(s.dashboard);
	const save = (next) => setSettings({ dashboard: next });
	const hidden = hiddenCards(layout);

	return (
		<SectionCard dot="bg-teal-400" title="چیدمان داشبورد">
			<div className="grid grid-cols-1 md:grid-cols-[1fr_minmax(6rem,0.8fr)_1fr] gap-3">
				{DASHBOARD_COLUMNS.map(({ side, label }, column) => {
					const cards = cardsOn(layout, side);
					const other = side === "start" ? "end" : "start";
					return (
						<div
							key={side}
							// The hero stand-in sits between the two columns.
							className={`rounded-xl border border-dashed border-borderDark p-2.5 space-y-2 ${
								column === 0 ? "md:order-1" : "md:order-3"
							}`}
						>
							<div className="text-[11px] text-fgMuted px-1">{label}</div>
							{cards.map((card, at) => {
								const info = cardInfo(card.id);
								const Icon = DASHBOARD_ICONS[card.id];
								return (
									<div
										key={card.id}
										className="flex items-center gap-2 rounded-xl bg-surface border border-borderDark px-2.5 py-2"
									>
										<Icon className="w-4 h-4 shrink-0 text-brand" />
										<span className="min-w-0 flex-1">
											<span className="block text-xs font-semibold text-fg truncate">
												{info.label}
											</span>
											<span className="block text-[10px] text-fgMuted truncate">
												{info.hint}
											</span>
										</span>
										{/* Cards in a column sit side by side on the dashboard,
										    first on the right, so the arrows point sideways. */}
										<RowAction
											title="جابه‌جایی به راست"
											disabled={at === 0}
											onClick={() => save(moveCard(layout, card.id, -1))}
										>
											<Icons.chevron className="w-3.5 h-3.5 -rotate-90" />
										</RowAction>
										<RowAction
											title="جابه‌جایی به چپ"
											disabled={at === cards.length - 1}
											onClick={() => save(moveCard(layout, card.id, 1))}
										>
											<Icons.chevron className="w-3.5 h-3.5 rotate-90" />
										</RowAction>
										<RowAction
											title={
												other === "start"
													? "انتقال به ستون راست"
													: "انتقال به ستون چپ"
											}
											onClick={() => save(showCard(layout, card.id, other))}
										>
											<Icons.swap className="w-3.5 h-3.5" />
										</RowAction>
										<RowAction
											title="پنهان کردن"
											danger
											onClick={() => save(hideCard(layout, card.id))}
										>
											<Icons.close className="w-3.5 h-3.5" />
										</RowAction>
									</div>
								);
							})}
							{cards.length === 0 && (
								<p className="text-[11px] text-fgSubtle text-center py-4">
									خالی — جای این ستون به کارت اصلی می‌رسد.
								</p>
							)}
						</div>
					);
				})}
				<div className="hidden md:flex md:order-2 rounded-xl bg-emerald-500/5 border border-emerald-500/25 items-center justify-center text-[11px] text-fgMuted text-center p-3">
					ساعت، خوش‌آمد و آب‌وهوا
				</div>
			</div>

			<div className="space-y-2">
				<div className="text-xs text-fgMuted">کارت‌های پنهان</div>
				{hidden.length > 0 ? (
					<div className="grid gap-2 sm:grid-cols-2">
						{hidden.map((info) => {
							const Icon = DASHBOARD_ICONS[info.id];
							return (
								<div
									key={info.id}
									className="flex items-center gap-2 rounded-xl bg-surface border border-borderDark px-2.5 py-2"
								>
									<Icon className="w-4 h-4 shrink-0 text-fgMuted" />
									<span className="min-w-0 flex-1">
										<span className="block text-xs font-semibold text-fgBody truncate">
											{info.label}
										</span>
										<span className="block text-[10px] text-fgMuted truncate">
											{info.hint}
										</span>
									</span>
									<Button
										className="px-2 py-1 text-[11px]"
										onClick={() => save(showCard(layout, info.id, "start"))}
									>
										<Icons.plus className="w-3 h-3" />
										راست
									</Button>
									<Button
										className="px-2 py-1 text-[11px]"
										onClick={() => save(showCard(layout, info.id, "end"))}
									>
										<Icons.plus className="w-3 h-3" />
										چپ
									</Button>
								</div>
							);
						})}
					</div>
				) : (
					<p className="text-[11px] text-fgSubtle">
						همهٔ کارت‌ها روی داشبورد هستند.
					</p>
				)}
			</div>
		</SectionCard>
	);
}

/** One labelled range input for the hero backdrop settings. */
function HeroSlider({ label, value, range, suffix, onChange }) {
	const percent = ((value - range.min) / (range.max - range.min)) * 100;
	return (
		<div className="space-y-1">
			<div className="flex items-baseline justify-between gap-2">
				<span className="text-xs font-semibold text-fgBody">{label}</span>
				<span className="text-[11px] text-fgSubtle tabular-nums">
					{toFa(value)}
					{suffix}
				</span>
			</div>
			<div className="a16-slider" style={{ "--a16-fill": `${percent}%` }}>
				<input
					type="range"
					min={range.min}
					max={range.max}
					value={value}
					aria-label={label}
					onChange={(event) => onChange(Number(event.target.value))}
				/>
			</div>
		</div>
	);
}

/**
 * The hero card in the middle of the dashboard: which of its parts show, and
 * the aurora behind it — blob count and colours, drift speed, blur, strength.
 */
function HeroSection({ s, setSettings }) {
	const hero = normalizeHero(s.dashboardHero);
	const save = (next) => setSettings({ dashboardHero: next });
	const patch = (fields) => save({ ...hero, ...fields });

	return (
		<SectionCard dot="bg-emerald-400" title="کارت اصلی (وسط)">
			<div className="grid gap-3 sm:grid-cols-2">
				{HERO_PARTS.map(({ key, label, hint }) => (
					<Switch
						key={key}
						label={label}
						hint={hint}
						checked={hero[key]}
						onChange={(v) => patch({ [key]: v })}
					/>
				))}
			</div>

			<div className="space-y-3 pt-1">
				<div className="text-xs text-fgMuted">گرادیانت‌های پس‌زمینه</div>
				<div className="flex flex-wrap items-center gap-2">
					{hero.colors.map((color, i) => (
						<span
							// biome-ignore lint/suspicious/noArrayIndexKey: blobs are positional
							key={i}
							className="flex items-center gap-1 rounded-xl bg-surface border border-borderDark ps-1.5 pe-1 py-1"
						>
							<input
								type="color"
								value={color}
								aria-label={`رنگ گرادیانت ${toFa(i + 1)}`}
								onChange={(e) => save(setHeroBlob(hero, i, e.target.value))}
								className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0"
							/>
							<RowAction
								title="حذف گرادیانت"
								danger
								onClick={() => save(removeHeroBlob(hero, i))}
							>
								<Icons.close className="w-3.5 h-3.5" />
							</RowAction>
						</span>
					))}
					<Button
						className="px-2 py-1 text-[11px]"
						disabled={hero.colors.length >= HERO_BLOBS.max}
						onClick={() => save(addHeroBlob(hero))}
					>
						<Icons.plus className="w-3 h-3" />
						افزودن ({toFa(hero.colors.length)}/{toFa(HERO_BLOBS.max)})
					</Button>
				</div>

				<div className="grid gap-4 sm:grid-cols-3">
					<HeroSlider
						label="مدت هر دور حرکت"
						suffix=" ثانیه"
						value={hero.speed}
						range={HERO_SPEED}
						onChange={(v) => patch({ speed: v })}
					/>
					<HeroSlider
						label="نرمی (بلور)"
						suffix="px"
						value={hero.blur}
						range={HERO_BLUR}
						onChange={(v) => patch({ blur: v })}
					/>
					<HeroSlider
						label="شدت رنگ"
						suffix="٪"
						value={hero.intensity}
						range={HERO_INTENSITY}
						onChange={(v) => patch({ intensity: v })}
					/>
				</div>
				<p className="text-[11px] text-fgSubtle">عدد کمتر یعنی حرکت سریع‌تر.</p>
			</div>

			<div>
				<Button
					className="px-2.5 py-1 text-[11px]"
					onClick={() => save(defaultHero())}
				>
					بازگشت به پیش‌فرض
				</Button>
			</div>
		</SectionCard>
	);
}

function FontSection({ s, setSettings }) {
	return (
		<SectionCard dot="bg-sky-400" title="فونت">
			<FontPicker value={s.appFont} setSettings={setSettings} />
		</SectionCard>
	);
}

function PomodoroSection({ s, state, replaceAll, setSettings }) {
	const toast = useToast();

	const setPomodoro = (key, value) => {
		const minutes = Math.min(180, Math.max(1, Number(value) || 1));
		setSettings({ pomodoro: { ...s.pomodoro, [key]: minutes } });
	};

	return (
		<SectionCard dot="bg-amber-400" title="مدت جلسات پومودورو">
			<div className="grid grid-cols-3 gap-3">
				{[
					["focus", "تمرکز"],
					["short", "استراحت کوتاه"],
					["long", "استراحت طولانی"],
				].map(([key, label]) => (
					<Field key={key} label={label}>
						<Input
							type="number"
							min={1}
							max={180}
							dir="ltr"
							className="text-center code-font"
							value={s.pomodoro[key]}
							onChange={(e) => setPomodoro(key, e.target.value)}
						/>
					</Field>
				))}
			</div>
			<div className="text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2 flex items-center justify-between">
				<span>مجموع جلسات انجام‌شده</span>
				<span className="  text-brand">
					{toFa(state.stats.pomodoroSessions)} جلسه /{" "}
					{toFa(state.stats.focusMinutes)} دقیقه
				</span>
			</div>
			<Button
				variant="subtle"
				className="w-full"
				onClick={() => {
					replaceAll({ ...state, stats: defaultState().stats });
					toast("آمار تمرکز صفر شد");
				}}
			>
				صفر کردن آمار تمرکز
			</Button>
		</SectionCard>
	);
}

function SchedulesSection({ s, setSettings }) {
	// `||` rather than `??`: a backup written before this setting existed can
	// carry an explicit null, which would otherwise reach the number inputs.
	const dueDefault =
		s.dueAlertDefault || defaultState().settings.dueAlertDefault;

	const setDueDefault = (key, value, min, max) => {
		const n = Math.min(max, Math.max(min, Math.round(Number(value) || 0)));
		setSettings({ dueAlertDefault: { ...dueDefault, [key]: n } });
	};

	return (
		<SectionCard dot="bg-rose-400" title="سررسید و اقساط">
			<Field
				label="واحد پول"
				hint="فقط برچسب مبالغ را عوض می‌کند؛ عددها دست‌نخورده می‌مانند."
			>
				<Select
					value={s.currency ?? "toman"}
					onChange={(e) => setSettings({ currency: e.target.value })}
				>
					{CURRENCIES.map((currency) => (
						<option key={currency.id} value={currency.id}>
							{currency.label}
						</option>
					))}
				</Select>
			</Field>

			{/* The offset a new plan's first alert starts with. Existing plans
			    keep whatever rules they already carry. */}
			<div className="grid grid-cols-3 gap-3">
				<Field label="هشدار پیش‌فرض (روز)">
					<Input
						type="number"
						min={0}
						max={365}
						dir="ltr"
						className="text-center"
						value={dueDefault.days}
						onChange={(e) => setDueDefault("days", e.target.value, 0, 365)}
					/>
				</Field>
				<Field label="ساعت">
					<Input
						type="number"
						min={0}
						max={23}
						dir="ltr"
						className="text-center"
						value={dueDefault.hour}
						onChange={(e) => setDueDefault("hour", e.target.value, 0, 23)}
					/>
				</Field>
				<Field label="دقیقه">
					<Input
						type="number"
						min={0}
						max={59}
						dir="ltr"
						className="text-center"
						value={dueDefault.minute}
						onChange={(e) => setDueDefault("minute", e.target.value, 0, 59)}
					/>
				</Field>
			</div>
			<p className="text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				این مقدار فقط برای طرح‌های تازه به کار می‌رود. هشدار سیستمی به اجازهٔ
				«اعلان‌ها» نیاز دارد.
			</p>
		</SectionCard>
	);
}

function HotkeysSection() {
	return (
		<SectionCard dot="bg-indigo-400" title="کلیدهای میانبر">
			<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
				{/* Mirrors the `key` field of TABS in App.jsx; keep the two in step. */}
				{[
					["۱", "داشبورد"],
					["۲", "تمرکز"],
					["۳", "یادداشت‌ها"],
					["۴", "ابزارهای فوری"],
					["۵", "سررسید"],
					["۶", "مدیریت تب‌ها"],
					["۷", "تنظیمات"],
					["Esc", "بستن پنجره‌ها"],
				].map(([key, label]) => (
					<div
						key={key}
						className="p-2 rounded-lg bg-surface border border-borderDark text-center text-fgBody"
					>
						<kbd className="  text-brand">{key}</kbd> {label}
					</div>
				))}
			</div>
		</SectionCard>
	);
}

/* Contact rows. `copy` is the raw value put on the clipboard — the label may be
   shaped for reading («۰۹۱۹…» in Persian digits) while the copy stays dialable. */
const CONTACTS = [
	{
		id: "telegram",
		icon: Icons.telegram,
		label: "تلگرام",
		value: "@he_tlg",
		copy: "he_tlg",
		href: "https://t.me/he_tlg",
	},
	{
		id: "phone",
		icon: Icons.phone,
		label: "تلفن",
		value: "09193137090",
		copy: "09193137090",
		href: "tel:+989193137090",
	},
	{
		id: "email",
		icon: Icons.mail,
		label: "ایمیل",
		value: "h.esmaeili@gmail.com",
		copy: "h.esmaeili@gmail.com",
		href: "mailto:h.esmaeili@gmail.com",
	},
];

function AboutSection() {
	const toast = useToast();

	return (
		<SectionCard dot="bg-violet-400" title="درباره ما">
			<div className="flex flex-col sm:flex-row sm:items-center gap-4">
				{/* `public/` is copied to the extension root, so the path is relative
				    to index.html — the same form `base: "./"` builds for. */}
				{/* The cut-out copy, so the logo's white page does not show as a
				    block on a dark theme. */}
				<img
					src="images/H_M_S-transparent.png"
					alt="لوگوی هادی اسماعیلی"
					className="h-24 w-auto shrink-0 self-center sm:self-start"
				/>
				<p className="text-xs text-fgBody leading-relaxed">
					DevTab یک داشبورد شخصی برای تب جدید مرورگر است: تسک‌ها، یادداشت‌ها،
					سررسیدها و یک جعبه‌ابزار توسعه‌دهنده، همگی در یک صفحه. تمام پردازش و
					داده‌ها روی همین دستگاه می‌ماند و چیزی بدون خواست شما به بیرون نمی‌رود.
					برای گزارش ایراد، پیشنهاد یا همکاری از راه‌های زیر در تماس باشید.
				</p>
			</div>

			<div className="grid gap-2 sm:grid-cols-3">
				{CONTACTS.map((item) => {
					const Icon = item.icon;
					return (
						<div
							key={item.id}
							className="flex items-center gap-2 rounded-xl border border-borderDark bg-surface px-3 py-2"
						>
							<Icon className="w-4 h-4 shrink-0 text-brand" />
							<span className="min-w-0 flex-1">
								<span className="block text-[10px] text-fgMuted">
									{item.label}
								</span>
								<a
									href={item.href}
									target="_blank"
									rel="noreferrer"
									dir="ltr"
									className="block truncate text-[11px] text-fgBody hover:text-brand"
								>
									{item.value}
								</a>
							</span>
							<button
								type="button"
								title="رونوشت"
								aria-label={`رونوشت ${item.label}`}
								className="shrink-0 rounded-lg p-1.5 text-fgMuted transition hover:bg-elevated hover:text-fg"
								onClick={async () => {
									if (await copyToClipboard(item.copy))
										toast(`${item.label} رونوشت شد`);
								}}
							>
								<Icons.copy className="w-3.5 h-3.5" />
							</button>
						</div>
					);
				})}
			</div>
		</SectionCard>
	);
}

function DangerSection({ replaceAll }) {
	const { resetAll: resetTasks } = useTasks();
	const { resetAll: resetSchedules } = useSchedules();
	const toast = useToast();
	const [resetOpen, setResetOpen] = useState(false);

	return (
		<>
			<div className="bg-rose-500/5 border border-rose-500/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
				<div>
					<h3 className="text-sm font-bold text-dangerSoft">بازنشانی کامل</h3>
					<p className="text-[11px] text-fgMuted mt-1">
						همه تسک‌ها، سررسیدها، نشانک‌ها، سرویس‌ها و تنظیمات به حالت اولیه
						برمی‌گردند.
					</p>
				</div>
				<Button
					variant="danger"
					className="shrink-0"
					onClick={() => setResetOpen(true)}
				>
					<Icons.trash className="w-3.5 h-3.5" />
					بازنشانی DevTab
				</Button>
			</div>

			<Modal
				open={resetOpen}
				title="بازنشانی کامل؟"
				onClose={() => setResetOpen(false)}
				footer={
					<>
						<Button onClick={() => setResetOpen(false)}>انصراف</Button>
						<Button
							variant="danger"
							onClick={async () => {
								replaceAll(defaultState());
								// chrome.storage, the task database and the schedules database
								// are three stores now; half a reset would leave old data
								// beside fresh settings.
								await resetTasks();
								await resetSchedules();
								setResetOpen(false);
								toast("DevTab به حالت اولیه بازگشت");
							}}
						>
							بله، همه چیز پاک شود
						</Button>
					</>
				}
			>
				<p className="text-xs text-fgBody leading-relaxed">
					این کار بازگشت‌پذیر نیست. اگر هنوز خروجی رمزنگاری‌شده نگرفته‌اید، ابتدا
					یک پشتیبان تهیه کنید.
				</p>
			</Modal>
		</>
	);
}

/* The rail's own order and labels. `Panel` receives every prop the sections
   need; each one picks what it uses. */
const SECTIONS = [
	{
		id: "appearance",
		label: "ظاهر",
		hint: "تم رنگی، نام نمایشی و رفتار کارت‌ها",
		icon: Icons.grid,
		Panel: AppearanceSection,
	},
	{
		id: "dashboard",
		label: "داشبورد",
		hint: "کارت اصلی، گرادیانت‌ها و کارت‌های کناری",
		// The rail shows icons only, so this cannot repeat `grid` («ظاهر»).
		icon: Icons.home,
		Panel: DashboardSection,
	},
	{
		id: "font",
		label: "فونت",
		hint: "فونت برنامه از میان فونت‌های نصب‌شده",
		icon: Icons.pencil,
		Panel: FontSection,
	},
	{
		id: "lock",
		label: "صفحهٔ قفل",
		hint: "پس‌زمینه، شیشه و آب‌وهوا",
		icon: Icons.lock,
		Panel: ({ s, setSettings }) => (
			<LockScreenSettings
				settings={s.lockScreen}
				faDigits={s.faDigits}
				setSettings={setSettings}
			/>
		),
	},
	{
		id: "widgets",
		label: "ویجت‌ها",
		hint: "ویجت‌های صفحهٔ قفل و جای آن‌ها",
		// The rail shows icons only, so this cannot repeat `grid` («ظاهر»).
		icon: Icons.bookmark,
		Panel: WidgetsSection,
	},
	{
		id: "pomodoro",
		label: "پومودورو",
		hint: "مدت جلسات و آمار تمرکز",
		icon: Icons.timer,
		Panel: PomodoroSection,
	},
	{
		id: "schedules",
		label: "سررسید",
		hint: "واحد پول و هشدار پیش‌فرض اقساط",
		icon: Icons.calendar,
		Panel: SchedulesSection,
	},
	{
		id: "permissions",
		label: "دسترسی‌ها",
		hint: "دسترسی‌های اختیاری مرورگر",
		icon: Icons.shield,
		Panel: PermissionsCard,
	},
	{
		id: "backup",
		label: "ذخیره‌سازی",
		hint: "پشتیبان محلی و فضای مشترک گوگل",
		icon: Icons.disk,
		Panel: StorageSection,
	},
	{
		id: "hotkeys",
		label: "میانبرها",
		hint: "کلیدهای جابه‌جایی بین تب‌ها",
		icon: Icons.bolt,
		Panel: HotkeysSection,
	},
	{
		id: "about",
		label: "درباره ما",
		hint: "معرفی، تماس و راه‌های ارتباطی",
		icon: Icons.info,
		Panel: AboutSection,
	},
	{
		id: "danger",
		label: "بازنشانی",
		hint: "پاک‌کردن کامل داده‌ها",
		icon: Icons.trash,
		Panel: DangerSection,
		danger: true,
	},
];

const SECTION_IDS = SECTIONS.map((item) => item.id);

/* ------------------------------------------------------------------ tab -- */

export default function Settings() {
	const { state, setSettings, replaceAll } = useStore();
	const s = state.settings;
	// The chosen category is persisted, so reopening «تنظیمات» or refreshing
	// comes back to it rather than to the top of the rail.
	const [section, setSection] = useStickyState(
		"settings:section",
		SECTIONS[0].id,
		SECTION_IDS,
	);
	const current = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];
	const Panel = current.Panel;

	return (
		// Rail and panel are a flex row from `lg` up, both inside `main`'s
		// `max-w-7xl` box, so the panel stays centred in the width the rail
		// leaves it. The rail used to be `lg:fixed` to the window edge, which
		// overlapped the panel at every width where the centred page is wider
		// than the free side space (everything under ~1920px).
		<div className="lg:flex lg:flex-row lg:items-start lg:gap-4">
			{/* The rail: the same pill nav as the header, stood on end. In RTL the
			    row's first item is the rightmost, so the rail lands on the right.
			    `rounded-3xl` rather than `rounded-full`: with the labels in, the
			    rail is tall and wide enough that a pill radius would curve into the
			    first and last rows' text. Below `lg` it stays in flow above the
			    panel and scrolls horizontally.

			    Between `lg` and `2xl` the row is not wide enough for a 13rem rail
			    beside a readable panel, so there the rail is icons only
			    (`lg:w-14`) and the labels come back at `2xl`.

			    `lg:sticky` + `lg:self-start` keeps it in view down a long panel
			    without the fixed-position overlap. `.fade-in` animates `transform`,
			    which is harmless for a sticky element (unlike a fixed child, whose
			    containing block it would become). */}
			<nav
				aria-label="دسته‌بندی تنظیمات"
				className="fade-in shrink-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:self-start lg:w-14 2xl:w-52 flex lg:flex-col min-w-0 bg-surface border border-borderDark rounded-3xl p-1  shadow-inner gap-1 text-xs sm:text-sm font-medium overflow-x-auto"
			>
				{SECTIONS.map((item) => {
					const on = item.id === section;
					const Icon = item.icon;
					return (
						<button
							key={item.id}
							type="button"
							onClick={() => setSection(item.id)}
							aria-current={on ? "true" : undefined}
							title={`${item.label} — ${item.hint}`}
							aria-label={item.label}
							className={`flex items-center h-11 gap-2 px-3 sm:px-4 lg:px-0 lg:justify-center 2xl:px-4 2xl:justify-start py-1.5 rounded-2xl transition whitespace-nowrap ${
								on
									? item.danger
										? "bg-rose-500 text-white font-bold shadow-sm"
										: "bg-primary text-onPrimary font-bold shadow-sm"
									: `${item.danger ? "text-dangerSoft" : "text-fgMuted"} hover:text-fg hover:bg-elevated`
							}`}
						>
							<Icon className="w-4 h-4 shrink-0" />
							{/* Hidden exactly where the rail is icons only. */}
							<span className="lg:hidden 2xl:inline">{item.label}</span>
						</button>
					);
				})}
			</nav>

			{/* `min-w-0` so a wide child (a table, a long code line) shrinks the
			    panel's own box instead of pushing the rail off the row. */}
			<div className="fade-in mt-4 lg:mt-0 min-w-0 w-full ">
				<Card className="min-w-0 w-full p-5 sm:p-6 2xl:p-8 space-y-6">
					<CardHead
						icon={<Icons.gear className="w-4 h-4" />}
						title={`تنظیمات — ${current.label}`}
						subtitle={current.hint}
					/>
					{/* `key` remounts on a category change, so a panel's own local state
					    (an open modal, a font search) does not leak into the next one. */}
					<Panel
						key={current.id}
						s={s}
						state={state}
						setSettings={setSettings}
						replaceAll={replaceAll}
					/>
				</Card>
			</div>
		</div>
	);
}
