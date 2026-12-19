import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../i18n/react";
import { toFa } from "../lib/datetime";
import {
	closeImage,
	decodeImage,
	drawToCanvas,
	encodeCanvas,
	formatBytes,
	imageSize,
	MAX_PIXELS,
	releaseCanvas,
	safeBaseName,
	validateImage,
} from "../lib/imagekit";
import {
	canEmbedJpeg,
	colorSpaceFor,
	layoutPage,
	ORIENTATIONS,
	PAGE_PRESETS,
	pdfBlob,
	pdfName,
	readJpegMeta,
} from "../lib/pdfkit";
import { nanoId } from "../lib/tools";
import { createZip, downloadBlob } from "../lib/zipstore";
import { useStore } from "../store";
import {
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	Select,
	Switch,
	useStickyState,
	useToast,
} from "./ui";

/** Enough bytes to read a format signature — the same sniff the image tools do. */
const SNIFF_BYTES = 16;

/** Thumbnails are decoded to this box and nothing bigger is kept, so a batch of
    large photos does not sit in memory at full resolution. */
const THUMB_SIDE = 120;

const PAGE_KEYS = PAGE_PRESETS.map((p) => p.key);
const ORIENTATION_KEYS = ORIENTATIONS.map((o) => o.key);

const num = (v, fa) => (fa ? toFa(String(v)) : String(v));

const StatusDot = ({ status }) => {
	const tone =
		status === "done"
			? "bg-emerald-400"
			: status === "error"
				? "bg-rose-400"
				: status === "working"
					? "bg-amber-400 animate-pulse"
					: "bg-fgSubtle";
	return <span className={`w-2 h-2 rounded-full shrink-0 ${tone}`} />;
};

const Note = ({ tone = "info", children }) => (
	<p
		className={`text-[11px] leading-relaxed px-3 py-2 rounded-xl border ${
			tone === "warn"
				? "text-warn bg-amber-500/10 border-amber-500/20"
				: tone === "danger"
					? "text-danger bg-rose-500/10 border-rose-500/20"
					: "text-fgMuted bg-canvas border-borderDark"
		}`}
	>
		{children}
	</p>
);

/* ------------------------------------------------------------- dropzone -- */

function Dropzone({ onFiles, disabled }) {
	const t = useT();
	const inputRef = useRef(null);
	const [over, setOver] = useState(false);

	const take = (list) => {
		const files = Array.from(list ?? []);
		if (files.length) onFiles(files);
	};

	return (
		// Drag events have no keyboard equivalent and no ARIA role that accepts
		// them; the inner <button> is the accessible path to the same action.
		// biome-ignore lint/a11y/noStaticElementInteractions: see above
		<div
			onDragOver={(e) => {
				e.preventDefault();
				if (!disabled) setOver(true);
			}}
			onDragLeave={() => setOver(false)}
			onDrop={(e) => {
				e.preventDefault();
				setOver(false);
				if (!disabled) take(e.dataTransfer?.files);
			}}
			className={`rounded-2xl border-2 border-dashed transition ${
				over
					? "border-emerald-500 bg-emerald-500/5"
					: "border-borderDark bg-canvas"
			} ${disabled ? "opacity-50" : ""}`}
		>
			<button
				type="button"
				disabled={disabled}
				onClick={() => inputRef.current?.click()}
				className="w-full flex flex-col items-center justify-center gap-2 px-4 py-7 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed"
			>
				<Icons.upload className="w-6 h-6 text-brand" />
				<span className="text-xs font-semibold text-fgBody">
					{t("imaging.pdf.dropTitle")}
				</span>
				<span className="text-[11px] text-fgMuted">
					{t("imaging.pdf.dropHint")}
				</span>
			</button>
			<input
				ref={inputRef}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif"
				multiple
				className="sr-only"
				onChange={(e) => {
					take(e.target.files);
					// Cleared so picking the same file twice fires `change` again.
					e.target.value = "";
				}}
			/>
		</div>
	);
}

/* ------------------------------------------------------------ file list -- */

function FileRow({ item, index, total, onMove, onRemove, busy, fa }) {
	const t = useT();
	return (
		<div className="flex items-center gap-2.5 p-2 rounded-xl bg-canvas border border-borderDark">
			<span className="w-6 text-center text-[11px] font-bold text-fgMuted shrink-0">
				{num(index + 1, fa)}
			</span>
			{item.thumbUrl ? (
				<img
					src={item.thumbUrl}
					alt=""
					className="w-10 h-10 rounded-lg object-cover bg-elevated shrink-0"
				/>
			) : (
				<span className="w-10 h-10 rounded-lg bg-elevated shrink-0" />
			)}
			<span className="min-w-0 flex-1">
				<span className="flex items-center gap-1.5">
					<StatusDot status={item.status} />
					<span
						className="block truncate text-xs text-fgBody"
						title={item.name}
					>
						{item.name}
					</span>
				</span>
				<span className="block text-[10px] text-fgMuted mt-0.5" dir="ltr">
					{item.width
						? `${num(item.width, fa)}×${num(item.height, fa)} • ${formatBytes(item.size)}`
						: formatBytes(item.size)}
				</span>
				{item.error && (
					<span className="block text-[10px] text-danger mt-0.5">
						{item.error}
					</span>
				)}
			</span>
			<span className="flex items-center gap-1 shrink-0">
				<button
					type="button"
					disabled={busy || index === 0}
					onClick={() => onMove(item.id, -1)}
					aria-label={t("imaging.pdf.moveUp", { name: item.name })}
					className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-fgBody disabled:opacity-30"
				>
					<Icons.chevron className="w-3.5 h-3.5 rotate-180" />
				</button>
				<button
					type="button"
					disabled={busy || index === total - 1}
					onClick={() => onMove(item.id, 1)}
					aria-label={t("imaging.pdf.moveDown", { name: item.name })}
					className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-fgBody disabled:opacity-30"
				>
					<Icons.chevron className="w-3.5 h-3.5" />
				</button>
				<button
					type="button"
					disabled={busy}
					onClick={() => onRemove(item.id)}
					aria-label={t("imaging.pdf.remove", { name: item.name })}
					className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-danger disabled:opacity-30"
				>
					<Icons.close className="w-3.5 h-3.5" />
				</button>
			</span>
		</div>
	);
}

/* ----------------------------------------------------------------- tool -- */

const PANEL_SPRING = { type: "spring", visualDuration: 0.3, bounce: 0.15 };

export default function ImageToPdf() {
	const t = useT();
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;

	// Only the settings persist; the files and their bytes die with the tab.
	const [preset, setPreset] = useStickyState("pdfkit:preset", "a4", PAGE_KEYS);
	const [orientation, setOrientation] = useStickyState(
		"pdfkit:orientation",
		"auto",
		ORIENTATION_KEYS,
	);
	const [margin, setMargin] = useStickyState("pdfkit:margin", "10");
	const [quality, setQuality] = useStickyState("pdfkit:quality", "85");
	const [mode, setMode] = useStickyState("pdfkit:mode", "merge", [
		"merge",
		"split",
	]);
	const [keepJpeg, setKeepJpeg] = useState(true);
	const [upscale, setUpscale] = useState(true);
	const [background, setBackground] = useState("#ffffff");
	const [filename, setFilename] = useState("devtab-images");

	const [items, setItems] = useState([]);
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState({ done: 0, total: 0 });
	const [warning, setWarning] = useState(null);

	const cancelRef = useRef(false);
	const urlsRef = useRef(new Set());

	const trackUrl = useCallback((url) => {
		urlsRef.current.add(url);
		return url;
	}, []);

	const dropUrl = useCallback((url) => {
		if (!url) return;
		urlsRef.current.delete(url);
		URL.revokeObjectURL(url);
	}, []);

	// Every thumbnail URL is released on unmount, so leaving the tab does not
	// leak a batch's worth of blobs.
	useEffect(
		() => () => {
			for (const url of urlsRef.current) URL.revokeObjectURL(url);
			urlsRef.current.clear();
		},
		[],
	);

	const marginMm = Math.min(50, Math.max(0, Number(margin) || 0));
	const quality01 = Math.min(100, Math.max(1, Number(quality) || 85)) / 100;
	const ready = items.filter((item) => item.width > 0);
	const hasFiles = items.length > 0;

	/* ------------------------------------------------------------ import -- */

	const addFiles = async (files) => {
		const accepted = [];
		const rejected = [];

		for (const file of files) {
			// The signature decides, not the extension — see validateImage.
			let bytes = null;
			try {
				bytes = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
			} catch {
				rejected.push(t("imaging.pdf.readFailed", { name: file.name }));
				continue;
			}
			const verdict = validateImage({
				name: file.name,
				size: file.size,
				bytes,
				declared: file.type,
			});
			if (!verdict.ok) {
				rejected.push(`${file.name}: ${verdict.reason}`);
				continue;
			}
			accepted.push({
				id: nanoId(),
				file,
				name: file.name,
				size: file.size,
				mime: verdict.mime,
				width: 0,
				height: 0,
				thumbUrl: null,
				status: "ready",
				error: null,
			});
		}

		if (rejected.length) setWarning(rejected.join(" • "));
		if (!accepted.length) return;

		setItems((prev) => [...prev, ...accepted]);

		// Dimensions and thumbnails are filled in afterwards: a decode per file
		// is slow enough that waiting for it would make the list feel stuck.
		for (const item of accepted) {
			try {
				const source = await decodeImage(item.file);
				const { width, height } = imageSize(source);
				const scale = Math.min(1, THUMB_SIDE / Math.max(width, height));
				const canvas = drawToCanvas({
					source,
					width: Math.max(1, Math.round(width * scale)),
					height: Math.max(1, Math.round(height * scale)),
				});
				const blob = await new Promise((resolve) =>
					canvas.toBlob(resolve, "image/webp", 0.7),
				);
				releaseCanvas(canvas);
				closeImage(source);
				const thumbUrl = blob ? trackUrl(URL.createObjectURL(blob)) : null;
				setItems((prev) =>
					prev.map((row) =>
						row.id === item.id ? { ...row, width, height, thumbUrl } : row,
					),
				);
			} catch {
				setItems((prev) =>
					prev.map((row) =>
						row.id === item.id
							? {
									...row,
									status: "error",
									error: t("imaging.pdf.decodeFailed"),
								}
							: row,
					),
				);
			}
		}
	};

	const removeItem = (id) => {
		setItems((prev) => {
			const target = prev.find((item) => item.id === id);
			if (target) dropUrl(target.thumbUrl);
			return prev.filter((item) => item.id !== id);
		});
	};

	const moveItem = (id, delta) => {
		setItems((prev) => {
			const at = prev.findIndex((item) => item.id === id);
			const to = at + delta;
			if (at < 0 || to < 0 || to >= prev.length) return prev;
			const next = [...prev];
			[next[at], next[to]] = [next[to], next[at]];
			return next;
		});
	};

	const clearAll = () => {
		for (const item of items) dropUrl(item.thumbUrl);
		setItems([]);
		setWarning(null);
	};

	/* ------------------------------------------------------------- render -- */

	/**
	 * Turns one image into the JPEG a PDF page can carry.
	 *
	 * A JPEG that is already baseline 8-bit grey or YCbCr is copied in byte for
	 * byte: no decode, no re-compression, no quality loss, and the page weighs
	 * exactly what the file does. Everything else — PNG, WebP, GIF, BMP, AVIF,
	 * and progressive or CMYK JPEGs — is drawn to a canvas over the chosen
	 * background (JPEG has no alpha, so a transparent source would otherwise
	 * come out black) and encoded at the quality slider's setting.
	 */
	const renderImage = async (item) => {
		if (keepJpeg && item.mime === "image/jpeg") {
			const bytes = new Uint8Array(await item.file.arrayBuffer());
			const meta = readJpegMeta(bytes);
			if (canEmbedJpeg(meta))
				return {
					bytes,
					width: meta.width,
					height: meta.height,
					colorSpace: colorSpaceFor(meta.components),
					reencoded: false,
				};
		}

		let source = null;
		let canvas = null;
		try {
			source = await decodeImage(item.file);
			const { width, height } = imageSize(source);
			// The same pixel ceiling the image tools enforce: one oversized photo
			// should not take the tab down with it.
			const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
			canvas = drawToCanvas({
				source,
				width: Math.max(1, Math.round(width * scale)),
				height: Math.max(1, Math.round(height * scale)),
				background,
			});
			const { blob } = await encodeCanvas(canvas, "image/jpeg", quality01);
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const meta = readJpegMeta(bytes);
			if (!canEmbedJpeg(meta))
				throw new Error(t("imaging.pdf.jpegNotEmbeddable"));
			return {
				bytes,
				width: meta.width,
				height: meta.height,
				colorSpace: colorSpaceFor(meta.components),
				reencoded: true,
			};
		} finally {
			releaseCanvas(canvas);
			closeImage(source);
		}
	};

	const build = async () => {
		if (busy) return; // a second click during a run is ignored, not queued
		if (!ready.length) {
			setWarning(t("imaging.pdf.nothingToConvert"));
			return;
		}

		setBusy(true);
		setWarning(null);
		cancelRef.current = false;
		setProgress({ done: 0, total: ready.length });

		const base = safeBaseName(filename) || "devtab-images";
		const pages = [];
		const singles = [];
		let failures = 0;

		for (const [index, item] of ready.entries()) {
			if (cancelRef.current) break;
			setItems((prev) =>
				prev.map((row) =>
					row.id === item.id ? { ...row, status: "working", error: null } : row,
				),
			);
			// Yields to the renderer so the bar and the per-file status actually
			// paint between files; a tight loop would jump straight to the end.
			await new Promise((resolve) => setTimeout(resolve, 0));

			try {
				const image = await renderImage(item);
				const page = {
					...layoutPage({
						imageWidth: image.width,
						imageHeight: image.height,
						preset,
						orientation,
						marginMm,
						upscale,
					}),
					image,
				};
				if (mode === "merge") pages.push(page);
				else
					singles.push({
						name: `${safeBaseName(item.name)}.pdf`,
						bytes: new Uint8Array(
							await pdfBlob([page], { title: item.name }).arrayBuffer(),
						),
					});
				setItems((prev) =>
					prev.map((row) =>
						row.id === item.id ? { ...row, status: "done", error: null } : row,
					),
				);
			} catch (err) {
				failures++;
				// One failure never stops the batch — the rest still convert.
				setItems((prev) =>
					prev.map((row) =>
						row.id === item.id
							? { ...row, status: "error", error: err.message }
							: row,
					),
				);
			}
			setProgress({ done: index + 1, total: ready.length });
		}

		const cancelled = cancelRef.current;
		setBusy(false);

		if (cancelled) {
			toast(t("imaging.pdf.cancelled"));
			return;
		}

		try {
			if (mode === "merge") {
				if (!pages.length) throw new Error(t("imaging.pdf.noPagesBuilt"));
				downloadBlob(pdfBlob(pages, { title: base }), pdfName(base));
				toast(t("imaging.pdf.mergedDone", { n: num(pages.length, fa) }));
			} else {
				if (!singles.length) throw new Error(t("imaging.pdf.noFilesBuilt"));
				if (singles.length === 1) {
					downloadBlob(
						new Blob([singles[0].bytes], { type: "application/pdf" }),
						singles[0].name,
					);
				} else {
					downloadBlob(
						createZip(
							singles.map(({ name, bytes }) => ({ name, data: bytes })),
						),
						`${base}.zip`,
					);
				}
				toast(t("imaging.pdf.splitDone", { n: num(singles.length, fa) }));
			}
		} catch (err) {
			setWarning(err.message);
			return;
		}

		if (failures)
			setWarning(t("imaging.pdf.failures", { n: num(failures, fa) }));
	};

	/* ---------------------------------------------------------------- ui -- */

	return (
		<div className="space-y-6">
			<Card className="p-5 space-y-4">
				<CardHead
					icon={<Icons.pdf className="w-4 h-4" />}
					title={t("imaging.pdf.imagesTitle")}
					subtitle={
						hasFiles
							? t("imaging.pdf.counts", {
									total: num(items.length, fa),
									ready: num(ready.length, fa),
								})
							: t("imaging.pdf.noneYet")
					}
					aside={
						hasFiles && (
							<Button variant="danger" disabled={busy} onClick={clearAll}>
								<Icons.eraser className="w-3.5 h-3.5" />
								{t("imaging.pdf.clearAll")}
							</Button>
						)
					}
				/>

				{/* Empty, the dropzone owns the full width. Once there are files it
				    gives up half of it to the list — one layout, two widths, so
				    nothing unmounts and remounts. */}
				<div className="flex flex-col lg:flex-row gap-4 items-stretch">
					<motion.div
						layout
						transition={PANEL_SPRING}
						className={`min-w-0 ${hasFiles ? "lg:w-1/2" : "w-full"}`}
					>
						<Dropzone onFiles={addFiles} disabled={busy} />
					</motion.div>

					<AnimatePresence initial={false}>
						{hasFiles && (
							<motion.div
								layout
								initial={{ opacity: 0, scale: 0.97 }}
								animate={{ opacity: 1, scale: 1 }}
								exit={{ opacity: 0, scale: 0.97 }}
								transition={PANEL_SPRING}
								className="min-w-0 lg:w-1/2 space-y-2 max-h-72 overflow-y-auto pe-1"
							>
								{items.map((item, index) => (
									<FileRow
										key={item.id}
										item={item}
										index={index}
										total={items.length}
										onMove={moveItem}
										onRemove={removeItem}
										busy={busy}
										fa={fa}
									/>
								))}
							</motion.div>
						)}
					</AnimatePresence>
				</div>

				{warning && (
					<div className="flex items-start gap-2">
						<Note tone="warn">{warning}</Note>
						<button
							type="button"
							onClick={() => setWarning(null)}
							aria-label={t("imaging.pdf.dismissWarning")}
							className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-fgBody shrink-0"
						>
							<Icons.close className="w-3.5 h-3.5" />
						</button>
					</div>
				)}
			</Card>

			<Card className="p-5 space-y-4">
				<CardHead
					icon={<Icons.gear className="w-4 h-4" />}
					title={t("imaging.pdf.settingsTitle")}
					subtitle={t("imaging.pdf.settingsSubtitle")}
				/>

				<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<Field label={t("imaging.pdf.pageSize")}>
						<Select value={preset} onChange={(e) => setPreset(e.target.value)}>
							{PAGE_PRESETS.map((p) => (
								<option key={p.key} value={p.key}>
									{p.labelKey ? t(p.labelKey) : p.label}
								</option>
							))}
						</Select>
					</Field>

					<Field
						label={t("imaging.pdf.orientation")}
						hint={
							preset === "fit"
								? t("imaging.pdf.orientationHintFit")
								: t("imaging.pdf.orientationHintAuto")
						}
					>
						<Select
							value={orientation}
							onChange={(e) => setOrientation(e.target.value)}
							disabled={preset === "fit"}
						>
							{ORIENTATIONS.map((o) => (
								<option key={o.key} value={o.key}>
									{t(o.labelKey)}
								</option>
							))}
						</Select>
					</Field>

					<Field label={t("imaging.pdf.margin")}>
						<Input
							type="number"
							min="0"
							max="50"
							step="1"
							value={margin}
							onChange={(e) => setMargin(e.target.value)}
							dir="ltr"
						/>
					</Field>

					<Field label={t("imaging.pdf.outputName")}>
						<Input
							value={filename}
							onChange={(e) => setFilename(e.target.value)}
							placeholder="devtab-images"
							dir="ltr"
						/>
					</Field>

					<Field label={t("imaging.pdf.output")}>
						<Select value={mode} onChange={(e) => setMode(e.target.value)}>
							<option value="merge">{t("imaging.pdf.modeMerge")}</option>
							<option value="split">{t("imaging.pdf.modeSplit")}</option>
						</Select>
					</Field>

					<Field
						label={t("imaging.pdf.jpegQuality")}
						hint={t("imaging.pdf.jpegQualityHint")}
					>
						<div className="flex items-center gap-3">
							<input
								type="range"
								min="30"
								max="100"
								value={quality}
								onChange={(e) => setQuality(e.target.value)}
								className="flex-1 accent-emerald-500 h-1.5 cursor-pointer"
								aria-label={t("imaging.pdf.jpegQuality")}
							/>
							<span className="text-xs font-bold text-brand w-12 text-center shrink-0">
								{t("imaging.pdf.percent", { n: num(quality, fa) })}
							</span>
						</div>
					</Field>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
					<Switch
						checked={keepJpeg}
						onChange={setKeepJpeg}
						label={t("imaging.pdf.keepJpeg")}
						hint={t("imaging.pdf.keepJpegHint")}
					/>
					<Switch
						checked={upscale}
						onChange={setUpscale}
						label={t("imaging.pdf.upscale")}
						hint={t("imaging.pdf.upscaleHint")}
					/>
					<Field
						label={t("imaging.pdf.background")}
						hint={t("imaging.pdf.backgroundHint")}
					>
						<div className="flex items-center gap-2">
							<input
								type="color"
								value={background}
								onChange={(e) => setBackground(e.target.value)}
								aria-label={t("imaging.pdf.backgroundColor")}
								className="w-10 h-9 rounded-lg bg-canvas border border-borderDark cursor-pointer"
							/>
							<Input
								value={background}
								onChange={(e) => setBackground(e.target.value)}
								dir="ltr"
								className="flex-1"
							/>
						</div>
					</Field>
				</div>
			</Card>

			<Card className="p-5 space-y-3">
				{busy && (
					<div className="space-y-1.5">
						<div className="flex items-center justify-between text-[11px] text-fgMuted">
							<span>{t("imaging.pdf.building")}</span>
							<span dir="ltr">
								{num(progress.done, fa)}/{num(progress.total, fa)}
							</span>
						</div>
						<div
							className="h-1.5 rounded-full bg-elevated overflow-hidden"
							role="progressbar"
							aria-valuenow={progress.done}
							aria-valuemin={0}
							aria-valuemax={progress.total}
						>
							<div
								className="h-full bg-primary transition-[width]"
								style={{
									width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
								}}
							/>
						</div>
					</div>
				)}

				<div className="flex flex-col sm:flex-row gap-2">
					<Button
						variant="primary"
						className="flex-1 py-2.5"
						disabled={busy || ready.length === 0}
						onClick={build}
					>
						<Icons.pdf className="w-4 h-4" />
						{busy
							? t("imaging.pdf.buildingShort")
							: mode === "merge"
								? t("imaging.pdf.buildMerged", { n: num(ready.length, fa) })
								: t("imaging.pdf.buildSplit", { n: num(ready.length, fa) })}
					</Button>
					{busy && (
						<Button
							variant="danger"
							className="sm:w-36 py-2.5"
							onClick={() => {
								cancelRef.current = true;
							}}
						>
							<Icons.close className="w-3.5 h-3.5" />
							{t("imaging.pdf.cancel")}
						</Button>
					)}
				</div>

				<p className="text-[10px] text-fgMuted text-center">
					{busy ? t("imaging.pdf.cancelNote") : t("imaging.pdf.privacyNote")}
				</p>
			</Card>
		</div>
	);
}
