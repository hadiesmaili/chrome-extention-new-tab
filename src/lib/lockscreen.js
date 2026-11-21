const LOCK_KEY = "devtab:locked";
const PAINT_KEY = "devtab:lockpaint";
const PREVIEW_KEY = "devtab:lockwallpaper";
const BACKDROP_ID = "devtab-lock-prepaint";
const DB_NAME = "devtab-lockscreen";
const STORE_NAME = "wallpaper";
const FOLDER_STORE = "folder";
const chromeStorage =
	typeof chrome !== "undefined" ? chrome.storage?.local : null;
/** The lock screen's own ground colour (Tailwind's slate-950). */
const LOCK_GROUND = "#020617";
const PREVIEW_MAX_EDGE = 1920;
/* localStorage is counted in UTF-16 code units and an origin gets roughly five
   million of them; a preview larger than this is dropped rather than risking
   the write failing. */
const PREVIEW_MAX_CHARS = 2_500_000;

/* The lock state is shared so that locking in one open tab locks the others.
   Whether it is also a *startup* state is a setting: with
   `lockScreen.lockOnOpen` on — the default — every new tab opens locked and
   this value has no say over it; with it off, the tab reopens however the last
   one was left.

   It is mirrored into localStorage even under the extension, where
   chrome.storage.local is the real store, because that second reading has to be
   synchronous: `paintLockBackdrop` runs before React and before any async
   storage can answer, and a backdrop painted for a tab that then opens unlocked
   would cover the app with nothing to take it down. */
export async function saveLockedState(locked) {
	const value = Boolean(locked);
	mirrorLockedState(value);
	// Under the extension chrome.storage.local is the real store — it is what
	// `subscribeLockedState` listens on, and what reaches the other open tabs.
	if (chromeStorage) await chromeStorage.set({ [LOCK_KEY]: value });
}

function mirrorLockedState(locked) {
	try {
		localStorage.setItem(LOCK_KEY, String(Boolean(locked)));
	} catch {
		/* A full or blocked store costs the first paint, never the lock itself. */
	}
}

/**
 * The last lock state this browser saw, read synchronously.
 *
 * Defaults to locked: an install that has never locked or unlocked anything —
 * or one whose localStorage was cleared — is safer opening on the lock screen
 * than opening on the dashboard.
 */
export function readLockedStateSync() {
	try {
		return localStorage.getItem(LOCK_KEY) !== "false";
	} catch {
		return true;
	}
}

export function subscribeLockedState(listener) {
	if (chromeStorage && chrome.storage.onChanged) {
		const onChanged = (changes, areaName) => {
			if (areaName === "local" && changes[LOCK_KEY]) {
				listener(Boolean(changes[LOCK_KEY].newValue));
			}
		};
		chrome.storage.onChanged.addListener(onChanged);
		return () => chrome.storage.onChanged.removeListener(onChanged);
	}

	const onStorage = (event) => {
		if (event.key === LOCK_KEY) listener(event.newValue === "true");
	};
	window.addEventListener("storage", onStorage);
	return () => window.removeEventListener("storage", onStorage);
}

function openWallpaperDb() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 2);
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains(STORE_NAME)) {
				request.result.createObjectStore(STORE_NAME);
			}
			if (!request.result.objectStoreNames.contains(FOLDER_STORE)) {
				request.result.createObjectStore(FOLDER_STORE);
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

export async function loadLockWallpaper() {
	const db = await openWallpaperDb();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(STORE_NAME, "readonly");
		const request = transaction.objectStore(STORE_NAME).get("active");
		request.onsuccess = () => resolve(request.result ?? null);
		request.onerror = () => reject(request.error);
		transaction.oncomplete = () => db.close();
		transaction.onerror = () => {
			db.close();
			reject(transaction.error);
		};
	});
}

export async function saveLockWallpaper(blob) {
	const db = await openWallpaperDb();
	await new Promise((resolve, reject) => {
		const transaction = db.transaction(STORE_NAME, "readwrite");
		transaction.objectStore(STORE_NAME).put(blob, "active");
		transaction.oncomplete = () => {
			db.close();
			resolve();
		};
		transaction.onerror = () => {
			db.close();
			reject(transaction.error);
		};
		transaction.onabort = () => {
			db.close();
			reject(transaction.error);
		};
	});
	await cacheLockWallpaperPreview(blob);
}

export async function clearLockWallpaper() {
	clearLockWallpaperPreview();
	const db = await openWallpaperDb();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(STORE_NAME, "readwrite");
		transaction.objectStore(STORE_NAME).delete("active");
		transaction.oncomplete = () => {
			db.close();
			resolve();
		};
		transaction.onerror = () => {
			db.close();
			reject(transaction.error);
		};
		transaction.onabort = () => {
			db.close();
			reject(transaction.error);
		};
	});
}

/** The cached preview of the wallpaper as a data URL, or `null`. */
export function readLockWallpaperPreview() {
	try {
		return localStorage.getItem(PREVIEW_KEY) || null;
	} catch {
		return null;
	}
}

export function clearLockWallpaperPreview() {
	try {
		localStorage.removeItem(PREVIEW_KEY);
	} catch {
		/* nothing to clean up if the store cannot be reached */
	}
}

/* A downscaled copy of the wallpaper, small enough to live in localStorage: it
   is what the lock screen paints on its first frame, while the full-resolution
   blob is still on its way out of IndexedDB. The old preview is dropped before
   the new one is built, so a failed write leaves no preview rather than the
   previous wallpaper. WebP is used because it keeps alpha — a transparent PNG
   would otherwise come back on a black ground. */
export async function cacheLockWallpaperPreview(blob) {
	clearLockWallpaperPreview();
	if (!blob) return;
	try {
		const bitmap = await createImageBitmap(blob);
		const scale = Math.min(
			1,
			PREVIEW_MAX_EDGE / Math.max(bitmap.width, bitmap.height),
		);
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		canvas
			.getContext("2d")
			.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		bitmap.close();
		const dataUrl = canvas.toDataURL("image/webp", 0.82);
		if (dataUrl.length > PREVIEW_MAX_CHARS) return;
		localStorage.setItem(PREVIEW_KEY, dataUrl);
	} catch (error) {
		/* A quota, a decode failure or a full store costs the instant first paint,
		   never the wallpaper itself. */
		console.warn("Lock-screen wallpaper preview was not cached", error);
	}
}

/* The wallpaper settings the pre-React backdrop needs, mirrored into
   localStorage for the same reason the lock state is: they live in the store,
   which is read asynchronously. */
export function writeLockPaint(paint) {
	try {
		localStorage.setItem(PAINT_KEY, JSON.stringify(paint));
	} catch {
		/* see mirrorLockedState */
	}
}

function readLockPaint() {
	try {
		const raw = localStorage.getItem(PAINT_KEY);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

/* Painted straight onto the body before React mounts. Every tab opens locked,
   but the store is read asynchronously, so without this the tab would show the
   canvas colour for a frame and then the lock screen. These are the lock
   screen's own three layers — ground, wallpaper, veil — with the same numbers,
   so the real screen taking over is not a visible change; it removes this one
   as it mounts. */
export function paintLockBackdrop() {
	if (document.getElementById(BACKDROP_ID)) return;
	const paint = readLockPaint();
	// A tab that is not going to open locked must not be covered for a frame.
	// `lockOnOpen` rides in the paint record because this runs before the store
	// is readable; absent — an install from before the setting — means locked,
	// which is what every tab did then.
	if (paint?.lockOnOpen === false && !readLockedStateSync()) return;
	// The modern scene's photo, centred at `cover` like ModernLock draws it.
	// Spelled out here rather than imported: this module stays free of React.
	if (paint?.modern) {
		const layer = document.createElement("div");
		layer.id = BACKDROP_ID;
		layer.setAttribute("aria-hidden", "true");
		layer.style.cssText = `position:fixed;inset:0;z-index:90;background:#e8d5bf url("/images/lock-modern.jpg") center / cover no-repeat`;
		document.body.append(layer);
		return;
	}
	const preview = readLockWallpaperPreview();
	const background = preview
		? `url("${preview}") center / cover`
		: paint?.css || "";
	const layer = document.createElement("div");
	layer.id = BACKDROP_ID;
	layer.setAttribute("aria-hidden", "true");
	// Above the app shell, below the lock screen's own z-[100].
	layer.style.cssText = `position:fixed;inset:0;z-index:90;background:${LOCK_GROUND}`;
	const wallpaper = document.createElement("div");
	wallpaper.style.cssText = `position:absolute;inset:0;transform:scale(1.05);background:${background};opacity:${
		(paint?.opacity ?? 100) / 100
	};filter:blur(${paint?.blur ?? 0}px)`;
	const veil = document.createElement("div");
	veil.style.cssText = "position:absolute;inset:0;background:rgb(2 6 23 / 0.2)";
	layer.append(wallpaper, veil);
	document.body.append(layer);
}

export function removeLockBackdrop() {
	document.getElementById(BACKDROP_ID)?.remove();
}

/* A directory handle is structured-cloneable, so IndexedDB — not chrome.storage,
   which only takes JSON — is the one place it survives a refresh. The grant
   itself does not survive, so every read path has to ask for it again. */
export const supportsImageFolder =
	typeof window !== "undefined" &&
	typeof window.showDirectoryPicker === "function";

const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "avif"];

export async function pickImageFolder() {
	const handle = await window.showDirectoryPicker({
		id: "devtab-lock-wallpapers",
		mode: "read",
	});
	await saveImageFolderHandle(handle);
	return handle;
}

function saveImageFolderHandle(handle) {
	return openWallpaperDb().then(
		(db) =>
			new Promise((resolve, reject) => {
				const transaction = db.transaction(FOLDER_STORE, "readwrite");
				transaction.objectStore(FOLDER_STORE).put(handle, "active");
				transaction.oncomplete = () => {
					db.close();
					resolve();
				};
				transaction.onerror = () => {
					db.close();
					reject(transaction.error);
				};
				transaction.onabort = () => {
					db.close();
					reject(transaction.error);
				};
			}),
	);
}

export async function loadImageFolderHandle() {
	if (!supportsImageFolder) return null;
	const db = await openWallpaperDb();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(FOLDER_STORE, "readonly");
		const request = transaction.objectStore(FOLDER_STORE).get("active");
		request.onsuccess = () => resolve(request.result ?? null);
		request.onerror = () => reject(request.error);
		transaction.oncomplete = () => db.close();
		transaction.onerror = () => {
			db.close();
			reject(transaction.error);
		};
	});
}

export async function clearImageFolder() {
	const db = await openWallpaperDb();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(FOLDER_STORE, "readwrite");
		transaction.objectStore(FOLDER_STORE).delete("active");
		transaction.oncomplete = () => {
			db.close();
			resolve();
		};
		transaction.onerror = () => {
			db.close();
			reject(transaction.error);
		};
		transaction.onabort = () => {
			db.close();
			reject(transaction.error);
		};
	});
}

/* `interactive` may only be true while handling a user gesture; on a plain page
   load it has to stay false, which is why a restored folder can come back as
   "prompt" and needs a click before it lists anything. */
export async function ensureFolderPermission(handle, interactive = false) {
	if (!handle?.queryPermission) return "denied";
	const current = await handle.queryPermission({ mode: "read" });
	if (current === "granted" || !interactive) return current;
	return handle.requestPermission({ mode: "read" });
}

export async function listFolderImages(handle, limit = 60) {
	const files = [];
	for await (const entry of handle.values()) {
		if (entry.kind !== "file") continue;
		const extension = entry.name.split(".").pop()?.toLowerCase();
		if (!IMAGE_EXTENSIONS.includes(extension)) continue;
		files.push(entry);
		if (files.length >= limit) break;
	}
	files.sort((a, b) => a.name.localeCompare(b.name));
	return files;
}
