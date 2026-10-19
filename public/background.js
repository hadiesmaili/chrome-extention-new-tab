import {
	CLOUD_SYNC_ALARM,
	restoreCloudSyncAlarm,
	runCloudSync,
} from "./sync.js";

const DB_NAME = "devtab-tasks";
const TASKS_STORE = "tasks";
const REMINDER_PREFIX = "devtab-task:";

// «سررسید» keeps its own database; see src/lib/schedulesdb.js. The worker only
// ever reads from it, so it never opens it with a version number — upgrades are
// the page's job, and a worker that bumped the version could race the page.
const SCHEDULES_DB = "devtab-schedules";
const PLANS_STORE = "plans";
const INSTALMENTS_STORE = "instalments";
const DUE_PREFIX = "devtab-due:";

let alarmListenerRegistered = false;

function readTask(id) {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME);
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(TASKS_STORE)) {
				db.close();
				resolve(null);
				return;
			}
			const tx = db.transaction(TASKS_STORE, "readonly");
			const get = tx.objectStore(TASKS_STORE).get(id);
			get.onsuccess = () => resolve(get.result ?? null);
			get.onerror = () => reject(get.error);
			tx.oncomplete = () => db.close();
			tx.onerror = () => reject(tx.error);
		};
	});
}

function readTasks() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME);
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(TASKS_STORE)) {
				db.close();
				resolve([]);
				return;
			}
			const tx = db.transaction(TASKS_STORE, "readonly");
			const get = tx.objectStore(TASKS_STORE).getAll();
			get.onsuccess = () => resolve(get.result ?? []);
			get.onerror = () => reject(get.error);
			tx.oncomplete = () => db.close();
			tx.onerror = () => reject(tx.error);
		};
	});
}

async function restoreReminders() {
	if (!chrome.alarms || !chrome.permissions || !chrome.notifications) return;
	const [hasAlarms, hasNotifications] = await Promise.all([
		chrome.permissions.contains({ permissions: ["alarms"] }),
		chrome.permissions.contains({ permissions: ["notifications"] }),
	]);
	if (!hasAlarms) return;
	const existing = await chrome.alarms.getAll();
	await Promise.all(
		existing
			.filter((alarm) => alarm.name.startsWith(REMINDER_PREFIX))
			.map((alarm) => chrome.alarms.clear(alarm.name)),
	);
	if (!hasNotifications) return;
	const tasks = await readTasks();
	for (const task of tasks) {
		if (task.status === "open" && task.reminderAt > Date.now()) {
			chrome.alarms.create(`${REMINDER_PREFIX}${task.id}`, {
				when: task.reminderAt,
			});
		}
	}
}

/** Every record of one schedules store, or [] when the database is absent. */
function readSchedules(store) {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(SCHEDULES_DB);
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

/**
 * Rebuilds the due-date alarms from the stored plans.
 *
 * Needed because Chrome discards every alarm when the browser restarts or the
 * extension updates, and a planner whose reminders quietly stop after a reboot
 * is worse than one with no reminders at all. This mirrors `pendingAlerts` in
 * src/lib/schedules.js — kept in step by hand, since a service worker cannot
 * import from the bundle.
 */
async function restoreDueAlarms() {
	if (!chrome.alarms || !chrome.permissions || !chrome.notifications) return;
	const [hasAlarms, hasNotifications] = await Promise.all([
		chrome.permissions.contains({ permissions: ["alarms"] }),
		chrome.permissions.contains({ permissions: ["notifications"] }),
	]);
	if (!hasAlarms) return;
	const existing = await chrome.alarms.getAll();
	await Promise.all(
		existing
			.filter((alarm) => alarm.name.startsWith(DUE_PREFIX))
			.map((alarm) => chrome.alarms.clear(alarm.name)),
	);
	if (!hasNotifications) return;

	const [plans, instalments] = await Promise.all([
		readSchedules(PLANS_STORE),
		readSchedules(INSTALMENTS_STORE),
	]);
	const byId = new Map(plans.map((plan) => [plan.id, plan]));
	// A minute of lead time: Chrome silently drops anything closer.
	const cutoff = Date.now() + 60000;
	for (const instalment of instalments) {
		if (instalment.paid || !instalment.dueAt) continue;
		const plan = byId.get(instalment.planId);
		if (!plan || plan.archived || !Array.isArray(plan.alerts)) continue;
		for (const alert of plan.alerts) {
			const fire = new Date(instalment.dueAt - alert.days * 86400000);
			fire.setHours(alert.hour ?? 10, alert.minute ?? 0, 0, 0);
			const when = fire.getTime();
			if (when > cutoff) {
				chrome.alarms.create(`${DUE_PREFIX}${instalment.id}:${alert.id}`, {
					when,
				});
			}
		}
	}
}

/** Reads one record from the schedules database, or null if it is not there. */
function readSchedule(store, id) {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(SCHEDULES_DB);
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(store)) {
				db.close();
				resolve(null);
				return;
			}
			const tx = db.transaction(store, "readonly");
			const get = tx.objectStore(store).get(id);
			get.onsuccess = () => resolve(get.result ?? null);
			get.onerror = () => reject(get.error);
			tx.oncomplete = () => db.close();
			tx.onerror = () => reject(tx.error);
		};
	});
}

/** Grouped amount with the Persian thousands separator, matching the UI. */
function formatAmount(value) {
	const n = Number(value);
	if (!Number.isFinite(n) || n <= 0) return "";
	return n.toLocaleString("en-US").replace(/,/g, "٬");
}

const CURRENCY_LABELS = {
	toman: "تومان",
	rial: "ریال",
	usd: "دلار",
	eur: "یورو",
};

/**
 * Notifies for one due-date alarm.
 *
 * The row is re-read rather than trusted from the alarm name: the alarm may
 * have been scheduled days ago, and the instalment could since have been paid,
 * deferred or deleted. Firing from stale data is how a planner ends up
 * nagging about something already settled.
 */
async function showDueNotification(alarmName) {
	const rest = alarmName.slice(DUE_PREFIX.length);
	const instalmentId = rest.split(":")[0];
	if (!instalmentId) return;

	const instalment = await readSchedule(INSTALMENTS_STORE, instalmentId);
	if (!instalment || instalment.paid || !instalment.dueAt) return;

	const plan = instalment.planId
		? await readSchedule(PLANS_STORE, instalment.planId)
		: null;
	if (!plan || plan.archived) return;

	if (!chrome.notifications || !chrome.permissions) return;
	const allowed = await chrome.permissions.contains({
		permissions: ["notifications"],
	});
	if (!allowed) return;

	const amount = formatAmount(instalment.amount);
	const unit = CURRENCY_LABELS[plan.currency] ?? CURRENCY_LABELS.toman;
	const days = Math.round(
		(new Date(instalment.dueAt).setHours(0, 0, 0, 0) -
			new Date().setHours(0, 0, 0, 0)) /
			86400000,
	);
	const when =
		days === 0
			? "امروز"
			: days === 1
				? "فردا"
				: days < 0
					? `${-days} روز تاخیر`
					: `${days} روز دیگر`;

	await chrome.notifications.create({
		type: "basic",
		iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
		title: `سررسید: ${plan.title}`,
		message: amount ? `${amount} ${unit} — ${when}` : when,
		priority: 2,
	});
}

function registerAlarmListener() {
	if (!chrome.alarms?.onAlarm || alarmListenerRegistered) return;
	alarmListenerRegistered = true;
	chrome.alarms.onAlarm.addListener(async (alarm) => {
		if (alarm.name === CLOUD_SYNC_ALARM) {
			try {
				await runCloudSync();
			} catch (error) {
				// Deliberately silent to the user: a background backup that could
				// not complete this hour will try again the next one, and a
				// notification an hour at a time is worse than the missed push.
				console.error("Cloud sync failed", error);
			}
			return;
		}
		if (alarm.name.startsWith(DUE_PREFIX)) {
			try {
				await showDueNotification(alarm.name);
			} catch (error) {
				console.error("Failed to show due reminder", error);
			}
			return;
		}
		if (!alarm.name.startsWith(REMINDER_PREFIX)) return;
		const taskId = alarm.name.slice(REMINDER_PREFIX.length);
		try {
			const task = await readTask(taskId);
			if (
				task?.status !== "open" ||
				!task.reminderAt ||
				task.reminderAt > Date.now()
			)
				return;
			if (!chrome.notifications || !chrome.permissions) return;
			const allowed = await chrome.permissions.contains({
				permissions: ["notifications"],
			});
			if (!allowed) return;
			await chrome.notifications.create({
				type: "basic",
				iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
				title: "یادآوری تسک",
				message: task.title,
				priority: 2,
			});
		} catch (error) {
			console.error("Failed to show task reminder", error);
		}
	});
}

/**
 * Both alarm namespaces are rebuilt together: they are granted by the same two
 * permissions and wiped by the same restarts, so anything that invalidates one
 * invalidates the other. Each is caught separately so a failure in one — a
 * database that has never been opened, say — still lets the other be restored.
 */
function restoreAll() {
	restoreReminders().catch((error) =>
		console.error("Failed to restore task reminders", error),
	);
	restoreDueAlarms().catch((error) =>
		console.error("Failed to restore due reminders", error),
	);
	// The hourly cloud push is dropped by an extension update the same way, and
	// it is opted into once rather than per session.
	restoreCloudSyncAlarm().catch((error) =>
		console.error("Failed to restore the cloud-sync schedule", error),
	);
}

registerAlarmListener();
chrome.permissions?.onAdded?.addListener((permissions) => {
	if (permissions.permissions?.includes("alarms")) registerAlarmListener();
	if (
		permissions.permissions?.includes("alarms") ||
		permissions.permissions?.includes("notifications")
	) {
		restoreAll();
	}
});
chrome.permissions?.onRemoved?.addListener((permissions) => {
	if (
		permissions.permissions?.includes("alarms") ||
		permissions.permissions?.includes("notifications")
	) {
		restoreAll();
	}
});
chrome.runtime.onStartup.addListener(restoreAll);
chrome.runtime.onInstalled.addListener(restoreAll);
