const LOCK_KEY = "devtab:locked";
const DB_NAME = "devtab-lockscreen";
const STORE_NAME = "wallpaper";
const FOLDER_STORE = "folder";
const chromeStorage =
	typeof chrome !== "undefined" ? chrome.storage?.local : null;

export async function loadLockedState() {
	if (chromeStorage) {
		const stored = await chromeStorage.get(LOCK_KEY);
		return Boolean(stored[LOCK_KEY]);
	}
	return localStorage.getItem(LOCK_KEY) === "true";
}

export async function saveLockedState(locked) {
	if (chromeStorage) {
		await chromeStorage.set({ [LOCK_KEY]: Boolean(locked) });
		return;
	}
	localStorage.setItem(LOCK_KEY, String(Boolean(locked)));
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
	return new Promise((resolve, reject) => {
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
}

export async function clearLockWallpaper() {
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
