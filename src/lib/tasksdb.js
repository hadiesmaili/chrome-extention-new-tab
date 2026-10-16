// Durable store for tasks and their two taxonomies, in its own IndexedDB
// database (`devtab-tasks`) rather than in chrome.storage: a checklist with
// subtasks, labels and due dates is structured, mutable data, and re-writing
// one blob on every keystroke is the wrong shape for it.
//
// Four object stores keyed by `id` — and no secondary indexes. The whole set
// is read once into `tasks.jsx` and filtered in memory, because a personal
// checklist is small and in-memory filtering is what keeps typing in the search
// box instant. If this ever grows to the point where that stops being true,
// the fix is a DB version bump adding `byStatus` / `byDue` indexes here, not a
// different storage engine.
//
// Deliberately unencrypted, unlike the chat vault: these records are indexed,
// queried and exported, and a locked vault would mean a dashboard that cannot
// count its own tasks. The encrypted backup in «تنظیمات» still covers them.

const DB_NAME = "devtab-tasks";
const DB_VERSION = 2;

export const S_TASKS = "tasks";
export const S_LABELS = "labels";
export const S_PRIORITIES = "priorities";
export const S_PROJECTS = "projects";
const S_META = "meta";

const ALL_DATA = [S_TASKS, S_LABELS, S_PRIORITIES, S_PROJECTS];
const META_SEEDED = "seeded";

let dbPromise = null;

function openDb() {
	if (dbPromise) return dbPromise;
	dbPromise = new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			for (const store of ALL_DATA) {
				if (!db.objectStoreNames.contains(store))
					db.createObjectStore(store, { keyPath: "id" });
			}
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

export const tasksDb = {
	/** Everything in one shot — what the provider boots from. */
	async load() {
		const [tasks, labels, priorities, projects, seeded] = await Promise.all([
			getAll(S_TASKS),
			getAll(S_LABELS),
			getAll(S_PRIORITIES),
			getAll(S_PROJECTS),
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
			tasks: tasks ?? [],
			labels: labels ?? [],
			priorities: priorities ?? [],
			projects: projects ?? [],
			seeded: Boolean(seeded),
		};
	},

	/** Set once the first run has written its seed rows, so it never repeats. */
	async markSeeded() {
		return tx(S_META, "readwrite", (store) => store.put(true, META_SEEDED));
	},

	async putTask(task) {
		return tx(S_TASKS, "readwrite", (store) => store.put(task));
	},

	async putTasks(tasks) {
		return tx(S_TASKS, "readwrite", (store) => {
			for (const task of tasks) store.put(task);
		});
	},

	async deleteTask(id) {
		return tx(S_TASKS, "readwrite", (store) => store.delete(id));
	},

	async deleteTasks(ids) {
		return tx(S_TASKS, "readwrite", (store) => {
			for (const id of ids) store.delete(id);
		});
	},

	async putLabel(label) {
		return tx(S_LABELS, "readwrite", (store) => store.put(label));
	},

	/**
	 * Removing a label also has to strip it off every task that carries it,
	 * which is one transaction over both stores — a half-applied delete would
	 * leave tasks pointing at a label that no longer exists.
	 */
	async deleteLabel(id, affectedTasks = []) {
		return tx([S_LABELS, S_TASKS], "readwrite", (pick) => {
			pick(S_LABELS).delete(id);
			const tasks = pick(S_TASKS);
			for (const task of affectedTasks) tasks.put(task);
		});
	},

	async putPriority(priority) {
		return tx(S_PRIORITIES, "readwrite", (store) => store.put(priority));
	},

	async putProject(project) {
		return tx(S_PROJECTS, "readwrite", (store) => store.put(project));
	},

	async deleteProject(id, affectedTasks = []) {
		return tx([S_PROJECTS, S_TASKS], "readwrite", (pick) => {
			pick(S_PROJECTS).delete(id);
			const tasks = pick(S_TASKS);
			for (const task of affectedTasks) tasks.put(task);
		});
	},

	async putPriorities(priorities) {
		return tx(S_PRIORITIES, "readwrite", (store) => {
			for (const priority of priorities) store.put(priority);
		});
	},

	async deletePriority(id, affectedTasks = []) {
		return tx([S_PRIORITIES, S_TASKS], "readwrite", (pick) => {
			pick(S_PRIORITIES).delete(id);
			const tasks = pick(S_TASKS);
			for (const task of affectedTasks) tasks.put(task);
		});
	},

	/** Wholesale replacement — restoring a backup or importing a JSON export. */
	async replaceAll({
		tasks = [],
		labels = [],
		priorities = [],
		projects = [],
	}) {
		await tx([...ALL_DATA], "readwrite", (pick) => {
			pick(S_TASKS).clear();
			pick(S_LABELS).clear();
			pick(S_PRIORITIES).clear();
			pick(S_PROJECTS).clear();
			for (const task of tasks) pick(S_TASKS).put(task);
			for (const label of labels) pick(S_LABELS).put(label);
			for (const priority of priorities) pick(S_PRIORITIES).put(priority);
			for (const project of projects) pick(S_PROJECTS).put(project);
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
