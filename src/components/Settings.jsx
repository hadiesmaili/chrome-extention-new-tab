import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LOCALES } from "../i18n/index.js";
import { useI18n, useT } from "../i18n/react.jsx";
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
import { THEMES } from "../lib/themes";
import { copyToClipboard, nanoId } from "../lib/tools";
import { WALLPAPER_PRESETS, wallpaperCss } from "../lib/wallpapers";
import { CITIES, cityLabel, DEFAULT_CITY, locateCity } from "../lib/weather";
import { useSchedules } from "../schedules";
import { defaultState, useStore } from "../store";
import { useTasks } from "../tasks";
import { useLockWeather } from "./LockScreen";
import { cellStyle, WidgetBody, WidgetGrid, widgetLabel } from "./LockWidgets";
import ThemeThumb from "./ThemeThumb";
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

const OPTIONAL = [
	{
		key: "tabs",
		labelKey: "settings.permissions.tabs.label",
		hintKey: "settings.permissions.tabs.hint",
	},
	{
		key: "bookmarks",
		labelKey: "settings.permissions.bookmarks.label",
		hintKey: "settings.permissions.bookmarks.hint",
	},
	{
		key: "topSites",
		labelKey: "settings.permissions.topSites.label",
		hintKey: "settings.permissions.topSites.hint",
	},
	{
		key: "notifications",
		labelKey: "settings.permissions.notifications.label",
		hintKey: "settings.permissions.notifications.hint",
	},
	{
		key: "alarms",
		labelKey: "settings.permissions.alarms.label",
		hintKey: "settings.permissions.alarms.hint",
	},
];

/* ---------------------------------------------------------- permissions -- */

function PermissionsCard() {
	const t = useT();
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
		if (!ok)
			toast(
				next
					? t("settings.permissions.denied")
					: t("settings.permissions.revokeFailed"),
				"error",
			);
		if (key === "alarms" || key === "notifications") await syncReminders();
		refresh();
	};

	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
			<h3 className="text-sm font-bold text-fg flex items-center gap-2">
				<span className="w-2 h-2 rounded-full bg-purple-400" />
				{t("settings.permissions.title")}
			</h3>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.permissions.intro")}
			</p>
			<div className="space-y-3 pt-1">
				{[
					...OPTIONAL,
					{
						key: "localhost",
						labelKey: "settings.permissions.localhost.label",
						hintKey: "settings.permissions.localhost.hint",
					},
				].map((p) => (
					<Switch
						key={p.key}
						label={t(p.labelKey)}
						hint={t(p.hintKey)}
						checked={Boolean(granted[p.key])}
						onChange={(next) => toggle(p.key, next)}
					/>
				))}
			</div>
			{!isExtension && (
				<p className="text-[11px] text-warnSoft/90">
					{t("settings.permissions.extensionOnly")}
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
 * Settings live in the store, tasks and schedules in an IndexedDB database
 * each, and the binaries — the clipboard history and the lock-screen photo —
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
	const t = useT();
	return (
		<div className="space-y-2 bg-surface border border-borderDark rounded-xl px-3 py-2.5">
			<Switch
				checked={Boolean(settings.backupSecure)}
				onChange={(value) => setSettings({ backupSecure: value })}
				label={t("settings.backup.secure.label")}
				hint={
					settings.backupSecure
						? t("settings.backup.secure.hintOn")
						: t("settings.backup.secure.hintOff")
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
	const t = useT();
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
			title={
				sealing
					? t("settings.backup.password.sealTitle")
					: t("settings.backup.password.openTitle")
			}
			onClose={onClose}
			footer={
				<>
					<Button onClick={onClose}>{t("settings.common.cancel")}</Button>
					<Button variant="primary" onClick={submit} disabled={!ready || busy}>
						{busy
							? sealing
								? t("settings.backup.password.encrypting")
								: t("settings.backup.password.decrypting")
							: sealing
								? t("settings.backup.password.encryptSave")
								: t("settings.backup.password.decryptRestore")}
					</Button>
				</>
			}
		>
			{sealing ? (
				<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					<Icons.lock className="w-4 h-4 shrink-0 mt-0.5" />
					<span>{t("settings.backup.password.sealWarning")}</span>
				</div>
			) : (
				<p className="text-[11px] text-fgMuted leading-relaxed">
					{t("settings.backup.password.openInfo")}
				</p>
			)}
			<Field
				label={t("settings.backup.password.label")}
				hint={sealing ? t("settings.backup.password.minHint") : undefined}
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
				<Field label={t("settings.backup.password.confirmLabel")}>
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
	const t = useT();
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
			return toast(t("settings.backup.password.mismatch"), "error");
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
					? t("settings.backup.local.exported", {
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.backup.local.exportedPlain"),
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
		reader.onerror = () =>
			toast(t("settings.backup.local.readFailed"), "error");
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
			// Absent from a backup taken before schedules existed, in which case the
			// schedules already in this profile are left untouched.
			if (payload?.schedules) {
				await replaceSchedules(payload.schedules);
			}
			// Also absent from an older backup, in which case the clipboard and
			// the lock-screen photo already on this device are left alone.
			const notes = await applyExtras(payload?.extras);

			toast(
				notes.length
					? t("settings.backup.local.restored", {
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.backup.local.restoredPlain"),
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
			title={t("settings.backup.local.title")}
			subtitle={t("settings.backup.local.subtitle")}
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<Icons.disk className="w-4 h-4" />
					<Icons.key className="w-3.5 h-3.5" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.backup.local.cipherNote")}
			</p>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.backup.local.contents")}
			</p>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.backup.sizeLabel")}</span>
				<span className="text-brand">
					{toFa((bytes / 1024).toFixed(1))} {t("settings.common.kb")}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.backup.local.tasksIdb")}</span>
				<span className="text-brand">
					{t("settings.backup.local.tasksCount", {
						count: taskCount,
						n: toFa(taskCount),
					})}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.backup.local.schedulesIdb")}</span>
				<span className="text-brand">
					{t("settings.backup.local.plansCount", {
						count: planCount,
						n: toFa(planCount),
					})}
				</span>
			</div>
			<p className="text-[10px] text-fgSubtle" dir="ltr">
				export-YYYY-MM-DD_HH-mm-ss.{FILE_EXT}
			</p>
			<CardActions>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
					<Button variant="primary" onClick={() => setExportOpen(true)}>
						<Icons.download className="w-3.5 h-3.5" />
						{t("settings.backup.local.exportBtn")}
					</Button>
					<Button onClick={() => fileRef.current?.click()}>
						<Icons.upload className="w-3.5 h-3.5" />
						{t("settings.backup.local.importBtn")}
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
				title={t("settings.backup.local.exportTitle")}
				onClose={() => setExportOpen(false)}
				footer={
					<>
						<Button onClick={() => setExportOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
						<Button
							variant="primary"
							onClick={doExport}
							disabled={busy || password.length < 4}
						>
							{busy
								? t("settings.backup.password.encrypting")
								: t("settings.backup.local.createFile")}
						</Button>
					</>
				}
			>
				<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					<Icons.lock className="w-4 h-4 shrink-0 mt-0.5" />
					<span>{t("settings.backup.local.exportWarning")}</span>
				</div>
				<Field
					label={t("settings.backup.password.label")}
					hint={t("settings.backup.password.minHint")}
				>
					<Input
						type="password"
						autoFocus
						dir="ltr"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
					/>
				</Field>
				<Field label={t("settings.backup.password.confirmLabel")}>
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
				title={t("settings.backup.local.importTitle")}
				onClose={() => setImportOpen(false)}
				footer={
					<>
						<Button onClick={() => setImportOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
						<Button
							variant="primary"
							onClick={doImport}
							disabled={busy || !password}
						>
							{busy
								? t("settings.backup.password.decrypting")
								: t("settings.common.restoreReplace")}
						</Button>
					</>
				}
			>
				<p className="text-[11px] text-fgMuted  truncate" dir="ltr">
					{pendingFile?.name}
				</p>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					{t("settings.backup.local.importWarning")}
				</div>
				<Field label={t("settings.backup.local.filePassword")}>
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
	const t = useT();
	const { state, replaceAll } = useStore();
	// Same three sources the encrypted backup draws on: settings live in
	// `state`, tasks and schedules in their own IndexedDB databases.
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
				t("settings.cloud.saved", {
					kb: toFa((result.bytes / 1024).toFixed(1)),
					chunks: toFa(result.chunks),
				}),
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
				toast(t("settings.cloud.nothingSaved"), "error");
				return;
			}
			const { payload, manifest } = result;
			replaceAll(payload.state ?? payload);
			if (payload.tasks) await replaceTasks(payload.tasks);
			if (payload.schedules) await replaceSchedules(payload.schedules);
			await markPulled(manifest.at);
			toast(t("settings.cloud.restored"));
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
			if (next && !on) toast(t("settings.cloud.alarmDenied"), "error");
			if (next && on) {
				// The first automatic push is a minute out, so a profile that has
				// never synced does not sit empty in the cloud for an hour.
				toast(t("settings.cloud.autoEnabled"));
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
			title={t("settings.cloud.title")}
			subtitle={t("settings.cloud.subtitle")}
			// `dir="ltr"` on the badge: the glyph pair is a logo, not a sentence,
			// and under an RTL page it would otherwise render mirrored — the
			// cloud before the G.
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<GoogleGlyph className="w-4 h-4" />
					<Icons.cloud className="w-4 h-4" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.cloud.intro", { kb: toFa(SYNC_QUOTA_BYTES / 1024) })}
			</p>
			<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
				<Icons.shield className="w-4 h-4 shrink-0 mt-0.5" />
				<span>{t("settings.cloud.googleKeyWarning")}</span>
			</div>

			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.cloud.usedLabel")}</span>
				<span className={quotaPercent > 85 ? "text-dangerSoft" : "text-brand"}>
					{t("settings.cloud.usage", {
						used: toFa((bytes / 1024).toFixed(1)),
						total: toFa(SYNC_QUOTA_BYTES / 1024),
						percent: toFa(quotaPercent),
					})}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.cloud.lastSave")}</span>
				<span className="text-brand">
					{last?.at
						? `${relativeFa(last.at)}${last.direction === "pull" ? t("settings.common.restoredSuffix") : ""}`
						: t("settings.common.notDone")}
				</span>
			</div>

			<div className="pt-1">
				<Switch
					label={t("settings.cloud.autoLabel")}
					hint={t("settings.cloud.autoHint")}
					checked={auto.on}
					onChange={toggleAuto}
				/>
			</div>

			{!canCloudSync && (
				<p className="text-[11px] text-warnSoft/90">
					{t("settings.permissions.extensionOnly")}
				</p>
			)}
			<CardActions>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
					<Button variant="primary" onClick={doPush} disabled={Boolean(busy)}>
						<Icons.cloud className="w-3.5 h-3.5" />
						{busy === "push"
							? t("settings.common.saving")
							: t("settings.cloud.saveBtn")}
					</Button>
					<Button onClick={() => setPullOpen(true)} disabled={Boolean(busy)}>
						<Icons.refresh className="w-3.5 h-3.5" />
						{t("settings.cloud.restoreBtn")}
					</Button>
				</div>
			</CardActions>

			<Modal
				open={pullOpen}
				title={t("settings.cloud.restoreBtn")}
				onClose={() => setPullOpen(false)}
				footer={
					<>
						<Button onClick={() => setPullOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
						<Button variant="primary" onClick={doPull} disabled={Boolean(busy)}>
							{busy === "pull"
								? t("settings.common.restoring")
								: t("settings.common.restoreReplace")}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					{t("settings.cloud.restoreWarning")}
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
	const t = useT();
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
			const size = `${toFa((result.bytes / 1024).toFixed(1))} ${t("settings.common.kb")}`;
			toast(
				notes.length
					? t("settings.drive.savedNotes", {
							size,
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.drive.saved", { size }),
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
				toast(t("settings.drive.nothingSaved"), "error");
				return;
			}
			const notes = await apply(result);
			await markDriveRestored(result.updatedAt);
			toast(
				notes.length
					? t("settings.drive.restoredNotes", {
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.drive.restored"),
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
					? t("settings.drive.connectedFound")
					: t("settings.drive.connectedEmpty"),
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
			toast(t("settings.drive.disconnected"));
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
				removed
					? t("settings.drive.deleted")
					: t("settings.drive.nothingToDelete"),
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
			title={t("settings.drive.title")}
			subtitle={t("settings.drive.subtitle")}
			badge={
				<span dir="ltr" className="flex items-center gap-1.5">
					<GoogleGlyph className="w-4 h-4" />
					<Icons.archive className="w-4 h-4" />
				</span>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.drive.intro")}
			</p>
			{!secure && (
				<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
					<Icons.shield className="w-4 h-4 shrink-0 mt-0.5" />
					<span>{t("settings.drive.plainWarning")}</span>
				</div>
			)}
			<SecureBackupSwitch settings={state.settings} setSettings={setSettings} />

			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.drive.connectionStatus")}</span>
				<span className={connected ? "text-brand" : "text-fgMuted"}>
					{connected
						? t("settings.drive.connected")
						: t("settings.drive.notConnected")}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.drive.remoteLabel")}</span>
				<span className="text-brand">
					{remote
						? `${relativeFa(Date.parse(remote.modifiedTime))} — ${toFa(((Number(remote.size) || 0) / 1024).toFixed(1))} ${t("settings.common.kb")}`
						: t("settings.drive.notFound")}
				</span>
			</div>
			<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
				<span>{t("settings.drive.lastAction")}</span>
				<span className="text-brand">
					{last?.at
						? `${relativeFa(last.at)}${last.direction === "pull" ? t("settings.common.restoredSuffix") : ""}`
						: t("settings.common.notDone")}
				</span>
			</div>

			{!canDriveBackup && (
				<p className="text-[11px] text-warnSoft/90">
					{t("settings.permissions.extensionOnly")}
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
						{busy === "connect"
							? t("settings.drive.connecting")
							: t("settings.drive.connectBtn")}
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
								{busy === "backup"
									? t("settings.common.saving")
									: t("settings.drive.backupBtn")}
							</Button>
							<Button
								onClick={() => setRestoreOpen(true)}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.download className="w-3.5 h-3.5" />
								{t("settings.common.restore")}
							</Button>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button onClick={doDisconnect} disabled={Boolean(busy)}>
								<Icons.close className="w-3.5 h-3.5" />
								{t("settings.drive.disconnectBtn")}
							</Button>
							<Button
								variant="danger"
								onClick={doDelete}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.trash className="w-3.5 h-3.5" />
								{t("settings.drive.deleteBtn")}
							</Button>
						</div>
					</>
				)}
			</CardActions>

			<Modal
				open={restoreOpen}
				title={t("settings.drive.restoreTitle")}
				onClose={() => setRestoreOpen(false)}
				footer={
					<>
						<Button onClick={() => setRestoreOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
						<Button
							variant="primary"
							onClick={doRestore}
							disabled={Boolean(busy)}
						>
							{busy === "restore"
								? t("settings.common.restoring")
								: t("settings.common.restoreReplace")}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					{t("settings.drive.restoreWarning")}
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
	const t = useT();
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
			toast(t("settings.gist.tokenRequired"), "error");
			return;
		}
		setBusy("token");
		try {
			// The host permission is asked for here rather than at install time,
			// so somebody who never uses this card is never prompted for GitHub
			// access. The request must stay inside the click to be allowed.
			const granted = await requestPermission(GIST_ORIGINS);
			if (!granted) {
				toast(t("settings.gist.originDenied"), "error");
				return;
			}
			await setGistToken(trimmed);
			const who = await gistAccount();
			setAccount(who);
			setConnected(true);
			setToken("");
			toast(t("settings.gist.connected", { login: who.login }));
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
			const size = `${toFa((result.bytes / 1024).toFixed(1))} ${t("settings.common.kb")}`;
			toast(
				notes.length
					? t("settings.gist.savedNotes", {
							size,
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.gist.saved", { size }),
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
				toast(t("settings.gist.nothingSaved"), "error");
				return;
			}
			const notes = await apply(result);
			await markGistRestored(result.updatedAt);
			toast(
				notes.length
					? t("settings.gist.restoredNotes", {
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.gist.restored"),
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
			toast(t("settings.gist.disconnected"));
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
			toast(
				removed
					? t("settings.gist.deleted")
					: t("settings.gist.nothingToDelete"),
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
			tint={GIST_TINT}
			title={t("settings.gist.title")}
			subtitle={t("settings.gist.subtitle")}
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
				{t("settings.gist.intro", { file: BACKUP_FILE_NAME })}
			</p>
			<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
				<Icons.shield className="w-4 h-4 shrink-0 mt-0.5" />
				<span>
					{t("settings.gist.secretWarning")}
					{!secure && ` ${t("settings.gist.enableSecure")}`}
				</span>
			</div>
			<SecureBackupSwitch settings={state.settings} setSettings={setSettings} />

			{!connected ? (
				<>
					<Field label={t("settings.gist.tokenLabel")}>
						<Input
							type="password"
							dir="ltr"
							placeholder="ghp_…"
							value={token}
							onChange={(event) => setToken(event.target.value)}
						/>
					</Field>
					<p className="text-[11px] text-fgMuted leading-relaxed">
						{t("settings.gist.tokenHelpLead")}{" "}
						<span dir="ltr">
							github.com → Settings → Developer settings → Personal access
							tokens → Tokens (classic) → Generate new token
						</span>
						{t("settings.gist.tokenHelpTail")}
					</p>
					<CardActions>
						<Button
							variant="primary"
							onClick={doSaveToken}
							disabled={Boolean(busy)}
						>
							<Icons.key className="w-3.5 h-3.5" />
							{busy === "token"
								? t("settings.gist.checking")
								: t("settings.gist.saveConnect")}
						</Button>
					</CardActions>
				</>
			) : (
				<>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>{t("settings.gist.accountLabel")}</span>
						<span dir="ltr" className="text-brand">
							{account?.login ?? t("settings.gist.unchecked")}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>{t("settings.gist.remoteLabel")}</span>
						<span className="text-brand">
							{remote
								? relativeFa(Date.parse(remote.updated_at))
								: t("settings.drive.notFound")}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>{t("settings.drive.lastAction")}</span>
						<span className="text-brand">
							{last?.at
								? `${relativeFa(last.at)}${last.direction === "pull" ? t("settings.common.restoredSuffix") : ""}`
								: t("settings.common.notDone")}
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
								{busy === "backup"
									? t("settings.common.saving")
									: t("settings.drive.backupBtn")}
							</Button>
							<Button
								onClick={() => setRestoreOpen(true)}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.download className="w-3.5 h-3.5" />
								{t("settings.common.restore")}
							</Button>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
							<Button onClick={doDisconnect} disabled={Boolean(busy)}>
								<Icons.close className="w-3.5 h-3.5" />
								{t("settings.gist.clearToken")}
							</Button>
							<Button
								variant="danger"
								onClick={doDelete}
								disabled={Boolean(busy) || !remote}
							>
								<Icons.trash className="w-3.5 h-3.5" />
								{t("settings.gist.deleteBtn")}
							</Button>
						</div>
					</CardActions>
				</>
			)}

			<Modal
				open={restoreOpen}
				title={t("settings.gist.restoreTitle")}
				onClose={() => setRestoreOpen(false)}
				footer={
					<>
						<Button onClick={() => setRestoreOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
						<Button
							variant="primary"
							onClick={doRestore}
							disabled={Boolean(busy)}
						>
							{busy === "restore"
								? t("settings.common.restoring")
								: t("settings.common.restoreReplace")}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					{t("settings.gist.restoreWarning")}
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
	const t = useT();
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
			toast(t("settings.folder.picked"));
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
			if (granted !== "granted")
				toast(t("settings.permissions.denied"), "error");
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
			const size = `${toFa((result.bytes / 1024).toFixed(1))} ${t("settings.common.kb")}`;
			toast(
				notes.length
					? t("settings.folder.savedNotes", {
							size,
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.folder.saved", { size }),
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
				toast(t("settings.folder.noBackup"), "error");
				return;
			}
			const notes = await apply(result);
			await markFolderRestored(result.updatedAt);
			toast(
				notes.length
					? t("settings.folder.restoredNotes", {
							notes: notes.join(t("settings.common.listSep")),
						})
					: t("settings.folder.restored"),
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
			toast(t("settings.folder.forgotten"));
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
			title={t("settings.folder.title")}
			subtitle={t("settings.folder.subtitle")}
			badge={<Icons.disk className="w-4 h-4" />}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.folder.intro", { file: BACKUP_FILE_NAME })}
			</p>
			<SecureBackupSwitch settings={state.settings} setSettings={setSettings} />

			{!supportsFolderBackup ? (
				<p className="text-[11px] text-warnSoft/90">
					{t("settings.folder.unsupported")}
				</p>
			) : (
				<>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>{t("settings.folder.selectedLabel")}</span>
						<span dir="ltr" className={handle ? "text-brand" : ""}>
							{handle?.name ?? t("settings.folder.none")}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>{t("settings.folder.fileLabel")}</span>
						<span className="text-brand">
							{file
								? `${relativeFa(file.at)} — ${toFa((file.bytes / 1024).toFixed(1))} ${t("settings.common.kb")}`
								: t("settings.drive.notFound")}
						</span>
					</div>
					<div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
						<span>{t("settings.drive.lastAction")}</span>
						<span className="text-brand">
							{last?.at
								? `${relativeFa(last.at)}${last.direction === "pull" ? t("settings.common.restoredSuffix") : ""}`
								: t("settings.common.notDone")}
						</span>
					</div>

					{handle && !granted && (
						<div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
							<Icons.unlock className="w-4 h-4 shrink-0 mt-0.5" />
							<span>{t("settings.folder.permissionWarning")}</span>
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
								{handle
									? t("settings.folder.change")
									: t("settings.folder.choose")}
							</Button>
							{handle && !granted ? (
								<Button
									variant="primary"
									onClick={doGrant}
									disabled={Boolean(busy)}
								>
									<Icons.unlock className="w-3.5 h-3.5" />
									{t("settings.folder.grant")}
								</Button>
							) : (
								<Button onClick={doForget} disabled={Boolean(busy) || !handle}>
									<Icons.close className="w-3.5 h-3.5" />
									{t("settings.folder.forget")}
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
									{busy === "backup"
										? t("settings.common.saving")
										: t("settings.drive.backupBtn")}
								</Button>
								<Button
									onClick={() => setRestoreOpen(true)}
									disabled={Boolean(busy) || !file}
								>
									<Icons.download className="w-3.5 h-3.5" />
									{t("settings.common.restore")}
								</Button>
							</div>
						)}
					</CardActions>
				</>
			)}

			<Modal
				open={restoreOpen}
				title={t("settings.folder.restoreTitle")}
				onClose={() => setRestoreOpen(false)}
				footer={
					<>
						<Button onClick={() => setRestoreOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
						<Button
							variant="primary"
							onClick={doRestore}
							disabled={Boolean(busy)}
						>
							{busy === "restore"
								? t("settings.common.restoring")
								: t("settings.common.restoreReplace")}
						</Button>
					</>
				}
			>
				<div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
					{t("settings.folder.restoreWarning")}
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
		titleKey: "settings.storage.tiles.gist.title",
		subtitleKey: "settings.storage.tiles.gist.subtitle",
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
		titleKey: "settings.storage.tiles.folder.title",
		subtitleKey: "settings.storage.tiles.folder.subtitle",
		tint: FOLDER_TINT,
		Card: FolderSyncCard,
		badge: <Icons.disk className="w-5 h-5" />,
	},
	{
		key: "local",
		titleKey: "settings.storage.tiles.local.title",
		subtitleKey: "settings.storage.tiles.local.subtitle",
		tint: LOCAL_TINT,
		Card: BackupCard,
		badge: <Icons.lock className="w-5 h-5" />,
	},
	{
		key: "cloud",
		titleKey: "settings.storage.tiles.cloud.title",
		subtitleKey: "settings.storage.tiles.cloud.subtitle",
		tint: CLOUD_TINT,
		Card: CloudSyncCard,
		badge: <Icons.cloud className="w-5 h-5" />,
	},
	{
		key: "drive",
		titleKey: "settings.storage.tiles.drive.title",
		subtitleKey: "settings.storage.tiles.drive.subtitle",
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
	const t = useT();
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
					{t("settings.storage.synced")}
				</span>
			)}
			<h3 className="relative text-sm font-bold text-fg flex items-center gap-2">
				<span className={`w-2 h-2 rounded-full ${tile.tint.dot}`} />
				{t(tile.titleKey)}
			</h3>
			<p className="relative text-[11px] text-fgMuted leading-relaxed">
				{t(tile.subtitleKey)}
			</p>
		</button>
	);
}

function StorageSection() {
	const t = useT();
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
				title={active ? t(active.titleKey) : ""}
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
	const t = useT();
	const toast = useToast();
	const onWallpaperError = useCallback(
		() => toast(t("settings.lock.wallpaperLoadFailed"), "error"),
		[toast, t],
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
	/* Nothing in the picker is written until “Confirm”: a click only records the
	   pending choice, so closing the modal leaves the saved wallpaper untouched.
	   `kind` is "preset" | "file"; `file` carries the blob for the latter. */
	const [draft, setDraft] = useState(null);
	const [saving, setSaving] = useState(false);
	/* The file picked through “Choose image” keeps its own tile whether or not it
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
			toast(t("settings.lock.folderPickFailed"), "error");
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
			toast(t("settings.lock.myLocationToast", { name: place.name }));
		} catch (error) {
			console.error("Unable to read the device location", error);
			toast(t("settings.lock.locationFailed"), "error");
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
			return toast(t("settings.lock.imageTooLarge"), "error");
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
			toast(t("settings.lock.wallpaperSaved"));
		} catch (error) {
			console.error("Unable to apply the lock-screen wallpaper", error);
			toast(t("settings.lock.wallpaperApplyFailed"), "error");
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
			label: t("settings.lock.controls.wallpaperOpacity"),
			min: 10,
			max: 100,
			suffix: "%",
			icon: MixerIcons.image,
		},
		{
			key: "wallpaperBlur",
			label: t("settings.lock.controls.wallpaperBlur"),
			min: 0,
			max: 24,
			suffix: "px",
			icon: MixerIcons.blur,
		},
		{
			key: "glassOpacity",
			label: t("settings.lock.controls.glassOpacity"),
			min: 4,
			max: 70,
			suffix: "%",
			icon: MixerIcons.glass,
		},
		{
			key: "glassBlur",
			label: t("settings.lock.controls.glassBlur"),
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
				{t("settings.lock.title")}
			</h3>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.lock.intro")}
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
							title={t("settings.lock.changeBackground")}
							className="absolute top-2 end-2 z-20 shadow-lg "
						>
							<Icons.pencil className="w-4 h-4 shrink-0" />
							<span>{t("settings.lock.changeBackground")}</span>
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
				title={t("settings.lock.pickerTitle")}
				onClose={closePicker}
				size="xl"
				footer={
					<>
						<Button onClick={closePicker}>{t("settings.common.close")}</Button>
						<Button onClick={() => singleInputRef.current?.click()}>
							<Icons.upload className="w-4 h-4" />
							{t("settings.lock.chooseImage")}
						</Button>
						{supportsImageFolder &&
							(folderState === "blocked" && folderRef.current ? (
								/* A restored folder keeps its handle but loses the read grant on
								   every reload, and the browser only re-asks from a click. */
								<Button onClick={() => readFolder(folderRef.current, true)}>
									<MixerIcons.image className="w-4 h-4" />
									{t("settings.lock.confirmFolderAccess")}
								</Button>
							) : (
								<Button onClick={chooseFolder}>
									<MixerIcons.image className="w-4 h-4" />
									{folderName
										? t("settings.folder.change")
										: t("settings.folder.choose")}
								</Button>
							))}
						<Button
							variant="primary"
							onClick={applyDraft}
							disabled={!draft || saving}
						>
							<Icons.check className="w-4 h-4" />
							{saving
								? t("settings.common.saving")
								: t("settings.common.confirm")}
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
					{t("settings.lock.pickerHint")}
				</p>

				<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
					{WALLPAPER_PRESETS.map((preset) => {
						/* While a draft is pending it alone shows as selected, so the
						   highlight tracks what “Confirm” would save, not what is saved. */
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
				    candidate for “Confirm”, not a separate kind of choice. */}
				{singleImage && (
					<div className="space-y-2.5 border-t border-borderDark/70 pt-3">
						<p className="text-[11px] text-fgMuted leading-relaxed">
							{t("settings.lock.pickedImage")}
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
									? t("settings.lock.folderBlocked")
									: folderState === "loading"
										? t("settings.lock.folderLoading")
										: folderState === "empty"
											? t("settings.lock.folderEmpty")
											: t("settings.lock.folderIdle")}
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
														t("settings.lock.imageTooLarge"),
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
					label={t("settings.lock.lockOnOpen.label")}
					hint={t("settings.lock.lockOnOpen.hint")}
					checked={settings.lockOnOpen !== false}
					onChange={(checked) =>
						setSettings({
							lockScreen: { ...settings, lockOnOpen: checked },
						})
					}
				/>
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					{t("settings.lock.lockOnOpen.note")}
				</p>
			</div>

			{/* The one part of the app that talks to the network, so the trade-off
			    is spelled out next to the switch that enables it. */}
			<div className="rounded-2xl bg-elevated/60 border border-borderDark/70 px-4 py-4 space-y-3">
				<Switch
					label={t("settings.lock.weather.label")}
					checked={settings.showWeather !== false}
					onChange={(checked) =>
						setSettings({
							lockScreen: { ...settings, showWeather: checked },
						})
					}
				/>
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					{t("settings.lock.weather.note")}
				</p>
				{settings.showWeather !== false && (
					<Field label={t("settings.lock.weather.city")}>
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
											{cityLabel(settings.weatherCity)}
										</option>
									)}
								{CITIES.map((city) => (
									<option key={city.name} value={city.name}>
										{cityLabel(city.name)}
									</option>
								))}
							</Select>
							<Button onClick={useMyLocation}>
								{t("settings.lock.weather.myLocation")}
							</Button>
						</div>
					</Field>
				)}
			</div>

			<p className="text-[10px] text-fgSubtle">
				{t("settings.lock.imageStorageNote")}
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
 * Widgets editor draws — the screen's own grid, scaled by one factor — so
 * what it shows is what locking will show. `children` are drawn over it. */
function LockPreview({ settings, faDigits, wallpaperUrl, children }) {
	const { isRtl } = useI18n();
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
								className="absolute top-0 start-0"
								style={{
									width: `${100 / scale}%`,
									height: `${100 / scale}%`,
									transform: `scale(${scale})`,
									transformOrigin: isRtl ? "top right" : "top left",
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
	const t = useT();
	const { isRtl } = useI18n();
	const toast = useToast();
	const onWallpaperError = useCallback(
		() => toast(t("settings.lock.wallpaperLoadFailed"), "error"),
		[toast, t],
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
		if (!placed) return toast(t("settings.lock.widgets.noRoom"), "error");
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
		// `resizeFromCorner` stores `x` counted from the right (RTL order); in LTR
		// the box is mirrored on the way in and out.
		const flip = (b) => (isRtl ? b : { ...b, x: GRID_COLS - b.x - b.w });
		const box = flip(resizeFromCorner(flip(widget), resize.corner, cell));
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
			return toast(t("settings.lock.widgets.overlap"), "error");
		patchWidget(id, { x: box.x, y: box.y, w: box.w, h: box.h });
	};

	/* The cell under the pointer. The grid is read from the DOM rather than
	   assumed, so it stays correct at every preview width, and the maths is
	   done on physical edges — `getBoundingClientRect` is always physical, while
	   `grid-column` counts from the inline-start edge. */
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
		// Column 1 is the inline-start one: rightmost in RTL, leftmost in LTR.
		const fromStart = isRtl
			? rect.right - padInline - event.clientX
			: event.clientX - rect.left - padInline;
		const col = Math.floor(fromStart / colWidth - (box.w - 1) / 2);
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
		if (!slot) return toast(t("settings.lock.widgets.spotTaken"), "error");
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
				{t("settings.lock.widgets.title")}
			</h3>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("settings.lock.widgets.intro", {
					cols: toFa(GRID_COLS),
					rows: toFa(GRID_ROWS),
				})}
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
					12:30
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
								title={t("settings.lock.widgets.dragTitle", {
									label: widgetLabel(widget.type),
								})}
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
								    inline-start corner, whichever way the page runs. */}
								{scale > 0 && (
									<div
										className="pointer-events-none absolute top-0 start-0"
										style={{
											width: `${100 / scale}%`,
											height: `${100 / scale}%`,
											transform: `scale(${scale})`,
											transformOrigin: isRtl ? "top right" : "top left",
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
						? t("settings.lock.widgets.emptyHint")
						: t("settings.lock.widgets.selectHint")}
				</p>
			)}

			<div className="space-y-2">
				<span className="block text-[11px] font-semibold text-fgMuted">
					{t("settings.lock.widgets.add")}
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
	const t = useT();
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
				<Button
					variant="danger"
					onClick={onRemove}
					title={t("settings.lock.widgets.remove")}
				>
					<Icons.trash className="w-3.5 h-3.5" />
				</Button>
				<Button onClick={onClose} title={t("settings.common.close")}>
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
	{
		key: "showTime",
		labelKey: "settings.lock.parts.time.label",
		hintKey: "settings.lock.parts.time.hint",
	},
	{
		key: "showSeconds",
		labelKey: "settings.lock.parts.seconds.label",
		hintKey: "settings.lock.parts.seconds.hint",
	},
	{
		key: "showDate",
		labelKey: "settings.lock.parts.date.label",
		hintKey: "settings.lock.parts.date.hint",
	},
	{
		key: "showWeather",
		labelKey: "settings.lock.parts.weather.label",
		hintKey: "settings.lock.parts.weather.hint",
	},
];

/* The parts that make up what the clock shows. Seconds are a detail of the
   time rather than a part, so they do not count toward keeping one on. */
const CLOCK_MAIN_PARTS = ["showTime", "showDate", "showWeather"];

/* What the calendar may show beyond the Jalali date itself. */
const CALENDAR_PARTS = [
	{
		key: "showGregorian",
		labelKey: "settings.lock.parts.gregorian.label",
		hintKey: "settings.lock.parts.gregorian.hint",
	},
];

/* Why a part chip cannot be pressed right now, or null when it can. */
function partLock(type, props, key) {
	if (type !== "clock") return null;
	if (key === "showSeconds" && !props.showTime)
		return "settings.lock.parts.needTime";
	const on = CLOCK_MAIN_PARTS.filter((item) => props[item]);
	if (props[key] && on.length === 1 && on[0] === key)
		return "settings.lock.parts.keepOne";
	return null;
}

/* The options of one widget, beside the size picker. The links strip and the
   search bar have editors of their own; the clock and the calendar share this
   one — an accent colour and a row of part chips. Neither shows a heading, so
   neither is offered one. */
function WidgetEditor({ widget, onChange }) {
	const t = useT();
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
			<Field
				label={
					calendar
						? t("settings.lock.parts.colorCalendar")
						: t("settings.lock.parts.colorClock")
				}
			>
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
			<Field label={t("settings.lock.parts.whatToShow")}>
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
								title={lock ? t(lock) : t(part.hintKey)}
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
								{t(part.labelKey)}
							</button>
						);
					})}
				</div>
			</Field>

			{/* The one caveat that is not obvious from the chip itself. */}
			{!calendar && props.showWeather && (
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					{t("settings.lock.parts.weatherCaveat")}
				</p>
			)}
		</div>
	);
}

/* The search bar's engines: a chip per engine turns it on or off, and the
   star on an enabled one makes it the engine the bar starts on. One engine
   always stays on, since a bar with none could not search. */
function SearchWidgetEditor({ widget, onChange }) {
	const t = useT();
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
			<Field label={t("settings.lock.search.engines")}>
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
										? t("settings.lock.search.keepOne")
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
				<Field label={t("settings.lock.search.default")}>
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
				{t("settings.lock.search.note")}
			</p>
		</div>
	);
}

/* The three lists the Tab manager shows, offered here as link sources so a
   favourite can be picked instead of typed. Each list sits behind its own
   optional permission, which the picker asks for only once that source is
   opened — picking a bookmark never costs the tabs permission. */
const LINK_SOURCES = [
	{
		key: "tabs",
		label: "settings.lock.links.sources.tabs.label",
		icon: "tab",
		permission: "tabs",
		load: () => listOpenTabs(),
		locked: "settings.lock.links.sources.tabs.locked",
		empty: "settings.lock.links.sources.tabs.empty",
		search: "settings.lock.links.sources.tabs.search",
	},
	{
		key: "bookmarks",
		label: "settings.lock.links.sources.bookmarks.label",
		icon: "bookmark",
		permission: "bookmarks",
		load: () => listBookmarks(60),
		locked: "settings.lock.links.sources.bookmarks.locked",
		empty: "settings.lock.links.sources.bookmarks.empty",
		search: "settings.lock.links.sources.bookmarks.search",
	},
	{
		key: "topSites",
		label: "settings.lock.links.sources.topSites.label",
		icon: "chart",
		permission: "topSites",
		load: () => listTopSites(30),
		locked: "settings.lock.links.sources.topSites.locked",
		empty: "settings.lock.links.sources.topSites.empty",
		search: "settings.lock.links.sources.topSites.search",
	},
];

/* A link's name is shown on one tile of the strip, so the picker trims a long
   page title to the same length the Name box accepts. */
const pickedLabel = (item, url) =>
	(item.title || "").trim().slice(0, 24) || hostLabel(url);

/* Picks links out of the browser's own lists instead of typing them.
   `mode` is "add" — several rows at once, capped by `remaining` — or "edit",
   where one click returns a single link and closes the dialog.
   `taken` holds the URLs the widget already has: those rows stay visible but
   unselectable, so the same site is never added twice. */
function LinkPicker({ open, mode, remaining, taken, onClose, onPick }) {
	const t = useT();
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
				mode === "edit"
					? t("settings.lock.links.pickEditTitle")
					: t("settings.lock.links.pickAddTitle")
			}
			footer={
				mode === "edit" ? (
					<Button onClick={onClose}>{t("settings.common.close")}</Button>
				) : (
					<>
						<span className="me-auto text-[11px] text-fgSubtle">
							{picked.length
								? t("settings.lock.links.pickedCount", {
										count: picked.length,
										n: toFa(picked.length),
									})
								: t("settings.lock.links.canPick", { n: toFa(remaining) })}
						</span>
						<Button onClick={onClose}>{t("settings.common.cancel")}</Button>
						<Button
							variant="primary"
							disabled={picked.length === 0}
							onClick={() => onPick(picked)}
						>
							<Icons.plus className="w-4 h-4" />
							{t("settings.common.add")}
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
							{t(item.label)}
						</button>
					);
				})}
			</div>

			{!isExtension ? (
				<p className="rounded-xl border border-borderDark bg-canvas px-3 py-6 text-center text-[11px] text-fgSubtle leading-relaxed">
					{t("settings.lock.links.browserOnly")}
				</p>
			) : checking ? (
				<p className="px-3 py-6 text-center text-[11px] text-fgSubtle">
					{t("settings.lock.links.checking")}
				</p>
			) : !granted ? (
				<div className="flex flex-col items-center gap-2 rounded-xl border border-borderDark bg-canvas px-3 py-6 text-center">
					<Icons.lock className="w-5 h-5 text-fgSubtle" />
					<p className="text-[11px] text-fgSubtle leading-relaxed">
						{t(source.locked)}
					</p>
					<Button onClick={grant}>{t("settings.lock.links.grant")}</Button>
				</div>
			) : (
				<div className="space-y-2">
					<div className="flex items-center gap-2">
						<Input
							value={query}
							placeholder={t(source.search)}
							onChange={(event) => setQuery(event.target.value)}
						/>
						<Button
							onClick={() => refresh(source)}
							title={t("settings.lock.links.reload")}
						>
							<Icons.refresh
								className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
							/>
						</Button>
					</div>

					{mode === "add" && full && (
						<p className="text-[10px] text-amber-300">
							{t("settings.lock.links.limit", { n: toFa(MAX_LINKS) })}
						</p>
					)}

					{rows.length === 0 ? (
						<p className="px-3 py-6 text-center text-[11px] text-fgSubtle">
							{loading
								? t("settings.lock.links.reading")
								: items.length === 0
									? t(source.empty)
									: t("settings.lock.links.noMatch")}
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
											className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-start transition disabled:cursor-not-allowed disabled:opacity-40 ${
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
													{t("settings.lock.links.already")}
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

/* The link list of one Favourite links widget. A row is only written
   once its URL passes `safeUrl`, so a half-typed address never reaches the
   lock screen, and `javascript:` never reaches it at all.

   A row is filled in either way: typed into the two boxes, or picked out of
   the browser's own tab, bookmark and top-site lists through `LinkPicker`.
   An existing row opens the same two boxes in place, with the picker beside
   them, so a wrong address is corrected rather than deleted and retyped.

   Rows are reordered by dragging; the order is the display order on the lock
   screen, so the move is written to the widget props straight away. */
function LinksWidgetEditor({ widget, onChange }) {
	const t = useT();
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
		if (!safe) return toast(t("settings.lock.links.badUrl"), "error");
		// The strip shows nine tiles and keeps its tenth slot for the add-link tile,
		// so a tenth link would be added and never seen.
		if (links.length >= MAX_LINKS)
			return toast(
				t("settings.lock.links.maxToast", { n: toFa(MAX_LINKS) }),
				"error",
			);
		if (takenUrls.includes(safe))
			return toast(t("settings.lock.links.duplicate"), "error");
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
		toast(
			t("settings.lock.links.addedCount", {
				count: Math.min(fresh.length, remaining),
				n: toFa(Math.min(fresh.length, remaining)),
			}),
		);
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
		if (!safe) return toast(t("settings.lock.links.badUrl"), "error");
		if (links.some((link) => link.id !== editId && link.url === safe))
			return toast(t("settings.lock.links.duplicate"), "error");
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
						{t("settings.lock.links.dragHint")}
					</p>
				)}
				{links.length === 0 ? (
					<p className="text-[10px] text-fgSubtle">
						{t("settings.lock.links.empty")}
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
										<Field label={t("settings.lock.links.nameLabel")}>
											<Input
												value={draft.label}
												maxLength={24}
												onChange={(event) =>
													setDraft({ ...draft, label: event.target.value })
												}
											/>
										</Field>
										<Field label={t("settings.lock.links.urlLabel")}>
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
											{t("settings.common.save")}
										</Button>
										<Button onClick={() => setPicker("edit")}>
											<Icons.bookmark className="w-3.5 h-3.5" />
											{t("settings.lock.links.pickFromBrowser")}
										</Button>
										<Button onClick={cancelEdit}>
											{t("settings.common.cancel")}
										</Button>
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
									<Button
										onClick={() => startEdit(link)}
										title={t("settings.lock.links.edit")}
									>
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
										title={t("settings.lock.links.remove")}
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
					<Field label={t("settings.lock.links.nameLabel")}>
						<Input
							value={label}
							maxLength={24}
							placeholder={t("settings.lock.links.namePlaceholder")}
							onChange={(event) => setLabel(event.target.value)}
						/>
					</Field>
					<Field label={t("settings.lock.links.urlLabel")}>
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
						{t("settings.common.add")}
					</Button>
					<Button
						onClick={() => setPicker("add")}
						disabled={remaining <= 0}
						title={t("settings.lock.links.pickFromBrowserHint")}
					>
						<Icons.bookmark className="w-4 h-4" />
						{t("settings.lock.links.pickFromBrowser")}
					</Button>
				</div>
				{remaining <= 0 && (
					<p className="text-[10px] text-amber-300">
						{t("settings.lock.links.full")}
					</p>
				)}
				<p className="text-[10px] text-fgSubtle leading-relaxed">
					{t("settings.lock.links.faviconNote")}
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
	const t = useT();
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
			toast(t("settings.appearance.font.accessDenied"), "error");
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
			label={t("settings.appearance.font.label")}
			hint={t("settings.appearance.font.hint")}
		>
			<div className="space-y-2.5">
				<Switch
					label={t("settings.appearance.font.persianOnly")}
					checked={persianOnly}
					onChange={setPersianOnly}
				/>

				{!full && canQueryLocalFonts() && (
					<div className="flex items-center gap-2 rounded-xl border border-borderDark bg-elevated/60 px-3 py-2.5">
						<span className="flex-1 text-[10px] text-fgMuted leading-relaxed">
							{t("settings.appearance.font.grantNote")}
						</span>
						<Button onClick={grantAccess}>
							{t("settings.lock.links.grant")}
						</Button>
					</div>
				)}

				<Input
					value={query}
					placeholder={t("settings.appearance.font.searchPlaceholder")}
					onChange={(event) => setQuery(event.target.value)}
				/>

				<div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto pe-1">
					{missing && (
						<button
							type="button"
							aria-pressed="true"
							style={{ fontFamily: appFontCss(value) }}
							className="rounded-xl px-3 py-2.5 text-start transition bg-surface ring-2 ring-primary border border-primary"
						>
							<span className="block text-xs truncate text-fg font-bold">
								{value}
							</span>
							<span className="block text-[10px] text-fgSubtle truncate mt-0.5">
								{t("settings.appearance.font.unknown")}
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
								className={`rounded-xl px-3 py-2.5 text-start transition bg-surface ${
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
									{font.persian
										? t("settings.appearance.font.sample")
										: "Sample 123"}
								</span>
							</button>
						);
					})}
					{!shown.length && (
						<p className="col-span-full py-6 text-center text-[11px] text-fgSubtle">
							{t("settings.appearance.font.none")}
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

function LanguagePicker() {
	const { t, locale, setLocale } = useI18n();
	return (
		<fieldset className="block space-y-1.5">
			<legend className="block text-xs text-fgMuted">
				{t("settings.language.label")}
			</legend>
			<div className="flex flex-wrap gap-2">
				{Object.entries(LOCALES).map(([code, info]) => {
					const on = locale === code;
					return (
						<button
							key={code}
							type="button"
							lang={code}
							dir={info.dir}
							onClick={() => setLocale(code)}
							aria-pressed={on}
							className={`px-4 py-2 rounded-xl text-sm transition ${
								on
									? "ring-2 ring-primary border border-primary text-fg font-bold"
									: "border border-borderDark text-fgBody hover:border-fgSubtle"
							}`}
						>
							{info.nativeLabel}
						</button>
					);
				})}
			</div>
			<p className="text-[11px] text-fgSubtle">{t("settings.language.hint")}</p>
		</fieldset>
	);
}

function AppearanceSection({ s, setSettings }) {
	const { t, locale } = useI18n();
	return (
		<SectionCard dot="bg-emerald-400" title={t("settings.appearance.title")}>
			<LanguagePicker />
			{/* A plain <div>, not <Field>: that renders a <label>, and a label with
			    no `for` targets its first labelable child — so hovering any theme
			    button also hovered (and clicking could activate) the first one. */}
			<fieldset className="block space-y-1.5">
				<legend className="block text-xs text-fgMuted">
					{t("settings.appearance.colorTheme")}
				</legend>
				<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
					{THEMES.map((theme) => {
						const on = s.theme === theme.key;
						return (
							<button
								key={theme.key}
								type="button"
								onClick={() => setSettings({ theme: theme.key })}
								aria-pressed={on}
								className={`rounded-xl overflow-hidden text-start transition ${
									on
										? "ring-2 ring-primary border border-primary"
										: "border border-borderDark hover:border-fgSubtle"
								}`}
							>
								<ThemeThumb swatch={theme.swatch} />
								<span className="flex items-center justify-between gap-1 px-2.5 py-1.5 bg-surface">
									<span
										className={`text-[11px] truncate ${on ? "text-fg font-bold" : "text-fgBody"}`}
									>
										{theme.label}
									</span>
									<span className="text-[9px] text-fgSubtle shrink-0">
										{theme.mode}
									</span>
								</span>
							</button>
						);
					})}
				</div>
			</fieldset>

			<Field
				label={t("settings.appearance.displayName.label")}
				hint={t("settings.appearance.displayName.hint")}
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
					label={t("settings.appearance.focusMode.label")}
					hint={t("settings.appearance.focusMode.hint")}
					checked={s.focusMode}
					onChange={(v) => setSettings({ focusMode: v })}
				/>
				{locale === "fa" && (
					<Switch
						label={t("settings.appearance.faDigits.label")}
						hint={t("settings.appearance.faDigits.hint")}
						checked={s.faDigits}
						onChange={(v) => setSettings({ faDigits: v })}
					/>
				)}
				<Switch
					label={t("settings.appearance.autoProbe.label")}
					hint={t("settings.appearance.autoProbe.hint")}
					checked={s.autoProbePorts}
					onChange={(v) => setSettings({ autoProbePorts: v })}
				/>
			</div>
		</SectionCard>
	);
}

/* The two side columns: `start` is the inline-start edge (right in RTL, left
   in LTR), `end` the opposite one. */
const DASHBOARD_COLUMNS = [
	{ side: "start", labelKey: "settings.dashboard.columns.start" },
	{ side: "end", labelKey: "settings.dashboard.columns.end" },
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
	const t = useT();
	const layout = normalizeDashboard(s.dashboard);
	const save = (next) => setSettings({ dashboard: next });
	const hidden = hiddenCards(layout);

	return (
		<SectionCard dot="bg-teal-400" title={t("settings.dashboard.title")}>
			<div className="grid grid-cols-1 md:grid-cols-[1fr_minmax(6rem,0.8fr)_1fr] gap-3">
				{DASHBOARD_COLUMNS.map(({ side, labelKey }, column) => {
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
							<div className="text-[11px] text-fgMuted px-1">{t(labelKey)}</div>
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
										    first at the inline start, so the arrows point sideways. */}
										<RowAction
											title={t("settings.dashboard.moveStart")}
											disabled={at === 0}
											onClick={() => save(moveCard(layout, card.id, -1))}
										>
											<Icons.chevron className="w-3.5 h-3.5 ltr:rotate-90 rtl:-rotate-90" />
										</RowAction>
										<RowAction
											title={t("settings.dashboard.moveEnd")}
											disabled={at === cards.length - 1}
											onClick={() => save(moveCard(layout, card.id, 1))}
										>
											<Icons.chevron className="w-3.5 h-3.5 ltr:-rotate-90 rtl:rotate-90" />
										</RowAction>
										<RowAction
											title={
												other === "start"
													? t("settings.dashboard.toStartColumn")
													: t("settings.dashboard.toEndColumn")
											}
											onClick={() => save(showCard(layout, card.id, other))}
										>
											<Icons.swap className="w-3.5 h-3.5" />
										</RowAction>
										<RowAction
											title={t("settings.dashboard.hide")}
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
									{t("settings.dashboard.emptyColumn")}
								</p>
							)}
						</div>
					);
				})}
				<div className="hidden md:flex md:order-2 rounded-xl bg-emerald-500/5 border border-emerald-500/25 items-center justify-center text-[11px] text-fgMuted text-center p-3">
					{t("settings.dashboard.heroStandIn")}
				</div>
			</div>

			<div className="space-y-2">
				<div className="text-xs text-fgMuted">
					{t("settings.dashboard.hiddenCards")}
				</div>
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
										{t("settings.dashboard.addStart")}
									</Button>
									<Button
										className="px-2 py-1 text-[11px]"
										onClick={() => save(showCard(layout, info.id, "end"))}
									>
										<Icons.plus className="w-3 h-3" />
										{t("settings.dashboard.addEnd")}
									</Button>
								</div>
							);
						})}
					</div>
				) : (
					<p className="text-[11px] text-fgSubtle">
						{t("settings.dashboard.allShown")}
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
	const t = useT();
	const hero = normalizeHero(s.dashboardHero);
	const save = (next) => setSettings({ dashboardHero: next });
	const patch = (fields) => save({ ...hero, ...fields });

	return (
		<SectionCard dot="bg-emerald-400" title={t("settings.hero.title")}>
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
				<div className="text-xs text-fgMuted">
					{t("settings.hero.gradients")}
				</div>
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
								aria-label={t("settings.hero.gradientColor", {
									n: toFa(i + 1),
								})}
								onChange={(e) => save(setHeroBlob(hero, i, e.target.value))}
								className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0"
							/>
							<RowAction
								title={t("settings.hero.removeGradient")}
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
						{t("settings.hero.addGradient", {
							n: toFa(hero.colors.length),
							max: toFa(HERO_BLOBS.max),
						})}
					</Button>
				</div>

				<div className="grid gap-4 sm:grid-cols-3">
					<HeroSlider
						label={t("settings.hero.speed")}
						suffix={` ${t("settings.hero.secondsSuffix")}`}
						value={hero.speed}
						range={HERO_SPEED}
						onChange={(v) => patch({ speed: v })}
					/>
					<HeroSlider
						label={t("settings.hero.blur")}
						suffix="px"
						value={hero.blur}
						range={HERO_BLUR}
						onChange={(v) => patch({ blur: v })}
					/>
					<HeroSlider
						label={t("settings.hero.intensity")}
						suffix={t("settings.common.percent")}
						value={hero.intensity}
						range={HERO_INTENSITY}
						onChange={(v) => patch({ intensity: v })}
					/>
				</div>
				<p className="text-[11px] text-fgSubtle">
					{t("settings.hero.speedNote")}
				</p>
			</div>

			<div>
				<Button
					className="px-2.5 py-1 text-[11px]"
					onClick={() => save(defaultHero())}
				>
					{t("settings.hero.reset")}
				</Button>
			</div>
		</SectionCard>
	);
}

function FontSection({ s, setSettings }) {
	const t = useT();
	return (
		<SectionCard dot="bg-sky-400" title={t("settings.fontSection.title")}>
			<FontPicker value={s.appFont} setSettings={setSettings} />
		</SectionCard>
	);
}

function PomodoroSection({ s, state, replaceAll, setSettings }) {
	const t = useT();
	const toast = useToast();

	const setPomodoro = (key, value) => {
		const minutes = Math.min(180, Math.max(1, Number(value) || 1));
		setSettings({ pomodoro: { ...s.pomodoro, [key]: minutes } });
	};

	return (
		<SectionCard dot="bg-amber-400" title={t("settings.pomodoro.title")}>
			<div className="grid grid-cols-3 gap-3">
				{[
					["focus", t("settings.pomodoro.focus")],
					["short", t("settings.pomodoro.short")],
					["long", t("settings.pomodoro.long")],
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
				<span>{t("settings.pomodoro.totalLabel")}</span>
				<span className="  text-brand">
					{t("settings.pomodoro.totals", {
						sessions: toFa(state.stats.pomodoroSessions),
						minutes: toFa(state.stats.focusMinutes),
					})}
				</span>
			</div>
			<Button
				variant="subtle"
				className="w-full"
				onClick={() => {
					replaceAll({ ...state, stats: defaultState().stats });
					toast(t("settings.pomodoro.resetDone"));
				}}
			>
				{t("settings.pomodoro.reset")}
			</Button>
		</SectionCard>
	);
}

function SchedulesSection({ s, setSettings }) {
	const t = useT();
	// `||` rather than `??`: a backup written before this setting existed can
	// carry an explicit null, which would otherwise reach the number inputs.
	const dueDefault =
		s.dueAlertDefault || defaultState().settings.dueAlertDefault;

	const setDueDefault = (key, value, min, max) => {
		const n = Math.min(max, Math.max(min, Math.round(Number(value) || 0)));
		setSettings({ dueAlertDefault: { ...dueDefault, [key]: n } });
	};

	return (
		<SectionCard dot="bg-rose-400" title={t("settings.schedules.title")}>
			<Field
				label={t("settings.schedules.currency.label")}
				hint={t("settings.schedules.currency.hint")}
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
				<Field label={t("settings.schedules.defaultAlert")}>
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
				<Field label={t("settings.schedules.hour")}>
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
				<Field label={t("settings.schedules.minute")}>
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
				{t("settings.schedules.note")}
			</p>
		</SectionCard>
	);
}

function HotkeysSection() {
	const t = useT();
	return (
		<SectionCard dot="bg-indigo-400" title={t("settings.hotkeys.title")}>
			<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
				{/* Mirrors the `key` field of TABS in App.jsx; keep the two in step. */}
				{[
					["1", t("settings.hotkeys.dashboard")],
					["2", t("settings.pomodoro.focus")],
					["3", t("settings.hotkeys.notes")],
					["4", t("settings.hotkeys.tools")],
					["5", t("settings.hotkeys.schedules")],
					["6", t("settings.hotkeys.tabs")],
					["7", t("settings.hotkeys.settings")],
					["Esc", t("settings.hotkeys.close")],
				].map(([key, label]) => (
					<div
						key={key}
						className="p-2 rounded-lg bg-surface border border-borderDark text-center text-fgBody"
					>
						<kbd className="  text-brand">{toFa(key)}</kbd> {label}
					</div>
				))}
			</div>
		</SectionCard>
	);
}

/* Contact rows. `copy` is the raw value put on the clipboard — the label may be
   shaped for reading (Persian digits, say) while the copy stays dialable. */
const CONTACTS = [
	{
		id: "telegram",
		icon: Icons.telegram,
		labelKey: "settings.about.contacts.telegram",
		value: "@he_tlg",
		copy: "he_tlg",
		href: "https://t.me/he_tlg",
	},
	{
		id: "phone",
		icon: Icons.phone,
		labelKey: "settings.about.contacts.phone",
		value: "09193137090",
		copy: "09193137090",
		href: "tel:+989193137090",
	},
	{
		id: "email",
		icon: Icons.mail,
		labelKey: "settings.about.contacts.email",
		value: "h.esmaeili@gmail.com",
		copy: "h.esmaeili@gmail.com",
		href: "mailto:h.esmaeili@gmail.com",
	},
];

function AboutSection() {
	const t = useT();
	const toast = useToast();

	return (
		<SectionCard dot="bg-violet-400" title={t("settings.about.title")}>
			<div className="flex flex-col sm:flex-row sm:items-center gap-4">
				{/* `public/` is copied to the extension root, so the path is relative
				    to index.html — the same form `base: "./"` builds for. */}
				{/* The cut-out copy, so the logo's white page does not show as a
				    block on a dark theme. */}
				<img
					src="images/H_M_S-transparent.png"
					alt={t("settings.about.logoAlt")}
					className="h-24 w-auto shrink-0 self-center sm:self-start"
				/>
				<p className="text-xs text-fgBody leading-relaxed">
					{t("settings.about.text")}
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
									{t(item.labelKey)}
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
								title={t("settings.about.copy")}
								aria-label={t("settings.about.copyLabel", {
									label: t(item.labelKey),
								})}
								className="shrink-0 rounded-lg p-1.5 text-fgMuted transition hover:bg-elevated hover:text-fg"
								onClick={async () => {
									if (await copyToClipboard(item.copy))
										toast(
											t("settings.about.copied", { label: t(item.labelKey) }),
										);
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
	const t = useT();
	const { resetAll: resetTasks } = useTasks();
	const { resetAll: resetSchedules } = useSchedules();
	const toast = useToast();
	const [resetOpen, setResetOpen] = useState(false);

	return (
		<>
			<div className="bg-rose-500/5 border border-rose-500/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
				<div>
					<h3 className="text-sm font-bold text-dangerSoft">
						{t("settings.danger.title")}
					</h3>
					<p className="text-[11px] text-fgMuted mt-1">
						{t("settings.danger.text")}
					</p>
				</div>
				<Button
					variant="danger"
					className="shrink-0"
					onClick={() => setResetOpen(true)}
				>
					<Icons.trash className="w-3.5 h-3.5" />
					{t("settings.danger.button")}
				</Button>
			</div>

			<Modal
				open={resetOpen}
				title={t("settings.danger.confirmTitle")}
				onClose={() => setResetOpen(false)}
				footer={
					<>
						<Button onClick={() => setResetOpen(false)}>
							{t("settings.common.cancel")}
						</Button>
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
								toast(t("settings.danger.done"));
							}}
						>
							{t("settings.danger.confirm")}
						</Button>
					</>
				}
			>
				<p className="text-xs text-fgBody leading-relaxed">
					{t("settings.danger.warning")}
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
		labelKey: "settings.sections.appearance.label",
		hintKey: "settings.sections.appearance.hint",
		icon: Icons.grid,
		Panel: AppearanceSection,
	},
	{
		id: "dashboard",
		labelKey: "settings.sections.dashboard.label",
		hintKey: "settings.sections.dashboard.hint",
		// The rail shows icons only, so this cannot repeat `grid` (Appearance).
		icon: Icons.home,
		Panel: DashboardSection,
	},
	{
		id: "font",
		labelKey: "settings.sections.font.label",
		hintKey: "settings.sections.font.hint",
		icon: Icons.pencil,
		Panel: FontSection,
	},
	{
		id: "lock",
		labelKey: "settings.sections.lock.label",
		hintKey: "settings.sections.lock.hint",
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
		labelKey: "settings.sections.widgets.label",
		hintKey: "settings.sections.widgets.hint",
		// The rail shows icons only, so this cannot repeat `grid` (Appearance).
		icon: Icons.bookmark,
		Panel: WidgetsSection,
	},
	{
		id: "pomodoro",
		labelKey: "settings.sections.pomodoro.label",
		hintKey: "settings.sections.pomodoro.hint",
		icon: Icons.timer,
		Panel: PomodoroSection,
	},
	{
		id: "schedules",
		labelKey: "settings.sections.schedules.label",
		hintKey: "settings.sections.schedules.hint",
		icon: Icons.calendar,
		Panel: SchedulesSection,
	},
	{
		id: "permissions",
		labelKey: "settings.sections.permissions.label",
		hintKey: "settings.sections.permissions.hint",
		icon: Icons.shield,
		Panel: PermissionsCard,
	},
	{
		id: "backup",
		labelKey: "settings.sections.backup.label",
		hintKey: "settings.sections.backup.hint",
		icon: Icons.disk,
		Panel: StorageSection,
	},
	{
		id: "hotkeys",
		labelKey: "settings.sections.hotkeys.label",
		hintKey: "settings.sections.hotkeys.hint",
		icon: Icons.bolt,
		Panel: HotkeysSection,
	},
	{
		id: "about",
		labelKey: "settings.sections.about.label",
		hintKey: "settings.sections.about.hint",
		icon: Icons.info,
		Panel: AboutSection,
	},
	{
		id: "danger",
		labelKey: "settings.sections.danger.label",
		hintKey: "settings.sections.danger.hint",
		icon: Icons.trash,
		Panel: DangerSection,
		danger: true,
	},
];

const SECTION_IDS = SECTIONS.map((item) => item.id);

/* ------------------------------------------------------------------ tab -- */

export default function Settings() {
	const t = useT();
	const { state, setSettings, replaceAll } = useStore();
	const s = state.settings;
	// The chosen category is persisted, so reopening Settings or refreshing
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
			{/* The rail: the same pill nav as the header, stood on end. The
			    row's first item is at the inline start, so the rail lands there.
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
				aria-label={t("settings.sections.navLabel")}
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
							title={`${t(item.labelKey)} — ${t(item.hintKey)}`}
							aria-label={t(item.labelKey)}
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
							<span className="lg:hidden 2xl:inline">{t(item.labelKey)}</span>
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
						title={t("settings.sections.header", {
							section: t(current.labelKey),
						})}
						subtitle={t(current.hintKey)}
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
