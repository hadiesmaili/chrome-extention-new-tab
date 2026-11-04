// The envelope every cloud backup path writes and reads.
//
// There are three of them — Google Drive, a private GitHub Gist, and a folder
// on disk that some other program keeps in sync — and the whole point of a
// backup is that the machine restoring it may not be the machine that wrote
// it. A single builder and a single parser here is what lets a Gist backup be
// restored into a browser that only has the folder path configured.
//
// The payload itself is `buildPayload` from the sync codec, unchanged: the
// same fields are stripped (`timer`, the Ollama transcript) for the same
// reason, so a profile cannot leak a secret through one path that another one
// is careful about.

import { buildPayload } from "./synccodec.js";

/** One name across all three backends, so a file is recognisable anywhere. */
export const BACKUP_FILE_NAME = "devtab-backup.json";

/** Bumped only when an old parser can no longer read a new envelope. */
export const BACKUP_VERSION = 1;

/** Wraps the profile with the metadata a restore screen needs to show. */
export function buildEnvelope({ state, tasks, schedules }) {
	return {
		app: "DevTab",
		version: BACKUP_VERSION,
		updatedAt: new Date().toISOString(),
		device:
			typeof navigator === "undefined"
				? ""
				: (navigator.userAgentData?.platform ?? navigator.platform ?? ""),
		data: buildPayload({ state, tasks, schedules }),
	};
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
		updatedAt: envelope.updatedAt ?? null,
		device: envelope.device ?? "",
	};
}
