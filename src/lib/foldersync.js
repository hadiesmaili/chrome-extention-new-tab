// Backup and restore through a folder on disk.
//
// The extension writes one JSON file into a directory the user picks, and
// something else entirely — Google Drive for desktop, Dropbox, OneDrive,
// Nextcloud, Syncthing — carries it to the other machine. That indirection is
// the feature: no account to register, no API to authorise, no token to
// store, no size ceiling, and it works with whichever service the user
// already runs.
//
// The directory handle is kept in IndexedDB, which is the only storage that
// takes one: `chrome.storage` serialises to JSON and would turn the handle
// into an empty object. The *permission* on that handle does not survive a
// browser restart, so every read path has to be able to ask for it again —
// the same shape as the wallpaper folder in `lib/lockscreen.js`.

import {
	BACKUP_FILE_NAME,
	readBackup,
	serializeBackup,
} from "./backupenvelope.js";

const api = typeof chrome !== "undefined" ? chrome : undefined;

export const supportsFolderBackup =
	typeof window !== "undefined" &&
	typeof window.showDirectoryPicker === "function";

const HANDLE_DB = "devtab-folderbackup";
const HANDLE_STORE = "handles";
const HANDLE_KEY = "active";
const LAST_KEY = "devtab:folder:last";

/* ------------------------------------------------------------- handle -- */

function openHandleDb() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(HANDLE_DB, 1);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(HANDLE_STORE))
				db.createObjectStore(HANDLE_STORE);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

/**
 * Asks the user for a folder. Must be called from a click.
 *
 * `mode: "readwrite"` is requested up front rather than upgraded later: the
 * same handle has to serve both the backup and the restore, and asking twice
 * would put a second permission prompt in the middle of the first restore.
 */
export async function pickBackupFolder() {
	if (!supportsFolderBackup)
		throw new Error("این مرورگر از انتخاب پوشه پشتیبانی نمی‌کند");
	const handle = await window.showDirectoryPicker({
		id: "devtab-backup-folder",
		mode: "readwrite",
		startIn: "documents",
	});
	const db = await openHandleDb();
	await new Promise((resolve, reject) => {
		const tx = db.transaction(HANDLE_STORE, "readwrite");
		tx.objectStore(HANDLE_STORE).put(handle, HANDLE_KEY);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
	db.close();
	return handle;
}

export async function loadBackupFolder() {
	if (!supportsFolderBackup) return null;
	const db = await openHandleDb();
	const handle = await new Promise((resolve, reject) => {
		const request = db
			.transaction(HANDLE_STORE, "readonly")
			.objectStore(HANDLE_STORE)
			.get(HANDLE_KEY);
		request.onsuccess = () => resolve(request.result ?? null);
		request.onerror = () => reject(request.error);
	});
	db.close();
	return handle;
}

export async function clearBackupFolder() {
	const db = await openHandleDb();
	await new Promise((resolve, reject) => {
		const tx = db.transaction(HANDLE_STORE, "readwrite");
		tx.objectStore(HANDLE_STORE).delete(HANDLE_KEY);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
	db.close();
	await storageRemove(LAST_KEY);
}

/**
 * The permission state of a stored handle.
 *
 * `interactive` may only be true while handling a user gesture, so the card
 * passes false when it refreshes on mount and true from the button. A handle
 * restored after a browser restart comes back as "prompt", which is normal
 * and means one click, not a lost folder.
 */
export async function ensureBackupPermission(handle, interactive = false) {
	if (!handle?.queryPermission) return "denied";
	const current = await handle.queryPermission({ mode: "readwrite" });
	if (current === "granted" || !interactive) return current;
	return handle.requestPermission({ mode: "readwrite" });
}

async function requireGranted(handle, interactive) {
	if (!handle) throw new Error("هنوز پوشه‌ای انتخاب نشده است");
	const state = await ensureBackupPermission(handle, interactive);
	if (state !== "granted")
		throw new Error("دسترسی به پوشه داده نشد — دوباره روی دکمه بزنید");
}

/* -------------------------------------------------------------- file -- */

/** Metadata of the backup file already in the folder, or null if there is none. */
export async function readFolderFileInfo(handle) {
	if (!handle) return null;
	// Only a silent check here: this runs on mount, where a permission prompt
	// would be both unasked for and blocked as a non-gesture anyway.
	if ((await ensureBackupPermission(handle, false)) !== "granted") return null;
	try {
		const fileHandle = await handle.getFileHandle(BACKUP_FILE_NAME);
		const file = await fileHandle.getFile();
		return { at: file.lastModified, bytes: file.size };
	} catch {
		// NotFoundError — nothing backed up into this folder yet.
		return null;
	}
}

/**
 * Writes the profile into the folder, replacing any earlier backup.
 *
 * A non-empty `password` seals the file; the other machine's restore detects
 * that from the bytes and asks for it. The sync service the folder sits in
 * sees only the sealed text, which is the point of the secure mode here.
 */
export async function backupToFolder(
	handle,
	{ state, tasks, schedules, extras = null, password = "" },
) {
	await requireGranted(handle, true);
	const json = await serializeBackup(
		{ state, tasks, schedules, extras },
		password,
	);
	const fileHandle = await handle.getFileHandle(BACKUP_FILE_NAME, {
		create: true,
	});
	// `createWritable` writes to a temporary file and swaps it in on close, so
	// a crash halfway through leaves the previous backup intact rather than a
	// half-written one that would fail to parse on the other machine.
	const writable = await fileHandle.createWritable();
	await writable.write(json);
	await writable.close();

	const record = {
		at: Date.now(),
		bytes: new TextEncoder().encode(json).length,
		direction: "push",
	};
	await storageSet(LAST_KEY, record);
	return record;
}

/**
 * Reads the backup back, or null when the folder holds none.
 *
 * Throws `BackupLockedError` when the file is sealed and no password came in,
 * which is the restore screen's cue to prompt and call again.
 */
export async function restoreFromFolder(handle, password = "") {
	await requireGranted(handle, true);
	let file;
	try {
		file = await (await handle.getFileHandle(BACKUP_FILE_NAME)).getFile();
	} catch {
		return null;
	}
	const parsed = await readBackup(await file.text(), password);
	return {
		...parsed,
		updatedAt: parsed.updatedAt ?? new Date(file.lastModified).toISOString(),
		bytes: file.size,
	};
}

export async function getLastFolder() {
	return (await storageGet(LAST_KEY)) ?? null;
}

export async function markFolderRestored(at) {
	await storageSet(LAST_KEY, {
		at: Date.parse(at) || Date.now(),
		direction: "pull",
	});
}

/* --------------------------------------------------------- local store -- */

async function storageGet(key) {
	if (!api?.storage?.local) {
		try {
			return JSON.parse(localStorage.getItem(key));
		} catch {
			return null;
		}
	}
	const got = await api.storage.local.get(key);
	return got?.[key] ?? null;
}

async function storageSet(key, value) {
	if (!api?.storage?.local) {
		try {
			localStorage.setItem(key, JSON.stringify(value));
		} catch {
			/* not worth failing a finished backup over */
		}
		return;
	}
	await api.storage.local.set({ [key]: value });
}

async function storageRemove(key) {
	if (!api?.storage?.local) {
		localStorage.removeItem(key);
		return;
	}
	await api.storage.local.remove(key);
}
