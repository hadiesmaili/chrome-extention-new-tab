import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toFa } from "../lib/datetime";
import {
	ASPECT_PRESETS,
	aspectRatio,
	centeredCrop,
	clampCrop,
	closeImage,
	decodeImage,
	drawToCanvas,
	encodeCanvas,
	formatBytes,
	formatOf,
	imageSize,
	MAX_PIXELS,
	OUTPUT_FORMATS,
	outputName,
	planTrim,
	readPixels,
	releaseCanvas,
	resolveResize,
	sizeDelta,
	uniqueNames,
	validateImage,
} from "../lib/imagekit";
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

/* ------------------------------------------------------------ constants -- */

/* The five tools, in the order the rail shows them. `suffix` lands on every
   filename the tool produces, so a download says what was done to it. */
const TOOLS = [
	{
		key: "convert",
		label: "تغییر قالب",
		hint: "تبدیل بین PNG، JPEG و WebP",
		icon: Icons.swap,
		suffix: "-converted",
	},
	{
		key: "compress",
		label: "فشرده‌سازی",
		hint: "کاهش حجم با کنترل کیفیت",
		icon: Icons.zip,
		suffix: "-compressed",
	},
	{
		key: "resize",
		label: "تغییر اندازه",
		hint: "ابعاد پیکسلی، درصدی و نسبت‌های آماده",
		icon: Icons.resize,
		suffix: "-resized",
	},
	{
		key: "crop",
		label: "برش",
		hint: "انتخاب ناحیه با نسبت‌های ثابت",
		icon: Icons.crop,
		suffix: "-cropped",
	},
	{
		key: "trim",
		label: "حذف حاشیه شفاف",
		hint: "بُرش خودکار حاشیه‌های ترنسپرنت",
		icon: Icons.trim,
		suffix: "-trimmed",
	},
];

const TOOL_KEYS = TOOLS.map((t) => t.key);

/** How many bytes of a file are enough to read its format signature. */
const SNIFF_BYTES = 16;

/** Thumbnails are decoded to this box and nothing larger is ever held: a batch
    of twenty 24MP photos would otherwise sit in memory at full resolution. */
const THUMB_SIDE = 160;

/** The preview canvas is capped too — a 1:1 preview of a huge image costs the
    same memory as processing it, for no visible gain at this size. */
const PREVIEW_SIDE = 900;

const num = (v, fa) => (fa ? toFa(String(v)) : String(v));

/* The same spring «تنظیمات» and the modals use, so the dropzone handing half
   its width to the file list settles with the weight the rest of the app has. */
const PANEL_SPRING = { type: "spring", visualDuration: 0.3, bounce: 0.15 };

/* --------------------------------------------------------------- pieces -- */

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

/** A labelled range with its value echoed — used by every quality slider. */
const Slider = ({ label, value, onChange, min = 1, max = 100, fa, hint }) => (
	<Field label={label} hint={hint}>
		<div className="flex items-center gap-3">
			<input
				type="range"
				min={min}
				max={max}
				value={value}
				onChange={(e) => onChange(Number(e.target.value))}
				className="flex-1 accent-emerald-500 h-1.5 cursor-pointer"
				aria-label={label}
			/>
			<span className="text-xs font-bold text-brand w-12 text-center shrink-0">
				{num(value, fa)}٪
			</span>
		</div>
	</Field>
);

/** Aspect-ratio chips, shared by the resizer and the cropper. */
const AspectChips = ({ value, onChange, exclude = [] }) => (
	<div className="flex flex-wrap gap-1.5">
		{ASPECT_PRESETS.filter((p) => !exclude.includes(p.key)).map((preset) => (
			<button
				key={preset.key}
				type="button"
				onClick={() => onChange(preset.key)}
				aria-pressed={value === preset.key}
				className={`px-3 py-1.5 rounded-xl text-xs transition border ${
					value === preset.key
						? "bg-emerald-500 text-white font-bold border-emerald-500"
						: "bg-canvas text-fgBody border-borderDark hover:bg-elevated"
				}`}
			>
				{preset.label}
			</button>
		))}
	</div>
);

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
			{/* The whole area is the button: a click anywhere opens the picker, and
			    it is a real <button> so the keyboard and screen readers get it too. */}
			<button
				type="button"
				disabled={disabled}
				onClick={() => inputRef.current?.click()}
				className="w-full flex flex-col items-center justify-center gap-2 px-4 py-7 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed"
			>
				<Icons.upload className="w-6 h-6 text-brand" />
				<span className="text-xs font-semibold text-fgBody">
					تصاویر را اینجا رها کنید یا کلیک کنید
				</span>
				<span className="text-[11px] text-fgMuted">
					PNG، JPEG، WebP، GIF، BMP و AVIF — حداکثر ۴۰ مگابایت برای هر فایل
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

function FileRow({ item, selected, onSelect, onRemove, fa, busy }) {
	const result = item.result;
	const delta = result ? sizeDelta(item.size, result.size) : null;

	return (
		<div
			className={`flex items-center gap-3 p-2.5 rounded-2xl border transition ${
				selected
					? "bg-emerald-500/[0.07] border-emerald-500/50"
					: "bg-canvas border-borderDark hover:border-emerald-500/30"
			}`}
		>
			<button
				type="button"
				onClick={() => onSelect(item.id)}
				aria-pressed={selected}
				className="flex items-center gap-3 min-w-0 flex-1 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-xl"
			>
				<span className="w-11 h-11 shrink-0 rounded-xl overflow-hidden bg-elevated grid place-items-center">
					{item.thumbUrl ? (
						// `alt` is intentionally generic: the filename is already shown
						// beside it, and a screen reader does not need it twice.
						<img
							src={item.thumbUrl}
							alt=""
							className="w-full h-full object-cover"
						/>
					) : (
						<Icons.image className="w-4 h-4 text-fgSubtle" />
					)}
				</span>
				<span className="min-w-0 flex-1">
					{/* Filenames arrive from the user: rendered as text, never markup. */}
					<span className="flex items-center gap-1.5 min-w-0">
						<StatusDot status={item.status} />
						<span className="text-[11px] font-semibold text-fgBody truncate">
							{item.name}
						</span>
					</span>
					<span className="block text-[10px] text-fgMuted mt-0.5" dir="ltr">
						{item.width
							? `${num(item.width, fa)}×${num(item.height, fa)}`
							: "—"}{" "}
						• {formatOf(item.mime).label} • {formatBytes(item.size)}
					</span>
					{item.status === "error" && (
						<span className="block text-[10px] text-danger mt-0.5">
							{item.error}
						</span>
					)}
					{delta && (
						<span
							className={`block text-[10px] mt-0.5 ${
								delta.smaller ? "text-brand" : "text-warn"
							}`}
							dir="ltr"
						>
							{formatBytes(result.size)} ({delta.smaller ? "−" : "+"}
							{num(Math.abs(delta.percent).toFixed(1), fa)}%)
							{result.width
								? ` • ${num(result.width, fa)}×${num(result.height, fa)}`
								: ""}
						</span>
					)}
					{/* The file processed fine, there was simply no border to remove —
					    said here so an unchanged size does not read as a failure. */}
					{result?.untrimmed && (
						<span className="block text-[10px] text-fgMuted mt-0.5">
							{result.untrimmed === "opaque"
								? "بدون کانال شفافیت — حاشیه‌ای برای حذف نبود"
								: "تصویر کاملاً شفاف — ابعاد اصلی حفظ شد"}
						</span>
					)}
				</span>
			</button>
			<div className="flex items-center gap-1 shrink-0">
				{result && (
					<button
						type="button"
						title="دانلود این فایل"
						aria-label={`دانلود ${item.name}`}
						onClick={() => downloadBlob(result.blob, result.filename)}
						className="p-1.5 rounded-lg bg-emerald-500/10 text-brand hover:bg-emerald-500/20 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
					>
						<Icons.download className="w-3.5 h-3.5" />
					</button>
				)}
				<button
					type="button"
					title="حذف از لیست"
					aria-label={`حذف ${item.name}`}
					disabled={busy}
					onClick={() => onRemove(item.id)}
					className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-danger transition disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
				>
					<Icons.trash className="w-3.5 h-3.5" />
				</button>
			</div>
		</div>
	);
}

/* -------------------------------------------------------------- cropper -- */

/**
 * Interactive crop overlay.
 *
 * The rectangle is held in the image's own pixel space; the preview's measured
 * CSS width only ever converts a pointer delta into image pixels. That keeps
 * the exported crop exact whatever the preview is scaled to, and makes the
 * device pixel ratio irrelevant — nothing here reads from the rendered canvas.
 */
function CropOverlay({ src, imgW, imgH, crop, onCrop, ratio }) {
	const boxRef = useRef(null);
	const dragRef = useRef(null);

	// One pointer gesture, started either on the body (move) or on a handle
	// (resize). The listeners live on the window so a fast drag that leaves the
	// preview keeps tracking instead of dropping the gesture.
	const start = (e, mode) => {
		e.preventDefault();
		e.stopPropagation();
		const rect = boxRef.current?.getBoundingClientRect();
		if (!rect?.width) return;
		dragRef.current = {
			mode,
			scale: imgW / rect.width,
			x: e.clientX,
			y: e.clientY,
			origin: { ...crop },
		};
		e.currentTarget.setPointerCapture?.(e.pointerId);
	};

	const move = (e) => {
		const drag = dragRef.current;
		if (!drag) return;
		const dx = (e.clientX - drag.x) * drag.scale;
		const dy = (e.clientY - drag.y) * drag.scale;
		// The page is RTL but the canvas is not mirrored, so a rightward pointer
		// move is still a rightward move in image space.
		const o = drag.origin;

		let next;
		if (drag.mode === "move") {
			next = { x: o.x + dx, y: o.y + dy, w: o.w, h: o.h };
		} else if (drag.mode === "se") {
			next = { x: o.x, y: o.y, w: o.w + dx, h: o.h + dy };
		} else if (drag.mode === "sw") {
			next = { x: o.x + dx, y: o.y, w: o.w - dx, h: o.h + dy };
		} else if (drag.mode === "ne") {
			next = { x: o.x, y: o.y + dy, w: o.w + dx, h: o.h - dy };
		} else {
			next = { x: o.x + dx, y: o.y + dy, w: o.w - dx, h: o.h - dy };
		}

		// A handle dragged past its opposite edge would invert the rectangle;
		// clamp the size before the ratio and bounds pass sees it.
		if (next.w < 8) {
			next.w = 8;
			if (drag.mode === "sw" || drag.mode === "nw") next.x = o.x + o.w - 8;
		}
		if (next.h < 8) {
			next.h = 8;
			if (drag.mode === "ne" || drag.mode === "nw") next.y = o.y + o.h - 8;
		}
		onCrop(clampCrop(next, imgW, imgH, drag.mode === "move" ? null : ratio));
	};

	const end = () => {
		dragRef.current = null;
	};

	// Percentages, so the overlay follows the preview through any resize without
	// re-measuring or re-rendering on a window event.
	const pct = {
		left: `${(crop.x / imgW) * 100}%`,
		top: `${(crop.y / imgH) * 100}%`,
		width: `${(crop.w / imgW) * 100}%`,
		height: `${(crop.h / imgH) * 100}%`,
	};

	const handle = (mode, position) => (
		<button
			type="button"
			tabIndex={-1}
			aria-hidden="true"
			onPointerDown={(e) => start(e, mode)}
			onPointerMove={move}
			onPointerUp={end}
			onPointerCancel={end}
			className={`absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-emerald-500 ${position}`}
			style={{ touchAction: "none" }}
		/>
	);

	return (
		<div
			ref={boxRef}
			className="relative select-none mx-auto max-w-full"
			dir="ltr"
		>
			<img src={src} alt="" className="block w-full h-auto rounded-xl" />
			{/* The dimmed surround is four panels rather than one box-shadow, so the
			    crop window itself stays fully untinted. */}
			<div
				aria-hidden="true"
				className="absolute inset-0 pointer-events-none rounded-xl overflow-hidden"
			>
				<div
					className="absolute border-2 border-emerald-500"
					style={{ ...pct, boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)" }}
				/>
			</div>
			<div
				onPointerDown={(e) => start(e, "move")}
				onPointerMove={move}
				onPointerUp={end}
				onPointerCancel={end}
				className="absolute cursor-move"
				style={{ ...pct, touchAction: "none" }}
			>
				{handle("nw", "-top-1.5 -left-1.5 cursor-nwse-resize")}
				{handle("ne", "-top-1.5 -right-1.5 cursor-nesw-resize")}
				{handle("sw", "-bottom-1.5 -left-1.5 cursor-nesw-resize")}
				{handle("se", "-bottom-1.5 -right-1.5 cursor-nwse-resize")}
			</div>
		</div>
	);
}

export default function ImageToolkit() {
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;

	const [tool, setTool] = useStickyState(
		"imagekit:tool",
		TOOL_KEYS[0],
		TOOL_KEYS,
	);
	// Only the small settings persist. Nothing here holds image data: the files
	// and their blobs live in `items`, which dies with the tab.
	const [format, setFormat] = useStickyState(
		"imagekit:format",
		"image/png",
		OUTPUT_FORMATS.map((f) => f.mime),
	);
	const [quality, setQuality] = useStickyState("imagekit:quality", "85");
	const [background, setBackground] = useState("#ffffff");

	const [items, setItems] = useState([]);
	const [selectedId, setSelectedId] = useState(null);
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState({ done: 0, total: 0 });
	const [warning, setWarning] = useState(null);

	// Resize settings.
	const [resizeMode, setResizeMode] = useState("pixels");
	const [resizeW, setResizeW] = useState("");
	const [resizeH, setResizeH] = useState("");
	const [resizePercent, setResizePercent] = useState(50);
	const [lockRatio, setLockRatio] = useState(true);
	const [driver, setDriver] = useState("width");

	// Crop settings.
	const [cropAspect, setCropAspect] = useState("free");
	const [crop, setCrop] = useState(null);
	const [previewUrl, setPreviewUrl] = useState(null);

	// Trim settings.
	const [alphaThreshold, setAlphaThreshold] = useState(0);
	const [trimPadding, setTrimPadding] = useState(0);
	const [trimInfo, setTrimInfo] = useState(null);

	// Live refs for the cancel flag and for the URLs that must outlive a render.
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

	// Every object URL this tool ever minted is released when it unmounts, so
	// switching to another tab does not leak a batch's worth of blobs.
	useEffect(
		() => () => {
			for (const url of urlsRef.current) URL.revokeObjectURL(url);
			urlsRef.current.clear();
		},
		[],
	);

	const quality01 = Math.min(100, Math.max(1, Number(quality) || 85)) / 100;
	const activeTool = TOOLS.find((t) => t.key === tool) ?? TOOLS[0];
	const lossy = formatOf(format).lossy;
	const selected = items.find((item) => item.id === selectedId) ?? null;
	const ratio = aspectRatio(cropAspect);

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
				rejected.push(`${file.name}: فایل خوانده نشد.`);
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
				result: null,
			});
		}

		if (rejected.length) setWarning(rejected.join(" • "));
		if (!accepted.length) return;

		setItems((prev) => [...prev, ...accepted]);
		setSelectedId((prev) => prev ?? accepted[0].id);

		// Dimensions and thumbnails are filled in afterwards: a decode per file is
		// slow enough that doing it before the list appears would feel broken.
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
							? { ...row, status: "error", error: "رمزگشایی تصویر ممکن نشد." }
							: row,
					),
				);
			}
		}
	};

	const removeItem = (id) => {
		setItems((prev) => {
			const target = prev.find((item) => item.id === id);
			if (target) {
				dropUrl(target.thumbUrl);
				if (target.result) dropUrl(target.result.url);
			}
			const next = prev.filter((item) => item.id !== id);
			if (selectedId === id) setSelectedId(next[0]?.id ?? null);
			return next;
		});
	};

	const clearAll = () => {
		for (const item of items) {
			dropUrl(item.thumbUrl);
			if (item.result) dropUrl(item.result.url);
		}
		setItems([]);
		setSelectedId(null);
		setWarning(null);
		setTrimInfo(null);
	};

	/* ----------------------------------------------------------- preview -- */

	// The crop and trim tools need the selected image at preview resolution.
	// It is re-derived whenever the selection changes and released immediately,
	// so at most one preview-sized bitmap is alive at a time.
	useEffect(() => {
		if (tool !== "crop" && tool !== "trim") return undefined;
		if (!selected?.width) return undefined;

		let cancelled = false;
		let url = null;

		(async () => {
			let source = null;
			let canvas = null;
			try {
				source = await decodeImage(selected.file);
				const { width, height } = imageSize(source);
				const scale = Math.min(1, PREVIEW_SIDE / Math.max(width, height));
				canvas = drawToCanvas({
					source,
					width: Math.max(1, Math.round(width * scale)),
					height: Math.max(1, Math.round(height * scale)),
				});
				const blob = await new Promise((resolve) =>
					canvas.toBlob(resolve, "image/webp", 0.85),
				);
				if (cancelled || !blob) return;
				url = trackUrl(URL.createObjectURL(blob));
				setPreviewUrl(url);
			} catch {
				if (!cancelled) setPreviewUrl(null);
			} finally {
				releaseCanvas(canvas);
				closeImage(source);
			}
		})();

		return () => {
			cancelled = true;
			dropUrl(url);
			setPreviewUrl(null);
		};
	}, [tool, selected, dropUrl, trackUrl]);

	// A new selection, or a new aspect choice, resets the crop rectangle to the
	// largest centred one that fits — never to a stale rectangle from the
	// previous image, whose dimensions may be entirely different.
	useEffect(() => {
		if (!selected?.width) {
			setCrop(null);
			return;
		}
		setCrop(
			centeredCrop(selected.width, selected.height, aspectRatio(cropAspect)),
		);
	}, [selected, cropAspect]);

	// Width/height boxes follow the selection while they are still untouched, so
	// the resizer opens showing the real dimensions instead of two blanks.
	useEffect(() => {
		if (!selected?.width) return;
		setResizeW((prev) => prev || String(selected.width));
		setResizeH((prev) => prev || String(selected.height));
	}, [selected]);

	/* -------------------------------------------------------- trim probe -- */

	// Measures the visible bounding box for the preview panel. Analysis runs on a
	// downscaled copy (readPixels) and the box is mapped back up, because a
	// bounding box does not need full resolution to be found.
	useEffect(() => {
		if (tool !== "trim" || !selected?.width) {
			setTrimInfo(null);
			return undefined;
		}
		let cancelled = false;

		(async () => {
			let source = null;
			try {
				source = await decodeImage(selected.file);
				const { data, width, height, scale } = readPixels(source);
				const { width: fullW, height: fullH } = imageSize(source);
				// The same decision the batch will make, so the panel cannot
				// promise one thing and the run do another.
				const plan = planTrim({
					data,
					width,
					height,
					imgW: fullW,
					imgH: fullH,
					scale,
					threshold: alphaThreshold,
					padding: trimPadding,
				});
				if (cancelled) return;
				setTrimInfo(
					plan.trim
						? {
								kind: "ok",
								box: plan.box,
								width: fullW,
								height: fullH,
								trimmed: plan.changed,
							}
						: { kind: plan.reason, width: fullW, height: fullH },
				);
			} catch {
				if (!cancelled) setTrimInfo(null);
			} finally {
				closeImage(source);
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [tool, selected, alphaThreshold, trimPadding]);

	/* -------------------------------------------------------- processing -- */

	/**
	 * Runs one image through the active tool and returns its encoded result.
	 *
	 * Each branch produces a target size and an optional source rectangle; the
	 * single draw-and-encode at the end is shared, which is what keeps the five
	 * tools from each growing their own copy of the conversion logic.
	 */
	const processOne = async (item) => {
		const source = await decodeImage(item.file);
		let canvas = null;
		try {
			const { width: srcW, height: srcH } = imageSize(source);
			if (!(srcW > 0 && srcH > 0)) throw new Error("ابعاد تصویر خوانده نشد.");

			let box = null;
			let outW = srcW;
			let outH = srcH;
			let capped = false;
			// Set by the trim tool when there was no border to remove, so the row
			// can say why the output matches the input instead of looking like a
			// no-op that failed silently.
			let untrimmed = null;

			if (tool === "resize") {
				const target = resolveResize({
					srcW,
					srcH,
					mode: resizeMode,
					width: Number(resizeW),
					height: Number(resizeH),
					percent: resizePercent,
					lock: lockRatio,
					driver,
				});
				outW = target.width;
				outH = target.height;
				capped = target.capped;
			} else if (tool === "crop") {
				// The rectangle was authored against the selected image. Applying it
				// verbatim to a differently-sized one would silently crop the wrong
				// region, so each other image gets the same *relative* rectangle,
				// clamped to its own bounds.
				const authored = crop ?? { x: 0, y: 0, w: srcW, h: srcH };
				const basis = selected?.width
					? { w: selected.width, h: selected.height }
					: { w: srcW, h: srcH };
				const scaled =
					item.id === selected?.id
						? authored
						: {
								x: (authored.x / basis.w) * srcW,
								y: (authored.y / basis.h) * srcH,
								w: (authored.w / basis.w) * srcW,
								h: (authored.h / basis.h) * srcH,
							};
				box = clampCrop(scaled, srcW, srcH, ratio);
				outW = box.w;
				outH = box.h;
			} else if (tool === "trim") {
				const { data, width, height, scale } = readPixels(source);
				const plan = planTrim({
					data,
					width,
					height,
					imgW: srcW,
					imgH: srcH,
					scale,
					threshold: alphaThreshold,
					padding: trimPadding,
				});
				// Nothing to trim is not a failure — see planTrim. The image still
				// goes through the pipeline at its own size.
				if (plan.trim) {
					box = plan.box;
					outW = box.w;
					outH = box.h;
				} else {
					untrimmed = plan.reason;
				}
			}

			if (outW * outH > MAX_PIXELS)
				throw new Error("ابعاد خروجی از سقف مجاز بیشتر است.");

			// JPEG has no alpha: a transparent source must be flattened onto
			// something, or the clear areas come out black.
			const flatten = !formatOf(format).alpha ? background : null;
			canvas = drawToCanvas({
				source,
				width: outW,
				height: outH,
				crop: box,
				background: flatten,
			});
			const encoded = await encodeCanvas(canvas, format, quality01);
			const url = trackUrl(URL.createObjectURL(encoded.blob));
			return {
				blob: encoded.blob,
				url,
				size: encoded.blob.size,
				mime: encoded.mime,
				fellBack: encoded.fellBack,
				width: outW,
				height: outH,
				capped,
				untrimmed,
				// Named from the MIME that came back, not the one that was asked for.
				filename: outputName(item.name, encoded.mime, activeTool.suffix),
			};
		} finally {
			releaseCanvas(canvas);
			closeImage(source);
		}
	};

	const runBatch = async () => {
		if (busy) return; // a second click during a run is ignored, not queued
		// Anything that decoded is eligible, a previous run's failure included —
		// retrying is how a user recovers after changing a setting. Only a file
		// that never decoded at all is skipped, and it keeps its own error text.
		const queue = items.filter((item) => item.width > 0);
		if (!queue.length) {
			setWarning("هیچ تصویر قابل پردازشی در لیست نیست.");
			return;
		}

		setBusy(true);
		setWarning(null);
		cancelRef.current = false;
		setProgress({ done: 0, total: queue.length });

		let failures = 0;
		let fallbacks = 0;

		for (const [index, item] of queue.entries()) {
			if (cancelRef.current) break;
			setItems((prev) =>
				prev.map((row) =>
					row.id === item.id ? { ...row, status: "working", error: null } : row,
				),
			);
			// Yields to the renderer so the per-file status actually paints between
			// files; a tight loop would show the whole batch finishing at once.
			await new Promise((resolve) => setTimeout(resolve, 0));

			try {
				const result = await processOne(item);
				if (result.fellBack) fallbacks++;
				setItems((prev) =>
					prev.map((row) => {
						if (row.id !== item.id) return row;
						if (row.result) dropUrl(row.result.url);
						return { ...row, status: "done", error: null, result };
					}),
				);
			} catch (err) {
				failures++;
				// One failure never stops the batch — the rest still run.
				setItems((prev) =>
					prev.map((row) =>
						row.id === item.id
							? { ...row, status: "error", error: err.message, result: null }
							: row,
					),
				);
			}
			setProgress({ done: index + 1, total: queue.length });
		}

		setBusy(false);
		if (cancelRef.current) {
			toast("پردازش لغو شد");
		} else if (failures) {
			toast(
				`${num(queue.length - failures, fa)} فایل آماده شد، ${num(failures, fa)} خطا`,
			);
		} else {
			toast(`${num(queue.length, fa)} فایل پردازش شد`);
		}
		if (fallbacks)
			setWarning(
				"مرورگر قالب درخواستی را رمزگذاری نکرد و خروجی PNG ذخیره شد — پسوند فایل‌ها بر همین اساس تنظیم شده است.",
			);
	};

	const downloadAll = () => {
		const done = items.filter((item) => item.result);
		if (!done.length) return;
		const names = uniqueNames(done.map((item) => item.result.filename));
		(async () => {
			const entries = await Promise.all(
				done.map(async (item, i) => ({
					name: names[i],
					data: new Uint8Array(await item.result.blob.arrayBuffer()),
				})),
			);
			downloadBlob(createZip(entries), `devtab-images${activeTool.suffix}.zip`);
			toast(`${num(entries.length, fa)} فایل در یک ZIP دانلود شد`);
		})();
	};

	const doneCount = items.filter((item) => item.result).length;
	const hasFiles = items.length > 0;

	/* -------------------------------------------------------- tool panes -- */

	const formatPicker = (
		<Field label="قالب خروجی">
			<Select value={format} onChange={(e) => setFormat(e.target.value)}>
				{OUTPUT_FORMATS.map((f) => (
					<option key={f.mime} value={f.mime}>
						{f.label}
					</option>
				))}
			</Select>
		</Field>
	);

	const qualityControl = lossy ? (
		<Slider
			label="کیفیت خروجی"
			value={Number(quality) || 85}
			onChange={(v) => setQuality(String(v))}
			fa={fa}
			hint="کیفیت پایین‌تر، حجم کمتر و افت جزئیات بیشتر."
		/>
	) : (
		<Note>
			PNG بدون اتلاف رمزگذاری می‌شود و تنظیم کیفیت ندارد. رمزگذار داخلی مرورگر
			معمولاً کمتر از ابزارهای تخصصی PNG را فشرده می‌کند؛ برای حجم کمتر WebP را
			انتخاب کنید.
		</Note>
	);

	const jpegNote = !formatOf(format).alpha && (
		<>
			<Field label="رنگ پس‌زمینه (جایگزین شفافیت)">
				<div className="flex items-center gap-2">
					<input
						type="color"
						value={background}
						onChange={(e) => setBackground(e.target.value)}
						aria-label="رنگ پس‌زمینه برای نواحی شفاف"
						className="w-10 h-9 rounded-xl bg-canvas border border-borderDark cursor-pointer"
					/>
					<Input
						dir="ltr"
						value={background}
						onChange={(e) => setBackground(e.target.value)}
						className="flex-1"
					/>
				</div>
			</Field>
			<Note tone="warn">
				JPEG شفافیت را پشتیبانی نمی‌کند؛ نواحی ترنسپرنت با رنگ بالا پر می‌شوند.
			</Note>
		</>
	);

	const resizePreview = useMemo(() => {
		if (!selected?.width) return null;
		return resolveResize({
			srcW: selected.width,
			srcH: selected.height,
			mode: resizeMode,
			width: Number(resizeW),
			height: Number(resizeH),
			percent: resizePercent,
			lock: lockRatio,
			driver,
		});
	}, [
		selected?.width,
		selected?.height,
		resizeMode,
		resizeW,
		resizeH,
		resizePercent,
		lockRatio,
		driver,
	]);

	// With the ratio locked, editing one side recomputes the other from the
	// selected image's own proportions.
	const editWidth = (value) => {
		setResizeW(value);
		setDriver("width");
		if (lockRatio && selected?.width) {
			const next = Math.max(
				1,
				Math.round((Number(value) || 0) / (selected.width / selected.height)),
			);
			setResizeH(value ? String(next) : "");
		}
	};

	const editHeight = (value) => {
		setResizeH(value);
		setDriver("height");
		if (lockRatio && selected?.width) {
			const next = Math.max(
				1,
				Math.round((Number(value) || 0) * (selected.width / selected.height)),
			);
			setResizeW(value ? String(next) : "");
		}
	};

	const applyAspectToResize = (key) => {
		const r = aspectRatio(key);
		if (!r || !selected?.width) return;
		setResizeMode("pixels");
		setLockRatio(false);
		// Fit the ratio inside the source so nothing is invented by upscaling.
		const box = centeredCrop(selected.width, selected.height, r);
		setResizeW(String(box.w));
		setResizeH(String(box.h));
	};

	const settingsPane = (
		<Card className="p-5 space-y-4">
			<CardHead
				icon={<activeTool.icon className="w-4 h-4" />}
				title={activeTool.label}
				subtitle={activeTool.hint}
			/>

			{tool === "convert" && (
				<div className="space-y-3">
					{formatPicker}
					{qualityControl}
					{jpegNote}
					<Note>
						ابعاد و نسبت تصویر دست‌نخورده می‌ماند؛ فقط قالب فایل عوض می‌شود.
					</Note>
				</div>
			)}

			{tool === "compress" && (
				<div className="space-y-3">
					{formatPicker}
					{qualityControl}
					{jpegNote}
					<Note tone="warn">
						فشرده‌سازی تضمین کاهش حجم نیست؛ اگر خروجی بزرگ‌تر شد، در لیست فایل‌ها
						با علامت + نمایش داده می‌شود.
					</Note>
				</div>
			)}

			{tool === "resize" && (
				<div className="space-y-3">
					<div className="flex items-center bg-canvas p-1 rounded-xl border border-borderDark text-xs">
						{[
							["pixels", "پیکسل"],
							["percent", "درصد"],
						].map(([key, label]) => (
							<button
								key={key}
								type="button"
								onClick={() => setResizeMode(key)}
								aria-pressed={resizeMode === key}
								className={`flex-1 px-3 py-1.5 rounded-lg transition ${
									resizeMode === key
										? "bg-emerald-500 text-white font-bold"
										: "text-fgMuted hover:text-fg"
								}`}
							>
								{label}
							</button>
						))}
					</div>

					{resizeMode === "pixels" ? (
						<>
							<div className="grid grid-cols-2 gap-3">
								<Field label="عرض (px)">
									<Input
										dir="ltr"
										type="number"
										min="1"
										max="8192"
										value={resizeW}
										onChange={(e) => editWidth(e.target.value)}
									/>
								</Field>
								<Field label="ارتفاع (px)">
									<Input
										dir="ltr"
										type="number"
										min="1"
										max="8192"
										value={resizeH}
										onChange={(e) => editHeight(e.target.value)}
									/>
								</Field>
							</div>
							<Switch
								checked={lockRatio}
								onChange={setLockRatio}
								label="حفظ نسبت تصویر"
								hint="هر تصویر نسبت خودش را نگه می‌دارد؛ خاموش کنید تا ابعاد دقیقاً اعمال شود."
							/>
							<Field label="نسبت‌های آماده">
								<AspectChips
									value="free"
									onChange={applyAspectToResize}
									exclude={["free"]}
								/>
							</Field>
						</>
					) : (
						<Slider
							label="مقیاس"
							value={resizePercent}
							onChange={setResizePercent}
							min={1}
							max={400}
							fa={fa}
							hint="بیش از ۱۰۰٪ تصویر را بزرگ‌نمایی می‌کند و جزئیات جدیدی اضافه نمی‌شود."
						/>
					)}

					{formatPicker}
					{lossy && qualityControl}
					{jpegNote}

					{resizePreview && (
						<Note tone={resizePreview.upscaled ? "warn" : "info"}>
							<span dir="ltr">
								{num(selected.width, fa)}×{num(selected.height, fa)} →{" "}
								{num(resizePreview.width, fa)}×{num(resizePreview.height, fa)}
							</span>
							{resizePreview.upscaled && " — بزرگ‌نمایی: کیفیت افزایش نمی‌یابد."}
							{resizePreview.capped && " — به سقف ابعاد مجاز محدود شد."}
						</Note>
					)}
				</div>
			)}

			{tool === "crop" && (
				<div className="space-y-3">
					<Field label="نسبت برش">
						<AspectChips value={cropAspect} onChange={setCropAspect} />
					</Field>

					{crop && selected?.width ? (
						<>
							<div className="grid grid-cols-2 gap-3">
								{[
									["x", "X", selected.width],
									["y", "Y", selected.height],
									["w", "عرض", selected.width],
									["h", "ارتفاع", selected.height],
								].map(([key, label, max]) => (
									<Field key={key} label={label}>
										<Input
											dir="ltr"
											type="number"
											min={key === "w" || key === "h" ? 1 : 0}
											max={max}
											value={crop[key]}
											onChange={(e) =>
												setCrop(
													clampCrop(
														{ ...crop, [key]: Number(e.target.value) || 0 },
														selected.width,
														selected.height,
														key === "w" || key === "h" ? ratio : null,
													),
												)
											}
										/>
									</Field>
								))}
							</div>
							<Note>
								<span dir="ltr">
									خروجی: {num(crop.w, fa)}×{num(crop.h, fa)} px
								</span>
							</Note>
							<Button
								variant="subtle"
								className="w-full"
								onClick={() =>
									setCrop(centeredCrop(selected.width, selected.height, ratio))
								}
							>
								<Icons.refresh className="w-3.5 h-3.5" />
								بازنشانی ناحیه برش
							</Button>
						</>
					) : (
						<Note>برای تنظیم ناحیه برش یک تصویر را از لیست انتخاب کنید.</Note>
					)}

					{formatPicker}
					{lossy && qualityControl}
					{jpegNote}

					{items.length > 1 && (
						<Note tone="warn">
							ناحیه برش روی تصویر انتخاب‌شده تنظیم می‌شود؛ برای بقیه فایل‌ها همان
							ناحیه به‌صورت نسبی (درصدی از ابعاد هر تصویر) اعمال می‌شود.
						</Note>
					)}
				</div>
			)}

			{tool === "trim" && (
				<div className="space-y-3">
					<Slider
						label="آستانه شفافیت"
						value={alphaThreshold}
						onChange={setAlphaThreshold}
						min={0}
						max={254}
						fa={fa}
						hint="پیکسل‌هایی با آلفای کمتر یا مساوی این مقدار نامرئی حساب می‌شوند."
					/>
					<Field
						label="حاشیه اضافه (px)"
						hint="فضای خالی که بعد از برش دور محتوا باقی می‌ماند."
					>
						<Input
							dir="ltr"
							type="number"
							min="0"
							max="512"
							value={trimPadding}
							onChange={(e) =>
								setTrimPadding(
									Math.max(0, Math.min(512, Number(e.target.value) || 0)),
								)
							}
						/>
					</Field>

					{trimInfo?.kind === "opaque" && (
						<Note>
							این تصویر کانال شفافیت ندارد، پس حاشیه‌ای برای حذف نیست؛ با ابعاد
							اصلی و در قالب انتخاب‌شده خروجی گرفته می‌شود. (این ابزار پس‌زمینه
							سفید را حذف نمی‌کند.)
						</Note>
					)}
					{trimInfo?.kind === "empty" && (
						<Note tone="warn">
							تصویر کاملاً شفاف است؛ برشی انجام نمی‌شود و خروجی با ابعاد اصلی
							ساخته می‌شود.
						</Note>
					)}
					{trimInfo?.kind === "ok" && (
						<Note tone={trimInfo.trimmed ? "info" : "warn"}>
							<span dir="ltr">
								{num(trimInfo.width, fa)}×{num(trimInfo.height, fa)} →{" "}
								{num(trimInfo.box.w, fa)}×{num(trimInfo.box.h, fa)}
							</span>
							{!trimInfo.trimmed && " — حاشیه شفافی پیدا نشد."}
						</Note>
					)}

					<Button
						variant="subtle"
						className="w-full"
						onClick={() => {
							setAlphaThreshold(0);
							setTrimPadding(0);
						}}
					>
						<Icons.refresh className="w-3.5 h-3.5" />
						بازنشانی تنظیمات
					</Button>

					{formatPicker}
					{lossy && qualityControl}
					{jpegNote}
					{!formatOf(format).alpha && (
						<Note tone="warn">
							برای نگه‌داشتن شفافیت بعد از برش، PNG یا WebP را انتخاب کنید.
						</Note>
					)}
				</div>
			)}
		</Card>
	);

	const previewPane =
		tool === "crop" && selected?.width && crop ? (
			<Card className="p-5 space-y-3">
				<CardHead
					icon={<Icons.crop className="w-4 h-4" />}
					title="ناحیه برش"
					subtitle="کادر را بکشید یا از دستگیره‌ها اندازه‌اش را تغییر دهید"
				/>
				{previewUrl ? (
					<CropOverlay
						src={previewUrl}
						imgW={selected.width}
						imgH={selected.height}
						crop={crop}
						onCrop={setCrop}
						ratio={ratio}
					/>
				) : (
					<div className="h-40 grid place-items-center text-xs text-fgMuted">
						در حال آماده‌سازی پیش‌نمایش…
					</div>
				)}
			</Card>
		) : (tool === "trim" || tool === "compress" || tool === "convert") &&
			selected ? (
			<Card className="p-5 space-y-3">
				<CardHead
					icon={<Icons.image className="w-4 h-4" />}
					title="پیش‌نمایش"
					subtitle={selected.name}
				/>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<figure className="space-y-1.5">
						<figcaption className="text-[11px] text-fgMuted">اصلی</figcaption>
						<div className="rounded-xl bg-elevated overflow-hidden grid place-items-center min-h-24 checker">
							{selected.thumbUrl && (
								<img
									src={selected.thumbUrl}
									alt=""
									className="max-h-48 w-auto object-contain"
								/>
							)}
						</div>
						<p className="text-[10px] text-fgMuted" dir="ltr">
							{num(selected.width, fa)}×{num(selected.height, fa)} •{" "}
							{formatBytes(selected.size)}
						</p>
					</figure>
					<figure className="space-y-1.5">
						<figcaption className="text-[11px] text-fgMuted">خروجی</figcaption>
						<div className="rounded-xl bg-elevated overflow-hidden grid place-items-center min-h-24 checker">
							{selected.result ? (
								<img
									src={selected.result.url}
									alt=""
									className="max-h-48 w-auto object-contain"
								/>
							) : (
								<span className="text-[11px] text-fgSubtle p-6">
									هنوز پردازش نشده
								</span>
							)}
						</div>
						{selected.result && (
							<p className="text-[10px] text-fgMuted" dir="ltr">
								{num(selected.result.width, fa)}×
								{num(selected.result.height, fa)} •{" "}
								{formatBytes(selected.result.size)} •{" "}
								{formatOf(selected.result.mime).label}
							</p>
						)}
					</figure>
				</div>
			</Card>
		) : null;

	/* ---------------------------------------------------------- the page -- */

	return (
		<div className="space-y-6">
			{/* The five tools are this page's own sub-navigation; the «ابزارها» rail
			    outside only picks which toolbox is open. */}
			<Card className="p-2">
				<div
					role="tablist"
					aria-label="ابزارهای تصویر"
					className="flex gap-1 overflow-x-auto"
				>
					{TOOLS.map((item) => {
						const on = item.key === tool;
						const Icon = item.icon;
						return (
							<button
								key={item.key}
								type="button"
								role="tab"
								aria-selected={on}
								disabled={busy}
								onClick={() => setTool(item.key)}
								title={item.hint}
								className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs whitespace-nowrap transition disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
									on
										? "bg-emerald-500 text-white font-bold"
										: "text-fgMuted hover:text-fg hover:bg-elevated"
								}`}
							>
								<Icon className="w-3.5 h-3.5 shrink-0" />
								{item.label}
							</button>
						);
					})}
				</div>
			</Card>

			<Card className="p-5 space-y-4">
				<CardHead
					icon={<Icons.image className="w-4 h-4" />}
					title="تصاویر"
					subtitle={
						hasFiles
							? `${num(items.length, fa)} فایل • ${num(doneCount, fa)} آماده`
							: "هنوز تصویری اضافه نشده"
					}
					aside={
						hasFiles && (
							<Button variant="danger" disabled={busy} onClick={clearAll}>
								<Icons.eraser className="w-3.5 h-3.5" />
								پاک کردن همه
							</Button>
						)
					}
				/>

				{/* Empty, the dropzone owns the full width. Once there are files it
				    gives up half of it and the list grows into the space beside it —
				    one layout, two widths, so nothing unmounts and remounts. */}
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
								// The height ceiling is kept at every breakpoint: a long batch
								// has to scroll inside the panel rather than stretch the card.
								className="min-w-0 lg:w-1/2 space-y-2 max-h-72 overflow-y-auto pe-1"
							>
								{items.map((item) => (
									<FileRow
										key={item.id}
										item={item}
										selected={item.id === selectedId}
										onSelect={setSelectedId}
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
							aria-label="بستن هشدار"
							className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-fgBody shrink-0"
						>
							<Icons.close className="w-3.5 h-3.5" />
						</button>
					</div>
				)}

				{/* {!hasFiles && (
					<p className="text-xs text-fgMuted text-center py-2">
						تصاویر را اضافه کنید تا ابزارها فعال شوند.
					</p>
				)} */}
			</Card>

			<div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
				{settingsPane}
				{previewPane}
			</div>

			<Card className="p-5 space-y-3">
				{busy && (
					<div className="space-y-1.5">
						<div className="flex items-center justify-between text-[11px] text-fgMuted">
							<span>در حال پردازش…</span>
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
								className="h-full bg-emerald-500 transition-[width]"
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
						disabled={busy || items.length === 0}
						onClick={runBatch}
					>
						<activeTool.icon className="w-4 h-4" />
						{busy ? "در حال پردازش…" : `اجرای ${activeTool.label}`}
					</Button>
					{busy ? (
						<Button
							variant="danger"
							className="sm:w-36 py-2.5"
							onClick={() => {
								cancelRef.current = true;
							}}
						>
							<Icons.close className="w-3.5 h-3.5" />
							لغو
						</Button>
					) : (
						<Button
							variant="subtle"
							className="sm:w-48 py-2.5"
							disabled={doneCount === 0}
							onClick={downloadAll}
						>
							<Icons.zip className="w-3.5 h-3.5" />
							دانلود همه ({num(doneCount, fa)}) ZIP
						</Button>
					)}
				</div>

				{busy && (
					<p className="text-[10px] text-fgMuted text-center">
						لغو بین فایل‌ها اعمال می‌شود — فایلی که همین حالا در حال رمزگذاری است
						تا پایان ادامه می‌یابد.
					</p>
				)}
			</Card>
		</div>
	);
}

export { TOOLS as IMAGE_TOOLS };
