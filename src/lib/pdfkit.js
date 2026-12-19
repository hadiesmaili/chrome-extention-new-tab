// Offline PDF writer for the Image to PDF tool.
//
// Same rules as the rest of the toolkit: no network, no worker, no WASM, no
// dependency. Everything here is pure — it takes already-encoded JPEG bytes
// plus a page geometry and returns the PDF bytes — so it is unit testable
// under node and the canvas work stays in the component.
//
// Why JPEG only: `/DCTDecode` lets a JPEG be copied into the file byte for
// byte, which is the one image format a PDF can carry with no re-compression
// and no code. A PNG would mean either a deflate implementation (orders of
// magnitude more code) or unpacking its predictors by hand, and the page is
// going to be viewed, not re-edited. Anything that is not already a usable
// baseline JPEG is re-encoded to one by the caller.

import { t } from "../i18n/index.js";

/* --------------------------------------------------------------- units -- */

/** PDF's unit is 1/72 inch ("point"). */
export const mmToPt = (mm) => (Number(mm) || 0) * (72 / 25.4);

/** Pixels have no physical size, so a pixel count has to be read at some
    density to become a page size. 96 is what CSS and every browser assume, so
    a screenshot comes out the size it looks on screen. */
export const PX_PER_INCH = 96;
export const pxToPt = (px) => (Number(px) || 0) * (72 / PX_PER_INCH);

/** Page sizes offered by the tool, in points, portrait. `fit: true` means the
    page takes the image's own size instead of a fixed one. */
export const PAGE_PRESETS = [
	{ key: "a4", label: "A4", width: 595.28, height: 841.89 },
	{ key: "letter", label: "Letter", width: 612, height: 792 },
	{ key: "a5", label: "A5", width: 419.53, height: 595.28 },
	{ key: "a3", label: "A3", width: 841.89, height: 1190.55 },
	{
		key: "fit",
		labelKey: "imaging.pdf.pageFit",
		width: 0,
		height: 0,
		fit: true,
	},
];

export const pagePreset = (key) =>
	PAGE_PRESETS.find((p) => p.key === key) ?? PAGE_PRESETS[0];

export const ORIENTATIONS = [
	{ key: "auto", labelKey: "imaging.pdf.orientAuto" },
	{ key: "portrait", labelKey: "imaging.pdf.orientPortrait" },
	{ key: "landscape", labelKey: "imaging.pdf.orientLandscape" },
];

/* --------------------------------------------------------------- layout -- */

/**
 * Places one image on one page.
 *
 * The image is scaled to fit inside the margins with its aspect ratio kept and
 * is centred in what is left. `upscale: false` keeps an image smaller than the
 * page at its own size rather than blowing it up to the margins.
 *
 * Returns the page box and the image box, both in points, with the origin at
 * the bottom-left corner — PDF's own coordinate system, so the caller does no
 * flipping.
 */
export function layoutPage({
	imageWidth,
	imageHeight,
	preset = "a4",
	orientation = "auto",
	marginMm = 0,
	upscale = true,
}) {
	const iw = Math.max(1, Number(imageWidth) || 1);
	const ih = Math.max(1, Number(imageHeight) || 1);
	const margin = Math.max(0, mmToPt(marginMm));
	const page = pagePreset(preset);

	let pageWidth;
	let pageHeight;

	if (page.fit) {
		// The page is the image plus its margins, so there is nothing to centre
		// and no orientation to pick — the image decides both.
		pageWidth = pxToPt(iw) + margin * 2;
		pageHeight = pxToPt(ih) + margin * 2;
	} else {
		const landscape =
			orientation === "landscape" || (orientation === "auto" && iw > ih);
		pageWidth = landscape ? page.height : page.width;
		pageHeight = landscape ? page.width : page.height;
	}

	// A margin wider than the page itself would leave a negative content box;
	// it is clamped to leave at least one point to draw into.
	const boxW = Math.max(1, pageWidth - margin * 2);
	const boxH = Math.max(1, pageHeight - margin * 2);

	let scale = Math.min(boxW / pxToPt(iw), boxH / pxToPt(ih));
	if (!upscale) scale = Math.min(1, scale);

	const width = pxToPt(iw) * scale;
	const height = pxToPt(ih) * scale;

	return {
		pageWidth,
		pageHeight,
		x: (pageWidth - width) / 2,
		y: (pageHeight - height) / 2,
		width,
		height,
	};
}

/* ----------------------------------------------------------- jpeg probe -- */

/**
 * Reads size, component count and coding mode out of a JPEG's SOF marker.
 *
 * Needed because a JPEG is only copied in verbatim when the PDF can describe
 * it: baseline or extended-sequential coding, and 1 (grey) or 3 (YCbCr)
 * components. Progressive JPEGs and CMYK scans are handed back as-is here and
 * rejected by the caller, which re-encodes them instead.
 *
 * Returns `null` when the bytes are not a JPEG or the marker chain is broken.
 */
export function readJpegMeta(bytes) {
	if (!bytes || bytes.length < 4) return null;
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

	let at = 2;
	while (at + 3 < bytes.length) {
		// Markers are 0xFF followed by a non-zero, non-0xFF byte; any run of
		// fill bytes between segments is skipped.
		if (bytes[at] !== 0xff) {
			at++;
			continue;
		}
		const marker = bytes[at + 1];
		if (marker === 0xff) {
			at++;
			continue;
		}
		// Standalone markers carry no length field.
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
			at += 2;
			continue;
		}
		const length = (bytes[at + 2] << 8) | bytes[at + 3];
		if (length < 2) return null;

		const isSof =
			marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
		if (isSof) {
			if (at + 9 >= bytes.length) return null;
			const precision = bytes[at + 4];
			const height = (bytes[at + 5] << 8) | bytes[at + 6];
			const width = (bytes[at + 7] << 8) | bytes[at + 8];
			const components = bytes[at + 9];
			return {
				width,
				height,
				components,
				precision,
				// 0xC0 baseline, 0xC1 extended sequential — both are what
				// `/DCTDecode` is specified to read.
				sequential: marker === 0xc0 || marker === 0xc1,
			};
		}
		// SOS: the entropy-coded data starts here and holds no more markers
		// worth scanning for geometry.
		if (marker === 0xda) return null;
		at += 2 + length;
	}
	return null;
}

/** Whether a JPEG's bytes can be copied into a PDF untouched. */
export function canEmbedJpeg(meta) {
	return Boolean(
		meta?.sequential &&
			meta.precision === 8 &&
			(meta.components === 1 || meta.components === 3) &&
			meta.width > 0 &&
			meta.height > 0,
	);
}

export const colorSpaceFor = (components) =>
	components === 1 ? "DeviceGray" : "DeviceRGB";

/* ---------------------------------------------------------------- write -- */

const encoder = new TextEncoder();

/** Numbers in a PDF are plain decimals — no exponent form, which is why
    `toFixed` is used rather than `String(n)`: a tiny margin would otherwise be
    written as `1e-7` and rejected. Trailing zeros are trimmed to keep the
    content streams short. */
const n = (value) => {
	const fixed = (Number(value) || 0).toFixed(4);
	return fixed.replace(/\.?0+$/, "") || "0";
};

/** A text string that may hold Persian: PDF's `PDFDocEncoding` cannot, so it
    goes out as a UTF-16BE hex string with the byte-order mark the format uses
    to recognise one. */
function textString(value) {
	const text = String(value ?? "");
	let hex = "feff";
	for (const char of text) {
		const code = char.codePointAt(0);
		if (code > 0xffff) {
			const v = code - 0x10000;
			hex += (0xd800 + (v >> 10)).toString(16).padStart(4, "0");
			hex += (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, "0");
		} else {
			hex += code.toString(16).padStart(4, "0");
		}
	}
	return `<${hex}>`;
}

/** `D:YYYYMMDDHHmmSS+HH'mm'` — the only date syntax the format defines. */
function pdfDate(date) {
	const p = (v) => String(v).padStart(2, "0");
	const offset = -date.getTimezoneOffset();
	const sign = offset < 0 ? "-" : "+";
	const abs = Math.abs(offset);
	return `D:${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}${p(
		date.getHours(),
	)}${p(date.getMinutes())}${p(date.getSeconds())}${sign}${p(Math.floor(abs / 60))}'${p(
		abs % 60,
	)}'`;
}

/**
 * Writes a PDF out of laid-out pages.
 *
 * `pages` is `[{ pageWidth, pageHeight, x, y, width, height, image }]` where
 * `image` is `{ bytes, width, height, colorSpace }` and `bytes` is a complete
 * JPEG — see `canEmbedJpeg`. One image per page, in the order given.
 *
 * The file is assembled as a flat list of byte chunks whose running length is
 * the byte offset of whatever comes next, because the cross-reference table at
 * the end has to name the exact offset of every object. Everything is written
 * once, in order, and the offsets are recorded as it goes.
 */
export function buildPdf(pages, { title = "", producer = "devTab" } = {}) {
	if (!Array.isArray(pages) || pages.length === 0)
		throw new Error(t("imaging.pdf.noPages"));

	const parts = [];
	let length = 0;
	const push = (chunk) => {
		const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
		parts.push(bytes);
		length += bytes.length;
	};

	// Objects 1 catalog, 2 page tree, 3 document info, then three per page.
	const PAGE_BASE = 4;
	const pageId = (i) => PAGE_BASE + i * 3;
	const contentId = (i) => pageId(i) + 1;
	const imageId = (i) => pageId(i) + 2;
	const objectCount = 3 + pages.length * 3;

	const offsets = new Array(objectCount + 1).fill(0);
	const open = (id) => {
		offsets[id] = length;
		push(`${id} 0 obj\n`);
	};
	const close = () => push("endobj\n");

	push("%PDF-1.4\n");
	// A comment of high bytes on line two: it is what tells a transfer tool
	// that the file is binary and must not be newline-translated.
	push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

	open(1);
	push("<< /Type /Catalog /Pages 2 0 R >>\n");
	close();

	open(2);
	const kids = pages.map((_, i) => `${pageId(i)} 0 R`).join(" ");
	push(`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>\n`);
	close();

	open(3);
	push(
		`<< /Title ${textString(title)} /Producer ${textString(producer)} /Creator ${textString(
			producer,
		)} /CreationDate (${pdfDate(new Date())}) >>\n`,
	);
	close();

	pages.forEach((page, i) => {
		open(pageId(i));
		push(
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.pageWidth)} ${n(
				page.pageHeight,
			)}] /Resources << /XObject << /Im0 ${imageId(i)} 0 R >> >> /Contents ${contentId(
				i,
			)} 0 R >>\n`,
		);
		close();

		// The image XObject is drawn in a 1×1 unit square, so the matrix is the
		// placement: scale to the box, translate to its lower-left corner.
		const stream = `q\n${n(page.width)} 0 0 ${n(page.height)} ${n(page.x)} ${n(
			page.y,
		)} cm\n/Im0 Do\nQ\n`;
		const streamBytes = encoder.encode(stream);
		open(contentId(i));
		push(`<< /Length ${streamBytes.length} >>\nstream\n`);
		push(streamBytes);
		push("endstream\n");
		close();

		const image = page.image;
		open(imageId(i));
		push(
			`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${
				image.height
			} /ColorSpace /${image.colorSpace ?? "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${
				image.bytes.length
			} >>\nstream\n`,
		);
		push(image.bytes);
		push("\nendstream\n");
		close();
	});

	// Cross-reference table. Every entry is exactly 20 bytes — ten digits of
	// offset, a space, five of generation, a space, the type, then two more
	// characters — and a reader seeks by multiplying, so the widths are fixed.
	const xrefAt = length;
	push(`xref\n0 ${objectCount + 1}\n`);
	push("0000000000 65535 f \n");
	for (let id = 1; id <= objectCount; id++)
		push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);

	push(
		`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`,
	);

	const out = new Uint8Array(length);
	let at = 0;
	for (const chunk of parts) {
		out.set(chunk, at);
		at += chunk.length;
	}
	return out;
}

/** The written bytes as a downloadable blob. */
export const pdfBlob = (pages, meta) =>
	new Blob([buildPdf(pages, meta)], { type: "application/pdf" });

/** `report.png` → `report.pdf`, with the same sanitising the image tools use
    applied by the caller via `safeBaseName`. */
export const pdfName = (base) => `${base || "document"}.pdf`;
