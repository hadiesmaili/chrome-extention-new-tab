// The hourly cloud-sync job, run by the service worker.
//
// It builds the envelope itself instead of asking a tab for one: a new-tab
// page only exists while the user is looking at it, so a job that needed the
// React app would never fire on a browser that is simply open. The state comes
// from local storage and the tasks and Schedules rows from IndexedDB, which is
// the same data the page would have handed over.
//
// The wire format is imported, not copied — see `synccodec.js`.

import {
	buildPayload,
	chunkKey,
	encodePayload,
	SYNC_MANIFEST_KEY,
	SYNC_QUOTA_BYTES,
} from "./synccodec.js";

export const CLOUD_SYNC_ALARM = "devtab-cloudsync";

const STATE_KEY = "devtab:state";
const LAST_SYNC_KEY = "devtab:sync:last";
// Written by the Settings toggle (src/lib/cloudsync.js) — same key both sides.
const AUTO_SYNC_KEY = "devtab:sync:auto";

const TASKS_DB = "devtab-tasks";
const SCHEDULES_DB = "devtab-schedules";

/**
 * Every record of one object store, or [] when the database or store is not
 * there yet. Opened without a version, like the rest of the worker's reads, so
 * it can never race the page into an upgrade.
 */
function readAll(dbName, store) {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(dbName);
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(store)) {
				db.close();
				resolve([]);
				return;
			}
			const tx = db.transaction(store, "readonly");
			const get = tx.objectStore(store).getAll();
			get.onsuccess = () => resolve(get.result ?? []);
			get.onerror = () => reject(get.error);
			tx.oncomplete = () => db.close();
			tx.onerror = () => reject(tx.error);
		};
	});
}

/** Collects the whole profile the way `BackupCard` does on the page. */
async function collectProfile() {
	const stored = await chrome.storage.local.get(STATE_KEY);
	const state = stored?.[STATE_KEY];
	// Nothing to sync before the app has ever run: pushing an empty envelope
	// over a good one from another machine would be a silent data loss.
	if (!state) return null;

	const [tasks, labels, priorities, projects] = await Promise.all([
		readAll(TASKS_DB, "tasks"),
		readAll(TASKS_DB, "labels"),
		readAll(TASKS_DB, "priorities"),
		readAll(TASKS_DB, "projects"),
	]);
	const [plans, instalments, categories] = await Promise.all([
		readAll(SCHEDULES_DB, "plans"),
		readAll(SCHEDULES_DB, "instalments"),
		readAll(SCHEDULES_DB, "categories"),
	]);

	return buildPayload({
		state,
		tasks: { tasks, labels, priorities, projects },
		schedules: { plans, instalments, categories },
	});
}

/**
 * One push. Returns a short result the caller logs; throws only on something
 * the user could act on, which the alarm handler turns into a console error
 * rather than a notification — an hourly backup is not worth interrupting for.
 */
export async function runCloudSync() {
	if (!chrome.storage?.sync) return { skipped: "no-sync-storage" };
	const payload = await collectProfile();
	if (!payload) return { skipped: "no-local-state" };

	const { items, manifest, totalBytes, chunks } = encodePayload(payload);
	if (totalBytes > SYNC_QUOTA_BYTES) {
		throw new Error(
			`sync payload ${totalBytes} bytes exceeds the ${SYNC_QUOTA_BYTES} byte quota`,
		);
	}

	const previous = await chrome.storage.sync.get(SYNC_MANIFEST_KEY);
	const oldCount = previous?.[SYNC_MANIFEST_KEY]?.chunks ?? 0;

	await chrome.storage.sync.set(items);
	// A profile that shrank leaves orphan chunks behind, and the next pull
	// would read two generations stitched together.
	if (oldCount > chunks) {
		const stale = [];
		for (let i = chunks; i < oldCount; i += 1) stale.push(chunkKey(i));
		await chrome.storage.sync.remove(stale);
	}

	await chrome.storage.local.set({
		[LAST_SYNC_KEY]: {
			at: manifest.at,
			bytes: totalBytes,
			direction: "push",
			auto: true,
		},
	});
	return { at: manifest.at, bytes: totalBytes, chunks };
}

/**
 * Re-arms the hourly alarm after a restart or an update.
 *
 * Chrome keeps periodic alarms across a browser restart but drops them on an
 * extension update, and the user turned this on once — silently stopping after
 * an update is the failure mode worth guarding against. The alarm is only
 * recreated when it is already missing and the user's opt-in is still visible
 * as the `alarms` permission.
 */
export async function restoreCloudSyncAlarm() {
	if (!chrome.alarms || !chrome.permissions || !chrome.storage?.sync) return;
	const allowed = await chrome.permissions.contains({
		permissions: ["alarms"],
	});
	if (!allowed) return;
	// The opt-in is read from its own flag rather than inferred from the
	// permission: `alarms` is shared with task and due-date reminders, so its
	// presence alone would switch cloud sync on for someone who never asked.
	const [existing, stored] = await Promise.all([
		chrome.alarms.get(CLOUD_SYNC_ALARM),
		chrome.storage.local.get(AUTO_SYNC_KEY),
	]);
	if (existing || stored?.[AUTO_SYNC_KEY] !== true) return;
	await chrome.alarms.create(CLOUD_SYNC_ALARM, {
		delayInMinutes: 1,
		periodInMinutes: 60,
	});
}
