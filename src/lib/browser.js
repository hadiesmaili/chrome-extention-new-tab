// Everything that touches the chrome.* APIs lives here, so the components stay
// renderable in a plain browser tab during development.

const api = typeof chrome !== "undefined" ? chrome : undefined;
export const isExtension = Boolean(api?.runtime?.id);

export const LOCALHOST_ORIGINS = ["http://localhost/*", "http://127.0.0.1/*"];

export async function hasPermission(perm) {
	if (!api?.permissions) return false;
	try {
		return await api.permissions.contains(perm);
	} catch {
		return false;
	}
}

export async function requestPermission(perm) {
	if (!api?.permissions) return false;
	try {
		return await api.permissions.request(perm);
	} catch {
		return false;
	}
}

export async function removePermission(perm) {
	if (!api?.permissions) return false;
	try {
		return await api.permissions.remove(perm);
	} catch {
		return false;
	}
}

/** Open tabs in the current window, minus DevTab's own new-tab pages. */
export async function listOpenTabs() {
	if (!api?.tabs) return [];
	const tabs = await api.tabs.query({ currentWindow: true });
	return tabs
		.filter(
			(t) => t.url && !t.url.startsWith(`chrome-extension://${api.runtime.id}`),
		)
		.map((t) => ({
			id: t.id,
			title: t.title || t.url,
			url: t.url,
			active: t.active,
			favIconUrl: t.favIconUrl,
		}));
}

export async function focusTab(tabId) {
	if (!api?.tabs) return;
	await api.tabs.update(tabId, { active: true });
}

export async function closeTab(tabId) {
	if (!api?.tabs) return;
	await api.tabs.remove(tabId);
}

/** Flattened browser bookmarks, most recently added first. */
export async function listBookmarks(limit = 24) {
	if (!api?.bookmarks) return [];
	const nodes = await api.bookmarks.getRecent(limit);
	return nodes
		.filter((n) => n.url)
		.map((n) => ({
			id: n.id,
			title: n.title || n.url,
			url: n.url,
			dateAdded: n.dateAdded,
		}));
}

export async function listTopSites(limit = 8) {
	if (!api?.topSites) return [];
	const sites = await api.topSites.get();
	return sites
		.slice(0, limit)
		.map((s) => ({ title: s.title || s.url, url: s.url }));
}

/** chrome://favicon2 proxy — needs the "favicon" permission (declared). */
export function faviconUrl(pageUrl, size = 32) {
	if (!isExtension)
		return `https://www.google.com/s2/favicons?sz=${size}&domain_url=${pageUrl}`;
	const u = new URL(api.runtime.getURL("/_favicon/"));
	u.searchParams.set("pageUrl", pageUrl);
	u.searchParams.set("size", String(size));
	return u.toString();
}

export function openUrl(url, newTab = true) {
	if (api?.tabs) api.tabs.create({ url, active: newTab });
	else window.open(url, "_blank", "noopener");
}

export async function notify(title, message) {
	if (
		api?.notifications &&
		(await hasPermission({ permissions: ["notifications"] }))
	) {
		api.notifications.create({
			type: "basic",
			iconUrl: api.runtime.getURL("icons/icon-128.png"),
			title,
			message,
			priority: 2,
		});
		return true;
	}
	if ("Notification" in window && Notification.permission === "granted") {
		new Notification(title, { body: message });
		return true;
	}
	return false;
}

export async function requestTaskReminderPermission() {
	if (isExtension) {
		return requestPermission({ permissions: ["alarms", "notifications"] });
	}
	return false;
}

export async function syncTaskReminder(task) {
	if (!api?.alarms || !(await hasPermission({ permissions: ["alarms"] })))
		return;
	const name = `devtab-task:${task.id}`;
	await api.alarms.clear(name);
	if (!(await hasPermission({ permissions: ["notifications"] }))) return;
	if (task.status === "open" && task.reminderAt > Date.now()) {
		api.alarms.create(name, { when: task.reminderAt });
	}
}

export async function removeTaskReminder(id) {
	if (!api?.alarms || !(await hasPermission({ permissions: ["alarms"] })))
		return;
	await api.alarms.clear(`devtab-task:${id}`);
}

export async function syncTaskReminders(tasks) {
	if (!api?.alarms || !(await hasPermission({ permissions: ["alarms"] })))
		return;
	const current = await api.alarms.getAll();
	await Promise.all(
		current
			.filter((alarm) => alarm.name.startsWith("devtab-task:"))
			.map((alarm) => api.alarms.clear(alarm.name)),
	);
	if (!(await hasPermission({ permissions: ["notifications"] }))) return;
	await Promise.all(tasks.map((task) => syncTaskReminder(task)));
}

/**
 * Pings a local service. Any HTTP answer — including 404 — proves something is
 * listening, so only a network-level failure counts as "down".
 */
export async function probePort(url, timeoutMs = 2500) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	const started = performance.now();
	try {
		const res = await fetch(url, {
			signal: controller.signal,
			cache: "no-store",
		});
		return {
			up: true,
			status: res.status,
			latency: Math.round(performance.now() - started),
		};
	} catch (err) {
		// Reached only when nothing answered: connection refused, DNS failure, or
		// our own timeout. Needs the optional localhost host permission, otherwise
		// CORS rejects before the socket is ever tried.
		const aborted = err?.name === "AbortError";
		return {
			up: false,
			status: 0,
			latency: Math.round(performance.now() - started),
			aborted,
		};
	} finally {
		clearTimeout(timer);
	}
}
