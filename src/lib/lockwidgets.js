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

/** Every size a widget may take, as `[cols, rows]`, keyed by its label. */
const SIZES = {
	"1x1": [1, 1],
	"1x2": [1, 2],
	"2x1": [2, 1],
	"2x2": [2, 2],
	"2x3": [2, 3],
	"3x2": [3, 2],
	"4x1": [4, 1],
	"4x2": [4, 2],
	"4x3": [4, 3],
	"4x4": [4, 4],
	"6x2": [6, 2],
	"8x1": [8, 1],
	"8x2": [8, 2],
	"8x4": [8, 4],
};

export const sizeOf = (w, h) => `${w}x${h}`;
export const sizeDims = (key) => SIZES[key] ?? null;

/** Every size, for the read-only widgets that have no layout of their own. */
const ALL_SIZES = Object.keys(SIZES);

/* Where the clock widget goes when it is created, and where the migration
   puts it for an install that predates it: the middle of the grid, which is
   where the clock card used to be painted. */
const CLOCK_BOX = { x: 2, y: 4, w: 4, h: 4 };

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

/** Which open tasks the «کارهای جاری» widget draws from. */
export const TASK_SCOPES = ["today", "week", "all"];

/** The label each scope is offered under in settings. */
export const TASK_SCOPE_LABELS = {
	today: "امروز و عقب‌افتاده",
	week: "این هفته",
	all: "همهٔ کارهای باز",
};

/** The widget's own heading. Shared by every type that shows one. */
const normalizeTitle = (props, fallback) =>
	typeof props?.title === "string" && props.title.trim()
		? props.title.trim().slice(0, 40)
		: fallback;

/** How many rows a list widget shows before it stops. */
const normalizeCount = (props, fallback) =>
	clampInt(props?.count, 1, 12, fallback);

/* The type registry. `sizes` is an allowlist — a widget can only ever be one
   of the shapes its type declares, so there is no free resize and no size the
   widget's own markup was never laid out for.

   Every type but `links` is read-only: it renders what the app already holds
   and offers no control, because the lock screen must not be a way around the
   lock. `links` is the one exception, and only to navigate away. */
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
		sizes: [
			"1x1",
			"1x2",
			"2x1",
			"2x2",
			"2x3",
			"3x2",
			"4x1",
			"4x2",
			"4x3",
			"4x4",
			"6x2",
			"8x1",
			"8x2",
			"8x4",
		],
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

	/* «سررسید»: the next unpaid instalments, as one title line each. The widget
	   shows no amounts — a glance at a locked screen should not publish what the
	   user owes to whoever is standing nearby. */
	schedules: {
		label: "سررسید",
		hint: "چند قسط نزدیک، تیتروار و بدون مبلغ",
		sizes: ALL_SIZES,
		create: () => ({
			w: 4,
			h: 3,
			x: 0,
			y: 0,
			props: { title: "سررسید", count: 3, onlyDue: true },
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			count: normalizeCount(props, defaults.count),
			// `true` keeps the widget to what is late or due within the week.
			onlyDue: props?.onlyDue !== false,
		}),
	},

	/* The pomodoro, mirrored. The widget never starts or stops it: it reads the
	   timer the «تمرکز» tab is running, so the lock screen stays a display. */
	focus: {
		label: "تمرکز",
		hint: "شمارش معکوس تایمر پومودورو، هم‌اندازهٔ ویجت",
		sizes: ALL_SIZES,
		create: () => ({
			w: 2,
			h: 3,
			x: 4,
			y: 0,
			props: { title: "تمرکز", showLabel: true },
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			// The mode name under the digits. Off at the smallest sizes, where the
			// digits are the whole widget.
			showLabel: props?.showLabel !== false,
		}),
	},

	tasks: {
		label: "کارهای جاری",
		hint: "عنوان چند کار باز، بدون جزئیات",
		sizes: ALL_SIZES,
		create: () => ({
			w: 4,
			h: 3,
			x: 0,
			y: GRID_ROWS - 4,
			props: { title: "کارهای جاری", count: 4, scope: "today" },
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			count: normalizeCount(props, defaults.count),
			scope: TASK_SCOPES.includes(props?.scope) ? props.scope : defaults.scope,
		}),
	},

	/* Late tasks. The widget renders nothing at all when none are late, so an
	   empty one does not sit on the wallpaper as a reminder of nothing. */
	overdueTasks: {
		label: "کارهای با تأخیر",
		hint: "عنوان کارهای عقب‌افتاده؛ اگر نباشد، دیده نمی‌شود",
		sizes: ALL_SIZES,
		create: () => ({
			w: 4,
			h: 3,
			x: 4,
			y: GRID_ROWS - 4,
			props: { title: "با تأخیر", count: 4 },
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			count: normalizeCount(props, defaults.count),
		}),
	},

	/* Hand-picked notes, shown as text. Read-only by design: the lock screen
	   gets no editor and no quick-add, so nothing here can change the board. */
	notes: {
		label: "یادداشت‌ها",
		hint: "چند یادداشت انتخابی، فقط برای خواندن",
		sizes: ALL_SIZES,
		create: () => ({
			w: 4,
			h: 3,
			x: 4,
			y: 0,
			props: { title: "یادداشت‌ها", noteIds: [], lines: 2 },
		}),
		normalizeProps: (props, defaults) => ({
			title: normalizeTitle(props, defaults.title),
			// Ids only: the text is read from the board at render time, so an edited
			// note is never shown stale and a deleted one simply drops out.
			noteIds: Array.isArray(props?.noteIds)
				? props.noteIds
						.filter((id) => typeof id === "string" && id)
						.slice(0, 12)
				: [],
			// How many lines of each note's body to show before clamping.
			lines: clampInt(props?.lines, 0, 8, defaults.lines),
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
	if (!spec.sizes.includes(sizeOf(w, h))) {
		[w, h] = sizeDims(spec.sizes[0]);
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

/* ------------------------------------------------------------ selectors -- */

/* What each read-only widget shows, picked out of the app's own stores. These
   live here rather than in the renderers so the rules are testable and so a
   widget stays a presentation of existing data: nothing below writes. */

const SOON_DAYS = 7;
const DAY_MS = 86400000;

const dayStart = (ts) => {
	const date = new Date(ts);
	date.setHours(0, 0, 0, 0);
	return date.getTime();
};

/** Whole calendar days from `a` to `b`; rounding absorbs DST shifts. */
const daysBetween = (a, b) => Math.round((dayStart(a) - dayStart(b)) / DAY_MS);

/** True when a task's due date has passed. A date-only task is late once its day is over. */
export const isTaskOverdue = (task, now = Date.now()) =>
	task.status !== "done" &&
	Boolean(task.dueAt) &&
	(task.hasTime ? task.dueAt < now : daysBetween(task.dueAt, now) < 0);

/* Due first and soonest first, then whatever has no date. A locked screen is
   read at a glance, so the order has to be the same every time. */
const byDueThenCreated = (a, b) => {
	if (a.dueAt && b.dueAt) return a.dueAt - b.dueAt;
	if (a.dueAt) return -1;
	if (b.dueAt) return 1;
	return (b.createdAt ?? 0) - (a.createdAt ?? 0);
};

/** The open tasks one «کارهای جاری» widget shows, already ordered and cut. */
export function selectWidgetTasks(tasks, props, now = Date.now()) {
	const open = (Array.isArray(tasks) ? tasks : []).filter(
		(task) => task.status !== "done",
	);
	const scoped = open.filter((task) => {
		if (props.scope === "all") return true;
		// Without a due date a task belongs to no day, so it only shows under
		// "all" rather than being counted as today's work.
		if (!task.dueAt) return false;
		const diff = daysBetween(task.dueAt, now);
		// Late work stays in view in both windows: it is still today's problem.
		return props.scope === "today" ? diff <= 0 : diff <= SOON_DAYS;
	});
	return scoped.sort(byDueThenCreated).slice(0, props.count);
}

/** The late tasks one «کارهای با تأخیر» widget shows. Empty when nothing is late. */
export function selectOverdueTasks(tasks, props, now = Date.now()) {
	return (Array.isArray(tasks) ? tasks : [])
		.filter((task) => isTaskOverdue(task, now))
		.sort((a, b) => a.dueAt - b.dueAt)
		.slice(0, props.count);
}

/** The instalments one «سررسید» widget shows, each already paired with its plan. */
export function selectWidgetInstalments(
	instalments,
	plans,
	props,
	now = Date.now(),
) {
	const planById = new Map(
		(Array.isArray(plans) ? plans : []).map((plan) => [plan.id, plan]),
	);
	return (Array.isArray(instalments) ? instalments : [])
		.filter((row) => {
			if (row.paid || !row.dueAt) return false;
			const plan = planById.get(row.planId);
			// An archived plan is one the user has put away; its instalments are
			// not news, and the plan name may well be gone from the UI entirely.
			if (!plan || plan.archived) return false;
			if (!props.onlyDue) return true;
			return daysBetween(row.dueAt, now) <= SOON_DAYS;
		})
		.sort((a, b) => a.dueAt - b.dueAt)
		.slice(0, props.count)
		.map((row) => ({ row, plan: planById.get(row.planId) }));
}

/** The notes one «یادداشت‌ها» widget shows, in the order they were picked. */
export function selectWidgetNotes(board, props) {
	const byId = new Map(
		(Array.isArray(board?.notes) ? board.notes : []).map((note) => [
			note.id,
			note,
		]),
	);
	// A note that was deleted, or archived since it was picked, simply drops out
	// rather than leaving a blank card on the wallpaper.
	return props.noteIds
		.map((id) => byId.get(id))
		.filter((note) => note && !note.archived);
}

/* The pomodoro's remaining seconds, derived from the stored timer the «تمرکز»
   tab drives. `endsAt` is an absolute epoch, so this stays right across a
   throttled background tab; `left` is the paused remainder. */
export function focusSecondsLeft(timer, pomodoro, now = Date.now()) {
	const mode = timer?.mode ?? "focus";
	const total = (pomodoro?.[mode] ?? 25) * 60;
	if (timer?.endsAt != null)
		return Math.max(0, Math.round((timer.endsAt - now) / 1000));
	return timer?.left ?? total;
}

/** `m:ss`, or `h:mm:ss` once the remainder passes an hour. */
export function formatCountdown(totalSeconds) {
	const seconds = Math.max(0, Math.round(totalSeconds));
	const pad = (value) => String(value).padStart(2, "0");
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds % 60)}`;
	return `${minutes}:${pad(seconds % 60)}`;
}
