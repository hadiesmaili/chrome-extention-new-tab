import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

/**
 * The service worker's half of cloud sync, exercised against fake `chrome.*`
 * and `indexedDB` objects.
 *
 * Worth testing without a browser because this is the path with no UI: the
 * hourly push runs with no tab open and reports nothing to the user, so a
 * regression here is invisible until a restore comes back wrong.
 */

const STATE_KEY = "devtab:state";
const LAST_SYNC_KEY = "devtab:sync:last";
const MANIFEST_KEY = "devtab:sync:meta";

/** The records each fake object store answers `getAll` with. */
const DB_FIXTURE = {
	"devtab-tasks": {
		tasks: [{ id: "t1", title: "تسک آزمایشی", status: "open" }],
		labels: [{ id: "l1", name: "frontend" }],
		priorities: [{ id: "p1", name: "فوری", rank: 0 }],
		projects: [],
	},
	"devtab-schedules": {
		plans: [{ id: "pl1", title: "وام مسکن", alerts: [] }],
		instalments: [{ id: "i1", planId: "pl1", amount: 2500000 }],
		categories: [],
	},
};

function installFakes({
	state = { version: 1, settings: { theme: "oled" } },
} = {}) {
	const local = state === null ? {} : { [STATE_KEY]: state };
	const sync = {};
	const calls = { set: 0, removed: [] };
	const alarms = { created: [], existing: undefined };

	globalThis.chrome = {
		permissions: { contains: async () => true },
		alarms: {
			get: async () => alarms.existing,
			create: async (name, options) => alarms.created.push([name, options]),
			clear: async () => true,
		},
		storage: {
			local: {
				get: async (key) =>
					key === null ? { ...local } : { [key]: local[key] },
				set: async (items) => Object.assign(local, items),
			},
			sync: {
				get: async (key) => (key === null ? { ...sync } : { [key]: sync[key] }),
				set: async (items) => {
					calls.set += 1;
					Object.assign(sync, items);
				},
				remove: async (keys) => {
					for (const key of [].concat(keys)) {
						calls.removed.push(key);
						delete sync[key];
					}
				},
			},
		},
	};

	globalThis.indexedDB = {
		open(name) {
			const request = {};
			const stores = DB_FIXTURE[name] ?? {};
			queueMicrotask(() => {
				request.result = {
					objectStoreNames: { contains: (store) => store in stores },
					transaction: (store) => {
						const tx = {};
						queueMicrotask(() => tx.oncomplete?.());
						return {
							objectStore: () => ({
								getAll() {
									const get = {};
									queueMicrotask(() =>
										get.onsuccess?.({ target: { result: stores[store] } }),
									);
									Object.defineProperty(get, "result", {
										get: () => stores[store],
									});
									return get;
								},
							}),
							set oncomplete(fn) {
								tx.oncomplete = fn;
							},
							set onerror(_fn) {},
						};
					},
					close() {},
				};
				request.onsuccess?.();
			});
			return request;
		},
	};

	return { local, sync, calls, alarms };
}

afterEach(() => {
	delete globalThis.chrome;
	delete globalThis.indexedDB;
});

test("runCloudSync writes a decodable envelope of the whole profile", async () => {
	const { local, sync, calls } = installFakes();
	const { runCloudSync } = await import("../public/sync.js");
	const { decodeItems } = await import("../public/synccodec.js");

	const result = await runCloudSync();
	assert.ok(result.at > 0);
	assert.equal(calls.set, 1);

	const { payload } = decodeItems(sync);
	assert.equal(payload.app, "DevTab");
	assert.equal(payload.state.settings.theme, "oled");
	assert.deepEqual(payload.tasks.tasks, DB_FIXTURE["devtab-tasks"].tasks);
	assert.deepEqual(payload.tasks.labels, DB_FIXTURE["devtab-tasks"].labels);
	assert.deepEqual(
		payload.schedules.instalments,
		DB_FIXTURE["devtab-schedules"].instalments,
	);

	assert.equal(local[LAST_SYNC_KEY].direction, "push");
});

test("the hourly alarm is re-armed only for a profile that opted in", async () => {
	const { local, alarms } = installFakes();
	const { restoreCloudSyncAlarm } = await import("../public/sync.js");

	// The `alarms` permission alone is not an opt-in: task and due-date
	// reminders ask for the very same permission.
	await restoreCloudSyncAlarm();
	assert.equal(alarms.created.length, 0);

	local["devtab:sync:auto"] = true;
	await restoreCloudSyncAlarm();
	assert.deepEqual(alarms.created, [
		["devtab-cloudsync", { delayInMinutes: 1, periodInMinutes: 60 }],
	]);

	// Already scheduled — a second restore must not stack a duplicate alarm.
	alarms.existing = { name: "devtab-cloudsync" };
	await restoreCloudSyncAlarm();
	assert.equal(alarms.created.length, 1);
});

test("runCloudSync refuses to overwrite the cloud when there is no local state", async () => {
	const { sync, calls } = installFakes({ state: null });
	const { runCloudSync } = await import("../public/sync.js");
	const result = await runCloudSync();
	assert.equal(result.skipped, "no-local-state");
	assert.equal(calls.set, 0);
	assert.deepEqual(sync, {});
});

test("a shrinking profile has its orphan chunks removed", async () => {
	const { sync, calls } = installFakes();
	const { runCloudSync } = await import("../public/sync.js");
	// A previous, larger sync: nine chunks according to its manifest.
	sync[MANIFEST_KEY] = { v: 1, chunks: 9, at: 1 };
	for (let i = 0; i < 9; i += 1) sync[`devtab:sync:${i}`] = "stale";

	await runCloudSync();
	// Leaving these behind is what makes the next pull read two generations
	// stitched together, so the removal is the point of the test.
	assert.ok(calls.removed.includes("devtab:sync:1"));
	assert.ok(calls.removed.includes("devtab:sync:8"));
	assert.equal(sync["devtab:sync:8"], undefined);
});

test("the worker and the bundle share one codec, so neither can drift", async () => {
	const fromPublic = await import("../public/synccodec.js");
	const fromBundle = await import("../src/lib/synccodec.js");
	const sample = JSON.stringify({ a: "داشبورد", b: [1, 2, 3] });
	assert.equal(
		fromBundle.compress(sample),
		fromPublic.compress(sample),
		"the bundle must re-export the worker's codec, not reimplement it",
	);
	assert.equal(fromBundle.decompress(fromPublic.compress(sample)), sample);
});
