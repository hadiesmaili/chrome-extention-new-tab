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

import { nanoId } from "./tools";

export const GRID_COLS = 8;
export const GRID_ROWS = 12;

/* The lock screen's own grid metrics, in CSS pixels — the gap between cells and
   the inset of the whole grid, whose top row is kept clear of the unlock
   button. They are numbers rather than classes because the settings preview is
   an exact scale model of the lock screen: it multiplies each of these by its
   own scale factor, so a widget sits in the same place and at the same relative
   size in both. These are the values at `sm` and up, which is the shape the
   preview models; a window narrower than that is inset a little less. */
export const LOCK_GRID_GAP = 8;
export const LOCK_GRID_PAD = { top: 72, bottom: 32, inline: 32 };

/** How deep the resizable rectangles go; the clock's fixed box is taller. */
const MAX_SIZE_ROWS = 3;

/** Every rectangle up to the grid's width and `MAX_SIZE_ROWS` deep, in reading
    order, so a size picker can lay them out as a matrix with no gaps. */
export const LINK_SIZES = Array.from(
	{ length: MAX_SIZE_ROWS * GRID_COLS },
	(_, index) =>
		`${(index % GRID_COLS) + 1}x${Math.floor(index / GRID_COLS) + 1}`,
);

/** Every size a widget may take, as `[cols, rows]`, keyed by its label. */
const SIZES = {
	...Object.fromEntries(
		LINK_SIZES.map((key) => [key, key.split("x").map(Number)]),
	),
	// The clock's own box, which is fixed and deeper than the matrix.
	"4x4": [4, 4],
};

export const sizeOf = (w, h) => `${w}x${h}`;
export const sizeDims = (key) => SIZES[key] ?? null;

/* Where the clock widget goes when it is created, and where the migration
   puts it for an install that predates it: the middle of the grid, which is
   where the clock card used to be painted. */
const CLOCK_BOX = { x: 2, y: 4, w: 4, h: 4 };

/** How many link tiles the strip shows. The tenth slot is the «افزودن لینک»
    tile, which is why this is nine rather than ten: the widget is a shortcut
    strip, and past ten tiles it stops being readable at a glance. */
export const MAX_LINKS = 9;

/** The colours the clock's digits may take, keyed by what settings calls them. */
export const CLOCK_COLORS = {
	white: { label: "سفید", css: "#ffffff" },
	amber: { label: "کهربایی", css: "#fcd34d" },
	cyan: { label: "فیروزه‌ای", css: "#67e8f9" },
	emerald: { label: "سبز", css: "#6ee7b7" },
	rose: { label: "صورتی", css: "#fda4af" },
	violet: { label: "بنفش", css: "#c4b5fd" },
};

export const isClockColor = (key) =>
	Object.hasOwn(CLOCK_COLORS, String(key ?? ""));

/** The widget's own heading. Shared by every type that shows one. */
const normalizeTitle = (props, fallback) =>
	typeof props?.title === "string" && props.title.trim()
		? props.title.trim().slice(0, 40)
		: fallback;

/* The type registry. `sizes` is an allowlist — a widget can only ever be one
   of the shapes its type declares, so there is no free resize and no size the
   widget's own markup was never laid out for.

   Only `clock` and `links` are offered. The list-style widgets that mirrored
   tasks, instalments, notes and the pomodoro were taken out again, to be
   rethought later; a stored widget of one of those types is dropped by
   `normalizeWidgets`, since nothing here can render it any more.

   The clock is read-only, and `links` offers no control beyond navigating
   away: the lock screen must not become a way around the lock. */
export const WIDGET_TYPES = {
	/* The clock. It was a fixed card painted in the middle of the screen until
	   it became a widget like any other, so it can be moved, resized, recoloured
	   and removed. `migrateClockWidget` is what gives it to an install that
	   predates the change. */
	clock: {
		label: "ساعت",
		hint: "ساعت، تاریخ خورشیدی و آب‌وهوا — جای آن قابل جابه‌جایی است",
		/* One shape only. The clock is the card it always was, with the type and
		   the spacing it was designed at; scaling that card to an arbitrary cell
		   count is what made it look broken, so the box is fixed and only its
		   position is the user's to choose. The 4×4 box is the anchor the card is
		   centred on — the card keeps its own size and may reach past the box. */
		sizes: ["4x4"],
		create: () => ({
			...CLOCK_BOX,
			props: {
				title: "ساعت",
				color: "white",
				showSeconds: false,
				showDate: true,
				showWeather: true,
			},
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			color: isClockColor(props?.color) ? props.color : defaults.color,
			// The clock is read at a glance, so every part of it is on unless the
			// user turned it off — seconds are the exception, being the one part
			// that is motion rather than information.
			showSeconds: props?.showSeconds === true,
			showDate: props?.showDate !== false,
			showWeather: props?.showWeather !== false,
		}),
	},

	links: {
		label: "لینک‌های مورد علاقه",
		hint: "چند سایت کنار هم، با یک کلیک در همین تب باز می‌شوند",
		/* Every rectangle up to the full grid width and three rows deep: the
		   strip reflows to whatever box it is given, so there is no shape here
		   to withhold, and the size picker can offer the whole matrix. */
		sizes: LINK_SIZES,
		// Bottom row, full width: the place the horizontal strip was designed for.
		create: () => ({
			w: GRID_COLS,
			h: 1,
			x: 0,
			y: GRID_ROWS - 1,
			props: { title: "لینک‌های مورد علاقه", links: [] },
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
	/* A size the type no longer offers — a links widget stored at `8x4` before
	   the set was capped at three rows, say — falls back to the shape the type
	   creates itself, which is a sensible widget rather than the first entry of
	   an allowlist that happens to be a single cell. */
	if (!spec.sizes.includes(sizeOf(w, h))) {
		[w, h] = [fallback.w, fallback.h];
	}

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

/** Changes a widget's size, keeping it on the grid and off its neighbours. */
export function resizeWidget(widget, sizeKey, others) {
	const dims = sizeDims(sizeKey);
	if (!dims || !WIDGET_TYPES[widget.type]?.sizes.includes(sizeKey))
		return widget;
	const [w, h] = dims;
	const box = {
		...widget,
		w,
		h,
		// Growing at the right edge would otherwise push the widget off the grid.
		x: Math.min(widget.x, GRID_COLS - w),
		y: Math.min(widget.y, GRID_ROWS - h),
	};
	const peers = others.filter((other) => other.id !== widget.id);
	const slot = nearestFreeSlot(box, peers);
	return slot ? { ...box, ...slot } : widget;
}
