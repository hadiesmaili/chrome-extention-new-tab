// The parts of a profile that are not JSON.
//
// `buildPayload` in the sync codec carries everything that lives in the store
// or in one of the two IndexedDB databases behind the Focus and Schedules tabs. Two
// things are left over, and both are binary: the Clipboard history, whose
// image clips are Blobs, and the photo the lock screen is wearing, which is a
// single Blob in a database of its own.
//
// They are collected here rather than in `buildPayload` because the sync path
// must not see them. `chrome.storage.sync` allows 102,400 bytes in total, and
// one screenshot base64-encoded is several times that — the write would fail
// and take the settings with it. So the extras ride only in the file and cloud
// envelopes, which have no such ceiling.
//
// Blobs become base64 because the envelope is JSON. That costs a third more
// bytes than the Blob itself, which is what the budget below is for.

import { t } from "../i18n/index.js";
import { clipboardDb } from "./clipboarddb.js";
import { fromB64, toB64 } from "./crypto.js";
import { loadLockWallpaper, saveLockWallpaper } from "./lockscreen.js";

/** Bumped when an old `applyExtras` can no longer read a new block. */
export const EXTRAS_VERSION = 1;

/**
 * How many bytes of base64 the clipboard's images may take up in one envelope.
 *
 * The history itself allows 64 MB, which no cloud backend would accept in a
 * single JSON file — a Gist that large comes back truncated and Drive's
 * multipart body would have to be streamed. Image clips are encoded
 * newest-first until the budget runs out and the rest are reported as skipped,
 * so the backup is smaller than the history rather than absent.
 *
 * Text clips are never skipped: a whole history of them is a few hundred
 * kilobytes at the very most.
 */
const CLIP_IMAGE_BUDGET = 12 * 1024 * 1024;

/** A lock-screen photo past this is left behind rather than bloating every
    push; the preset id in `settings.lockScreen.wallpaper` still restores. */
const WALLPAPER_MAX_BYTES = 12 * 1024 * 1024;

/* ---------------------------------------------------------------- blobs -- */

async function blobToRecord(blob) {
	if (!blob) return null;
	const bytes = new Uint8Array(await blob.arrayBuffer());
	return { mime: blob.type || "application/octet-stream", data: toB64(bytes) };
}

function recordToBlob(record) {
	if (!record?.data) return null;
	try {
		return new Blob([fromB64(record.data)], {
			type: record.mime || "application/octet-stream",
		});
	} catch {
		// A corrupted base64 run costs that one Blob, never the whole restore.
		return null;
	}
}

/** base64 grows by 4 bytes per 3, so this sizes a clip before encoding it. */
const encodedSize = (bytes) => Math.ceil(bytes / 3) * 4;

/* ------------------------------------------------------------ clipboard -- */

/**
 * One clip as it goes into the envelope.
 *
 * The row's own fields are copied verbatim — id, key, kind, name, size,
 * createdAt, pinned and an image's dimensions — and only the two Blobs are
 * rewritten. `thumb` is kept rather than regenerated on restore: rebuilding it
 * needs a canvas and a decode per clip, and it is a fraction of the full image.
 */
async function encodeClip(clip) {
	if (clip.kind !== "image") return { ...clip };
	const { blob, thumb, ...rest } = clip;
	return {
		...rest,
		blob: await blobToRecord(blob),
		thumb: await blobToRecord(thumb),
	};
}

function decodeClip(clip) {
	if (clip?.kind !== "image") return { ...clip };
	const blob = recordToBlob(clip.blob);
	if (!blob) return null;
	return { ...clip, blob, thumb: recordToBlob(clip.thumb) ?? blob };
}

async function collectClipboard() {
	const rows = await clipboardDb.load();
	// Newest first, so a budget that runs out drops the oldest screenshots.
	// A pinned clip is what the user asked to keep, so it is weighed first
	// regardless of age — the same rule the history itself evicts under.
	const ordered = [...rows].sort((a, b) => {
		if (Boolean(b.pinned) !== Boolean(a.pinned)) return a.pinned ? -1 : 1;
		return (b.createdAt ?? 0) - (a.createdAt ?? 0);
	});

	const clips = [];
	let skipped = 0;
	let budget = CLIP_IMAGE_BUDGET;
	for (const clip of ordered) {
		if (clip.kind === "image") {
			const cost = encodedSize(clip.size ?? clip.blob?.size ?? 0);
			if (cost > budget) {
				skipped += 1;
				continue;
			}
			budget -= cost;
		}
		clips.push(await encodeClip(clip));
	}
	return { clips, skipped };
}

/* ----------------------------------------------------------------- read -- */

/**
 * Everything binary in the profile, ready to be JSON-stringified.
 *
 * A failure in one source does not fail the backup: a browser that refuses
 * IndexedDB here would otherwise make the whole profile unbackupable, and a
 * settings backup without the clipboard is still worth having. What was left
 * out comes back in `skipped`/`notes` so the caller can say so.
 */
export async function collectExtras() {
	const extras = { version: EXTRAS_VERSION, clipboard: null, wallpaper: null };
	const notes = [];

	try {
		const { clips, skipped } = await collectClipboard();
		extras.clipboard = { clips, skipped };
		if (skipped) notes.push(t("sync.extras.clipsSkipped", { count: skipped }));
	} catch {
		notes.push(t("sync.extras.clipsReadFailed"));
	}

	try {
		const blob = await loadLockWallpaper();
		if (blob && blob.size > WALLPAPER_MAX_BYTES) {
			notes.push(t("sync.extras.wallpaperTooBig"));
		} else if (blob) {
			extras.wallpaper = await blobToRecord(blob);
		}
	} catch {
		notes.push(t("sync.extras.wallpaperReadFailed"));
	}

	return { extras, notes };
}

/* ---------------------------------------------------------------- write -- */

/**
 * Writes an extras block back over the local binaries.
 *
 * A restore replaces, it does not merge: the clipboard is cleared before the
 * incoming clips are written, because a half-replaced history mixing two
 * machines' screenshots is neither profile. An envelope with no extras — one
 * written before this existed — leaves both stores untouched, which is what
 * keeps an old backup from wiping a clipboard it never knew about.
 */
export async function applyExtras(extras) {
	if (!extras || typeof extras !== "object") return [];
	const notes = [];

	if (Array.isArray(extras.clipboard?.clips)) {
		try {
			const clips = extras.clipboard.clips.map(decodeClip).filter(Boolean);
			await clipboardDb.clear();
			if (clips.length) await clipboardDb.putMany(clips);
		} catch {
			notes.push(t("sync.extras.clipsRestoreFailed"));
		}
	}

	if (extras.wallpaper) {
		try {
			const blob = recordToBlob(extras.wallpaper);
			// `saveLockWallpaper` rebuilds the localStorage preview itself, which
			// is what the next tab paints before React mounts.
			if (blob) await saveLockWallpaper(blob);
			else notes.push(t("sync.extras.wallpaperRestoreFailed"));
		} catch {
			notes.push(t("sync.extras.wallpaperRestoreFailed"));
		}
	}

	return notes;
}
