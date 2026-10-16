const LOCK_KEY = "devtab:locked";
const DB_NAME = "devtab-lockscreen";
const STORE_NAME = "wallpaper";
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
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains(STORE_NAME)) {
				request.result.createObjectStore(STORE_NAME);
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
