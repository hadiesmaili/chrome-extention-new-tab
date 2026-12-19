import assert from "node:assert/strict";
import test from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	clipKey,
	clipPreview,
	clipShape,
	matchesQuery,
	pruneClips,
	visibleClips,
} from "../src/lib/clipboard.js";

const textClip = (over = {}) => ({
	id: over.id ?? "t1",
	kind: "text",
	text: over.text ?? "hello",
	createdAt: over.createdAt ?? 1000,
	size: over.size ?? 5,
	pinned: over.pinned ?? false,
	name: over.name ?? "",
});

test("the same content keys the same, different content does not", () => {
	assert.equal(clipKey(textClip()), clipKey(textClip({ id: "t2" })));
	assert.notEqual(clipKey(textClip()), clipKey(textClip({ text: "hellp" })));
	// An image is keyed on its bytes, so the same screenshot twice is one clip.
	const bytes = new Uint8Array([1, 2, 3, 4]);
	const image = { kind: "image", mime: "image/png", bytes };
	assert.equal(clipKey(image), clipKey({ ...image, bytes: bytes.slice() }));
	assert.notEqual(
		clipKey(image),
		clipKey({ ...image, bytes: new Uint8Array([1, 2, 3, 5]) }),
	);
	// Text and image keys never collide: the prefixes differ.
	assert.notEqual(clipKey(textClip()), clipKey(image));
});

test("previews fold whitespace and stop at the limit", () => {
	assert.equal(clipPreview("  a\n\n  b \t c "), "a b c");
	assert.equal(clipPreview("abcdef", 4), "abc…");
	assert.equal(clipPreview(null), "");
});

test("the badge names what the text looks like", () => {
	setLocale("fa");
	assert.equal(clipShape("https://example.com/x"), "لینک");
	assert.equal(clipShape("dev@example.com"), "ایمیل");
	assert.equal(clipShape('{"a":1}'), "JSON");
	assert.equal(clipShape("#10b981"), "رنگ");
	assert.equal(clipShape("a\nb\nc"), "3 خط");
	assert.equal(clipShape("abcd"), "4 نویسه");
	assert.equal(clipShape("   "), "خالی");
	setLocale("en");
	assert.equal(clipShape("abcd"), "4 chars");
	assert.equal(clipShape("a\nb"), "2 lines");
});

test("search looks at text and at image names, case-insensitively", () => {
	assert.equal(matchesQuery(textClip({ text: "Hello World" }), "hello"), true);
	assert.equal(matchesQuery(textClip({ text: "Hello" }), "bye"), false);
	assert.equal(
		matchesQuery({ kind: "image", name: "Screenshot.png" }, "shot"),
		true,
	);
	// An empty query matches everything.
	assert.equal(matchesQuery(textClip(), "   "), true);
});

test("the visible list puts pinned first and newest next", () => {
	const clips = [
		textClip({ id: "a", createdAt: 1 }),
		textClip({ id: "b", createdAt: 3 }),
		textClip({ id: "c", createdAt: 2, pinned: true }),
		{ id: "d", kind: "image", name: "shot.png", createdAt: 4 },
	];
	assert.deepEqual(
		visibleClips(clips).map((clip) => clip.id),
		["c", "d", "b", "a"],
	);
	assert.deepEqual(
		visibleClips(clips, { kind: "image" }).map((clip) => clip.id),
		["d"],
	);
	assert.deepEqual(
		visibleClips(clips, { kind: "pinned" }).map((clip) => clip.id),
		["c"],
	);
	assert.deepEqual(
		visibleClips(clips, { query: "hello" }).map((clip) => clip.id),
		["c", "b", "a"],
	);
});

test("pruning drops the oldest unpinned clips and never a pinned one", () => {
	const clips = [
		textClip({ id: "old", createdAt: 1, size: 10 }),
		textClip({ id: "mid", createdAt: 2, size: 10 }),
		textClip({ id: "new", createdAt: 3, size: 10 }),
		textClip({ id: "kept", createdAt: 0, size: 10, pinned: true }),
	];

	const byCount = pruneClips(clips, { maxItems: 2 });
	assert.deepEqual(
		byCount.drop.map((clip) => clip.id),
		["old"],
	);
	assert.ok(byCount.keep.some((clip) => clip.id === "kept"));

	// The byte ceiling counts pinned clips too, so they cannot be joined by an
	// unbounded number of unpinned ones.
	const byBytes = pruneClips(clips, { maxBytes: 25 });
	assert.deepEqual(byBytes.drop.map((clip) => clip.id).sort(), ["mid", "old"]);
	assert.equal(byBytes.bytes, 20);

	// Nothing to do when everything fits.
	assert.equal(pruneClips(clips).drop.length, 0);
});
