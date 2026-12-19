/* Lock-screen widgets.
 *
 * The layout is a fixed grid, not free pixels: a widget owns whole cells, the
 * way an Android home-screen widget does. That is what keeps a dragged widget
 * from ending up half a cell off, and what lets a restored backup be repaired
 * by clamping four numbers instead of guessing at coordinates.
 *
 * `GRID_COLS` × `GRID_ROWS` is the whole surface, and everything on the lock
 * screen lives on it — the clock included, which used to be a fixed card
 * painted in the middle and is now a widget like any other.
 *
 * The grid is deliberately fine-grained (each cell is small) so a widget can be
 * placed and sized precisely; every shape a widget may take is listed in
 * `SIZES` and gated per type, so the finer grid adds placements, not free
 * resize.
 */

import { getLocale, t } from "../i18n/index.js";

import { nanoId } from "./tools";

/* 32 × 24: fine enough that a widget can be sized in small steps, and that a
   small widget is a small box. The grid was 8 × 12 and then 16 × 12 before;
   `migrateGridColumns` rescales a layout saved on either. */
export const GRID_COLS = 32;
export const GRID_ROWS = 24;

/* The lock screen's own grid metrics, in CSS pixels — the gap between cells and
   the inset of the whole grid, whose top row is kept clear of the unlock
   button. They are numbers rather than classes because the settings preview is
   an exact scale model of the lock screen: it multiplies each of these by its
   own scale factor, so a widget sits in the same place and at the same relative
   size in both. These are the values at `sm` and up, which is the shape the
   preview models; a window narrower than that is inset a little less. */
// Small, since a gap sits between every pair of the 32 columns.
export const LOCK_GRID_GAP = 4;
export const LOCK_GRID_PAD = { top: 72, bottom: 32, inline: 32 };

/* Where the clock widget goes when it is created, and where the migration
   puts it for an install that predates it: the middle of the grid, which is
   where the clock card used to be painted. */
const CLOCK_BOX = { x: 10, y: 7, w: 12, h: 8 };

/** How many link tiles the strip shows. The tenth slot is the "add link"
    tile, which is why this is nine rather than ten: the widget is a shortcut
    strip, and past ten tiles it stops being readable at a glance. */
export const MAX_LINKS = 9;

/** The colours the clock's digits may take, keyed by what settings calls them. */
export const CLOCK_COLORS = {
	white: {
		get label() {
			return t("lock.colors.white");
		},
		css: "#ffffff",
	},
	amber: {
		get label() {
			return t("lock.colors.amber");
		},
		css: "#fcd34d",
	},
	cyan: {
		get label() {
			return t("lock.colors.cyan");
		},
		css: "#67e8f9",
	},
	emerald: {
		get label() {
			return t("lock.colors.emerald");
		},
		css: "#6ee7b7",
	},
	rose: {
		get label() {
			return t("lock.colors.rose");
		},
		css: "#fda4af",
	},
	violet: {
		get label() {
			return t("lock.colors.violet");
		},
		css: "#c4b5fd",
	},
};

export const isClockColor = (key) =>
	Object.hasOwn(CLOCK_COLORS, String(key ?? ""));

/* The engines the search widget can send a query to. `url` takes the query
   appended, already encoded; `home` is only used for the engine's favicon. */
/* Wikipedia in the interface language. */
const wikiHost = () => `${getLocale() === "fa" ? "fa" : "en"}.wikipedia.org`;

export const SEARCH_ENGINES = {
	google: {
		label: "Google",
		url: "https://www.google.com/search?q=",
		home: "https://www.google.com",
	},
	bing: {
		label: "Bing",
		url: "https://www.bing.com/search?q=",
		home: "https://www.bing.com",
	},
	duckduckgo: {
		label: "DuckDuckGo",
		url: "https://duckduckgo.com/?q=",
		home: "https://duckduckgo.com",
	},
	brave: {
		label: "Brave",
		url: "https://search.brave.com/search?q=",
		home: "https://search.brave.com",
	},
	yandex: {
		label: "Yandex",
		url: "https://yandex.com/search/?text=",
		home: "https://yandex.com",
	},
	youtube: {
		label: "YouTube",
		url: "https://www.youtube.com/results?search_query=",
		home: "https://www.youtube.com",
	},
	github: {
		label: "GitHub",
		url: "https://github.com/search?q=",
		home: "https://github.com",
	},
	wikipedia: {
		label: "Wikipedia",
		get url() {
			return `https://${wikiHost()}/w/index.php?search=`;
		},
		get home() {
			return `https://${wikiHost()}`;
		},
	},
	perplexity: {
		label: "Perplexity",
		url: "https://www.perplexity.ai/search?q=",
		home: "https://www.perplexity.ai",
	},
};

export const isSearchEngine = (key) =>
	Object.hasOwn(SEARCH_ENGINES, String(key ?? ""));

/** The address a query goes to on `engine`; "" for an empty query. */
export function searchUrl(engine, query) {
	const spec = SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.google;
	const text = String(query ?? "").trim();
	return text ? `${spec.url}${encodeURIComponent(text)}` : "";
}

/** The widget's own heading. Shared by every type that shows one. */
const normalizeTitle = (props, fallback) =>
	typeof props?.title === "string" && props.title.trim()
		? props.title.trim().slice(0, 40)
		: fallback;

/* The type registry. `min` and `max` bound a widget's box as `[cols, rows]`;
   within them the size is free, set by dragging a corner in the settings
   preview, and each renderer measures its box and lays its content out to
   fill it.

   Only `clock`, `calendar`, `links` and `search` are offered. The list-style widgets that mirrored
   tasks, instalments, notes and the pomodoro were taken out again, to be
   rethought later; a stored widget of one of those types is dropped by
   `normalizeWidgets`, since nothing here can render it any more.

   The clock is read-only, the calendar only browses months, and `links` and
   `search` offer no control beyond
   navigating away: the lock screen must not become a way around the lock. */
export const WIDGET_TYPES = {
	/* The clock. It was a fixed card painted in the middle of the screen until
	   it became a widget like any other, so it can be moved, resized, recoloured
	   and removed. `migrateClockWidget` is what gives it to an install that
	   predates the change. */
	clock: {
		get label() {
			return t("lock.widgets.clock.label");
		},
		get hint() {
			return t("lock.widgets.clock.hint");
		},
		/* Any box from 2×2 up: the widget measures the box it is given and
		   lays its content out to fill it. */
		min: [4, 4],
		max: [GRID_COLS, GRID_ROWS],
		create: () => ({
			...CLOCK_BOX,
			props: {
				title: t("lock.widgets.clock.title"),
				color: "white",
				showTime: true,
				showSeconds: false,
				showDate: true,
				showWeather: true,
			},
		}),
		normalizeProps: (props, defaults) => {
			// The clock is read at a glance, so every part of it is on unless the
			// user turned it off — seconds are the exception, being the one part
			// that is motion rather than information.
			const parts = {
				showTime: props?.showTime !== false,
				showDate: props?.showDate !== false,
				showWeather: props?.showWeather !== false,
			};
			// A card with every part off would be an empty pane of glass.
			if (!parts.showTime && !parts.showDate && !parts.showWeather)
				parts.showTime = true;
			return {
				title: normalizeTitle(props, defaults.title),
				color: isClockColor(props?.color) ? props.color : defaults.color,
				...parts,
				showSeconds: props?.showSeconds === true,
			};
		},
	},

	/* A Jalali calendar: today's date as a tile, the month grid, or the month
	   grid beside a panel for today. Browsing to another month is the only
	   control it has, and it changes nothing stored. */
	calendar: {
		get label() {
			return t("lock.widgets.calendar.label");
		},
		get hint() {
			return t("lock.widgets.calendar.hint");
		},
		// Down to a narrow column: below about 180px the calendar stacks today's
		// date — month, day, weekday — instead of laying it out side by side.
		min: [3, 3],
		max: [GRID_COLS, GRID_ROWS],
		create: () => ({
			w: 7,
			h: 9,
			x: 0,
			y: 6,
			props: {
				title: t("lock.widgets.calendar.title"),
				color: "amber",
				showGregorian: true,
			},
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			color: isClockColor(props?.color) ? props.color : defaults.color,
			showGregorian: props?.showGregorian !== false,
		}),
	},

	links: {
		get label() {
			return t("lock.widgets.links.label");
		},
		get hint() {
			return t("lock.widgets.links.hint");
		},
		/* Up to three rows deep: the strip reflows to whatever box it is given,
		   and past three rows it stops being a strip. */
		min: [2, 2],
		max: [GRID_COLS, 6],
		// Bottom row, full width: the place the horizontal strip was designed for.
		create: () => ({
			w: GRID_COLS,
			h: 2,
			x: 0,
			y: GRID_ROWS - 2,
			props: { title: t("lock.widgets.links.title"), links: [] },
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			links: Array.isArray(props?.links)
				? props.links
						.map(normalizeLink)
						.filter(Boolean)
						// A strip that scrolls forever is not a widget any more, and the
						// cap also bounds what a restored backup can cost to render.
						.slice(0, 24)
				: [],
		}),
	},

	/* A search bar. A query opens the engine's results in this same tab, like
	   a link tile does — it navigates away and offers nothing else, so the lock
	   stays a lock. `engines` is the set the bar can switch between and
	   `engine` is the one it starts on. */
	search: {
		get label() {
			return t("lock.widgets.search.label");
		},
		get hint() {
			return t("lock.widgets.search.hint");
		},
		// A bar: one or two rows deep, and wide enough to type into.
		min: [6, 2],
		max: [GRID_COLS, 4],
		// Medium, centred, in the row above the clock's default box.
		create: () => ({
			w: 12,
			h: 2,
			x: 10,
			y: 3,
			props: {
				title: t("lock.widgets.search.title"),
				engines: ["google"],
				engine: "google",
			},
		}),
		normalizeProps: (props, defaults) => {
			const engines = Array.isArray(props?.engines)
				? [...new Set(props.engines.filter(isSearchEngine))]
				: [];
			const list = engines.length ? engines : defaults.engines;
			return {
				title: normalizeTitle(props, defaults.title),
				engines: list,
				engine: list.includes(props?.engine) ? props.engine : list[0],
			};
		},
	},
};

export const isWidgetType = (type) =>
	Object.hasOwn(WIDGET_TYPES, String(type ?? ""));

/* Only http(s) is allowed through. The widget navigates the current tab to
   whatever this returns, so a `javascript:` URL in a restored backup would be
   a script-injection route, not a broken link. */
export function safeUrl(value) {
	const raw = String(value ?? "").trim();
	if (!raw) return "";
	const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
	try {
		const url = new URL(candidate);
		if (url.protocol !== "http:" && url.protocol !== "https:") return "";
		return url.toString();
	} catch {
		return "";
	}
}

/** The host, without `www.`, for a label a user never filled in. */
export function hostLabel(url) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
}

function normalizeLink(link) {
	const url = safeUrl(link?.url);
	if (!url) return null;
	const label =
		typeof link?.label === "string" && link.label.trim()
			? link.label.trim().slice(0, 24)
			: hostLabel(url);
	return { id: typeof link?.id === "string" ? link.id : nanoId(), label, url };
}

/** A new widget of `type`, placed where its type asks to be placed. */
export function createWidget(type) {
	const spec = WIDGET_TYPES[type];
	if (!spec) return null;
	return { id: nanoId(), type, ...spec.create() };
}

const clampInt = (value, min, max, fallback) => {
	const number = Math.round(Number(value));
	return Number.isFinite(number)
		? Math.min(max, Math.max(min, number))
		: fallback;
};

/* Repairs one widget: an unknown type or a size its type does not offer is
   not kept as-is, because the renderer has no layout for either. */
function normalizeWidget(widget, seen) {
	if (!widget || typeof widget !== "object") return null;
	const spec = WIDGET_TYPES[widget.type];
	if (!spec) return null;

	const fallback = spec.create();
	let [w, h] = [
		clampInt(widget.w, 1, GRID_COLS, fallback.w),
		clampInt(widget.h, 1, GRID_ROWS, fallback.h),
	];
	// Kept within what the type allows, rather than reset: a box a little
	// out of bounds is still the size the user meant.
	w = Math.min(spec.max[0], Math.max(spec.min[0], w));
	h = Math.min(spec.max[1], Math.max(spec.min[1], h));

	const id = typeof widget.id === "string" && widget.id ? widget.id : nanoId();
	return {
		// A duplicated id would make React reuse the wrong node and make a drag
		// move two widgets at once, so the second one is renamed rather than lost.
		id: seen.has(id) ? nanoId() : id,
		type: widget.type,
		w,
		h,
		x: clampInt(widget.x, 0, GRID_COLS - w, 0),
		y: clampInt(widget.y, 0, GRID_ROWS - h, 0),
		props: spec.normalizeProps(widget.props, fallback.props),
	};
}

/** Repairs a stored or restored widget list. Never throws; drops what it can't fix. */
export function normalizeWidgets(value) {
	if (!Array.isArray(value)) return [];
	const seen = new Set();
	const out = [];
	// The grid holds GRID_COLS × GRID_ROWS cells, so the cap scales with it;
	// it bounds what a restored backup can cost to render, nothing else.
	for (const widget of value.slice(0, 36)) {
		const next = normalizeWidget(widget, seen);
		if (!next) continue;
		seen.add(next.id);
		out.push(next);
	}
	return out;
}

/* Rescales a layout saved on an older, coarser grid to the current one.
   `gridCols` and `gridRows` record which grid a layout was saved on; a layout
   without them predates them — 8 columns without `gridCols`, 12 rows without
   `gridRows`. Runs before `normalizeWidgets`, which would otherwise clamp the
   old numbers as if they were already on the new grid. */
export function migrateGridColumns(settings) {
	if (settings.gridCols === GRID_COLS && settings.gridRows === GRID_ROWS)
		return settings;
	const fx = GRID_COLS / (Number(settings.gridCols) || 8);
	const fy = GRID_ROWS / (Number(settings.gridRows) || 12);
	const widgets = Array.isArray(settings.widgets)
		? settings.widgets.map((widget) =>
				widget && typeof widget === "object"
					? {
							...widget,
							x: Math.round(Number(widget.x) * fx),
							w: Math.round(Number(widget.w) * fx),
							y: Math.round(Number(widget.y) * fy),
							h: Math.round(Number(widget.h) * fy),
						}
					: widget,
			)
		: settings.widgets;
	return { ...settings, widgets, gridCols: GRID_COLS, gridRows: GRID_ROWS };
}

/* The clock used to be painted in the middle of the screen, outside the grid
   and outside the widget list. Now that it is a widget, an install from before
   the change has no clock in its list and would otherwise lose the time
   entirely — so one is added where the card used to be.

   `clockMigrated` is what stops it coming back: the clock is removable, and
   without the flag every reload would hand it back to a user who deleted it. */
export function migrateClockWidget(settings) {
	if (settings.clockMigrated) return settings;
	const widgets = settings.widgets ?? [];
	const hasClock = widgets.some((widget) => widget.type === "clock");
	if (hasClock) return { ...settings, clockMigrated: true };
	// Placed over whatever is in the middle rather than pushed aside: this is
	// where the card the user has been looking at already sits.
	const clock = createWidget("clock");
	return {
		...settings,
		clockMigrated: true,
		widgets: clock ? [clock, ...widgets] : widgets,
	};
}

const overlaps = (a, b) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** True when `box` fits on the grid without touching any of `others`. */
export function fits(box, others) {
	if (box.x < 0 || box.y < 0) return false;
	if (box.x + box.w > GRID_COLS || box.y + box.h > GRID_ROWS) return false;
	return !others.some((other) => overlaps(box, other));
}

/* The nearest free slot to `box`, searched outward in ring order so a drop
   onto an occupied cell lands next to where the pointer was released rather
   than at the top of the grid. Returns null when the grid has no room. */
export function nearestFreeSlot(box, others) {
	if (fits(box, others)) return { x: box.x, y: box.y };
	const candidates = [];
	for (let y = 0; y <= GRID_ROWS - box.h; y += 1) {
		for (let x = 0; x <= GRID_COLS - box.w; x += 1) {
			if (fits({ ...box, x, y }, others)) {
				candidates.push({ x, y, d: Math.abs(x - box.x) + Math.abs(y - box.y) });
			}
		}
	}
	if (!candidates.length) return null;
	candidates.sort((a, b) => a.d - b.d);
	return { x: candidates[0].x, y: candidates[0].y };
}

/* Places a newly added widget: where its type asked if that is free, otherwise
   the nearest free slot. The clock is an ordinary widget now, so it is one of
   `others` and nothing has to route around it as a special case. */
export function placeWidget(widget, others) {
	const slot = nearestFreeSlot(widget, others);
	return slot ? { ...widget, ...slot } : null;
}

/* Resizes a widget by dragging one of its corners to a cell.

   `corner` is physical — "tl", "tr", "bl" or "br" — and `cell` is the cell
   under the pointer, with `col` counted from the physical left. The page is
   RTL, so the stored `x` counts from the right; the maths is done on physical
   edges and converted back at the end. The corner opposite the one dragged
   stays put, and the box is held within the type's bounds and the grid.
   Whether the result overlaps a neighbour is left to the caller, which shows
   it while the drag is in flight. */
export function resizeFromCorner(widget, corner, cell) {
	const spec = WIDGET_TYPES[widget.type];
	if (!spec) return widget;
	const [minW, minH] = spec.min;
	const [maxW, maxH] = spec.max;
	let left = GRID_COLS - widget.x - widget.w;
	let right = GRID_COLS - 1 - widget.x;
	let top = widget.y;
	let bottom = widget.y + widget.h - 1;
	const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

	if (corner.includes("l"))
		left = clamp(cell.col, Math.max(0, right - maxW + 1), right - minW + 1);
	else
		right = clamp(
			cell.col,
			left + minW - 1,
			Math.min(GRID_COLS - 1, left + maxW - 1),
		);
	if (corner.includes("t"))
		top = clamp(cell.row, Math.max(0, bottom - maxH + 1), bottom - minH + 1);
	else
		bottom = clamp(
			cell.row,
			top + minH - 1,
			Math.min(GRID_ROWS - 1, top + maxH - 1),
		);

	return {
		...widget,
		x: GRID_COLS - 1 - right,
		y: top,
		w: right - left + 1,
		h: bottom - top + 1,
	};
}
