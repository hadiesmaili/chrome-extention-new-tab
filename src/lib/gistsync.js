// Backup and restore through a secret GitHub Gist.
//
// This is the path that needs nothing from whoever ships the extension: no
// OAuth client, no Cloud project, no review, no server, no cost. The user
// pastes a personal access token once and the extension owns one secret gist
// from then on. That is the whole trade — a token the user creates by hand,
// in exchange for a backend nobody has to register or pay for.
//
// "Secret" is GitHub's word for an unlisted gist, not a private one. It does
// not appear on the user's profile or in search, but anybody who learns its
// URL can read it. The settings card says so, and it is the reason the chat
// vault and its transcript stay out of the envelope exactly as they do for
// every other cloud path.

import {
	BACKUP_FILE_NAME,
	readBackup,
	serializeBackup,
} from "./backupenvelope.js";

const api = typeof chrome !== "undefined" ? chrome : undefined;

const GITHUB_API = "https://api.github.com";

/** Requested at connect time rather than install time, so the extension does
    not ask every user for GitHub access it will never use. */
export const GIST_ORIGINS = {
	origins: ["https://api.github.com/*", "https://gist.githubusercontent.com/*"],
};

/**
 * How the gist is recognised on a machine that has never seen it.
 *
 * The id is remembered locally after the first push, but a second computer
 * starts with nothing, so the description doubles as a marker to search the
 * user's gist list for. It is matched exactly — hence the plea not to edit it.
 */
export const GIST_DESCRIPTION = "DevTab backup — do not rename this gist";

const TOKEN_KEY = "devtab:gist:token";
const GIST_ID_KEY = "devtab:gist:id";
const LAST_KEY = "devtab:gist:last";

/* ------------------------------------------------------- token storage -- */

// The token is encrypted at rest with a non-extractable AES key held in
// IndexedDB. This is the same bargain `lib/vault.js` strikes in device mode
// and it buys the same thing: reading the extension's storage files off the
// disk, or scraping them with another program, no longer yields the token.
// Code running inside the extension can still decrypt it, which is why the
// card tells the user to give the token the `gist` scope and nothing else.
const KEY_DB = "devtab-gist";
const KEY_STORE = "keys";

function openKeyDb() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(KEY_DB, 1);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(KEY_STORE))
				db.createObjectStore(KEY_STORE);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function deviceKey() {
	const db = await openKeyDb();
	const existing = await new Promise((resolve, reject) => {
		const request = db
			.transaction(KEY_STORE, "readonly")
			.objectStore(KEY_STORE)
			.get("token");
		request.onsuccess = () => resolve(request.result ?? null);
		request.onerror = () => reject(request.error);
	});
	if (existing) {
		db.close();
		return existing;
	}
	// `extractable: false` is the entire point: the key can encrypt and
	// decrypt, but no script can ever read it back out of the database.
	const key = await crypto.subtle.generateKey(
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
	await new Promise((resolve, reject) => {
		const tx = db.transaction(KEY_STORE, "readwrite");
		tx.objectStore(KEY_STORE).put(key, "token");
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
	db.close();
	return key;
}

const toB64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const fromB64 = (text) =>
	Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/** Stores the token encrypted, or clears it when given an empty value. */
export async function setGistToken(token) {
	if (!token) {
		await storageRemove(TOKEN_KEY);
		return;
	}
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ct = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		await deviceKey(),
		new TextEncoder().encode(token),
	);
	await storageSet(TOKEN_KEY, { v: 1, iv: toB64(iv), ct: toB64(ct) });
}

/** The decrypted token, or null when none is stored or it no longer opens. */
export async function getGistToken() {
	const record = await storageGet(TOKEN_KEY);
	if (!record?.ct) return null;
	try {
		const plain = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: fromB64(record.iv) },
			await deviceKey(),
			fromB64(record.ct),
		);
		return new TextDecoder().decode(plain);
	} catch {
		// The key database was cleared out from under the record — the token is
		// unrecoverable, so the card should ask for it again rather than fail
		// every request with a decryption error.
		return null;
	}
}

export async function hasGistToken() {
	return Boolean(await getGistToken());
}

/* ------------------------------------------------------------ requests -- */

async function github(path, init = {}) {
	const token = await getGistToken();
	if (!token)
		throw new Error("ابتدا توکن گیت‌هاب را در همین کارت وارد و ذخیره کنید");

	const response = await fetch(`${GITHUB_API}${path}`, {
		...init,
		headers: {
			...init.headers,
			Authorization: `Bearer ${token}`,
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
		},
	});

	if (response.status === 401)
		throw new Error(
			"توکن گیت‌هاب پذیرفته نشد. ممکن است منقضی یا باطل شده باشد — یک توکن تازه بسازید.",
		);
	if (response.status === 403 || response.status === 404)
		throw new Error(
			"دسترسی رد شد. مطمئن شوید توکن دامنهٔ «gist» را دارد و هنوز فعال است.",
		);
	if (!response.ok) {
		const body = await response.text().catch(() => "");
		throw new Error(
			`درخواست گیت‌هاب ناموفق بود (${response.status})${body ? `: ${body.slice(0, 200)}` : ""}`,
		);
	}
	return response;
}

/** The GitHub account the token belongs to — shown so the user can confirm. */
export async function gistAccount() {
	const response = await github("/user");
	const user = await response.json();
	return { login: user.login, avatar: user.avatar_url };
}

/* ---------------------------------------------------------------- gist -- */

/**
 * The backup gist, found by remembered id first and by description second.
 *
 * The id lookup is what makes the common case one request. The description
 * search is what makes a second computer work at all: it has the same token
 * but has never pushed, so it has no id to remember.
 */
export async function findGist() {
	const remembered = await storageGet(GIST_ID_KEY);
	if (remembered) {
		try {
			const response = await github(`/gists/${remembered}`);
			return await response.json();
		} catch {
			// Deleted on github.com, or belonging to a token that has since been
			// swapped for another account's. Fall through to the search.
			await storageRemove(GIST_ID_KEY);
		}
	}

	// One page is enough: a gist this extension just wrote sorts to the front
	// by updated_at, and a user with more than a hundred gists newer than
	// their backup has not been using the backup.
	const response = await github("/gists?per_page=100");
	const all = await response.json();
	const found = all.find(
		(gist) =>
			gist.description === GIST_DESCRIPTION && gist.files?.[BACKUP_FILE_NAME],
	);
	if (found) await storageSet(GIST_ID_KEY, found.id);
	return found ?? null;
}

/**
 * Writes the profile to the gist, creating it on the first push.
 *
 * A non-empty `password` seals the file before it leaves the browser. A
 * private gist is private, not secret — GitHub can read it, and anyone with
 * the URL can too — so the secure mode matters most on this backend.
 */
export async function backupToGist({
	state,
	tasks,
	schedules,
	extras = null,
	password = "",
}) {
	const json = await serializeBackup(
		{ state, tasks, schedules, extras },
		password,
	);
	const existing = await findGist();
	const body = JSON.stringify({
		description: GIST_DESCRIPTION,
		// `public: false` only applies to a creation; GitHub ignores it on a
		// patch, and a gist's visibility cannot be changed after the fact.
		public: false,
		files: { [BACKUP_FILE_NAME]: { content: json } },
	});

	const response = await github(existing ? `/gists/${existing.id}` : "/gists", {
		method: existing ? "PATCH" : "POST",
		body,
	});
	const saved = await response.json();
	await storageSet(GIST_ID_KEY, saved.id);

	const record = {
		at: Date.parse(saved.updated_at ?? "") || Date.now(),
		bytes: new TextEncoder().encode(json).length,
		direction: "push",
	};
	await storageSet(LAST_KEY, record);
	return { ...record, id: saved.id, url: saved.html_url };
}

/**
 * Reads the backup back, or null when this token has never pushed one.
 *
 * Throws `BackupLockedError` when the file is sealed and no password came in.
 */
export async function restoreFromGist(password = "") {
	const gist = await findGist();
	const file = gist?.files?.[BACKUP_FILE_NAME];
	if (!file) return null;

	// Files over a megabyte come back with the content field clipped and a
	// `truncated` flag; the full bytes are only at `raw_url`. Reading the
	// clipped field would restore a profile with its tail silently missing.
	const text = file.truncated
		? await fetch(file.raw_url).then((response) => response.text())
		: file.content;

	const parsed = await readBackup(text, password);
	return {
		...parsed,
		updatedAt: parsed.updatedAt ?? gist.updated_at ?? null,
		bytes: file.size ?? new TextEncoder().encode(text).length,
		url: gist.html_url,
	};
}

/** Deletes the gist. Local data and the stored token are untouched. */
export async function deleteGist() {
	const gist = await findGist();
	if (!gist) return false;
	await github(`/gists/${gist.id}`, { method: "DELETE" });
	await storageRemove(GIST_ID_KEY);
	await storageRemove(LAST_KEY);
	return true;
}

/** Forgets the token and the gist id. The gist itself stays on GitHub. */
export async function disconnectGist() {
	await storageRemove(TOKEN_KEY);
	await storageRemove(GIST_ID_KEY);
	await storageRemove(LAST_KEY);
}

export async function getLastGist() {
	return (await storageGet(LAST_KEY)) ?? null;
}

export async function markGistRestored(at) {
	await storageSet(LAST_KEY, {
		at: Date.parse(at) || Date.now(),
		direction: "pull",
	});
}

/* --------------------------------------------------------- local store -- */

// `chrome.storage.local` inside the extension, `localStorage` under
// `npm run dev`, so the settings card renders in both.

async function storageGet(key) {
	if (!api?.storage?.local) {
		try {
			return JSON.parse(localStorage.getItem(key));
		} catch {
			return null;
		}
	}
	const got = await api.storage.local.get(key);
	return got?.[key] ?? null;
}

async function storageSet(key, value) {
	if (!api?.storage?.local) {
		try {
			localStorage.setItem(key, JSON.stringify(value));
		} catch {
			/* quota or a private window — not worth failing a finished push */
		}
		return;
	}
	await api.storage.local.set({ [key]: value });
}

async function storageRemove(key) {
	if (!api?.storage?.local) {
		localStorage.removeItem(key);
		return;
	}
	await api.storage.local.remove(key);
}
