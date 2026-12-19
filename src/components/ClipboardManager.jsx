import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n/react";
import { isExtension, requestPermission } from "../lib/browser";
import {
	clipKey,
	clipPreview,
	clipShape,
	MAX_ONE_CLIP_BYTES,
	pruneClips,
	visibleClips,
} from "../lib/clipboard";
import { clipboardDb } from "../lib/clipboarddb";
import { toFa } from "../lib/datetime";
import {
	closeImage,
	decodeImage,
	drawToCanvas,
	formatBytes,
	imageSize,
	releaseCanvas,
	safeBaseName,
	validateImage,
} from "../lib/imagekit";
import { copyToClipboard, nanoId } from "../lib/tools";
import { downloadBlob } from "../lib/zipstore";
import { useStore } from "../store";
import {
	Button,
	Card,
	CardHead,
	Icons,
	Input,
	Textarea,
	useStickyState,
	useToast,
} from "./ui";

/** Thumbnails are decoded to this box; the full blob is kept separately and
    only touched when the clip is copied or downloaded. */
const THUMB_SIDE = 320;

/** Enough bytes to read a format signature. */
const SNIFF_BYTES = 16;

/** The clipboard write API accepts a narrow set of types, and PNG is the one
    every browser agrees on — anything else is re-encoded on the way out. */
const CLIPBOARD_IMAGE_MIME = "image/png";

const FILTERS = [
	{ key: "all", labelKey: "clipboard.filters.all", icon: Icons.grid },
	{ key: "text", labelKey: "clipboard.filters.text", icon: Icons.note },
	{ key: "image", labelKey: "clipboard.filters.image", icon: Icons.image },
	{ key: "pinned", labelKey: "clipboard.filters.pinned", icon: Icons.pin },
];

const FILTER_KEYS = FILTERS.map((f) => f.key);

const num = (v, fa) => (fa ? toFa(String(v)) : String(v));

/** Relative age, which is what a scratch buffer is actually read by — an
    absolute timestamp on a clip from four minutes ago says nothing. */
function ago(timestamp, fa, t) {
	const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
	if (seconds < 60) return t("clipboard.ago.now");
	const minutes = Math.round(seconds / 60);
	if (minutes < 60)
		return t("clipboard.ago.minutes", { count: minutes, n: num(minutes, fa) });
	const hours = Math.round(minutes / 60);
	if (hours < 24)
		return t("clipboard.ago.hours", { count: hours, n: num(hours, fa) });
	const days = Math.round(hours / 24);
	return t("clipboard.ago.days", { count: days, n: num(days, fa) });
}

/* ----------------------------------------------------------------- card -- */

function ClipCard({ clip, index, fa, t, onCopy, onPin, onRemove, onDownload }) {
	const isImage = clip.kind === "image";
	const label = isImage
		? t("clipboard.card.imageLabel", { name: clip.name })
		: clipPreview(clip.text, 60) || t("clipboard.card.emptyText");

	return (
		<motion.li
			layout
			initial={{ opacity: 0, y: 6 }}
			animate={{ opacity: 1, y: 0 }}
			exit={{ opacity: 0, scale: 0.97 }}
			transition={{ duration: 0.16 }}
			className={`group relative flex flex-col rounded-2xl border bg-surface overflow-hidden transition ${
				clip.pinned
					? "border-emerald-500/40 shadow-[0_0_0_1px_rgba(16,185,129,0.15)]"
					: "border-borderDark hover:border-emerald-500/30"
			}`}
		>
			{/* The card's body is itself the copy button: the primary action of a
			    clipboard entry is "put this back on the clipboard", so it gets the
			    whole surface and the only tab stop in the card body. The action
			    buttons below are siblings, never nested inside it. */}
			<button
				type="button"
				data-clip-primary={index}
				onClick={() => onCopy(clip)}
				aria-label={t("clipboard.card.copyLabel", { label })}
				className="text-start p-3 pb-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
			>
				<span className="flex items-center gap-1.5 mb-2">
					<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-elevated text-fgMuted border border-borderDark">
						{isImage ? (
							<Icons.image className="w-3 h-3" />
						) : (
							<Icons.note className="w-3 h-3" />
						)}
						{isImage ? t("clipboard.card.image") : clipShape(clip.text)}
					</span>
					{clip.pinned && (
						<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-brand border border-emerald-500/30">
							<Icons.pin className="w-3 h-3" />
							{t("clipboard.card.pin")}
						</span>
					)}
					<span className="ms-auto text-[10px] text-fgSubtle">
						{ago(clip.createdAt, fa, t)}
					</span>
				</span>

				{isImage ? (
					<span className="block rounded-xl overflow-hidden bg-canvas border border-borderDark">
						{clip.thumbUrl ? (
							<img
								src={clip.thumbUrl}
								alt=""
								className="w-full h-28 object-contain"
							/>
						) : (
							<span className="block w-full h-28" />
						)}
					</span>
				) : (
					<span
						className="block text-xs text-fgBody leading-relaxed line-clamp-3 whitespace-pre-wrap break-words"
						dir="auto"
					>
						{clipPreview(clip.text, 220)}
					</span>
				)}

				<span className="block text-[10px] text-fgSubtle mt-2" dir="ltr">
					{isImage
						? `${num(clip.width, fa)}×${num(clip.height, fa)} • ${formatBytes(clip.size)}`
						: formatBytes(clip.size)}
				</span>
			</button>

			<div className="flex items-center gap-1 px-2 pb-2">
				<button
					type="button"
					onClick={() => onPin(clip)}
					aria-pressed={Boolean(clip.pinned)}
					aria-label={t(
						clip.pinned
							? "clipboard.card.unpinLabel"
							: "clipboard.card.pinLabel",
						{ label },
					)}
					className={`p-1.5 rounded-lg transition ${
						clip.pinned
							? "bg-emerald-500/15 text-brand"
							: "bg-elevated text-fgMuted hover:text-fgBody"
					}`}
				>
					<Icons.pin className="w-3.5 h-3.5" />
				</button>
				{isImage && (
					<button
						type="button"
						onClick={() => onDownload(clip)}
						aria-label={t("clipboard.card.downloadLabel", { label })}
						className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-fgBody transition"
					>
						<Icons.download className="w-3.5 h-3.5" />
					</button>
				)}
				<button
					type="button"
					onClick={() => onRemove(clip)}
					aria-label={t("clipboard.card.removeLabel", { label })}
					className="ms-auto p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-danger transition"
				>
					<Icons.trash className="w-3.5 h-3.5" />
				</button>
			</div>
		</motion.li>
	);
}

/* ----------------------------------------------------------------- tool -- */

export default function ClipboardManager() {
	const { state } = useStore();
	const { t, isRtl } = useI18n();
	const toast = useToast();
	const fa = state.settings.faDigits;

	const [clips, setClips] = useState([]);
	const [loaded, setLoaded] = useState(false);
	const [filter, setFilter] = useStickyState(
		"clipboard:filter",
		"all",
		FILTER_KEYS,
	);
	const [query, setQuery] = useState("");
	const [draft, setDraft] = useState("");
	const [notice, setNotice] = useState("");
	const [over, setOver] = useState(false);

	// Announced to a screen reader after an action that has no visual anchor —
	// a copy leaves the page looking exactly as it did.
	const [live, setLive] = useState("");

	const listRef = useRef(null);
	const urlsRef = useRef(new Map());

	/** Thumbnail URLs are minted per clip id and released when that clip goes,
	    so the page never holds a URL for a row that no longer exists. */
	const urlFor = useCallback((id, blob) => {
		const known = urlsRef.current.get(id);
		if (known) return known;
		const url = URL.createObjectURL(blob);
		urlsRef.current.set(id, url);
		return url;
	}, []);

	const forgetUrl = useCallback((id) => {
		const url = urlsRef.current.get(id);
		if (!url) return;
		URL.revokeObjectURL(url);
		urlsRef.current.delete(id);
	}, []);

	useEffect(
		() => () => {
			for (const url of urlsRef.current.values()) URL.revokeObjectURL(url);
			urlsRef.current.clear();
		},
		[],
	);

	/* ------------------------------------------------------------- load -- */

	// biome-ignore lint/correctness/useExhaustiveDependencies: load once; `t` is only used for an error message and must not trigger a reload on language change
	useEffect(() => {
		let alive = true;
		(async () => {
			try {
				const rows = await clipboardDb.load();
				if (!alive) return;
				// A history that grew past its ceiling in a previous session is
				// trimmed on the way in rather than left to grow further.
				const { keep, drop } = pruneClips(rows);
				if (drop.length) clipboardDb.removeMany(drop.map((clip) => clip.id));
				setClips(keep);
			} catch {
				if (alive) setNotice(t("clipboard.notices.loadFailed"));
			} finally {
				if (alive) setLoaded(true);
			}
		})();
		return () => {
			alive = false;
		};
	}, []);

	/* ------------------------------------------------------------ write -- */

	/** Adds a clip, replacing an identical one rather than duplicating it, and
	    prunes whatever the new row pushed over the ceiling. */
	const addClip = useCallback(
		async (clip) => {
			const key = clip.key;
			let dropped = [];
			setClips((prev) => {
				const without = prev.filter((row) => row.key !== key);
				const { keep, drop } = pruneClips([clip, ...without]);
				dropped = drop;
				return keep;
			});
			try {
				await clipboardDb.put(clip);
				if (dropped.length)
					await clipboardDb.removeMany(dropped.map((item) => item.id));
			} catch {
				setNotice(t("clipboard.notices.saveFailed"));
			}
			return clip;
		},
		[t],
	);

	const addText = useCallback(
		async (text, { silent = false } = {}) => {
			const value = String(text ?? "");
			if (!value.trim()) return false;
			const size = new Blob([value]).size;
			if (size > MAX_ONE_CLIP_BYTES) {
				setNotice(t("clipboard.notices.textTooLarge"));
				return false;
			}
			const clip = {
				id: nanoId(),
				kind: "text",
				text: value,
				name: clipPreview(value, 40),
				size,
				createdAt: Date.now(),
				pinned: false,
			};
			clip.key = clipKey(clip);
			await addClip(clip);
			if (!silent) {
				toast(t("clipboard.toasts.textAdded"));
				setLive(t("clipboard.toasts.textAdded"));
			}
			return true;
		},
		[addClip, toast, t],
	);

	const addImage = useCallback(
		async (blob, name = "clipboard.png") => {
			if (blob.size > MAX_ONE_CLIP_BYTES) {
				setNotice(t("clipboard.notices.imageTooLarge"));
				return false;
			}
			const head = new Uint8Array(
				await blob.slice(0, SNIFF_BYTES).arrayBuffer(),
			);
			// The signature decides what this is, not the name it arrived under.
			const verdict = validateImage({
				name,
				size: blob.size,
				bytes: head,
				declared: blob.type,
			});
			if (!verdict.ok) {
				setNotice(`${name}: ${verdict.reason}`);
				return false;
			}

			let source = null;
			let canvas = null;
			try {
				source = await decodeImage(blob);
				const { width, height } = imageSize(source);
				const scale = Math.min(1, THUMB_SIDE / Math.max(width, height));
				canvas = drawToCanvas({
					source,
					width: Math.max(1, Math.round(width * scale)),
					height: Math.max(1, Math.round(height * scale)),
				});
				const thumb = await new Promise((resolve) =>
					canvas.toBlob(resolve, "image/webp", 0.75),
				);
				const bytes = new Uint8Array(await blob.arrayBuffer());
				const clip = {
					id: nanoId(),
					kind: "image",
					blob,
					thumb: thumb ?? blob,
					mime: verdict.mime,
					name,
					width,
					height,
					size: blob.size,
					createdAt: Date.now(),
					pinned: false,
				};
				clip.key = clipKey({ ...clip, bytes });
				await addClip(clip);
				setLive(t("clipboard.toasts.imageAdded"));
				return true;
			} catch {
				setNotice(t("clipboard.notices.decodeFailed", { name }));
				return false;
			} finally {
				releaseCanvas(canvas);
				closeImage(source);
			}
		},
		[addClip, t],
	);

	/* ------------------------------------------------------------ input -- */

	const takeFiles = useCallback(
		async (files) => {
			let added = 0;
			for (const file of files) {
				if (await addImage(file, file.name || "clipboard.png")) added++;
			}
			if (added)
				toast(
					t("clipboard.toasts.imagesAdded", {
						count: added,
						n: num(added, fa),
					}),
				);
		},
		[addImage, toast, fa, t],
	);

	// A paste anywhere in the tool is captured, which is the one input path
	// that needs no permission at all. Text pasted into a field the user is
	// typing in is left alone — only images are taken unconditionally, since
	// an image has nowhere else to land here.
	useEffect(() => {
		const onPaste = (event) => {
			const data = event.clipboardData;
			if (!data) return;
			const files = Array.from(data.files ?? []).filter((file) =>
				file.type.startsWith("image/"),
			);
			if (files.length) {
				event.preventDefault();
				takeFiles(files);
				return;
			}
			const target = event.target;
			const editable =
				target instanceof HTMLElement &&
				(target.isContentEditable ||
					target.tagName === "INPUT" ||
					target.tagName === "TEXTAREA");
			if (editable) return;
			const text = data.getData("text/plain");
			if (text) addText(text);
		};
		document.addEventListener("paste", onPaste);
		return () => document.removeEventListener("paste", onPaste);
	}, [takeFiles, addText]);

	/** The explicit read button. `navigator.clipboard.read()` needs both focus
	    and permission and is refused outright in some setups, so the paste path
	    above stays the documented one and this is the convenience. */
	const readClipboard = async () => {
		// Asked for first and with nothing awaited before it: Chrome only grants
		// an optional permission from inside the click that asked for it, and an
		// earlier `await` would have spent the gesture. Already granted, or not
		// an extension at all, and this is a no-op that resolves immediately.
		if (isExtension)
			await requestPermission({ permissions: ["clipboardRead"] }).catch(
				() => false,
			);
		try {
			if (!navigator.clipboard?.read) throw new Error("unsupported");
			const items = await navigator.clipboard.read();
			let added = 0;
			for (const item of items) {
				const imageType = item.types.find((type) => type.startsWith("image/"));
				if (imageType) {
					const blob = await item.getType(imageType);
					if (await addImage(blob, `clipboard-${Date.now()}.png`)) added++;
					continue;
				}
				if (item.types.includes("text/plain")) {
					const text = await (await item.getType("text/plain")).text();
					if (await addText(text, { silent: true })) added++;
				}
			}
			if (added) {
				toast(
					t("clipboard.toasts.itemsRead", { count: added, n: num(added, fa) }),
				);
				setNotice("");
			} else setNotice(t("clipboard.notices.nothingToRead"));
		} catch {
			setNotice(t("clipboard.notices.readDenied"));
		}
	};

	/* ---------------------------------------------------------- actions -- */

	const copyClip = useCallback(
		async (clip) => {
			if (clip.kind === "text") {
				const ok = await copyToClipboard(clip.text);
				toast(
					t(ok ? "clipboard.toasts.textCopied" : "clipboard.toasts.copyFailed"),
				);
				setLive(
					t(ok ? "clipboard.live.textCopied" : "clipboard.toasts.copyFailed"),
				);
				return;
			}
			try {
				if (!navigator.clipboard?.write || typeof ClipboardItem !== "function")
					throw new Error("unsupported");
				// Only PNG is accepted by every browser's clipboard writer, so a
				// WebP or JPEG clip is re-encoded on the way out.
				let blob = clip.blob;
				if (blob.type !== CLIPBOARD_IMAGE_MIME) {
					let source = null;
					let canvas = null;
					try {
						source = await decodeImage(blob);
						const { width, height } = imageSize(source);
						canvas = drawToCanvas({ source, width, height });
						blob = await new Promise((resolve) =>
							canvas.toBlob(resolve, CLIPBOARD_IMAGE_MIME),
						);
					} finally {
						releaseCanvas(canvas);
						closeImage(source);
					}
				}
				await navigator.clipboard.write([
					new ClipboardItem({ [CLIPBOARD_IMAGE_MIME]: blob }),
				]);
				toast(t("clipboard.toasts.imageCopied"));
				setLive(t("clipboard.live.imageCopied"));
			} catch {
				setNotice(t("clipboard.notices.imageCopyDenied"));
				setLive(t("clipboard.live.imageCopyFailed"));
			}
		},
		[toast, t],
	);

	const togglePin = useCallback(async (clip) => {
		const next = { ...clip, pinned: !clip.pinned };
		setClips((prev) => prev.map((row) => (row.id === clip.id ? next : row)));
		// `clips` never carries the derived `thumbUrl`; only the rendered rows do.
		await clipboardDb.put(next);
	}, []);

	const removeClip = useCallback(
		async (clip) => {
			setClips((prev) => prev.filter((row) => row.id !== clip.id));
			forgetUrl(clip.id);
			await clipboardDb.remove(clip.id);
			setLive(t("clipboard.live.removed"));
		},
		[forgetUrl, t],
	);

	const downloadClip = useCallback((clip) => {
		const ext = (clip.mime ?? "image/png").split("/")[1] ?? "png";
		downloadBlob(clip.blob, `${safeBaseName(clip.name)}.${ext}`);
	}, []);

	const clearLoose = async () => {
		const doomed = clips.filter((clip) => !clip.pinned);
		if (!doomed.length) return;
		setClips((prev) => prev.filter((clip) => clip.pinned));
		for (const clip of doomed) forgetUrl(clip.id);
		await clipboardDb.removeMany(doomed.map((clip) => clip.id));
		toast(
			t("clipboard.toasts.cleared", {
				count: doomed.length,
				n: num(doomed.length, fa),
			}),
		);
		setLive(t("clipboard.live.cleared"));
	};

	/* -------------------------------------------------------- keyboard -- */

	const shown = useMemo(
		() => visibleClips(clips, { kind: filter, query }),
		[clips, filter, query],
	);

	/**
	 * Arrow keys walk the cards, Delete removes the focused one and P pins it.
	 *
	 * Focus itself is what moves — each card's body is a real button, so Enter
	 * and Space already copy without any handling here, and a screen reader
	 * reads the card it lands on. In a right-to-left layout the horizontal
	 * arrows are mirrored: ArrowLeft advances there, ArrowRight otherwise.
	 */
	const onListKeyDown = (event) => {
		const buttons = Array.from(
			listRef.current?.querySelectorAll("[data-clip-primary]") ?? [],
		);
		if (!buttons.length) return;
		// Focus always sits on a card's own button, so its index in that list is
		// the index of the clip the keystroke is about.
		const at = buttons.indexOf(document.activeElement);
		const forwardKey = isRtl ? "ArrowLeft" : "ArrowRight";
		const backKey = isRtl ? "ArrowRight" : "ArrowLeft";
		const focusAt = (index) => {
			event.preventDefault();
			buttons[Math.max(0, Math.min(buttons.length - 1, index))]?.focus();
		};

		switch (event.key) {
			case "ArrowDown":
			case forwardKey:
				focusAt(at < 0 ? 0 : at + 1);
				break;
			case "ArrowUp":
			case backKey:
				focusAt(at < 0 ? 0 : at - 1);
				break;
			case "Home":
				focusAt(0);
				break;
			case "End":
				focusAt(buttons.length - 1);
				break;
			case "Delete":
			case "Backspace": {
				if (at < 0) return;
				event.preventDefault();
				const clip = shown[at];
				if (clip) removeClip(clip);
				break;
			}
			case "p":
			case "P": {
				if (at < 0) return;
				event.preventDefault();
				const clip = shown[at];
				if (clip) togglePin(clip);
				break;
			}
			default:
				break;
		}
	};

	/* --------------------------------------------------------------- ui -- */

	// Thumbnail URLs are derived from the rows that are actually on screen.
	const rows = shown.map((clip) =>
		clip.kind === "image"
			? { ...clip, thumbUrl: urlFor(clip.id, clip.thumb ?? clip.blob) }
			: clip,
	);

	const counts = {
		all: clips.length,
		text: clips.filter((clip) => clip.kind === "text").length,
		image: clips.filter((clip) => clip.kind === "image").length,
		pinned: clips.filter((clip) => clip.pinned).length,
	};
	const totalBytes = clips.reduce((sum, clip) => sum + (clip.size ?? 0), 0);

	return (
		<div className="space-y-6">
			<p aria-live="polite" role="status" className="sr-only">
				{live}
			</p>

			<Card className="p-5 space-y-4">
				<CardHead
					icon={<Icons.clipboard className="w-4 h-4" />}
					title={t("clipboard.add.title")}
					subtitle={t("clipboard.add.subtitle")}
					aside={
						<Button onClick={readClipboard}>
							<Icons.download className="w-3.5 h-3.5" />
							{t("clipboard.add.read")}
						</Button>
					}
				/>

				{/* Drag events have no keyboard equivalent; the textarea and the
				    button beside it are the accessible paths to the same result. */}
				{/* biome-ignore lint/a11y/noStaticElementInteractions: see above */}
				<div
					onDragOver={(e) => {
						e.preventDefault();
						setOver(true);
					}}
					onDragLeave={() => setOver(false)}
					onDrop={(e) => {
						e.preventDefault();
						setOver(false);
						const files = Array.from(e.dataTransfer?.files ?? []).filter(
							(file) => file.type.startsWith("image/"),
						);
						if (files.length) takeFiles(files);
						else {
							const text = e.dataTransfer?.getData("text/plain");
							if (text) addText(text);
						}
					}}
					className={`rounded-2xl border-2 border-dashed p-3 space-y-2 transition ${
						over ? "border-emerald-500 bg-emerald-500/5" : "border-borderDark"
					}`}
				>
					<Textarea
						rows={3}
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						placeholder={t("clipboard.add.placeholder")}
						aria-label={t("clipboard.add.textLabel")}
					/>
					<div className="flex items-center justify-between gap-2">
						<span className="text-[11px] text-fgMuted">
							{t("clipboard.add.summary", {
								count: counts.all,
								n: num(counts.all, fa),
								size: formatBytes(totalBytes),
							})}
						</span>
						<Button
							variant="primary"
							disabled={!draft.trim()}
							onClick={async () => {
								if (await addText(draft)) setDraft("");
							}}
						>
							<Icons.plus className="w-3.5 h-3.5" />
							{t("clipboard.add.addText")}
						</Button>
					</div>
				</div>

				{notice && (
					<div className="flex items-start gap-2">
						<p className="flex-1 text-[11px] leading-relaxed px-3 py-2 rounded-xl border text-warn bg-amber-500/10 border-amber-500/20">
							{notice}
						</p>
						<button
							type="button"
							onClick={() => setNotice("")}
							aria-label={t("clipboard.notices.dismiss")}
							className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-fgBody shrink-0"
						>
							<Icons.close className="w-3.5 h-3.5" />
						</button>
					</div>
				)}
			</Card>

			<Card className="p-5 space-y-4">
				<CardHead
					icon={<Icons.grid className="w-4 h-4" />}
					title={t("clipboard.history.title")}
					subtitle={t("clipboard.history.subtitle")}
					aside={
						counts.all > counts.pinned && (
							<Button variant="danger" onClick={clearLoose}>
								<Icons.eraser className="w-3.5 h-3.5" />
								{t("clipboard.history.clearLoose")}
							</Button>
						)
					}
				/>

				<div className="flex flex-col sm:flex-row gap-2">
					<fieldset className="flex gap-1 p-1 rounded-2xl bg-canvas border border-borderDark overflow-x-auto">
						<legend className="sr-only">
							{t("clipboard.history.filterLegend")}
						</legend>
						{FILTERS.map((item) => {
							const on = item.key === filter;
							const Icon = item.icon;
							return (
								<button
									key={item.key}
									type="button"
									onClick={() => setFilter(item.key)}
									aria-pressed={on}
									className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs whitespace-nowrap transition ${
										on
											? "bg-primary text-onPrimary font-bold"
											: "text-fgMuted hover:text-fg hover:bg-elevated"
									}`}
								>
									<Icon className="w-3.5 h-3.5" />
									{t(item.labelKey)}
									<span className="text-[10px] opacity-70">
										{num(counts[item.key], fa)}
									</span>
								</button>
							);
						})}
					</fieldset>
					<Input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder={t("clipboard.history.searchPlaceholder")}
						aria-label={t("clipboard.history.searchLabel")}
						className="flex-1"
					/>
				</div>

				<p className="text-[11px] text-fgMuted" id="clipboard-keys">
					{t("clipboard.history.keys")}
				</p>

				{!loaded ? (
					<p className="text-xs text-fgMuted text-center py-6">
						{t("clipboard.history.loading")}
					</p>
				) : rows.length === 0 ? (
					<p className="text-xs text-fgMuted text-center py-6">
						{counts.all
							? t("clipboard.history.noMatch")
							: t("clipboard.history.empty")}
					</p>
				) : (
					// A plain list, not a listbox: each card holds its own buttons,
					// and `role="option"` may not contain interactive children. The
					// arrow-key handling below gives the same quick traversal.
					<ul
						ref={listRef}
						onKeyDown={onListKeyDown}
						aria-describedby="clipboard-keys"
						aria-label={t("clipboard.history.listLabel")}
						className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 list-none p-0 m-0"
					>
						<AnimatePresence initial={false}>
							{rows.map((clip, index) => (
								<ClipCard
									key={clip.id}
									clip={clip}
									index={index}
									fa={fa}
									t={t}
									onCopy={copyClip}
									onPin={togglePin}
									onRemove={removeClip}
									onDownload={downloadClip}
								/>
							))}
						</AnimatePresence>
					</ul>
				)}
			</Card>
		</div>
	);
}
