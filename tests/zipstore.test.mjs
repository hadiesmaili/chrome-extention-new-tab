import assert from "node:assert/strict";
import test from "node:test";
import { crc32, createZip, dosDateTime } from "../src/lib/zipstore.js";

const enc = new TextEncoder();
const bytes = (s) => enc.encode(s);

/** Reads the little-endian integers the format is built from. */
const u16 = (buf, at) => buf[at] | (buf[at + 1] << 8);
const u32 = (buf, at) =>
	(buf[at] | (buf[at + 1] << 8) | (buf[at + 2] << 16) | (buf[at + 3] << 24)) >>>
	0;

const toBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

test("crc32 matches the published check value", () => {
	// The standard CRC-32 check vector: "123456789" is 0xcbf43926.
	assert.equal(crc32(bytes("123456789")), 0xcbf43926);
	assert.equal(crc32(new Uint8Array(0)), 0);
	// The same input twice gives the same value — the table is built once and
	// must not be mutated by a previous call.
	assert.equal(crc32(bytes("devtab")), crc32(bytes("devtab")));
});

test("writes the signatures and counts an extractor looks for", async () => {
	const zip = createZip([
		{ name: "a.png", data: bytes("first") },
		{ name: "b.png", data: bytes("second") },
	]);
	assert.equal(zip.type, "application/zip");
	const buf = await toBytes(zip);

	// Local file header on the first entry.
	assert.equal(u32(buf, 0), 0x04034b50);
	// Stored, not deflated — there is no compressor in this module.
	assert.equal(u16(buf, 8), 0, "compression method must be 0 (stored)");
	// UTF-8 filename flag.
	assert.equal(u16(buf, 6), 0x0800);

	// End-of-central-directory record, the last 22 bytes.
	const eocd = buf.length - 22;
	assert.equal(u32(buf, eocd), 0x06054b50);
	assert.equal(u16(buf, eocd + 8), 2, "entry count on this disk");
	assert.equal(u16(buf, eocd + 10), 2, "total entry count");

	// The central directory offset and size must point inside the archive.
	const cdSize = u32(buf, eocd + 12);
	const cdOffset = u32(buf, eocd + 16);
	assert.equal(cdOffset + cdSize, eocd, "the directory must end at the EOCD");
	assert.equal(u32(buf, cdOffset), 0x02014b50, "central directory signature");
});

test("payloads and sizes round-trip byte for byte", async () => {
	const payload = new Uint8Array(5000);
	for (let i = 0; i < payload.length; i++) payload[i] = i % 256;
	const buf = await toBytes(createZip([{ name: "big.bin", data: payload }]));

	const nameLen = u16(buf, 26);
	assert.equal(nameLen, bytes("big.bin").length);
	assert.equal(u32(buf, 18), payload.length, "compressed size");
	assert.equal(u32(buf, 22), payload.length, "uncompressed size");
	assert.equal(u32(buf, 14), crc32(payload), "crc of the payload");

	const start = 30 + nameLen;
	assert.deepEqual(buf.slice(start, start + payload.length), payload);
});

test("non-ASCII filenames survive as UTF-8", async () => {
	const name = "طرح-نهایی.png";
	const buf = await toBytes(createZip([{ name, data: bytes("x") }]));
	const nameLen = u16(buf, 26);
	const encoded = enc.encode(name);
	assert.equal(nameLen, encoded.length, "length is in bytes, not characters");
	assert.deepEqual(buf.slice(30, 30 + nameLen), encoded);
	assert.equal(u16(buf, 6) & 0x0800, 0x0800, "the UTF-8 flag must be set");
});

test("an empty archive is still a valid one", async () => {
	const buf = await toBytes(createZip([]));
	assert.equal(buf.length, 22, "nothing but the EOCD record");
	assert.equal(u32(buf, 0), 0x06054b50);
	assert.equal(u16(buf, 8), 0);
});

test("DOS timestamps stay inside the fields the format gives them", () => {
	const { time, date } = dosDateTime(new Date(2026, 9, 27, 13, 45, 30));
	assert.equal((date >> 9) + 1980, 2026);
	assert.equal((date >> 5) & 0x0f, 10, "month is 1-based in a DOS date");
	assert.equal(date & 0x1f, 27);
	assert.equal(time >> 11, 13);
	assert.equal((time >> 5) & 0x3f, 45);
	assert.equal((time & 0x1f) * 2, 30, "seconds are stored in 2-second units");

	// The format cannot represent anything before 1980; it must clamp, not wrap
	// into a negative year field.
	const old = dosDateTime(new Date(1970, 0, 1, 0, 0, 0));
	assert.equal(old.date >> 9, 0);
});
