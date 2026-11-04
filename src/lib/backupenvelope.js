// The envelope every cloud backup path writes and reads.
//
// There are three of them — Google Drive, a private GitHub Gist, and a folder
// on disk that some other program keeps in sync — and the whole point of a
// backup is that the machine restoring it may not be the machine that wrote
// it. A single builder and a single parser here is what lets a Gist backup be
// restored into a browser that only has the folder path configured.
//
// The payload itself is `buildPayload` from the sync codec, unchanged: the
// same fields are stripped (`timer`, the dead Ollama settings) for the same
// reason, so a profile cannot leak a secret through one path that another one
// is careful about. What the sync path does *not* carry and this one does is
// the `extras` block — the clipboard history and the lock-screen photo, both
// binary, both far past sync storage's 102,400-byte ceiling.
//
// Each envelope goes out in one of two shapes, chosen per push:
//
//   normal — the JSON below, readable by anything that can read JSON. The
//            backend holds it in the clear, which for Drive and Gist means
//            Google and GitHub can read the notes in it.
//   secure — that same JSON sealed by `encryptBackup` (AES-256-GCM, PBKDF2
//            over the user's password), which is the identical container the
//            local `.he-tlg` file has always used.
//
// `readBackup` tells the two apart from the bytes rather than from a setting,
// because the machine restoring may not be the machine that chose.

import { decryptBackup, encryptBackup, isEncryptedBackup } from "./crypto.js";
import { buildPayload } from "./synccodec.js";

/** One name across all three backends, so a file is recognisable anywhere. */
export const BACKUP_FILE_NAME = "devtab-backup.json";

/** Bumped only when an old parser can no longer read a new envelope. Adding
    `extras` did not: a reader that predates it ignores the field, restores the
    settings, and leaves the clipboard it never knew about alone. */
export const BACKUP_VERSION = 1;

/** Wraps the profile with the metadata a restore screen needs to show. */
export function buildEnvelope({ state, tasks, schedules, extras = null }) {
	return {
		app: "DevTab",
		version: BACKUP_VERSION,
		updatedAt: new Date().toISOString(),
		device:
			typeof navigator === "undefined"
				? ""
				: (navigator.userAgentData?.platform ?? navigator.platform ?? ""),
		data: buildPayload({ state, tasks, schedules }),
		extras,
	};
}

/**
 * Thrown when a backup is encrypted and no password was supplied.
 *
 * A distinct type rather than a message, because the caller's response is not
 * to show it: a restore that hits this opens the password prompt and asks
 * again, and only a *wrong* password is an error worth a toast.
 */
export class BackupLockedError extends Error {
	constructor() {
		super("این پشتیبان رمزنگاری شده است — رمز عبور لازم است");
		this.name = "BackupLockedError";
		this.locked = true;
	}
}

/**
 * Serialises a profile for a backend, sealed when a password is given.
 *
 * The password is never stored or sent anywhere: it exists for the lifetime of
 * this call and the key derived from it is thrown away with it, which is also
 * why a forgotten password cannot be recovered from the backup.
 */
export async function serializeBackup(
	{ state, tasks, schedules, extras = null },
	password = "",
) {
	const envelope = buildEnvelope({ state, tasks, schedules, extras });
	if (!password) return JSON.stringify(envelope, null, 2);
	return encryptBackup(envelope, password);
}

/**
 * Validates an envelope before a caller overwrites anything with it.
 *
 * A restore replaces every note, task and setting in the browser, so a
 * truncated download or somebody else's JSON has to fail here rather than
 * halfway through the replacement, with the profile already half gone.
 */
export function parseEnvelope(text) {
	let envelope;
	try {
		envelope = typeof text === "string" ? JSON.parse(text) : text;
	} catch {
		throw new Error("فایل پشتیبان خوانده نشد — محتوای آن JSON معتبر نیست");
	}
	if (!envelope || typeof envelope !== "object" || !envelope.data)
		throw new Error("این فایل یک پشتیبان DevTab نیست");
	if (envelope.version > BACKUP_VERSION)
		throw new Error(
			"این پشتیبان با نسخهٔ تازه‌تری از DevTab ساخته شده است. اول افزونه را به‌روز کنید.",
		);
	return {
		payload: envelope.data,
		extras: envelope.extras ?? null,
		updatedAt: envelope.updatedAt ?? null,
		device: envelope.device ?? "",
	};
}

/**
 * Reads either shape of backup text.
 *
 * `encrypted` comes back alongside the payload so a restore screen can say
 * which kind it just opened — the one fact about a backup a user cannot see
 * for themselves.
 */
export async function readBackup(text, password = "") {
	if (!isEncryptedBackup(text)) {
		return { ...parseEnvelope(text), encrypted: false };
	}
	if (!password) throw new BackupLockedError();
	// A wrong password throws from here with its own Persian message, which is
	// the one the restore screen shows next to the password field.
	const envelope = await decryptBackup(text, password);
	return { ...parseEnvelope(envelope), encrypted: true };
}

/** Whether a backup text needs a password, without decrypting it. */
export { isEncryptedBackup };
