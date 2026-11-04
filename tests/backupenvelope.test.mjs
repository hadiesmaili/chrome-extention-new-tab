import assert from "node:assert/strict";
import { test } from "node:test";
import {
	BACKUP_FILE_NAME,
	BACKUP_VERSION,
	buildEnvelope,
	parseEnvelope,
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
	// Ollama transcript is the conversation itself. Both are stripped by
	// `buildPayload`; this asserts the envelope does not put them back.
	const envelope = buildEnvelope({
		...profile,
		state: { ...profile.state, ollama: { model: "llama3", history: [1, 2] } },
	});
	assert.equal(envelope.data.state.timer, undefined);
	assert.deepEqual(envelope.data.state.ollama.history, []);
	assert.equal(envelope.data.state.ollama.model, "llama3");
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
