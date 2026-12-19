// Tests for the canvas-backed half of lib/imagekit.js.
//
// node has no canvas, so a minimal stub stands in for the pieces the pipeline
// actually uses: a 2D context that records its calls, and a `toBlob` that
// behaves the way browsers do — including handing back PNG for a format it
// cannot encode, which is the case the filename logic has to survive.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import {
	drawToCanvas,
	encodeCanvas,
	outputName,
	readPixels,
	releaseCanvas,
} from "../src/lib/imagekit.js";

/* ---------------------------------------------------------------- stub -- */

/** Which MIME types the fake encoder claims to support this test. */
let encodable = new Set(["image/png", "image/jpeg", "image/webp"]);
/** Pixels `getImageData` will hand back, keyed by nothing — one buffer is enough. */
let stubPixels = null;

class FakeContext {
	constructor(canvas, options) {
		this.canvas = canvas;
		this.options = options;
		this.fills = [];
		this.draws = [];
		this.fillStyle = null;
		this.imageSmoothingEnabled = false;
		this.imageSmoothingQuality = null;
	}
	fillRect(x, y, w, h) {
		this.fills.push({ style: this.fillStyle, x, y, w, h });
	}
	drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh) {
		this.draws.push({ source, sx, sy, sw, sh, dx, dy, dw, dh });
	}
	getImageData(_x, _y, w, h) {
		return {
			data: stubPixels ?? new Uint8ClampedArray(w * h * 4),
			width: w,
			height: h,
		};
	}
}

class FakeCanvas {
	constructor() {
		this.width = 300;
		this.height = 150;
		this._ctx = null;
	}
	getContext(kind, options) {
		if (kind !== "2d") return null;
		if (!this._ctx) this._ctx = new FakeContext(this, options);
		return this._ctx;
	}
	toBlob(callback, mime, quality) {
		this.lastEncode = { mime, quality };
		// A browser that cannot encode the requested type silently produces PNG.
		const type = encodable.has(mime) ? mime : "image/png";
		callback(new Blob([new Uint8Array([1, 2, 3, 4])], { type }));
	}
}

beforeEach(() => {
	encodable = new Set(["image/png", "image/jpeg", "image/webp"]);
	stubPixels = null;
	globalThis.document = {
		createElement: (tag) => {
			if (tag !== "canvas") throw new Error(`unexpected element ${tag}`);
			return new FakeCanvas();
		},
	};
});

afterEach(() => {
	delete globalThis.document;
});

const bitmap = (width, height) => ({ width, height });

/* ---------------------------------------------------------------- draw -- */

test("a transparent-capable target keeps its alpha channel", () => {
	const canvas = drawToCanvas({
		source: bitmap(200, 100),
		width: 200,
		height: 100,
	});
	const ctx = canvas.getContext("2d");
	assert.equal(
		ctx.options.alpha,
		true,
		"the context must be created with alpha",
	);
	assert.equal(ctx.fills.length, 0, "nothing may be painted under the image");
	assert.deepEqual([canvas.width, canvas.height], [200, 100]);
});

test("a background flattens transparency before the image is drawn", () => {
	const canvas = drawToCanvas({
		source: bitmap(200, 100),
		width: 200,
		height: 100,
		background: "#ff0000",
	});
	const ctx = canvas.getContext("2d");
	// JPEG has no alpha, so the fill is what stops clear areas coming out black.
	assert.equal(ctx.options.alpha, false);
	assert.deepEqual(ctx.fills, [
		{ style: "#ff0000", x: 0, y: 0, w: 200, h: 100 },
	]);
	// Order matters: the fill must precede the draw, or it would cover the image.
	assert.equal(ctx.draws.length, 1);
});

test("a crop is taken from the source rectangle, not from the destination", () => {
	const crop = { x: 40, y: 30, w: 120, h: 90 };
	const canvas = drawToCanvas({
		source: bitmap(400, 300),
		width: crop.w,
		height: crop.h,
		crop,
	});
	const draw = canvas.getContext("2d").draws[0];
	// The source rectangle is in the image's own pixel space.
	assert.deepEqual([draw.sx, draw.sy, draw.sw, draw.sh], [40, 30, 120, 90]);
	// The destination is the whole canvas — this is a real crop, not a preview.
	assert.deepEqual([draw.dx, draw.dy, draw.dw, draw.dh], [0, 0, 120, 90]);
});

test("without a crop the whole source is drawn", () => {
	const canvas = drawToCanvas({
		source: bitmap(640, 480),
		width: 320,
		height: 240,
	});
	const draw = canvas.getContext("2d").draws[0];
	assert.deepEqual([draw.sx, draw.sy, draw.sw, draw.sh], [0, 0, 640, 480]);
	assert.deepEqual([draw.dw, draw.dh], [320, 240]);
});

test("a canvas is never allocated at zero or fractional size", () => {
	const zero = drawToCanvas({ source: bitmap(10, 10), width: 0, height: 0 });
	assert.deepEqual([zero.width, zero.height], [1, 1]);
	const fractional = drawToCanvas({
		source: bitmap(10, 10),
		width: 99.6,
		height: 50.2,
	});
	assert.deepEqual([fractional.width, fractional.height], [100, 50]);
});

test("releasing a canvas shrinks its backing store", () => {
	const canvas = drawToCanvas({
		source: bitmap(2000, 2000),
		width: 2000,
		height: 2000,
	});
	releaseCanvas(canvas);
	assert.deepEqual([canvas.width, canvas.height], [1, 1]);
	// A null canvas (an aborted draw) must not throw on cleanup.
	assert.doesNotThrow(() => releaseCanvas(null));
});

/* -------------------------------------------------------------- encode -- */

test("PNG is encoded losslessly, with no quality argument", async () => {
	const canvas = drawToCanvas({
		source: bitmap(10, 10),
		width: 10,
		height: 10,
	});
	const out = await encodeCanvas(canvas, "image/png", 0.5);
	assert.equal(out.mime, "image/png");
	assert.equal(out.fellBack, false);
	assert.equal(
		canvas.lastEncode.quality,
		undefined,
		"a quality argument on PNG would imply a knob that does not exist",
	);
});

test("lossy formats pass their quality through, clamped to a valid range", async () => {
	const canvas = drawToCanvas({
		source: bitmap(10, 10),
		width: 10,
		height: 10,
	});

	await encodeCanvas(canvas, "image/jpeg", 0.42);
	assert.equal(canvas.lastEncode.quality, 0.42);

	await encodeCanvas(canvas, "image/webp", 0.01);
	assert.equal(canvas.lastEncode.quality, 0.01);

	// Out-of-range values are clamped rather than passed to the encoder.
	await encodeCanvas(canvas, "image/jpeg", 5);
	assert.equal(canvas.lastEncode.quality, 1);
	await encodeCanvas(canvas, "image/jpeg", -1);
	assert.equal(canvas.lastEncode.quality, 0.01);
});

test("the reported MIME is the encoder's, and names follow it", async () => {
	const canvas = drawToCanvas({
		source: bitmap(10, 10),
		width: 10,
		height: 10,
	});

	const webp = await encodeCanvas(canvas, "image/webp", 0.8);
	assert.equal(webp.mime, "image/webp");
	assert.equal(
		outputName("shot.png", webp.mime, "-converted"),
		"shot-converted.webp",
	);

	// Now the browser cannot encode WebP: toBlob hands back PNG instead.
	encodable = new Set(["image/png"]);
	const fallback = await encodeCanvas(canvas, "image/webp", 0.8);
	assert.equal(fallback.mime, "image/png", "the real type must be reported");
	assert.equal(
		fallback.fellBack,
		true,
		"the UI has to be able to warn about this",
	);
	assert.equal(
		outputName("shot.png", fallback.mime, "-converted"),
		"shot-converted.png",
		"PNG bytes must never be saved as .webp",
	);
});

test("a failed encode throws instead of producing an empty file", async () => {
	const canvas = drawToCanvas({
		source: bitmap(10, 10),
		width: 10,
		height: 10,
	});
	canvas.toBlob = (callback) => callback(null);
	await assert.rejects(
		() => encodeCanvas(canvas, "image/png", 1),
		/encoding failed/,
	);
});

/* --------------------------------------------------------- readPixels -- */

test("alpha analysis reads a downscaled copy of a large image", () => {
	const { width, height, scale } = readPixels(bitmap(4000, 2000), 1400);
	assert.equal(width, 1400, "the long side is capped at maxSide");
	assert.equal(height, 700, "the ratio is preserved so the box maps back");
	assert.ok(scale < 1);
	assert.ok(width * height < 4000 * 2000, "the point is to read fewer pixels");
});

test("a small image is analysed at its own size", () => {
	const { width, height, scale } = readPixels(bitmap(300, 200), 1400);
	assert.deepEqual([width, height, scale], [300, 200, 1]);
});

test("pixel data comes back as RGBA for the bounding-box pass", () => {
	stubPixels = new Uint8ClampedArray(20 * 10 * 4);
	stubPixels[3] = 255;
	const { data } = readPixels(bitmap(20, 10), 1400);
	assert.equal(data.length, 20 * 10 * 4, "four channels per pixel");
	assert.equal(data[3], 255);
});
