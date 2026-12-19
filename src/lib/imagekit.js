// Offline image utilities for the Image Editor tool.
//
// Everything here runs in the page: no network, no worker, no WASM. The pure
// parts (validation, sniffing, geometry, filenames, alpha bounding box) are
// plain functions so they can be unit tested under node; the parts that need a
// canvas are kept at the bottom and take their inputs explicitly.

import { t } from "../i18n/index.js";

/* ------------------------------------------------------------- formats -- */

/** Output formats the tool offers. `lossy` decides whether the quality slider
    applies — PNG is encoded losslessly and has no quality knob. */
export const OUTPUT_FORMATS = [
	{ mime: "image/png", ext: "png", label: "PNG", lossy: false, alpha: true },
	{ mime: "image/jpeg", ext: "jpg", label: "JPEG", lossy: true, alpha: false },
	{ mime: "image/webp", ext: "webp", label: "WebP", lossy: true, alpha: true },
];

export const formatOf = (mime) =>
	OUTPUT_FORMATS.find((f) => f.mime === mime) ?? OUTPUT_FORMATS[0];

/** Input types that can be decoded. SVG is deliberately absent: an imported
    SVG is untrusted markup, and drawing one would mean handing the document a
    document. Raster only. */
export const INPUT_MIMES = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/gif",
	"image/bmp",
	"image/avif",
];

/** A single image at 8192² RGBA is 256MB of canvas backing store; two of those
    plus the source bitmap is where tabs start dying. Both the per-side and the
    total-pixel caps below are enforced before any canvas is allocated. */
export const MAX_SIDE = 8192;
export const MAX_PIXELS = 40_000_000;
/** Beyond this an input is rejected before decoding rather than after. */
export const MAX_FILE_BYTES = 40 * 1024 * 1024;

/* ------------------------------------------------------------ sniffing -- */

const startsWith = (bytes, sig, at = 0) =>
	sig.every((b, i) => bytes[at + i] === b);

/**
 * Reads the real format out of the first bytes. A `.png` that is actually a
 * JPEG, or an HTML error page saved with an image extension, is common enough
 * that `File.type` cannot be trusted — and `File.type` is itself derived from
 * the extension on several platforms.
 *
 * Returns a MIME string, or `null` when the header matches nothing known.
 */
export function sniffImageMime(bytes) {
	if (!bytes || bytes.length < 12) return null;
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
		return "image/png";
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
	if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
	if (startsWith(bytes, [0x42, 0x4d])) return "image/bmp";
	// RIFF....WEBP
	if (
		startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
		startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
	)
		return "image/webp";
	// ....ftypavif / ftypavis
	if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
		const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
		if (brand === "avif" || brand === "avis") return "image/avif";
	}
	return null;
}

/**
 * Decides whether a file may be decoded. `declared` is the browser's guess and
 * is only used to produce a better message; the verdict comes from the bytes.
 */
export function validateImage({ name = "", size = 0, bytes, declared = "" }) {
	if (size > MAX_FILE_BYTES)
		return {
			ok: false,
			reason: t("imaging.errors.tooLarge", {
				mb: Math.round(MAX_FILE_BYTES / 1024 / 1024),
			}),
		};
	if (size === 0) return { ok: false, reason: t("imaging.errors.empty") };

	const sniffed = sniffImageMime(bytes);
	if (!sniffed) {
		if (declared === "image/svg+xml" || /\.svg$/i.test(name))
			return {
				ok: false,
				reason: t("imaging.errors.svg"),
			};
		return { ok: false, reason: t("imaging.errors.unrecognized") };
	}
	if (!INPUT_MIMES.includes(sniffed))
		return {
			ok: false,
			reason: t("imaging.errors.unsupportedFormat", { format: sniffed }),
		};
	return { ok: true, mime: sniffed };
}

/* ------------------------------------------------------------ geometry -- */

/** Aspect presets, shared by the resizer and the cropper. `ratio` is w / h;
    `null` means the user is free. */
export const ASPECT_PRESETS = [
	{ key: "free", labelKey: "imaging.aspect.free", ratio: null },
	{ key: "1:1", labelKey: "imaging.aspect.square", ratio: 1 },
	{ key: "4:5", labelKey: "imaging.aspect.portrait", ratio: 4 / 5 },
	{ key: "16:9", labelKey: "imaging.aspect.landscape", ratio: 16 / 9 },
	{ key: "9:16", labelKey: "imaging.aspect.vertical", ratio: 9 / 16 },
];

export const aspectRatio = (key) =>
	ASPECT_PRESETS.find((p) => p.key === key)?.ratio ?? null;

/** A positive whole pixel count, or `fallback` when the input is blank, zero,
    negative or not a number. Deliberately does not clamp to MAX_SIDE: the
    caller needs to see the unclamped request to know it was reduced. */
const positiveInt = (v, fallback) => {
	const n = Math.round(Number(v));
	return Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * Resolves the requested output size for one image.
 *
 * `mode` is `"pixels"` or `"percent"`. With `lock` on, whichever side the user
 * last edited (`driver`) wins and the other is derived from the source's own
 * ratio — so a batch of differently-shaped images each keeps its proportions.
 *
 * Always returns at least 1×1, and never more than the safety caps.
 */
export function resolveResize({
	srcW,
	srcH,
	mode = "pixels",
	width,
	height,
	percent = 100,
	lock = true,
	driver = "width",
}) {
	if (!(srcW > 0 && srcH > 0)) return { width: 1, height: 1, capped: false };

	// What was asked for, before any safety limit — so the caller can be told
	// that the request was reduced rather than silently honoured.
	let askedW;
	let askedH;
	if (mode === "percent") {
		const scale = Math.max(0.01, Number(percent) || 100) / 100;
		askedW = Math.round(srcW * scale);
		askedH = Math.round(srcH * scale);
	} else if (lock) {
		const ratio = srcW / srcH;
		if (driver === "height") {
			askedH = positiveInt(height, srcH);
			askedW = Math.round(askedH * ratio);
		} else {
			askedW = positiveInt(width, srcW);
			askedH = Math.round(askedW / ratio);
		}
	} else {
		askedW = positiveInt(width, srcW);
		askedH = positiveInt(height, srcH);
	}

	let w = Math.max(1, Math.min(MAX_SIDE, askedW));
	let h = Math.max(1, Math.min(MAX_SIDE, askedH));

	// The per-side clamps can still leave a pixel count that is too large; scale
	// the pair down together so the aspect ratio survives the cap.
	let capped = w !== askedW || h !== askedH;
	if (w * h > MAX_PIXELS) {
		const k = Math.sqrt(MAX_PIXELS / (w * h));
		w = Math.max(1, Math.floor(w * k));
		h = Math.max(1, Math.floor(h * k));
		capped = true;
	}
	return { width: w, height: h, capped, upscaled: w > srcW || h > srcH };
}

/**
 * Keeps a crop rectangle inside the image and, when an aspect ratio is locked,
 * on that ratio. Coordinates are in the image's own pixel space.
 *
 * `anchor` says which corner stays put while the rest is adjusted — resizing
 * from the top-left must not drag the bottom-right along.
 */
export function clampCrop({ x, y, w, h }, imgW, imgH, ratio = null) {
	let width = Math.max(1, Math.round(w));
	let height = Math.max(1, Math.round(h));

	if (ratio) {
		// Fit the ratio inside the image first, then inside the request.
		height = Math.round(width / ratio);
		if (height > imgH) {
			height = imgH;
			width = Math.round(height * ratio);
		}
		if (width > imgW) {
			width = imgW;
			height = Math.round(width / ratio);
		}
	}

	width = Math.max(1, Math.min(imgW, width));
	height = Math.max(1, Math.min(imgH, height));

	const left = Math.max(0, Math.min(imgW - width, Math.round(x)));
	const top = Math.max(0, Math.min(imgH - height, Math.round(y)));
	return { x: left, y: top, w: width, h: height };
}

/** The largest centred rectangle of `ratio` that fits the image. */
export function centeredCrop(imgW, imgH, ratio = null) {
	if (!ratio) return { x: 0, y: 0, w: imgW, h: imgH };
	let w = imgW;
	let h = Math.round(w / ratio);
	if (h > imgH) {
		h = imgH;
		w = Math.round(h * ratio);
	}
	return clampCrop(
		{ x: Math.round((imgW - w) / 2), y: Math.round((imgH - h) / 2), w, h },
		imgW,
		imgH,
		ratio,
	);
}

/* --------------------------------------------------------- alpha trim -- */

/**
 * Bounding box of the pixels whose alpha is above `threshold` (0–255).
 *
 * `data` is RGBA, row-major, as `getImageData` hands it over. A threshold of 0
 * keeps every pixel that is not fully transparent; raising it discards faint
 * antialiasing haloes, which is the point of the knob.
 *
 * Returns `null` when nothing clears the threshold — a fully transparent image
 * has no bounding box, and inventing a 0×0 one would produce an invalid canvas.
 */
export function alphaBounds(data, width, height, threshold = 0) {
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	for (let y = 0; y < height; y++) {
		const row = y * width * 4;
		for (let x = 0; x < width; x++) {
			if (data[row + x * 4 + 3] > threshold) {
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				maxY = y;
			}
		}
	}
	if (maxX < 0) return null;
	return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Grows a bounding box by `pad` on every side, stopping at the image edges. */
export function padBounds(box, pad, imgW, imgH) {
	const p = Math.max(0, Math.round(pad));
	const left = Math.max(0, box.x - p);
	const top = Math.max(0, box.y - p);
	const right = Math.min(imgW, box.x + box.w + p);
	const bottom = Math.min(imgH, box.y + box.h + p);
	return { x: left, y: top, w: right - left, h: bottom - top };
}

/* --------------------------------------------------------- filenames -- */

const baseName = (name) => name.replace(/\.[^./\\]+$/, "");

/** Strips anything that would make the name a path, a hidden file, or a shell
    surprise. Chrome sanitises `a.download` too, but a predictable name beats
    whatever the browser decides to do with one. */
export function safeBaseName(name) {
	const base = baseName(String(name || ""))
		// Control characters, then path separators and shell metacharacters.
		// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
		.replace(/[\u0000-\u001f\u007f]/g, "")
		.replace(/[\\/?%*:|"<>]/g, "-")
		.replace(/^[.\s]+/, "")
		.replace(/[.\s]+$/, "")
		.slice(0, 80)
		.trim();
	return base || "image";
}

/**
 * Builds the output filename. The extension comes from the MIME the encoder
 * actually produced, never from the requested format — a browser that cannot
 * encode WebP hands back PNG, and calling that `.webp` would be a lie on disk.
 */
export function outputName(originalName, mime, suffix = "") {
	const { ext } = formatOf(mime);
	return `${safeBaseName(originalName)}${suffix}.${ext}`;
}

/** Makes every name in a batch unique by appending `-2`, `-3`, … to repeats. */
export function uniqueNames(names) {
	const seen = new Map();
	return names.map((name) => {
		const count = (seen.get(name) ?? 0) + 1;
		seen.set(name, count);
		if (count === 1) return name;
		const dot = name.lastIndexOf(".");
		return dot < 1
			? `${name}-${count}`
			: `${name.slice(0, dot)}-${count}${name.slice(dot)}`;
	});
}

/* ------------------------------------------------------------- numbers -- */

export function formatBytes(bytes) {
	const n = Number(bytes) || 0;
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/** Signed delta between an original and a processed size. `percent` is how much
    was removed, so a positive value means the output got smaller. */
export function sizeDelta(originalBytes, outputBytes) {
	const diff = outputBytes - originalBytes;
	const percent = originalBytes > 0 ? (-diff / originalBytes) * 100 : 0;
	return {
		bytes: diff,
		percent,
		smaller: diff < 0,
		larger: diff > 0,
	};
}

/* ----------------------------------------------------------- encoding -- */

/* Below this line the browser is required. Each helper takes what it needs and
   releases what it allocates, so nothing accumulates across a batch. */

/** Decodes a blob to an ImageBitmap. `createImageBitmap` is preferred because
    it decodes off the main thread and never touches the DOM; the `<img>` path
    is the fallback for a browser that lacks it for the given type. */
export async function decodeImage(blob) {
	if (typeof createImageBitmap === "function") {
		try {
			return await createImageBitmap(blob);
		} catch {
			/* fall through to the <img> decoder */
		}
	}
	const url = URL.createObjectURL(blob);
	try {
		const img = new Image();
		img.decoding = "sync";
		await new Promise((resolve, reject) => {
			img.onload = resolve;
			img.onerror = () => reject(new Error(t("imaging.errors.decode")));
			img.src = url;
		});
		return img;
	} finally {
		URL.revokeObjectURL(url);
	}
}

export const imageSize = (source) => ({
	width: source.width || source.naturalWidth || 0,
	height: source.height || source.naturalHeight || 0,
});

export const closeImage = (source) => {
	if (source && typeof source.close === "function") source.close();
};

/**
 * Draws `source` onto a fresh canvas of exactly `width`×`height`, optionally
 * taking only the `crop` rectangle of the source.
 *
 * `background` fills before the draw — needed for JPEG, which has no alpha, so
 * a transparent source would otherwise come out with black where it was clear.
 * Leaving it null keeps the canvas transparent.
 */
export function drawToCanvas({
	source,
	width,
	height,
	crop = null,
	background = null,
}) {
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width));
	canvas.height = Math.max(1, Math.round(height));
	const ctx = canvas.getContext("2d", { alpha: !background });
	if (!ctx) throw new Error(t("imaging.errors.canvas"));
	if (background) {
		ctx.fillStyle = background;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
	}
	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = "high";
	const { width: sw, height: sh } = imageSize(source);
	const box = crop ?? { x: 0, y: 0, w: sw, h: sh };
	ctx.drawImage(
		source,
		box.x,
		box.y,
		box.w,
		box.h,
		0,
		0,
		canvas.width,
		canvas.height,
	);
	return canvas;
}

/** Frees a canvas's backing store. Dropping the reference is enough in theory;
    in practice shrinking it first gets the memory back without waiting for GC. */
export const releaseCanvas = (canvas) => {
	if (!canvas) return;
	canvas.width = 1;
	canvas.height = 1;
};

/**
 * Encodes a canvas and reports the MIME that came back.
 *
 * `toBlob` silently substitutes PNG for a format it cannot encode, so the
 * result's own `type` is read back and returned — callers name their files from
 * that, and the UI warns when it differs from what was asked for.
 */
export async function encodeCanvas(canvas, mime, quality = 0.9) {
	const { lossy } = formatOf(mime);
	const blob = await new Promise((resolve) => {
		canvas.toBlob(
			resolve,
			mime,
			lossy ? Math.min(1, Math.max(0.01, quality)) : undefined,
		);
	});
	if (!blob) throw new Error(t("imaging.errors.encode"));
	const actual = INPUT_MIMES.includes(blob.type) ? blob.type : "image/png";
	return { blob, mime: actual, fellBack: actual !== mime };
}

/** Pixel data for alpha analysis, read from a downscaled copy when the image is
    large — a bounding box does not need 40M pixels to be found, and reading
    that many is both slow and a big allocation. */
export function readPixels(source, maxSide = 1400) {
	const { width, height } = imageSize(source);
	const scale = Math.min(1, maxSide / Math.max(width, height));
	const w = Math.max(1, Math.round(width * scale));
	const h = Math.max(1, Math.round(height * scale));
	const canvas = drawToCanvas({ source, width: w, height: h });
	const ctx = canvas.getContext("2d");
	const data = ctx.getImageData(0, 0, w, h).data;
	releaseCanvas(canvas);
	return { data, width: w, height: h, scale };
}

/** Maps a box found on a scaled copy back onto the full-size image, rounding
    outward so the trim never clips a pixel the analysis said was visible. */
export function unscaleBox(box, scale, imgW, imgH) {
	if (scale >= 1) return box;
	const x = Math.max(0, Math.floor(box.x / scale));
	const y = Math.max(0, Math.floor(box.y / scale));
	return {
		x,
		y,
		w: Math.min(imgW - x, Math.ceil(box.w / scale) + 1),
		h: Math.min(imgH - y, Math.ceil(box.h / scale) + 1),
	};
}

/** True when any pixel is not fully opaque. Used to tell "nothing to trim"
    apart from "this image has no alpha channel at all". */
export function hasAlpha(data) {
	for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
	return false;
}

/**
 * Decides what the trim tool should do with one image.
 *
 * Having no transparent border is a normal outcome, not an error: an ordinary
 * photo is fully opaque, and a mixed batch of photos and logos has to survive
 * intact. So this never refuses an image — it either returns a box to crop to,
 * or says to keep the original dimensions and why.
 *
 * `reason` is `"opaque"` (no alpha channel at all) or `"empty"` (every pixel is
 * below the threshold, so there is no visible content to crop to). A fully
 * transparent image deliberately keeps its size rather than collapsing to a
 * zero-sized canvas.
 */
export function planTrim({
	data,
	width,
	height,
	imgW,
	imgH,
	scale = 1,
	threshold = 0,
	padding = 0,
}) {
	if (!hasAlpha(data)) return { trim: false, reason: "opaque" };
	const found = alphaBounds(data, width, height, threshold);
	if (!found) return { trim: false, reason: "empty" };

	const box = padBounds(
		unscaleBox(found, scale, imgW, imgH),
		padding,
		imgW,
		imgH,
	);
	return {
		trim: true,
		reason: null,
		box,
		// False when the visible content already fills the image: the file is
		// still processed, there was just no margin to remove.
		changed: box.w !== imgW || box.h !== imgH,
	};
}
