const DB_NAME = "devtab-tasks";
const TASKS_STORE = "tasks";
const REMINDER_PREFIX = "devtab-task:";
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

function registerAlarmListener() {
	if (!chrome.alarms?.onAlarm || alarmListenerRegistered) return;
	alarmListenerRegistered = true;
	chrome.alarms.onAlarm.addListener(async (alarm) => {
		if (!alarm.name.startsWith(REMINDER_PREFIX)) return;
		const taskId = alarm.name.slice(REMINDER_PREFIX.length);
		try {
			const task = await readTask(taskId);
			if (
				!task ||
				task.status !== "open" ||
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

registerAlarmListener();
chrome.permissions?.onAdded?.addListener((permissions) => {
	if (permissions.permissions?.includes("alarms")) registerAlarmListener();
	if (
		permissions.permissions?.includes("alarms") ||
		permissions.permissions?.includes("notifications")
	) {
		restoreReminders().catch((error) =>
			console.error("Failed to restore task reminders", error),
		);
	}
});
chrome.permissions?.onRemoved?.addListener((permissions) => {
	if (
		permissions.permissions?.includes("alarms") ||
		permissions.permissions?.includes("notifications")
	) {
		restoreReminders().catch((error) =>
			console.error("Failed to clear task reminders", error),
		);
	}
});
chrome.runtime.onStartup.addListener(() => {
	restoreReminders().catch((error) =>
		console.error("Failed to restore task reminders", error),
	);
});
chrome.runtime.onInstalled.addListener(() => {
	restoreReminders().catch((error) =>
		console.error("Failed to restore task reminders", error),
	);
});
