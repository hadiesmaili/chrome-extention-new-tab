// Pushing and pulling the profile through `chrome.storage.sync`, which Chrome
// replicates to every browser signed into the same Google account.
//
// Wire format, quotas and compression live in lib/synccodec.js; this module is
// only the browser side of it. The hourly job is the service worker's
// (`public/sync.js`), so a push can happen with no tab open — these functions
// are what the Settings panel calls for a push or pull on demand.

import {
	buildPayload,
	chunkKey,
	decodeItems,
	encodePayload,
	SYNC_MANIFEST_KEY,
	SYNC_QUOTA_BYTES,
} from "./synccodec.js";

const api = typeof chrome !== "undefined" ? chrome : undefined;

/** Sync storage exists only inside the extension, never under `npm run dev`. */
export const canCloudSync = Boolean(api?.storage?.sync && api?.runtime?.id);

/** The hourly alarm. Its name is matched by the worker, so keep them equal. */
export const CLOUD_SYNC_ALARM = "devtab-cloudsync";
export const CLOUD_SYNC_PERIOD_MINUTES = 60;

/** Where the local record of the last successful push/pull is kept. */
const LAST_SYNC_KEY = "devtab:sync:last";

/** The user's opt-in to the hourly job. Read by the worker; keep the key. */
const AUTO_SYNC_KEY = "devtab:sync:auto";

function requireSync() {
	if (!canCloudSync)
		throw new Error("همگام‌سازی ابری فقط داخل افزونهٔ کروم کار می‌کند");
}

/* ----------------------------------------------------------------- push -- */

/**
 * Writes the profile to sync storage.
 *
 * Stale chunks are removed before the new ones land: a profile that shrank
 * from nine chunks to seven would otherwise leave two orphans behind, and the
 * next pull would read a mixture of two generations.
 */
export async function pushToCloud({ state, tasks, schedules }) {
	requireSync();
	const payload = buildPayload({ state, tasks, schedules });
	const { items, manifest, totalBytes, chunks } = encodePayload(payload, {
		device: navigator.userAgentData?.platform ?? navigator.platform ?? "",
	});

	// Refused here rather than attempted: a write over quota fails anyway, and
	// failing before touching storage leaves the previous sync intact.
	if (totalBytes > SYNC_QUOTA_BYTES) {
		throw new Error(
			`حجم داده‌ها ${Math.round(totalBytes / 1024)} کیلوبایت است و از سهمیهٔ ${Math.round(
				SYNC_QUOTA_BYTES / 1024,
			)} کیلوبایتی فضای مشترک گوگل بیشتر است. یادداشت‌ها یا تسک‌های قدیمی را کم کنید.`,
		);
	}

	const previous = await api.storage.sync.get(SYNC_MANIFEST_KEY);
	const oldCount = previous?.[SYNC_MANIFEST_KEY]?.chunks ?? 0;

	await api.storage.sync.set(items);
	if (oldCount > chunks) {
		const stale = [];
		for (let i = chunks; i < oldCount; i += 1) stale.push(chunkKey(i));
		await api.storage.sync.remove(stale);
	}

	await setLastSync({ at: manifest.at, bytes: totalBytes, direction: "push" });
	return { at: manifest.at, bytes: totalBytes, chunks };
}

/* ----------------------------------------------------------------- pull -- */

/** Reads the synced profile, or null when this account has never pushed. */
export async function pullFromCloud() {
	requireSync();
	const items = await api.storage.sync.get(null);
	const decoded = decodeItems(items);
	if (!decoded) return null;
	return decoded;
}

/** Just the manifest — enough to show "last synced" without decompressing. */
export async function readCloudManifest() {
	if (!canCloudSync) return null;
	const got = await api.storage.sync.get(SYNC_MANIFEST_KEY);
	return got?.[SYNC_MANIFEST_KEY] ?? null;
}

/** Bytes this extension currently occupies in sync storage. */
export async function cloudBytes() {
	if (!canCloudSync) return 0;
	try {
		return await api.storage.sync.getBytesInUse(null);
	} catch {
		return 0;
	}
}

/** Drops every synced item, leaving local data untouched. */
export async function clearCloud() {
	requireSync();
	const items = await api.storage.sync.get(null);
	const ours = Object.keys(items).filter(
		(key) => key === SYNC_MANIFEST_KEY || key.startsWith("devtab:sync:"),
	);
	if (ours.length) await api.storage.sync.remove(ours);
}

/* ------------------------------------------------------------- schedule -- */

/** Whether the hourly job can run: both the permission and the alarm. */
export async function autoSyncState() {
	if (!canCloudSync || !api.permissions) return { allowed: false, on: false };
	const allowed = await api.permissions.contains({ permissions: ["alarms"] });
	if (!allowed || !api.alarms) return { allowed: false, on: false };
	const alarm = await api.alarms.get(CLOUD_SYNC_ALARM);
	return { allowed: true, on: Boolean(alarm), next: alarm?.scheduledTime };
}

/**
 * Turns the hourly job on or off.
 *
 * Returns false when the user declines the `alarms` permission, which the
 * caller shows as the toggle simply not moving — the permission prompt is the
 * only place that decision can be made.
 */
export async function setAutoSync(on) {
	requireSync();
	if (!on) {
		await api.alarms?.clear(CLOUD_SYNC_ALARM);
		await api.storage.local.set({ [AUTO_SYNC_KEY]: false });
		return false;
	}
	const granted = await api.permissions.request({ permissions: ["alarms"] });
	if (!granted) return false;
	// Recorded so `restoreCloudSyncAlarm` in the worker can tell this opt-in
	// apart from the `alarms` permission a task reminder also asks for, and
	// re-arm the hourly job after an extension update drops its alarm.
	await api.storage.local.set({ [AUTO_SYNC_KEY]: true });
	// `periodInMinutes` alone would wait a full hour for the first run, so the
	// first push happens a minute after the toggle — Chrome's floor for an
	// alarm delay.
	await api.alarms.create(CLOUD_SYNC_ALARM, {
		delayInMinutes: 1,
		periodInMinutes: CLOUD_SYNC_PERIOD_MINUTES,
	});
	return true;
}

/* ------------------------------------------------------------ last sync -- */

/** The local note of the last sync. Kept in local storage: it is per-device. */
export async function getLastSync() {
	if (!api?.storage?.local) {
		try {
			return JSON.parse(localStorage.getItem(LAST_SYNC_KEY)) ?? null;
		} catch {
			return null;
		}
	}
	const got = await api.storage.local.get(LAST_SYNC_KEY);
	return got?.[LAST_SYNC_KEY] ?? null;
}

async function setLastSync(record) {
	if (!api?.storage?.local) {
		try {
			localStorage.setItem(LAST_SYNC_KEY, JSON.stringify(record));
		} catch {
			/* nothing worth breaking a successful sync over */
		}
		return;
	}
	await api.storage.local.set({ [LAST_SYNC_KEY]: record });
}

export async function markPulled(at) {
	await setLastSync({ at, direction: "pull" });
}
