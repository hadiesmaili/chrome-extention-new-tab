// Durable store for the «کلیپ‌بورد» history, in its own IndexedDB database
// (`devtab-clipboard`).
//
// IndexedDB rather than chrome.storage or localStorage because a clip can be
// an image: Blobs are stored natively here and never have to pass through a
// base64 string, which would cost a third more space and a full copy on every
// read. One object store keyed by `id`; the whole set is small enough to read
// once on mount and filter in memory, the same call the tasks store makes.
//
// Deliberately unencrypted and never synced — this is a scratch buffer, and
// the «تنظیمات» backup does not carry it.

const DB_NAME = "devtab-clipboard";
const DB_VERSION = 1;
const STORE = "clips";

let dbPromise = null;

function openDb() {
	if (dbPromise) return dbPromise;
	dbPromise = new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(STORE))
				db.createObjectStore(STORE, { keyPath: "id" });
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
	return dbPromise;
}

/** Runs `fn` inside one transaction and resolves once it actually commits. */
async function tx(mode, fn) {
	const db = await openDb();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(STORE, mode);
		let result;
		transaction.oncomplete = () => resolve(result);
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
		result = fn(transaction.objectStore(STORE));
	});
}

const request = (req) =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});

export const clipboardDb = {
	async load() {
		const db = await openDb();
		const rows = await request(
			db.transaction(STORE, "readonly").objectStore(STORE).getAll(),
		);
		return rows ?? [];
	},

	async put(clip) {
		return tx("readwrite", (store) => store.put(clip));
	},

	async putMany(clips) {
		return tx("readwrite", (store) => {
			for (const clip of clips) store.put(clip);
		});
	},

	async remove(id) {
		return tx("readwrite", (store) => store.delete(id));
	},

	async removeMany(ids) {
		return tx("readwrite", (store) => {
			for (const id of ids) store.delete(id);
		});
	},

	async clear() {
		return tx("readwrite", (store) => store.clear());
	},
};
