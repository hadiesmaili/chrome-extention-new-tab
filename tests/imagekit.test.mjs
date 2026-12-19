import assert from "node:assert/strict";
import test from "node:test";
import {
	ASPECT_PRESETS,
	alphaBounds,
	aspectRatio,
	centeredCrop,
	clampCrop,
	formatBytes,
	formatOf,
	hasAlpha,
	INPUT_MIMES,
	MAX_FILE_BYTES,
	MAX_PIXELS,
	MAX_SIDE,
	OUTPUT_FORMATS,
	outputName,
	padBounds,
	planTrim,
	resolveResize,
	safeBaseName,
	sizeDelta,
	sniffImageMime,
	uniqueNames,
	unscaleBox,
	validateImage,
} from "../src/lib/imagekit.js";

/* ------------------------------------------------------------- fixtures -- */

const header = (...bytes) => {
	const out = new Uint8Array(16);
	out.set(bytes);
	return out;
};

const PNG = header(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = header(0xff, 0xd8, 0xff, 0xe0);
const GIF = header(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
const BMP = header(0x42, 0x4d, 0x00, 0x00);

const WEBP = (() => {
	const out = new Uint8Array(16);
	out.set([0x52, 0x49, 0x46, 0x46], 0);
	out.set([0x57, 0x45, 0x42, 0x50], 8);
	return out;
})();

const AVIF = (() => {
	const out = new Uint8Array(16);
	out.set([0x66, 0x74, 0x79, 0x70], 4);
	out.set([0x61, 0x76, 0x69, 0x66], 8);
	return out;
})();

/** An RGBA buffer with one opaque block, used by the alpha-trim tests. */
function rgbaWithBlock(width, height, block, alpha = 255) {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = block.y; y < block.y + block.h; y++) {
		for (let x = block.x; x < block.x + block.w; x++) {
			const at = (y * width + x) * 4;
			data[at] = 10;
			data[at + 1] = 200;
			data[at + 2] = 120;
			data[at + 3] = alpha;
		}
	}
	return data;
}

/* ------------------------------------------------------------- sniffing -- */

test("sniffs every supported format from its signature, not its extension", () => {
	assert.equal(sniffImageMime(PNG), "image/png");
	assert.equal(sniffImageMime(JPEG), "image/jpeg");
	assert.equal(sniffImageMime(GIF), "image/gif");
	assert.equal(sniffImageMime(BMP), "image/bmp");
	assert.equal(sniffImageMime(WEBP), "image/webp");
	assert.equal(sniffImageMime(AVIF), "image/avif");
	// A RIFF container that is not WEBP must not pass as one.
	const riffWave = new Uint8Array(16);
	riffWave.set([0x52, 0x49, 0x46, 0x46], 0);
	riffWave.set([0x57, 0x41, 0x56, 0x45], 8);
	assert.equal(sniffImageMime(riffWave), null);
});

test("rejects corrupt, empty, oversized and non-raster inputs", () => {
	// A JPEG wearing a .png extension is accepted — as a JPEG.
	assert.deepEqual(
		validateImage({
			name: "photo.png",
			size: 100,
			bytes: JPEG,
			declared: "image/png",
		}),
		{ ok: true, mime: "image/jpeg" },
	);

	// Markup saved with an image extension: no signature, so no decode.
	const html = new TextEncoder().encode("<!doctype html><script>x</script>");
	const bad = validateImage({ name: "x.png", size: html.length, bytes: html });
	assert.equal(bad.ok, false);
	assert.match(bad.reason, /not recognised/);

	// SVG is refused by name as well as by signature: it is markup, not raster.
	const svg = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
	const refused = validateImage({
		name: "logo.svg",
		size: svg.length,
		bytes: svg,
		declared: "image/svg+xml",
	});
	assert.equal(refused.ok, false);
	assert.match(refused.reason, /SVG/);

	assert.equal(validateImage({ name: "a.png", size: 0, bytes: PNG }).ok, false);
	assert.equal(
		validateImage({ name: "a.png", size: MAX_FILE_BYTES + 1, bytes: PNG }).ok,
		false,
	);
	// A truncated header cannot be identified either.
	assert.equal(
		validateImage({ name: "a.png", size: 4, bytes: PNG.slice(0, 4) }).ok,
		false,
	);
});

test("every sniffable input type is one the tool claims to accept", () => {
	for (const mime of [PNG, JPEG, GIF, BMP, WEBP, AVIF].map(sniffImageMime))
		assert.ok(INPUT_MIMES.includes(mime), `${mime} must be accepted`);
});

/* -------------------------------------------------------------- formats -- */

test("format table marks PNG lossless and alpha-capable, JPEG neither", () => {
	assert.equal(formatOf("image/png").lossy, false);
	assert.equal(formatOf("image/png").alpha, true);
	assert.equal(formatOf("image/jpeg").lossy, true);
	assert.equal(
		formatOf("image/jpeg").alpha,
		false,
		"JPEG has no alpha channel",
	);
	assert.equal(formatOf("image/webp").lossy, true);
	assert.equal(formatOf("image/webp").alpha, true);
	// An unknown MIME must not crash a caller mid-batch.
	assert.equal(formatOf("image/tiff"), OUTPUT_FORMATS[0]);
});

/* ------------------------------------------------------------ filenames -- */

test("output extension follows the encoder's MIME, never the request", () => {
	// This is the WebP-unsupported path: the encoder fell back to PNG, so the
	// name must say png — writing PNG bytes to a .webp file would be a lie.
	assert.equal(
		outputName("shot.jpg", "image/png", "-converted"),
		"shot-converted.png",
	);
	assert.equal(
		outputName("shot.png", "image/jpeg", "-compressed"),
		"shot-compressed.jpg",
	);
	assert.equal(
		outputName("shot.png", "image/webp", "-resized"),
		"shot-resized.webp",
	);
	// A name with no extension, and one with several dots.
	assert.equal(outputName("shot", "image/png", ""), "shot.png");
	assert.equal(
		outputName("my.photo.v2.png", "image/webp", "-trimmed"),
		"my.photo.v2-trimmed.webp",
	);
});

test("filenames cannot escape the download directory or hide themselves", () => {
	// Every separator becomes a dash, so no segment of the result can be read as
	// a path — what is left of a traversal attempt is one flat filename.
	for (const attack of [
		"../../etc/passwd.png",
		"..\\win\\sys.png",
		"/abs/path.png",
		"C:\\users\\x.png",
	]) {
		const safe = safeBaseName(attack);
		assert.ok(!/[/\\]/.test(safe), `${attack} left a separator in ${safe}`);
		assert.ok(safe.length > 0);
	}
	assert.equal(safeBaseName("../../etc/passwd.png"), "-..-etc-passwd");
	assert.equal(safeBaseName(".hidden.png"), "hidden");
	assert.equal(safeBaseName('a"b<c>d|e.png'), "a-b-c-d-e");
	// Nothing usable left, and a missing name, both fall back rather than
	// producing a file called ".png".
	assert.equal(safeBaseName("...png"), "image");
	assert.equal(safeBaseName(""), "image");
	assert.equal(safeBaseName(null), "image");
	assert.ok(safeBaseName("x".repeat(500)).length <= 80);
	// Persian filenames are kept intact.
	assert.equal(safeBaseName("طرح-نهایی.png"), "طرح-نهایی");
});

test("a batch never writes two files to the same name", () => {
	assert.deepEqual(uniqueNames(["a.png", "a.png", "a.png", "b.png"]), [
		"a.png",
		"a-2.png",
		"a-3.png",
		"b.png",
	]);
	// Two different sources that converge on one output name (same base, two
	// input formats) must still come out distinct.
	assert.deepEqual(uniqueNames(["logo.webp", "logo.webp"]), [
		"logo.webp",
		"logo-2.webp",
	]);
	assert.deepEqual(uniqueNames([]), []);
});

/* --------------------------------------------------------------- resize -- */

test("locked aspect ratio derives the other side from the source", () => {
	const wide = { srcW: 1920, srcH: 1080 };
	// Driving the width.
	assert.deepEqual(resolveResize({ ...wide, width: 960, driver: "width" }), {
		width: 960,
		height: 540,
		capped: false,
		upscaled: false,
	});
	// Driving the height instead.
	assert.deepEqual(resolveResize({ ...wide, height: 540, driver: "height" }), {
		width: 960,
		height: 540,
		capped: false,
		upscaled: false,
	});
	// A non-integer ratio still lands on whole pixels.
	const odd = resolveResize({ srcW: 1000, srcH: 333, width: 500 });
	assert.equal(odd.width, 500);
	assert.equal(odd.height, Math.round(500 / (1000 / 333)));
});

test("unlocked aspect ratio applies both dimensions exactly", () => {
	assert.deepEqual(
		resolveResize({
			srcW: 1920,
			srcH: 1080,
			width: 400,
			height: 400,
			lock: false,
		}),
		{ width: 400, height: 400, capped: false, upscaled: false },
	);
	// Deliberate distortion is the point of unlocking; the ratio is not restored.
	const squashed = resolveResize({
		srcW: 100,
		srcH: 100,
		width: 300,
		height: 50,
		lock: false,
	});
	assert.equal(squashed.width, 300);
	assert.equal(squashed.height, 50);
});

test("percentage scaling keeps the ratio and flags upscaling", () => {
	assert.deepEqual(
		resolveResize({ srcW: 800, srcH: 600, mode: "percent", percent: 50 }),
		{ width: 400, height: 300, capped: false, upscaled: false },
	);
	const up = resolveResize({
		srcW: 800,
		srcH: 600,
		mode: "percent",
		percent: 200,
	});
	assert.deepEqual([up.width, up.height], [1600, 1200]);
	assert.equal(up.upscaled, true, "the user must be told this is an upscale");
});

test("resize never returns a zero, negative or unsafe size", () => {
	for (const bad of [0, -100, Number.NaN, undefined, null, ""]) {
		const out = resolveResize({
			srcW: 100,
			srcH: 100,
			width: bad,
			lock: false,
			height: bad,
		});
		assert.ok(
			out.width >= 1 && out.height >= 1,
			`width=${bad} produced ${out.width}`,
		);
	}
	// Per-side cap.
	const huge = resolveResize({
		srcW: 100,
		srcH: 100,
		width: 999999,
		lock: false,
		height: 10,
	});
	assert.ok(huge.width <= MAX_SIDE);
	assert.equal(huge.capped, true);

	// Total-pixel cap, with the ratio preserved through the clamp.
	const massive = resolveResize({
		srcW: 8000,
		srcH: 8000,
		mode: "percent",
		percent: 100,
	});
	assert.ok(massive.width * massive.height <= MAX_PIXELS);
	assert.equal(massive.capped, true);
	assert.equal(massive.width, massive.height, "a square source stays square");

	// A degenerate source cannot produce a 0-sized canvas.
	assert.deepEqual(resolveResize({ srcW: 0, srcH: 0 }), {
		width: 1,
		height: 1,
		capped: false,
	});
});

/* ----------------------------------------------------------------- crop -- */

test("every required aspect preset is offered and resolves to a ratio", () => {
	assert.deepEqual(
		ASPECT_PRESETS.map((p) => p.key),
		["free", "1:1", "4:5", "16:9", "9:16"],
	);
	assert.equal(aspectRatio("free"), null);
	assert.equal(aspectRatio("1:1"), 1);
	assert.equal(aspectRatio("4:5"), 4 / 5);
	assert.equal(aspectRatio("16:9"), 16 / 9);
	assert.equal(aspectRatio("9:16"), 9 / 16);
	assert.equal(aspectRatio("nope"), null, "an unknown key must not throw");
});

test("the centred crop for each required ratio fits inside the image", () => {
	const imgW = 1000;
	const imgH = 800;
	for (const { key, ratio } of ASPECT_PRESETS) {
		const box = centeredCrop(imgW, imgH, ratio);
		assert.ok(box.x >= 0 && box.y >= 0, `${key} starts off-image`);
		assert.ok(box.x + box.w <= imgW, `${key} overflows the width`);
		assert.ok(box.y + box.h <= imgH, `${key} overflows the height`);
		assert.ok(box.w >= 1 && box.h >= 1, `${key} is empty`);
		if (ratio)
			// Rounding to whole pixels costs at most a pixel of precision.
			assert.ok(Math.abs(box.w / box.h - ratio) < 0.01, `${key} is off-ratio`);
	}
	// Free fills the whole image.
	assert.deepEqual(centeredCrop(imgW, imgH, null), {
		x: 0,
		y: 0,
		w: imgW,
		h: imgH,
	});
});

test("a crop rectangle is held inside the image whatever is asked for", () => {
	// Dragged off the right edge.
	assert.deepEqual(clampCrop({ x: 950, y: 0, w: 200, h: 100 }, 1000, 800), {
		x: 800,
		y: 0,
		w: 200,
		h: 100,
	});
	// Negative origin.
	assert.deepEqual(clampCrop({ x: -50, y: -50, w: 100, h: 100 }, 1000, 800), {
		x: 0,
		y: 0,
		w: 100,
		h: 100,
	});
	// Larger than the image on both axes.
	const big = clampCrop({ x: 0, y: 0, w: 5000, h: 5000 }, 1000, 800);
	assert.deepEqual(big, { x: 0, y: 0, w: 1000, h: 800 });
	// Zero and negative sizes become the 1px minimum, never an empty canvas.
	assert.deepEqual(clampCrop({ x: 10, y: 10, w: 0, h: -5 }, 100, 100), {
		x: 10,
		y: 10,
		w: 1,
		h: 1,
	});
});

test("a locked ratio survives clamping against the image bounds", () => {
	// 16:9 requested wider than the image allows: the ratio wins, the size shrinks.
	const box = clampCrop({ x: 0, y: 0, w: 4000, h: 100 }, 1000, 300, 16 / 9);
	assert.ok(box.w <= 1000 && box.h <= 300);
	assert.ok(Math.abs(box.w / box.h - 16 / 9) < 0.02);
	// A tall image with a 9:16 crop.
	const tall = clampCrop({ x: 0, y: 0, w: 900, h: 100 }, 900, 1600, 9 / 16);
	assert.ok(Math.abs(tall.w / tall.h - 9 / 16) < 0.02);
	assert.ok(tall.x + tall.w <= 900 && tall.y + tall.h <= 1600);
});

test("a relative crop maps onto a differently-sized image in the batch", () => {
	// The rectangle authored on a 1000x800 preview, re-expressed for a 500x400
	// image: half the dimensions, so half the rectangle.
	const authored = { x: 100, y: 80, w: 400, h: 320 };
	const scaled = {
		x: (authored.x / 1000) * 500,
		y: (authored.y / 800) * 400,
		w: (authored.w / 1000) * 500,
		h: (authored.h / 800) * 400,
	};
	assert.deepEqual(clampCrop(scaled, 500, 400), {
		x: 50,
		y: 40,
		w: 200,
		h: 160,
	});
});

/* --------------------------------------------------------- alpha trim -- */

test("finds the bounding box of the visible pixels", () => {
	const data = rgbaWithBlock(100, 100, { x: 20, y: 30, w: 40, h: 25 });
	assert.deepEqual(alphaBounds(data, 100, 100, 0), {
		x: 20,
		y: 30,
		w: 40,
		h: 25,
	});
});

test("a fully transparent image has no bounding box at all", () => {
	const data = new Uint8ClampedArray(50 * 50 * 4); // every alpha is 0
	assert.equal(
		alphaBounds(data, 50, 50, 0),
		null,
		"null is what stops a 0-sized canvas being allocated",
	);
});

test("an image with no transparent border reports its whole self", () => {
	const data = rgbaWithBlock(30, 20, { x: 0, y: 0, w: 30, h: 20 });
	assert.deepEqual(alphaBounds(data, 30, 20, 0), { x: 0, y: 0, w: 30, h: 20 });
});

test("the alpha threshold decides what counts as visible", () => {
	// A faint halo at alpha 40 around a solid core.
	const data = rgbaWithBlock(60, 60, { x: 5, y: 5, w: 50, h: 50 }, 40);
	for (let y = 20; y < 40; y++)
		for (let x = 20; x < 40; x++) data[(y * 60 + x) * 4 + 3] = 255;

	// At threshold 0 the halo is content.
	assert.deepEqual(alphaBounds(data, 60, 60, 0), { x: 5, y: 5, w: 50, h: 50 });
	// Above the halo's alpha, only the solid core survives.
	assert.deepEqual(alphaBounds(data, 60, 60, 40), {
		x: 20,
		y: 20,
		w: 20,
		h: 20,
	});
	// A threshold of 254 keeps only fully opaque pixels.
	assert.deepEqual(alphaBounds(data, 60, 60, 254), {
		x: 20,
		y: 20,
		w: 20,
		h: 20,
	});
});

test("transparent is not the same thing as white", () => {
	// An opaque white field: nothing here is transparent, so nothing is trimmed.
	const data = new Uint8ClampedArray(20 * 20 * 4).fill(255);
	assert.equal(hasAlpha(data), false);
	assert.deepEqual(alphaBounds(data, 20, 20, 0), { x: 0, y: 0, w: 20, h: 20 });
});

test("detects whether an image has any transparency at all", () => {
	const opaque = new Uint8ClampedArray(10 * 10 * 4).fill(255);
	assert.equal(hasAlpha(opaque), false);
	const withAlpha = new Uint8ClampedArray(10 * 10 * 4).fill(255);
	withAlpha[3] = 128;
	assert.equal(hasAlpha(withAlpha), true);
	assert.equal(
		hasAlpha(new Uint8ClampedArray(400)),
		true,
		"all-zero alpha counts",
	);
});

test("an ordinary opaque photo is processed, not refused", () => {
	// The bug this covers: a normal JPEG has every alpha at 255, and the trim
	// tool used to throw on it. Having no transparent border is a normal
	// outcome — the image must still go through, at its own size.
	const photo = new Uint8ClampedArray(40 * 30 * 4).fill(255);
	const plan = planTrim({
		data: photo,
		width: 40,
		height: 30,
		imgW: 40,
		imgH: 30,
	});
	assert.equal(plan.trim, false, "there is nothing to crop to");
	assert.equal(plan.reason, "opaque");
	assert.equal(plan.box, undefined, "no box means keep the original size");
});

test("a fully transparent image keeps its size instead of collapsing", () => {
	const blank = new Uint8ClampedArray(20 * 20 * 4); // every alpha is 0
	const plan = planTrim({
		data: blank,
		width: 20,
		height: 20,
		imgW: 20,
		imgH: 20,
	});
	assert.equal(plan.trim, false, "a 0-sized canvas is never allocated");
	assert.equal(plan.reason, "empty");
});

test("an image with a transparent border reports the box to crop to", () => {
	const data = rgbaWithBlock(100, 100, { x: 20, y: 30, w: 40, h: 25 });
	const plan = planTrim({
		data,
		width: 100,
		height: 100,
		imgW: 100,
		imgH: 100,
	});
	assert.equal(plan.trim, true);
	assert.equal(plan.reason, null);
	assert.deepEqual(plan.box, { x: 20, y: 30, w: 40, h: 25 });
	assert.equal(plan.changed, true, "the output is smaller than the input");
});

test("transparent content that already fills the image is still processed", () => {
	// Alpha is present but there is no margin: the file goes through, and
	// `changed` is what tells the UI the dimensions did not move.
	const data = rgbaWithBlock(30, 20, { x: 0, y: 0, w: 30, h: 20 });
	data[3] = 200; // make it non-opaque so it takes the alpha path
	const plan = planTrim({ data, width: 30, height: 20, imgW: 30, imgH: 20 });
	assert.equal(plan.trim, true);
	assert.deepEqual(plan.box, { x: 0, y: 0, w: 30, h: 20 });
	assert.equal(plan.changed, false, "nothing was removed");
});

test("the trim plan honours the threshold and the padding together", () => {
	const data = rgbaWithBlock(60, 60, { x: 5, y: 5, w: 50, h: 50 }, 40);
	for (let y = 20; y < 40; y++)
		for (let x = 20; x < 40; x++) data[(y * 60 + x) * 4 + 3] = 255;

	// Above the halo's alpha only the solid core counts, then padding grows it.
	const plan = planTrim({
		data,
		width: 60,
		height: 60,
		imgW: 60,
		imgH: 60,
		threshold: 40,
		padding: 5,
	});
	assert.deepEqual(plan.box, { x: 15, y: 15, w: 30, h: 30 });

	// Raising the threshold past every pixel leaves nothing visible — and that
	// still is not an error.
	const nothing = planTrim({
		data,
		width: 60,
		height: 60,
		imgW: 60,
		imgH: 60,
		threshold: 254,
		padding: 0,
	});
	assert.equal(nothing.trim, true, "the opaque core survives threshold 254");
	assert.deepEqual(nothing.box, { x: 20, y: 20, w: 20, h: 20 });
});

test("a trim box found on a downscaled copy is mapped back to full size", () => {
	// Analysis at half scale: the box must come back in full-image coordinates.
	const data = rgbaWithBlock(50, 50, { x: 10, y: 10, w: 20, h: 20 });
	const plan = planTrim({
		data,
		width: 50,
		height: 50,
		imgW: 100,
		imgH: 100,
		scale: 0.5,
	});
	assert.equal(plan.trim, true);
	assert.ok(
		plan.box.x <= 20 && plan.box.y <= 20,
		"origin must not move inward",
	);
	assert.ok(plan.box.x + plan.box.w >= 60, "must cover the content");
	assert.ok(
		plan.box.x + plan.box.w <= 100 && plan.box.y + plan.box.h <= 100,
		"must stay inside the image",
	);
});

test("padding grows the box but stops at the image edges", () => {
	assert.deepEqual(padBounds({ x: 50, y: 50, w: 20, h: 20 }, 10, 200, 200), {
		x: 40,
		y: 40,
		w: 40,
		h: 40,
	});
	// Clamped on every side at once.
	assert.deepEqual(padBounds({ x: 5, y: 5, w: 10, h: 10 }, 20, 20, 20), {
		x: 0,
		y: 0,
		w: 20,
		h: 20,
	});
	assert.deepEqual(padBounds({ x: 0, y: 0, w: 10, h: 10 }, 0, 10, 10), {
		x: 0,
		y: 0,
		w: 10,
		h: 10,
	});
	// A negative padding must not shrink the content away.
	const negative = padBounds({ x: 10, y: 10, w: 10, h: 10 }, -50, 100, 100);
	assert.deepEqual(negative, { x: 10, y: 10, w: 10, h: 10 });
});

test("a box found on a downscaled copy maps back without clipping content", () => {
	// Analysed at 1/4 scale, so the box must grow back by roughly 4x and round
	// outward — never inward, which would cut off a visible pixel.
	const box = unscaleBox({ x: 10, y: 5, w: 20, h: 15 }, 0.25, 400, 400);
	assert.ok(box.x <= 40 && box.y <= 20, "the origin must not move inward");
	assert.ok(box.x + box.w >= 120, "the right edge must cover the content");
	assert.ok(box.y + box.h >= 80, "the bottom edge must cover the content");
	assert.ok(
		box.x + box.w <= 400 && box.y + box.h <= 400,
		"must stay in bounds",
	);
	// At full scale the box is already correct and is returned untouched.
	const exact = { x: 1, y: 2, w: 3, h: 4 };
	assert.deepEqual(unscaleBox(exact, 1, 100, 100), exact);
});

/* -------------------------------------------------------------- numbers -- */

test("reports a size change as both bytes and a percentage", () => {
	const smaller = sizeDelta(1000, 250);
	assert.deepEqual(
		[smaller.bytes, smaller.percent, smaller.smaller],
		[-750, 75, true],
	);

	// Compression is not guaranteed: a larger output has to be reported as one.
	const larger = sizeDelta(1000, 1500);
	assert.equal(larger.bytes, 500);
	assert.equal(larger.percent, -50);
	assert.equal(larger.larger, true);
	assert.equal(larger.smaller, false);

	const same = sizeDelta(500, 500);
	assert.deepEqual([same.bytes, same.smaller, same.larger], [0, false, false]);
	// No division by zero on an empty original.
	assert.equal(sizeDelta(0, 100).percent, 0);
});

test("formats byte counts at each magnitude", () => {
	assert.equal(formatBytes(0), "0 B");
	assert.equal(formatBytes(512), "512 B");
	assert.equal(formatBytes(1024), "1.0 KB");
	assert.equal(formatBytes(1024 * 1024), "1.00 MB");
	assert.equal(formatBytes(undefined), "0 B");
});
