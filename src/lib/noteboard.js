// Data model for the Notes tab: a wall of sticky cards, each one a
// rich-text note with a background colour, labels, a pin and an archive flag.
//
// The HTML itself is still sanitized by lib/richtext.js — this module owns only
// the shape around it (ids, order, colours, labels) and keeps every decision a
// pure function so tests can exercise it without a DOM.

import { getDir } from "../i18n/index.js";
// Extensions spelled out: tests/noteboard.test.mjs imports this module under
// bare node, which does not resolve extensionless specifiers the way Vite does.
import { isBlankHtml, sanitizeHtml } from "./richtext.js";
import { nanoId } from "./tools.js";

/** Hard caps, so a pasted novel cannot make the board unloadable. */
export const MAX_NOTES = 300;
export const MAX_NOTE_HTML = 20000;
export const MAX_LABELS = 40;
export const MAX_LABEL_NAME = 24;
export const MAX_NOTE_LABELS = 6;

/**
 * Card backgrounds, as keys rather than CSS: the theme resolves them, so the
 * same note stays readable after switching between a light and a dark theme.
 * `bg`/`border` are the card surface; `dot` is the swatch in the picker.
 *
 * Deliberately separate from the editor's `HIGHLIGHTS` in Notes.jsx, which
 * tints a *selection* inside the text and needs much lower alpha.
 */
export const NOTE_COLORS = [
	{
		key: "default",
		labelKey: "notes.colors.none",
		bg: "rgba(148, 163, 184, 0.10)",
		border: "rgba(148, 163, 184, 0.28)",
		dot: "bg-slate-400",
	},
	{
		key: "yellow",
		labelKey: "notes.colors.yellow",
		bg: "rgba(250, 204, 21, 0.16)",
		border: "rgba(250, 204, 21, 0.38)",
		dot: "bg-yellow-400",
	},
	{
		key: "orange",
		labelKey: "notes.colors.orange",
		bg: "rgba(251, 146, 60, 0.16)",
		border: "rgba(251, 146, 60, 0.38)",
		dot: "bg-orange-400",
	},
	{
		key: "rose",
		labelKey: "notes.colors.rose",
		bg: "rgba(251, 113, 133, 0.16)",
		border: "rgba(251, 113, 133, 0.38)",
		dot: "bg-rose-400",
	},
	{
		key: "purple",
		labelKey: "notes.colors.purple",
		bg: "rgba(192, 132, 252, 0.16)",
		border: "rgba(192, 132, 252, 0.38)",
		dot: "bg-purple-400",
	},
	{
		key: "blue",
		labelKey: "notes.colors.blue",
		bg: "rgba(96, 165, 250, 0.16)",
		border: "rgba(96, 165, 250, 0.38)",
		dot: "bg-blue-400",
	},
	{
		key: "cyan",
		labelKey: "notes.colors.cyan",
		bg: "rgba(34, 211, 238, 0.16)",
		border: "rgba(34, 211, 238, 0.38)",
		dot: "bg-cyan-400",
	},
	{
		key: "emerald",
		labelKey: "notes.colors.emerald",
		bg: "rgba(52, 211, 153, 0.16)",
		border: "rgba(52, 211, 153, 0.38)",
		dot: "bg-emerald-400",
	},
];

export const DEFAULT_COLOR = "default";

export const noteColor = (key) =>
	NOTE_COLORS.find((c) => c.key === key) ?? NOTE_COLORS[0];

export const isNoteColor = (key) => NOTE_COLORS.some((c) => c.key === key);

/** Label accents reuse the card palette, minus the colourless entry. */
export const LABEL_COLORS = NOTE_COLORS.filter((c) => c.key !== "default");

export const SORTS = [
	{ key: "manual", labelKey: "notes.sorts.manual" },
	{ key: "updated", labelKey: "notes.sorts.updated" },
	{ key: "created", labelKey: "notes.sorts.created" },
	{ key: "color", labelKey: "notes.sorts.color" },
];

export const isSort = (key) => SORTS.some((s) => s.key === key);

export const VIEWS = [
	{ key: "cozy", labelKey: "notes.views.cozy" },
	{ key: "compact", labelKey: "notes.views.compact" },
];

export const isView = (key) => VIEWS.some((v) => v.key === key);

/* ---------------------------------------------------------------- notes -- */

const clampText = (value, max) =>
	typeof value === "string" ? value.slice(0, max) : "";

const time = (value) => (Number.isFinite(value) ? value : null);

/** A fresh, empty note. `patch` lets a quick-add seed the text or colour. */
export function makeNote(patch = {}) {
	const now = Date.now();
	return normalizeNote({
		id: nanoId(),
		html: "",
		title: "",
		color: DEFAULT_COLOR,
		labels: [],
		pinned: false,
		archived: false,
		checklist: false,
		font: "sans",
		size: "md",
		// A new note starts in the UI language's direction; the user can flip it.
		dir: getDir(),
		createdAt: now,
		updatedAt: now,
		...patch,
	});
}

/**
 * Brings one stored or restored note to the current shape. Anything unexpected
 * is replaced rather than dropped: a backup from an older build, or a
 * hand-edited export, must still open the board.
 */
export function normalizeNote(raw) {
	const now = Date.now();
	const createdAt = time(raw?.createdAt) ?? now;
	return {
		id: typeof raw?.id === "string" && raw.id ? raw.id : nanoId(),
		// Sanitizing on the way in as well as out: this is the path a restored
		// backup takes, and the editor is not the only writer any more.
		html: sanitizeHtml(clampText(raw?.html, MAX_NOTE_HTML)),
		// An explicit title wins; an empty one falls back to the first text line
		// at render time (see `noteTitle`), so cards stay scannable either way.
		title: clampText(raw?.title, 120).trim(),
		color: isNoteColor(raw?.color) ? raw.color : DEFAULT_COLOR,
		labels: Array.isArray(raw?.labels)
			? [
					...new Set(raw.labels.filter((id) => typeof id === "string" && id)),
				].slice(0, MAX_NOTE_LABELS)
			: [],
		pinned: raw?.pinned === true,
		archived: raw?.archived === true,
		checklist: raw?.checklist === true,
		font: typeof raw?.font === "string" ? raw.font : "sans",
		size: typeof raw?.size === "string" ? raw.size : "md",
		dir: raw?.dir === "ltr" ? "ltr" : "rtl",
		createdAt,
		// A note that has never been edited still needs a timestamp to sort by.
		updatedAt: time(raw?.updatedAt) ?? createdAt,
	};
}

/** Strips tags for the card preview and the search index. */
export function noteText(html) {
	if (typeof html !== "string" || !html) return "";
	return (
		html
			// Block boundaries become line breaks, so a list does not collapse into
			// one run-on preview line.
			.replace(/<\/(p|div|li|h[1-6]|blockquote|pre)>/gi, "\n")
			.replace(/<br\s*\/?>/gi, "\n")
			.replace(/<[^>]*>/g, "")
			.replace(/&nbsp;/g, " ")
			.replace(/&amp;/g, "&")
			.replace(/&lt;/g, "<")
			.replace(/&gt;/g, ">")
			.replace(/&quot;/g, '"')
			.replace(/&#39;/g, "'")
			.replace(/[ \t]+/g, " ")
			.replace(/\n{3,}/g, "\n\n")
			.trim()
	);
}

/** The heading a card shows: the stored title, else the first text line. */
export function noteTitle(note) {
	if (note?.title) return note.title;
	const first = noteText(note?.html).split("\n")[0] ?? "";
	return first.slice(0, 80).trim();
}

/** The body a card shows below its heading — the title line removed. */
export function notePreview(note) {
	const text = noteText(note?.html);
	if (note?.title) return text;
	const at = text.indexOf("\n");
	return at === -1 ? "" : text.slice(at + 1).trim();
}

export const isNoteEmpty = (note) =>
	isBlankHtml(note?.html) && !note?.title?.trim();

/* --------------------------------------------------------------- labels -- */

export function makeLabel(name, color) {
	return {
		id: nanoId(),
		name: clampText(name, MAX_LABEL_NAME).trim(),
		color: isNoteColor(color) ? color : LABEL_COLORS[0].key,
	};
}

export function normalizeLabel(raw) {
	return {
		id: typeof raw?.id === "string" && raw.id ? raw.id : nanoId(),
		name: clampText(raw?.name, MAX_LABEL_NAME).trim(),
		color: isNoteColor(raw?.color) ? raw.color : LABEL_COLORS[0].key,
	};
}

/* ---------------------------------------------------------------- board -- */

export const emptyBoard = () => ({ notes: [], labels: [], order: [] });

/**
 * Normalizes a whole board and repairs its invariants: `order` must list every
 * live note exactly once, and a note may only carry labels that exist.
 */
export function normalizeBoard(raw) {
	const notes = (Array.isArray(raw?.notes) ? raw.notes : [])
		.slice(0, MAX_NOTES)
		.map(normalizeNote);

	const labels = [];
	const labelIds = new Set();
	for (const entry of Array.isArray(raw?.labels) ? raw.labels : []) {
		const label = normalizeLabel(entry);
		if (!label.name || labelIds.has(label.id) || labels.length >= MAX_LABELS)
			continue;
		labelIds.add(label.id);
		labels.push(label);
	}

	// Drop duplicate ids rather than letting two cards share one: an edit to
	// either would otherwise write over both.
	const seen = new Set();
	const kept = [];
	for (const note of notes) {
		if (seen.has(note.id)) continue;
		seen.add(note.id);
		kept.push({
			...note,
			labels: note.labels.filter((id) => labelIds.has(id)),
		});
	}

	const ids = new Set(kept.map((n) => n.id));
	const order = [];
	const placed = new Set();
	for (const id of Array.isArray(raw?.order) ? raw.order : []) {
		if (!ids.has(id) || placed.has(id)) continue;
		placed.add(id);
		order.push(id);
	}
	// A note missing from `order` (added by a half-written patch, or by a backup
	// that predates manual ordering) goes to the front, where it is visible.
	for (const note of kept) if (!placed.has(note.id)) order.unshift(note.id);

	return { notes: kept, labels, order };
}

/**
 * One-time migration of the single scratchpad note that lived under the Focus
 * tab (`state.note`) into the board's first card. Returns the board unchanged
 * when there is nothing to carry over, so it is safe to run on every load.
 */
export function migrateLegacyNote(board, legacy) {
	if (!legacy || isBlankHtml(legacy.html)) return board;
	// Already migrated: the legacy note is kept in storage (an older build may
	// still read it), so the only guard is whether this exact id is present.
	if (board.notes.some((n) => n.id === LEGACY_NOTE_ID)) return board;
	const note = normalizeNote({
		...legacy,
		id: LEGACY_NOTE_ID,
		title: "",
		createdAt: legacy.updatedAt ?? Date.now(),
		updatedAt: legacy.updatedAt ?? Date.now(),
	});
	if (isNoteEmpty(note)) return board;
	return {
		...board,
		notes: [note, ...board.notes],
		order: [note.id, ...board.order],
	};
}

/** Stable id, so the migration cannot run twice and duplicate the note. */
export const LEGACY_NOTE_ID = "legacy-focus-note";

/* ------------------------------------------------------------ selecting -- */

const byUpdated = (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
const byCreated = (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0);

const colorRank = (key) => {
	const at = NOTE_COLORS.findIndex((c) => c.key === key);
	return at === -1 ? NOTE_COLORS.length : at;
};

/**
 * Filters and sorts the board for display, splitting the pinned notes out so
 * the tab can show them in their own section above the rest.
 *
 * `archived` selects which shelf to read: the board, or the archive.
 */
export function selectNotes(
	board,
	{ query = "", labelId = "", sort = "manual", archived = false } = {},
) {
	const needle = query.trim().toLowerCase();
	const rank = new Map(board.order.map((id, at) => [id, at]));

	let rows = board.notes.filter((n) => n.archived === archived);

	if (labelId) rows = rows.filter((n) => n.labels.includes(labelId));

	if (needle) {
		const labelName = new Map(
			board.labels.map((l) => [l.id, l.name.toLowerCase()]),
		);
		rows = rows.filter((n) => {
			const haystack = [
				n.title,
				noteText(n.html),
				...n.labels.map((id) => labelName.get(id) ?? ""),
			]
				.join(" ")
				.toLowerCase();
			return haystack.includes(needle);
		});
	}

	const compare =
		sort === "updated"
			? byUpdated
			: sort === "created"
				? byCreated
				: // Colour groups the wall but says nothing about order inside a group,
					// so the manual order breaks the tie.
					sort === "color"
					? (a, b) =>
							colorRank(a.color) - colorRank(b.color) ||
							(rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
					: (a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);

	rows = [...rows].sort(compare);

	// Pinning is not part of the sort: it is a separate section, and an archived
	// note has no pinned section of its own.
	return archived
		? { pinned: [], rest: rows }
		: {
				pinned: rows.filter((n) => n.pinned),
				rest: rows.filter((n) => !n.pinned),
			};
}

/** Counts for the filter chips and the archive button. */
export function boardCounts(board) {
	let active = 0;
	let archived = 0;
	for (const note of board.notes) {
		if (note.archived) archived += 1;
		else active += 1;
	}
	return { active, archived, labels: board.labels.length };
}

/** How many live notes carry each label, for the filter row. */
export function labelCounts(board) {
	const counts = new Map();
	for (const note of board.notes) {
		if (note.archived) continue;
		for (const id of note.labels) counts.set(id, (counts.get(id) ?? 0) + 1);
	}
	return counts;
}

/* ------------------------------------------------------------- mutating -- */

const touch = (note, patch) => ({ ...note, ...patch, updatedAt: Date.now() });

export function addNote(board, patch = {}) {
	if (board.notes.length >= MAX_NOTES) return { board, note: null };
	const note = makeNote(patch);
	return {
		board: {
			...board,
			notes: [...board.notes, note],
			// New notes go to the front of the manual order: the wall reads
			// newest-first until the user drags something.
			order: [note.id, ...board.order],
		},
		note,
	};
}

export function patchNote(board, id, patch) {
	return {
		...board,
		notes: board.notes.map((n) =>
			n.id === id
				? touch(n, {
						...patch,
						...(patch.html === undefined
							? {}
							: { html: sanitizeHtml(clampText(patch.html, MAX_NOTE_HTML)) }),
					})
				: n,
		),
	};
}

export function removeNote(board, id) {
	return {
		...board,
		notes: board.notes.filter((n) => n.id !== id),
		order: board.order.filter((entry) => entry !== id),
	};
}

/** Puts a deleted note back where it was — the undo behind the toast. */
export function restoreNote(board, note, at) {
	if (!note || board.notes.some((n) => n.id === note.id)) return board;
	const order = [...board.order];
	order.splice(Math.max(0, Math.min(order.length, at ?? 0)), 0, note.id);
	return { ...board, notes: [...board.notes, note], order };
}

export function duplicateNote(board, id) {
	const source = board.notes.find((n) => n.id === id);
	if (!source || board.notes.length >= MAX_NOTES) return { board, note: null };
	const copy = makeNote({
		...source,
		id: nanoId(),
		// A duplicate is not the pinned original; pinning both would double the
		// top section for no reason.
		pinned: false,
		archived: false,
	});
	const at = board.order.indexOf(id);
	const order = [...board.order];
	order.splice(at === -1 ? 0 : at + 1, 0, copy.id);
	return {
		board: { ...board, notes: [...board.notes, copy], order },
		note: copy,
	};
}

/** Moves `id` so it sits where `targetId` is, for drag-to-reorder. */
export function moveNote(board, id, targetId) {
	if (id === targetId) return board;
	const order = board.order.filter((entry) => entry !== id);
	const at = order.indexOf(targetId);
	if (at === -1) return board;
	order.splice(at, 0, id);
	return { ...board, order };
}

export function addLabel(board, name, color) {
	const trimmed = clampText(name, MAX_LABEL_NAME).trim();
	if (!trimmed || board.labels.length >= MAX_LABELS)
		return { board, label: null };
	// Case-insensitive, so "work" and "work " do not become two chips.
	const existing = board.labels.find(
		(l) => l.name.toLowerCase() === trimmed.toLowerCase(),
	);
	if (existing) return { board, label: existing };
	const label = makeLabel(trimmed, color);
	return { board: { ...board, labels: [...board.labels, label] }, label };
}

export function patchLabel(board, id, patch) {
	return {
		...board,
		labels: board.labels.map((l) =>
			l.id === id ? normalizeLabel({ ...l, ...patch, id: l.id }) : l,
		),
	};
}

/** Removing a label also takes it off every note that carried it. */
export function removeLabel(board, id) {
	return {
		...board,
		labels: board.labels.filter((l) => l.id !== id),
		notes: board.notes.map((n) =>
			n.labels.includes(id)
				? { ...n, labels: n.labels.filter((entry) => entry !== id) }
				: n,
		),
	};
}

export function toggleNoteLabel(board, noteId, labelId) {
	return {
		...board,
		notes: board.notes.map((n) => {
			if (n.id !== noteId) return n;
			const on = n.labels.includes(labelId);
			if (!on && n.labels.length >= MAX_NOTE_LABELS) return n;
			return touch(n, {
				labels: on
					? n.labels.filter((entry) => entry !== labelId)
					: [...n.labels, labelId],
			});
		}),
	};
}

/* --------------------------------------------------------- bulk actions -- */

const bulk = (board, ids, patch) => {
	const set = new Set(ids);
	return {
		...board,
		notes: board.notes.map((n) => (set.has(n.id) ? touch(n, patch) : n)),
	};
};

export const colorNotes = (board, ids, color) =>
	bulk(board, ids, { color: isNoteColor(color) ? color : DEFAULT_COLOR });

export const pinNotes = (board, ids, pinned) => bulk(board, ids, { pinned });

/** Archiving unpins: a pinned note in the archive would never be seen. */
export const archiveNotes = (board, ids, archived) =>
	bulk(board, ids, { archived, ...(archived ? { pinned: false } : {}) });

export function removeNotes(board, ids) {
	const set = new Set(ids);
	return {
		...board,
		notes: board.notes.filter((n) => !set.has(n.id)),
		order: board.order.filter((entry) => !set.has(entry)),
	};
}

export function labelNotes(board, ids, labelId) {
	const set = new Set(ids);
	return {
		...board,
		notes: board.notes.map((n) => {
			if (!set.has(n.id) || n.labels.includes(labelId)) return n;
			if (n.labels.length >= MAX_NOTE_LABELS) return n;
			return touch(n, { labels: [...n.labels, labelId] });
		}),
	};
}

/* ------------------------------------------------------------- checklist -- */

/**
 * Checklist mode is a rendering of the same HTML, not a second data shape: each
 * top-level line is an item, and a leading box marker carries its state. That
 * keeps a note switchable between prose and checklist without losing text.
 */
export const CHECKED = "☑";
export const UNCHECKED = "☐";

export function checklistItems(note) {
	return noteText(note?.html)
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line, at) => ({
			at,
			done: line.startsWith(CHECKED),
			text: line.replace(/^[☑☐]\s*/, ""),
		}));
}

/** Rewrites the note's HTML with item `at` toggled. */
export function toggleChecklistItem(note, at) {
	const lines = noteText(note?.html).split("\n");
	let seen = -1;
	const next = lines.map((line) => {
		const trimmed = line.trim();
		if (!trimmed) return line;
		seen += 1;
		if (seen !== at) return line;
		const done = trimmed.startsWith(CHECKED);
		const bare = trimmed.replace(/^[☑☐]\s*/, "");
		return `${done ? UNCHECKED : CHECKED} ${bare}`;
	});
	return textToHtml(next.join("\n"));
}

/** Plain text back to the editor's own markup — one `<div>` per line. */
export function textToHtml(text) {
	if (typeof text !== "string" || !text.trim()) return "";
	return text
		.split("\n")
		.map((line) => `<div>${escapeHtml(line) || "<br>"}</div>`)
		.join("");
}

export function escapeHtml(text) {
	return String(text)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
