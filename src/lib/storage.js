// Thin persistence layer: chrome.storage.local inside the extension, plain
// localStorage when the page runs under `npm run dev`.

const KEY = "devtab:state";
const SHELL_KEY = "devtab:shell";
const hasChrome = typeof chrome !== "undefined" && chrome.storage?.local;

export const isExtension = Boolean(hasChrome);

export async function loadState() {
	if (hasChrome) {
		const got = await chrome.storage.local.get(KEY);
		return got[KEY] ?? null;
	}
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

export async function saveState(state) {
	if (hasChrome) {
		await chrome.storage.local.set({ [KEY]: state });
		return;
	}
	try {
		localStorage.setItem(KEY, JSON.stringify(state));
	} catch {
		/* quota or private mode — nothing worth breaking the UI over */
	}
}

/* The two settings the first paint depends on, mirrored where they can be read
   synchronously. The state itself comes out of chrome.storage after the page
   has already painted, so a new tab would otherwise show the default theme in
   the fallback typeface and then swap both — a colour change and a reflow. */
export function readShellSync() {
	try {
		const raw = localStorage.getItem(SHELL_KEY);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

export function writeShellSync(shell) {
	try {
		localStorage.setItem(SHELL_KEY, JSON.stringify(shell));
	} catch {
		/* quota or private mode — costs the instant first paint, nothing else */
	}
}

export async function clearState() {
	if (hasChrome) await chrome.storage.local.remove(KEY);
	else localStorage.removeItem(KEY);
}

export async function storageBytes() {
	if (hasChrome && chrome.storage.local.getBytesInUse) {
		return chrome.storage.local.getBytesInUse(KEY);
	}
	return new Blob([localStorage.getItem(KEY) ?? ""]).size;
}
