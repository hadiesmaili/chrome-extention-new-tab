// Pure helpers for the Clipboard tool — the parts with no DOM and no
// IndexedDB in them, so they can be unit tested under node. The storage lives
// in `clipboarddb.js` and the browser APIs live in the component.

import { t } from "../i18n/index.js";

/** Hard ceilings for the history. An unpinned clip past either of these is
    dropped oldest-first; a pinned one is never dropped, which is the whole
    point of pinning. */
export const MAX_CLIPS = 200;
export const MAX_CLIP_BYTES = 64 * 1024 * 1024;

/** A single clip may not be larger than this — one 40MP screenshot would
    otherwise evict the entire rest of the history on its own. */
export const MAX_ONE_CLIP_BYTES = 16 * 1024 * 1024;

export const CLIP_KINDS = ["text", "image"];

/* ------------------------------------------------------------ identity -- */

/** djb2 over a byte or char sequence. Not a cryptographic hash — it only has
    to tell "the same screenshot pasted twice" from "a different one". */
function djb2(next, length) {
	let hash = 5381;
	for (let i = 0; i < length; i++) hash = ((hash << 5) + hash + next(i)) >>> 0;
	return hash.toString(36);
}

/**
 * The key two clips are considered the same under.
 *
 * Text is keyed on its exact content, so re-copying the same snippet bumps the
 * existing row instead of filling the list with duplicates. An image is keyed
 * on its bytes for the same reason — the same screenshot copied twice is one
 * clip, two different ones of identical size are two.
 */
export function clipKey(clip) {
	if (clip.kind === "text") {
		const text = String(clip.text ?? "");
		return `t:${text.length}:${djb2((i) => text.charCodeAt(i), text.length)}`;
	}
	const bytes = clip.bytes ?? new Uint8Array(0);
	return `i:${clip.mime ?? ""}:${bytes.length}:${djb2((i) => bytes[i], bytes.length)}`;
}

/* ------------------------------------------------------------- preview -- */

/** The one line a text clip shows when collapsed. Whitespace is folded so a
    pasted block of code does not come through as a column of blanks. */
export function clipPreview(text, limit = 160) {
	const line = String(text ?? "")
		.replace(/\s+/g, " ")
		.trim();
	return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

/** Rough shape of a text clip, used for the little badge on the card. */
export function clipShape(text) {
	const value = String(text ?? "").trim();
	if (!value) return t("clipboard.shape.empty");
	if (/^https?:\/\/\S+$/i.test(value)) return t("clipboard.shape.link");
	if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(value))
		return t("clipboard.shape.email");
	if (/^[{[]/.test(value) && /[}\]]$/.test(value)) return "JSON";
	if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value))
		return t("clipboard.shape.color");
	if (value.includes("\n"))
		return t("clipboard.shape.lines", { count: value.split("\n").length });
	return t("clipboard.shape.chars", { count: value.length });
}

/* -------------------------------------------------------------- search -- */

/** Case-insensitive substring match over whatever the clip carries as text.
    An image only matches on its name, which is all the text it has. */
export function matchesQuery(clip, query) {
	const q = String(query ?? "")
		.trim()
		.toLowerCase();
	if (!q) return true;
	const hay = `${clip.name ?? ""} ${clip.kind === "text" ? (clip.text ?? "") : ""}`;
	return hay.toLowerCase().includes(q);
}

/** The list as the UI shows it: pinned first, then newest first, filtered by
    kind and by the search box. */
export function visibleClips(clips, { kind = "all", query = "" } = {}) {
	return clips
		.filter((clip) => {
			if (kind === "pinned") return clip.pinned;
			if (kind !== "all" && clip.kind !== kind) return false;
			return true;
		})
		.filter((clip) => matchesQuery(clip, query))
		.sort((a, b) => {
			if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
			return (b.createdAt ?? 0) - (a.createdAt ?? 0);
		});
}

/* --------------------------------------------------------------- prune -- */

/**
 * Splits the history into what is kept and what has to go.
 *
 * Pinned clips are kept whatever the totals say and do not count against the
 * item limit — they are the ones the user asked to keep — but their bytes are
 * still counted, so a pile of pinned screenshots cannot be joined by an
 * unbounded number of unpinned ones.
 */
export function pruneClips(
	clips,
	{ maxItems = MAX_CLIPS, maxBytes = MAX_CLIP_BYTES } = {},
) {
	const pinned = clips.filter((clip) => clip.pinned);
	const loose = clips
		.filter((clip) => !clip.pinned)
		.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

	const keep = [...pinned];
	const drop = [];
	let bytes = pinned.reduce((sum, clip) => sum + (clip.size ?? 0), 0);

	for (const [index, clip] of loose.entries()) {
		const size = clip.size ?? 0;
		if (index >= maxItems || bytes + size > maxBytes) {
			drop.push(clip);
			continue;
		}
		bytes += size;
		keep.push(clip);
	}
	return { keep, drop, bytes };
}
