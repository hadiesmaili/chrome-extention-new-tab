import assert from "node:assert/strict";
import test from "node:test";
import {
	buildPdf,
	canEmbedJpeg,
	colorSpaceFor,
	layoutPage,
	mmToPt,
	pxToPt,
	readJpegMeta,
} from "../src/lib/pdfkit.js";

const decoder = new TextDecoder("latin1");
const text = (bytes) => decoder.decode(bytes);

/** A minimal JPEG: SOI, an SOF of the given marker, SOS, EOI. Not decodable as
    an image — only the marker chain is under test. */
const jpeg = ({ marker = 0xc0, width = 40, height = 30, components = 3 }) =>
	new Uint8Array([
		0xff,
		0xd8,
		0xff,
		marker,
		0x00,
		0x11, // segment length
		0x08, // 8-bit samples
		(height >> 8) & 0xff,
		height & 0xff,
		(width >> 8) & 0xff,
		width & 0xff,
		components,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0xff,
		0xda,
		0x00,
		0x02,
		0xff,
		0xd9,
	]);

test("reads geometry and coding mode out of a JPEG's SOF", () => {
	const meta = readJpegMeta(jpeg({ width: 1280, height: 720 }));
	assert.deepEqual(meta, {
		width: 1280,
		height: 720,
		components: 3,
		precision: 8,
		sequential: true,
	});
	// Not a JPEG at all, and too short to hold a marker.
	assert.equal(readJpegMeta(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
	assert.equal(readJpegMeta(new Uint8Array([0xff, 0xd8])), null);
});

test("only baseline 8-bit grey or YCbCr may be embedded verbatim", () => {
	assert.equal(canEmbedJpeg(readJpegMeta(jpeg({}))), true);
	assert.equal(canEmbedJpeg(readJpegMeta(jpeg({ components: 1 }))), true);
	// Progressive (0xC2) and CMYK (4 components) have to be re-encoded.
	assert.equal(canEmbedJpeg(readJpegMeta(jpeg({ marker: 0xc2 }))), false);
	assert.equal(canEmbedJpeg(readJpegMeta(jpeg({ components: 4 }))), false);
	assert.equal(canEmbedJpeg(null), false);
	assert.equal(colorSpaceFor(1), "DeviceGray");
	assert.equal(colorSpaceFor(3), "DeviceRGB");
});

test("fits an image inside the margins and centres what is left", () => {
	// A landscape image on auto orientation turns A4 on its side.
	const box = layoutPage({
		imageWidth: 1000,
		imageHeight: 500,
		preset: "a4",
		orientation: "auto",
		marginMm: 10,
	});
	assert.ok(box.pageWidth > box.pageHeight);
	const margin = mmToPt(10);
	assert.ok(box.width <= box.pageWidth - margin * 2 + 1e-6);
	assert.ok(box.height <= box.pageHeight - margin * 2 + 1e-6);
	// Aspect ratio kept, and the leftover space split evenly.
	assert.ok(Math.abs(box.width / box.height - 2) < 1e-6);
	assert.ok(Math.abs(box.x - (box.pageWidth - box.width) / 2) < 1e-6);
	assert.ok(Math.abs(box.y - (box.pageHeight - box.height) / 2) < 1e-6);

	// Forced portrait overrides the image's own shape.
	const portrait = layoutPage({
		imageWidth: 1000,
		imageHeight: 500,
		preset: "a4",
		orientation: "portrait",
	});
	assert.ok(portrait.pageHeight > portrait.pageWidth);
});

test("«مطابق تصویر» sizes the page from the image and honours upscale", () => {
	const fit = layoutPage({ imageWidth: 400, imageHeight: 200, preset: "fit" });
	assert.ok(Math.abs(fit.pageWidth - pxToPt(400)) < 1e-6);
	assert.ok(Math.abs(fit.pageHeight - pxToPt(200)) < 1e-6);

	// A small image with upscale off keeps its own size on a full A4 page.
	const kept = layoutPage({
		imageWidth: 100,
		imageHeight: 100,
		preset: "a4",
		upscale: false,
	});
	assert.ok(Math.abs(kept.width - pxToPt(100)) < 1e-6);
	// With upscale on it grows to the page instead.
	const grown = layoutPage({ imageWidth: 100, imageHeight: 100, preset: "a4" });
	assert.ok(grown.width > kept.width);
});

test("writes a PDF whose xref offsets land on their objects", () => {
	const image = {
		bytes: jpeg({}),
		width: 40,
		height: 30,
		colorSpace: "DeviceRGB",
	};
	const page = { ...layoutPage({ imageWidth: 40, imageHeight: 30 }), image };
	const out = buildPdf([page, page], { title: "گزارش" });
	const body = text(out);

	assert.ok(body.startsWith("%PDF-1.4\n"));
	assert.ok(body.endsWith("%%EOF\n"));
	// 3 fixed objects plus 3 per page.
	assert.match(body, /\/Size 10\b/);
	assert.match(body, /\/Type \/Pages \/Count 2 \/Kids \[4 0 R 7 0 R\]/);
	assert.match(
		body,
		new RegExp(`/Filter /DCTDecode /Length ${image.bytes.length}\\b`),
	);
	// A Persian title goes out as a UTF-16BE hex string with the BOM.
	assert.match(body, /\/Title <feff06af0632062706310634>/);

	// Every offset in the table must name the start of the object it indexes —
	// a reader seeks straight to it, so an off-by-one breaks the whole file.
	const startxref = Number(body.match(/startxref\n(\d+)\n/)[1]);
	assert.ok(body.slice(startxref).startsWith("xref\n0 10\n"));
	const entries = body
		.slice(startxref)
		.match(/^(\d{10}) 00000 n $/gm)
		.map((line) => Number(line.slice(0, 10)));
	assert.equal(entries.length, 9);
	entries.forEach((offset, i) => {
		assert.ok(body.slice(offset).startsWith(`${i + 1} 0 obj\n`));
	});
});

test("refuses to write a PDF with no pages", () => {
	assert.throws(() => buildPdf([]), /هیچ صفحه‌ای/);
});
