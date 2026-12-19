import assert from "node:assert/strict";
import { test } from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	BACKUP_FILE_NAME,
	BACKUP_VERSION,
	buildEnvelope,
	isEncryptedBackup,
	parseEnvelope,
	readBackup,
	serializeBackup,
} from "../src/lib/backupenvelope.js";

/**
 * Three backends write this envelope — Drive, a GitHub Gist and a folder on
 * disk — and the whole point of a backup is that the machine restoring it may
 * not be the one that wrote it. These tests pin the shape they all share, so
 * a file written by one can always be read by another.
 */

const profile = {
	state: { version: 7, theme: "dusk", timer: { left: 420 }, notes: "hello" },
	tasks: { tasks: [{ id: "t1", title: "چای" }], labels: [] },
	schedules: { plans: [], instalments: [], categories: [] },
};

setLocale("fa");

test("a built envelope survives a round trip through JSON", () => {
	const text = JSON.stringify(buildEnvelope(profile));
	const { payload } = parseEnvelope(text);
	assert.equal(payload.app, "DevTab");
	assert.deepEqual(payload.tasks, profile.tasks);
	assert.deepEqual(payload.schedules, profile.schedules);
	assert.equal(payload.state.theme, "dusk");
});

test("the envelope carries the metadata a restore screen shows", () => {
	const envelope = buildEnvelope(profile);
	assert.equal(envelope.version, BACKUP_VERSION);
	assert.equal(typeof envelope.updatedAt, "string");
	assert.ok(Number.isFinite(Date.parse(envelope.updatedAt)));
});

test("device-local fields never reach the wire", () => {
	// `timer` is a countdown belonging to the machine that started it, and the
	// `ollama` branch is a dead local-model experiment whose `history` was the
	// conversation itself. Both are stripped by `buildPayload`; this asserts the
	// envelope does not put them back.
	const envelope = buildEnvelope({
		...profile,
		state: { ...profile.state, ollama: { model: "llama3", history: [1, 2] } },
	});
	assert.equal(envelope.data.state.timer, undefined);
	assert.equal(envelope.data.state.ollama, undefined);
});

test("parseEnvelope rejects anything that is not a DevTab backup", () => {
	assert.throws(() => parseEnvelope("{not json"), /JSON معتبر/);
	assert.throws(() => parseEnvelope('{"hello":"world"}'), /پشتیبان DevTab/);
	assert.throws(() => parseEnvelope("null"), /پشتیبان DevTab/);
});

test("a backup from a newer DevTab is refused rather than half-restored", () => {
	const future = JSON.stringify({
		app: "DevTab",
		version: BACKUP_VERSION + 1,
		data: { state: {} },
	});
	assert.throws(() => parseEnvelope(future), /نسخهٔ تازه‌تری/);
});

test("an already-parsed object is accepted as well as text", () => {
	const { payload } = parseEnvelope(buildEnvelope(profile));
	assert.equal(payload.app, "DevTab");
});

test("every backend agrees on one file name", () => {
	assert.equal(BACKUP_FILE_NAME, "devtab-backup.json");
});

/* --------------------------------------------------- extras and sealing -- */

// The clipboard history and the lock-screen photo ride in `extras` rather than
// in the payload, because the payload is also what goes to `chrome.storage.sync`
// and one base64 screenshot is many times its 102,400-byte total.
const extras = {
	version: 1,
	clipboard: { clips: [{ id: "c1", kind: "text", text: "سلام" }], skipped: 0 },
	wallpaper: { mime: "image/webp", data: "AAEC" },
};

test("extras travel beside the payload, not inside it", () => {
	const envelope = buildEnvelope({ ...profile, extras });
	assert.equal(envelope.data.extras, undefined);
	assert.deepEqual(envelope.extras, extras);
});

test("a backup written before extras existed restores as null", () => {
	const { extras: none } = parseEnvelope(
		JSON.stringify(buildEnvelope(profile)),
	);
	// Null rather than an empty block: `applyExtras` leaves the local clipboard
	// alone for this, instead of clearing it on behalf of a backup that never
	// knew about it.
	assert.equal(none, null);
});

test("a normal backup is readable with no password at all", async () => {
	const text = await serializeBackup({ ...profile, extras });
	assert.equal(isEncryptedBackup(text), false);
	const read = await readBackup(text);
	assert.equal(read.encrypted, false);
	assert.deepEqual(read.extras, extras);
	assert.equal(read.payload.state.theme, "dusk");
});

test("a sealed backup round-trips through the right password", async () => {
	const text = await serializeBackup({ ...profile, extras }, "گذرواژهٔ بلند");
	assert.equal(isEncryptedBackup(text), true);
	// Nothing of the profile is left in the clear — not the theme name, not a
	// clip's text.
	assert.ok(!text.includes("dusk"));
	assert.ok(!text.includes("سلام"));

	const read = await readBackup(text, "گذرواژهٔ بلند");
	assert.equal(read.encrypted, true);
	assert.deepEqual(read.extras, extras);
	assert.deepEqual(read.payload.tasks, profile.tasks);
});

test("a sealed backup asks for a password instead of failing", async () => {
	const text = await serializeBackup(profile, "رمز درست");
	await assert.rejects(
		() => readBackup(text),
		(err) => err.locked === true,
	);
});

test("a wrong password fails loudly rather than restoring garbage", async () => {
	const text = await serializeBackup(profile, "رمز درست");
	await assert.rejects(() => readBackup(text, "رمز غلط"), /رمز عبور نادرست/);
});
