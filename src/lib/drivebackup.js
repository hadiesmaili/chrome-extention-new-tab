// Backup and restore through the Google Drive application data folder.
//
// This is the second cloud path, beside `lib/cloudsync.js`. The two answer
// different questions and both are worth keeping:
//
//   - `chrome.storage.sync` replicates continuously but caps the whole profile
//     at 102,400 bytes, and Chrome decides when a write propagates.
//   - Drive's `appDataFolder` is a manual push and pull with no practical size
//     ceiling, and the file is written the moment the user asks for it.
//
// `appDataFolder` is a per-application hidden space inside the user's own
// Drive. It does not appear in the Drive web interface, no other application
// can read it, and the `drive.appdata` scope grants nothing outside it — which
// is why this never asks for the far broader `drive.file` or `drive` scopes.
//
// Both ends of the round trip are plain JSON. Compression would save bytes
// that are not scarce here, and a readable file is one the user can recover by
// hand from a Drive takeout if this code ever stops working.

import {
	BACKUP_FILE_NAME,
	readBackup,
	serializeBackup,
} from "./backupenvelope.js";

const api = typeof chrome !== "undefined" ? chrome : undefined;

/** Needs the extension runtime: `chrome.identity` exists nowhere else. */
export const canDriveBackup = Boolean(api?.identity && api?.runtime?.id);

/** The single backup file. One name, so a push overwrites its predecessor. */
export const DRIVE_FILE_NAME = BACKUP_FILE_NAME;

const DRIVE_FILES = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";

/** Local note of the last Drive push or pull. Per-device, like sync's own. */
const LAST_DRIVE_KEY = "devtab:drive:last";

function requireDrive() {
	if (!canDriveBackup)
		throw new Error("پشتیبان‌گیری در گوگل درایو فقط داخل افزونهٔ کروم کار می‌کند");
}

/* -------------------------------------------------------------- auth -- */

/**
 * A Google access token for the `drive.appdata` scope.
 *
 * `interactive` is false for the silent refresh that the card does on mount:
 * showing an account chooser to someone who only opened Settings would be
 * wrong, so a missing token there simply means "not connected yet".
 */
export function getToken({ interactive = true } = {}) {
	requireDrive();
	return new Promise((resolve, reject) => {
		api.identity.getAuthToken({ interactive }, (token) => {
			const failure = api.runtime.lastError;
			if (failure || !token) {
				// Chrome's own message is in English and usually says only
				// "OAuth2 not granted or revoked", which tells the user nothing
				// actionable, so the interactive failure gets a Persian one.
				reject(
					interactive
						? new Error(
								"اتصال به حساب گوگل انجام نشد. مطمئن شوید در کروم با همان حساب وارد شده‌اید و شناسهٔ OAuth در مانیفست درست است.",
							)
						: new Error(failure?.message ?? "no cached token"),
				);
				return;
			}
			resolve(token);
		});
	});
}

/**
 * Drops a token Google has already rejected.
 *
 * Chrome caches tokens and keeps handing back the cached one, so a token that
 * has expired or had its grant revoked would fail forever without this. The
 * caller removes it and asks again, which is the only way out of a 401.
 */
function forgetToken(token) {
	return new Promise((resolve) => {
		if (!token) {
			resolve();
			return;
		}
		api.identity.removeCachedAuthToken({ token }, () => resolve());
	});
}

/** Whether a token is already granted, without prompting for one. */
export async function isDriveConnected() {
	if (!canDriveBackup) return false;
	try {
		await getToken({ interactive: false });
		return true;
	} catch {
		return false;
	}
}

/** Revokes the grant locally and at Google, so the next push asks again. */
export async function disconnectDrive() {
	requireDrive();
	let token;
	try {
		token = await getToken({ interactive: false });
	} catch {
		return;
	}
	// Order matters: revoke at Google first, because once the token is out of
	// Chrome's cache there is nothing left to revoke with.
	try {
		await fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, {
			method: "POST",
		});
	} catch {
		/* offline — the local removal below still disconnects this browser */
	}
	await forgetToken(token);
}

/**
 * One authorised Drive request, retried once on a 401 with a fresh token.
 *
 * The retry is what makes a backup taken weeks apart work: the cached token
 * will have expired, and the first call is the only way to find that out.
 */
async function driveFetch(url, init = {}, { retry = true } = {}) {
	const token = await getToken({ interactive: true });
	const response = await fetch(url, {
		...init,
		headers: { ...init.headers, Authorization: `Bearer ${token}` },
	});
	if (response.status === 401 && retry) {
		await forgetToken(token);
		return driveFetch(url, init, { retry: false });
	}
	if (!response.ok) {
		const body = await response.text().catch(() => "");
		throw new Error(
			`درخواست گوگل درایو ناموفق بود (${response.status})${body ? `: ${body.slice(0, 200)}` : ""}`,
		);
	}
	return response;
}

/* -------------------------------------------------------------- file -- */

/**
 * The existing backup file's metadata, or null before the first push.
 *
 * `spaces=appDataFolder` is required on every read: without it Drive searches
 * the ordinary My Drive tree, where this file does not exist, and quietly
 * returns nothing — which would look exactly like "never backed up" and make
 * every push create a new file instead of replacing the old one.
 */
export async function findBackupFile() {
	const query = new URLSearchParams({
		spaces: "appDataFolder",
		q: `name = '${DRIVE_FILE_NAME}' and trashed = false`,
		fields: "files(id,name,size,modifiedTime)",
		pageSize: "1",
	});
	const response = await driveFetch(`${DRIVE_FILES}?${query}`);
	const body = await response.json();
	return body.files?.[0] ?? null;
}

/**
 * Writes the profile to the application data folder.
 *
 * A first push creates the file and pins it to `appDataFolder`; every later
 * one updates that same file by id. The parent is deliberately not resent on
 * an update — Drive rejects a `parents` field in an update body, and the file
 * cannot leave the folder it was created in anyway.
 */
export async function backupToDrive({
	state,
	tasks,
	schedules,
	extras = null,
	password = "",
}) {
	requireDrive();
	// A non-empty password seals the file before it is uploaded, so the copy in
	// `appDataFolder` is unreadable to Google as well as to this extension
	// without it.
	const json = await serializeBackup(
		{ state, tasks, schedules, extras },
		password,
	);
	const existing = await findBackupFile();

	const metadata = existing
		? { name: DRIVE_FILE_NAME }
		: { name: DRIVE_FILE_NAME, parents: ["appDataFolder"] };

	// Multipart rather than a resumable upload: a settings profile is small
	// enough that a single request either succeeds or is worth repeating
	// whole, and resumable would add a session round trip to every backup.
	const boundary = `devtab-${Math.random().toString(36).slice(2)}`;
	const body =
		`--${boundary}\r\n` +
		"Content-Type: application/json; charset=UTF-8\r\n\r\n" +
		`${JSON.stringify(metadata)}\r\n` +
		`--${boundary}\r\n` +
		"Content-Type: application/json; charset=UTF-8\r\n\r\n" +
		`${json}\r\n` +
		`--${boundary}--`;

	const url = existing
		? `${DRIVE_UPLOAD}/${existing.id}?uploadType=multipart&fields=id,size,modifiedTime`
		: `${DRIVE_UPLOAD}?uploadType=multipart&fields=id,size,modifiedTime`;

	const response = await driveFetch(url, {
		method: existing ? "PATCH" : "POST",
		headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
		body,
	});
	const saved = await response.json();

	const bytes = new TextEncoder().encode(json).length;
	const record = {
		at: Date.parse(saved.modifiedTime ?? "") || Date.now(),
		bytes,
		direction: "push",
	};
	await setLastDrive(record);
	return { ...record, id: saved.id };
}

/**
 * Reads the backup back, or null when this account has never pushed one.
 *
 * The envelope is validated before it reaches the caller: a restore replaces
 * every local note and task, so a truncated or foreign file has to fail here
 * rather than halfway through overwriting the profile.
 *
 * Throws `BackupLockedError` when the file is sealed and no password came in.
 */
export async function restoreFromDrive(password = "") {
	requireDrive();
	const file = await findBackupFile();
	if (!file) return null;

	const response = await driveFetch(
		`${DRIVE_FILES}/${file.id}?alt=media&spaces=appDataFolder`,
	);
	const parsed = await readBackup(await response.text(), password);
	return {
		...parsed,
		updatedAt: parsed.updatedAt ?? file.modifiedTime ?? null,
		bytes: Number(file.size) || 0,
	};
}

/** Deletes the backup file. Local data is untouched. */
export async function deleteDriveBackup() {
	requireDrive();
	const file = await findBackupFile();
	if (!file) return false;
	await driveFetch(`${DRIVE_FILES}/${file.id}`, { method: "DELETE" });
	await setLastDrive(null);
	return true;
}

/* --------------------------------------------------------- last push -- */

/** The local note of the last Drive round trip. Per-device, like sync's. */
export async function getLastDrive() {
	if (!api?.storage?.local) {
		try {
			return JSON.parse(localStorage.getItem(LAST_DRIVE_KEY)) ?? null;
		} catch {
			return null;
		}
	}
	const got = await api.storage.local.get(LAST_DRIVE_KEY);
	return got?.[LAST_DRIVE_KEY] ?? null;
}

async function setLastDrive(record) {
	if (!api?.storage?.local) {
		try {
			if (record) localStorage.setItem(LAST_DRIVE_KEY, JSON.stringify(record));
			else localStorage.removeItem(LAST_DRIVE_KEY);
		} catch {
			/* nothing worth failing a completed backup over */
		}
		return;
	}
	if (record) await api.storage.local.set({ [LAST_DRIVE_KEY]: record });
	else await api.storage.local.remove(LAST_DRIVE_KEY);
}

export async function markDriveRestored(at) {
	await setLastDrive({ at: Date.parse(at) || Date.now(), direction: "pull" });
}
