// Durable store for «سررسید» plans, their instalments and their categories, in
// its own IndexedDB database (`devtab-schedules`).
//
// A separate database from `devtab-tasks` rather than extra object stores in
// it: the two are unrelated domains with their own schema versions, and a
// migration to one must not be able to break the other. The service worker
// opens this database directly to fire a due alarm, so its name and store
// names are part of the contract with `public/background.js`.
//
// Three data stores keyed by `id`, plus `meta` for the seed marker — the same
// shape as `tasksdb.js`, and for the same reason: the whole set is small, is
// read once into `schedules.jsx`, and is filtered in memory so the views and
// the search box stay instant. Instalments are the one store that can grow
// (a 36-month loan is 36 rows), which is why `byPlan` exists: deleting a plan
// has to find its rows without scanning every row of every plan.
//
// Unencrypted, like the task store: these rows are counted and summed by the
// dashboard, and a locked vault would mean a tab that cannot total its own
// instalments. The encrypted backup in «تنظیمات» still covers them.

const DB_NAME = "devtab-schedules";
const DB_VERSION = 1;

export const S_PLANS = "plans";
export const S_INSTALMENTS = "instalments";
export const S_CATEGORIES = "categories";
const S_META = "meta";

export const IDX_BY_PLAN = "byPlan";

const ALL_DATA = [S_PLANS, S_INSTALMENTS, S_CATEGORIES];
const META_SEEDED = "seeded";

let dbPromise = null;

function openDb() {
	if (dbPromise) return dbPromise;
	dbPromise = new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(S_PLANS))
				db.createObjectStore(S_PLANS, { keyPath: "id" });
			if (!db.objectStoreNames.contains(S_INSTALMENTS)) {
				const store = db.createObjectStore(S_INSTALMENTS, { keyPath: "id" });
				store.createIndex(IDX_BY_PLAN, "planId", { unique: false });
			}
			if (!db.objectStoreNames.contains(S_CATEGORIES))
				db.createObjectStore(S_CATEGORIES, { keyPath: "id" });
			if (!db.objectStoreNames.contains(S_META)) db.createObjectStore(S_META);
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
	return dbPromise;
}

/** Runs `fn` inside one transaction and resolves once it actually commits. */
async function tx(stores, mode, fn) {
	const db = await openDb();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(stores, mode);
		let result;
		transaction.oncomplete = () => resolve(result);
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
		const pick = (name) => transaction.objectStore(name);
		result = fn(Array.isArray(stores) ? pick : pick(stores), transaction);
	});
}

const request = (req) =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});

async function getAll(store) {
	const db = await openDb();
	return request(db.transaction(store, "readonly").objectStore(store).getAll());
}

export const schedulesDb = {
	/** Everything in one shot — what the provider boots from. */
	async load() {
		const [plans, instalments, categories, seeded] = await Promise.all([
			getAll(S_PLANS),
			getAll(S_INSTALMENTS),
			getAll(S_CATEGORIES),
			openDb().then((db) =>
				request(
					db
						.transaction(S_META, "readonly")
						.objectStore(S_META)
						.get(META_SEEDED),
				),
			),
		]);
		return {
			plans: plans ?? [],
			instalments: instalments ?? [],
			categories: categories ?? [],
			seeded: Boolean(seeded),
		};
	},

	async markSeeded() {
		return tx(S_META, "readwrite", (store) => store.put(true, META_SEEDED));
	},

	/**
	 * Writes a plan and the full set of its instalments as one transaction.
	 *
	 * Together, not separately: a plan whose instalments failed to write would
	 * show a progress bar over rows that do not exist. Rows previously belonging
	 * to the plan but absent from `instalments` are deleted, so shortening a
	 * schedule from 36 to 24 months leaves nothing behind.
	 */
	async savePlan(plan, instalments = []) {
		return tx([S_PLANS, S_INSTALMENTS], "readwrite", (pick) => {
			pick(S_PLANS).put(plan);
			const store = pick(S_INSTALMENTS);
			const keep = new Set(instalments.map((row) => row.id));
			const cursor = store.index(IDX_BY_PLAN).openCursor(plan.id);
			cursor.onsuccess = () => {
				const at = cursor.result;
				if (!at) return;
				if (!keep.has(at.value.id)) at.delete();
				at.continue();
			};
			for (const row of instalments) store.put(row);
		});
	},

	async putInstalment(instalment) {
		return tx(S_INSTALMENTS, "readwrite", (store) => store.put(instalment));
	},

	async putInstalments(instalments) {
		return tx(S_INSTALMENTS, "readwrite", (store) => {
			for (const row of instalments) store.put(row);
		});
	},

	async deleteInstalment(id) {
		return tx(S_INSTALMENTS, "readwrite", (store) => store.delete(id));
	},

	/** Deleting a plan takes its instalments with it, in one transaction. */
	async deletePlan(id) {
		return tx([S_PLANS, S_INSTALMENTS], "readwrite", (pick) => {
			pick(S_PLANS).delete(id);
			const cursor = pick(S_INSTALMENTS).index(IDX_BY_PLAN).openCursor(id);
			cursor.onsuccess = () => {
				const at = cursor.result;
				if (!at) return;
				at.delete();
				at.continue();
			};
		});
	},

	async putCategory(category) {
		return tx(S_CATEGORIES, "readwrite", (store) => store.put(category));
	},

	/**
	 * Removing a category also clears it off every plan that carries it, so the
	 * two stores never disagree about which categories exist.
	 */
	async deleteCategory(id, affectedPlans = []) {
		return tx([S_CATEGORIES, S_PLANS], "readwrite", (pick) => {
			pick(S_CATEGORIES).delete(id);
			const plans = pick(S_PLANS);
			for (const plan of affectedPlans) plans.put(plan);
		});
	},

	/** Wholesale replacement — restoring a backup or importing a JSON export. */
	async replaceAll({ plans = [], instalments = [], categories = [] }) {
		await tx(ALL_DATA, "readwrite", (pick) => {
			for (const store of ALL_DATA) pick(store).clear();
			for (const plan of plans) pick(S_PLANS).put(plan);
			for (const row of instalments) pick(S_INSTALMENTS).put(row);
			for (const category of categories) pick(S_CATEGORIES).put(category);
		});
		await this.markSeeded();
	},

	/** Full wipe, including the seed marker, so «بازنشانی» starts fresh. */
	async clear() {
		await tx([...ALL_DATA, S_META], "readwrite", (pick) => {
			for (const store of [...ALL_DATA, S_META]) pick(store).clear();
		});
	},
};
