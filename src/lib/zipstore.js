// A minimal ZIP writer, used to hand a whole batch of processed images over as
// one download.
//
// Every entry is stored uncompressed (method 0). That is the one part of the
// format with no algorithm behind it, which is why there is no dependency here:
// a deflate implementation would be an order of magnitude more code, and the
// payloads are already-compressed PNG/JPEG/WebP data that deflate would not
// shrink anyway. The archive is a plain container, not a compressor.
//
// Produces a ZIP every extractor reads: local headers, a central directory, and
// an end-of-central-directory record, all little-endian.

const encoder = new TextEncoder();

/** CRC-32, table built once on first use. */
const crcTable = (() => {
	let table = null;
	return () => {
		if (table) return table;
		table = new Uint32Array(256);
		for (let i = 0; i < 256; i++) {
			let c = i;
			for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
			table[i] = c >>> 0;
		}
		return table;
	};
})();

export function crc32(bytes) {
	const table = crcTable();
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++)
		crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/** Packs a Date into the DOS date/time pair the format stores. */
export function dosDateTime(date = new Date()) {
	const year = Math.max(1980, date.getFullYear());
	return {
		time:
			((date.getHours() & 0x1f) << 11) |
			((date.getMinutes() & 0x3f) << 5) |
			((date.getSeconds() / 2) & 0x1f),
		date:
			(((year - 1980) & 0x7f) << 9) |
			(((date.getMonth() + 1) & 0x0f) << 5) |
			(date.getDate() & 0x1f),
	};
}

const u16 = (view, at, value) => view.setUint16(at, value, true);
const u32 = (view, at, value) => view.setUint32(at, value >>> 0, true);

/**
 * Builds a ZIP blob from `[{ name, data }]`, where `data` is a `Uint8Array`.
 *
 * Names are written UTF-8 with the language-encoding flag set, so non-ASCII
 * filenames survive. Entries are not compressed, so the archive is roughly the
 * sum of its payloads.
 */
export function createZip(entries, when = new Date()) {
	const { time, date } = dosDateTime(when);
	const prepared = entries.map(({ name, data }) => {
		const nameBytes = encoder.encode(name);
		return { nameBytes, data, crc: crc32(data) };
	});

	const localSize = prepared.reduce(
		(sum, e) => sum + 30 + e.nameBytes.length + e.data.length,
		0,
	);
	const centralSize = prepared.reduce(
		(sum, e) => sum + 46 + e.nameBytes.length,
		0,
	);
	const buffer = new Uint8Array(localSize + centralSize + 22);
	const view = new DataView(buffer.buffer);

	let at = 0;
	const offsets = [];

	for (const entry of prepared) {
		offsets.push(at);
		u32(view, at, 0x04034b50); // local file header
		u16(view, at + 4, 20); // version needed
		u16(view, at + 6, 0x0800); // UTF-8 names
		u16(view, at + 8, 0); // stored
		u16(view, at + 10, time);
		u16(view, at + 12, date);
		u32(view, at + 14, entry.crc);
		u32(view, at + 18, entry.data.length);
		u32(view, at + 22, entry.data.length);
		u16(view, at + 26, entry.nameBytes.length);
		u16(view, at + 28, 0); // no extra field
		at += 30;
		buffer.set(entry.nameBytes, at);
		at += entry.nameBytes.length;
		buffer.set(entry.data, at);
		at += entry.data.length;
	}

	const centralStart = at;
	prepared.forEach((entry, i) => {
		u32(view, at, 0x02014b50); // central directory header
		u16(view, at + 4, 20); // version made by
		u16(view, at + 6, 20); // version needed
		u16(view, at + 8, 0x0800);
		u16(view, at + 10, 0);
		u16(view, at + 12, time);
		u16(view, at + 14, date);
		u32(view, at + 16, entry.crc);
		u32(view, at + 20, entry.data.length);
		u32(view, at + 24, entry.data.length);
		u16(view, at + 28, entry.nameBytes.length);
		u16(view, at + 30, 0); // extra
		u16(view, at + 32, 0); // comment
		u16(view, at + 34, 0); // disk number
		u16(view, at + 36, 0); // internal attrs
		u32(view, at + 38, 0); // external attrs
		u32(view, at + 42, offsets[i]);
		at += 46;
		buffer.set(entry.nameBytes, at);
		at += entry.nameBytes.length;
	});

	u32(view, at, 0x06054b50); // end of central directory
	u16(view, at + 4, 0);
	u16(view, at + 6, 0);
	u16(view, at + 8, prepared.length);
	u16(view, at + 10, prepared.length);
	u32(view, at + 12, at - centralStart);
	u32(view, at + 16, centralStart);
	u16(view, at + 20, 0); // comment length

	return new Blob([buffer], { type: "application/zip" });
}

/** Hands a blob to the browser as a download, then releases the URL. */
export function downloadBlob(blob, filename) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
