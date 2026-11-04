import assert from "node:assert/strict";
import { test } from "node:test";
import {
	chunkKey,
	compress,
	decodeItems,
	decompress,
	encodePayload,
	itemBytes,
	SYNC_MANIFEST_KEY,
	SYNC_QUOTA_BYTES_PER_ITEM,
	splitChunks,
	stripState,
} from "../src/lib/synccodec.js";

/**
 * The codec is the one piece of the sync path that exists twice — once in the
 * bundle and once in the service worker, which cannot import it. These tests
 * run against the bundle's copy; `tests/syncworker.test.mjs` runs the same
 * vectors against the worker's, which is what keeps the two in step.
 */

const SAMPLES = [
	"",
	"a",
	"aaaaaaaaaaaaaaaaaaaa",
	'{"theme":"obsidian","focusMode":true}',
	// Persian, which is where a byte-oriented coder would break.
	'{"title":"سررسید وام مسکن","note":"قسط اول پرداخت شد"}',
	// Mixed scripts plus an astral-plane character (a surrogate pair).
	'{"emoji":"🎯🚀","mixed":"DevTab — داشبورد","esc":"a\\"b\\\\c"}',
	// Repetitive JSON, the shape the dictionary coder is actually for.
	JSON.stringify(
		Array.from({ length: 200 }, (_, i) => ({
			id: `task-${i}`,
			title: "یک تسک نمونه",
			status: "open",
			labels: ["frontend", "urgent"],
		})),
	),
];

test("compress round-trips every sample exactly", () => {
	for (const sample of SAMPLES) {
		assert.equal(
			decompress(compress(sample)),
			sample,
			`failed on: ${sample.slice(0, 40)}`,
		);
	}
});

test("compression shrinks repetitive JSON substantially", () => {
	const json = SAMPLES.at(-1);
	const packed = compress(json);
	// The whole point of compressing is fitting more under the 100KB ceiling.
	assert.ok(
		packed.length < json.length / 2,
		`expected under half: ${packed.length} vs ${json.length}`,
	);
});

test("every chunk fits inside the per-item quota", () => {
	const packed = compress(SAMPLES.at(-1).repeat(4));
	const chunks = splitChunks(packed);
	assert.ok(chunks.length > 1, "sample should need several chunks");
	chunks.forEach((chunk, index) => {
		assert.ok(
			itemBytes(chunkKey(index), chunk) < SYNC_QUOTA_BYTES_PER_ITEM,
			`chunk ${index} is ${itemBytes(chunkKey(index), chunk)} bytes`,
		);
	});
	assert.equal(chunks.join(""), packed);
});

test("encodePayload and decodeItems are inverses", () => {
	const payload = {
		app: "DevTab",
		version: 1,
		state: { settings: { theme: "obsidian", displayName: "هادی" } },
		tasks: { tasks: [{ id: "t1", title: "تست" }], labels: [], priorities: [] },
		schedules: { plans: [], instalments: [], categories: [] },
	};
	const { items, manifest, totalBytes } = encodePayload(payload, { at: 42 });
	assert.equal(manifest.at, 42);
	assert.ok(totalBytes > 0);
	assert.ok(items[SYNC_MANIFEST_KEY]);
	const back = decodeItems(items);
	assert.deepEqual(back.payload, payload);
	assert.equal(back.manifest.chunks, manifest.chunks);
});

test("decodeItems reports a missing chunk instead of restoring partly", () => {
	// Deliberately low-redundancy: a run of one character would compress down
	// to a single chunk and prove nothing about a multi-chunk envelope.
	const big = {
		rows: Array.from({ length: 1200 }, (_, i) => ({
			id: `${i.toString(36)}-${(i * 7919).toString(36)}`,
			seed: Math.imul(i, 2654435761).toString(36),
		})),
	};
	const { items } = encodePayload(big);
	assert.ok(items[chunkKey(1)], "sample should span several chunks");
	delete items[chunkKey(1)];
	assert.throws(() => decodeItems(items), /کامل نرسیده/);
});

test("decodeItems returns null when nothing has been synced", () => {
	assert.equal(decodeItems({}), null);
});

test("stripState drops device-local and secret fields", () => {
	const stripped = stripState({
		settings: { theme: "obsidian" },
		timer: { mode: "focus", endsAt: 123 },
		ollama: { endpoint: "http://localhost:11434", history: [{ role: "user" }] },
	});
	assert.equal(stripped.timer, undefined);
	// The whole `ollama` branch goes, transcript and settings alike: the local
	// model feature is not wired into anything, and its `history` was the
	// conversation itself.
	assert.equal(stripped.ollama, undefined);
	assert.deepEqual(stripped.settings, { theme: "obsidian" });
});
