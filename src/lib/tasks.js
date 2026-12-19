// The task model: schema defaults, normalization, filtering, sorting and the
// export/import serializers.
//
// Deliberately free of IndexedDB and React — persistence lives in
// `tasksdb.js` and the UI state in `tasks.jsx` — so the whole model runs under
// `node --test` (see tests/tasks.test.mjs).

// Extensions spelled out: unlike Vite, the `node --test` loader behind
// tests/tasks.test.mjs does not resolve extensionless relative imports.
import { getIntlLocale, getLocale, t as tr } from "../i18n/index.js";
import { pad2, persianDayMonth, toFa } from "./datetime.js";
import { nanoId } from "./tools.js";

export const TASKS_SCHEMA_VERSION = 3;

/** Marks a file as ours on import; an older or foreign JSON is rejected. */
export const EXPORT_KIND = "devtab-tasks";

/* ----------------------------------------------------------- taxonomies -- */

// The accent names `ACCENTS` in components/ui.jsx already knows how to paint.
export const COLORS = ["emerald", "cyan", "blue", "amber", "purple", "rose"];

const clampColor = (c) => (COLORS.includes(c) ? c : "emerald");

// Label and priority names only ever render as a one-line chip, so they stay
// short. Task titles do not — see `clampTitle`.
const clampName = (v, fallback = "") => {
	const s = String(v ?? "").trim();
	return s ? s.slice(0, 40) : fallback;
};

// Task and subtask titles wrap in their row, so no length keeps the layout
// honest and none is imposed on the user. The cap is only a storage guard
// against a whole document pasted into the field.
const TITLE_MAX = 2000;
const clampTitle = (v, fallback = "") => {
	const s = String(v ?? "").trim();
	return s ? s.slice(0, TITLE_MAX) : fallback;
};

export const emptyLabel = (patch = {}) => ({
	id: nanoId(),
	name: "",
	color: "emerald",
	...patch,
});

export const emptyPriority = (patch = {}) => ({
	id: nanoId(),
	name: "",
	color: "amber",
	rank: 99,
	...patch,
});

export const emptyProject = (patch = {}) => {
	const now = Date.now();
	return {
		id: nanoId(),
		name: "",
		description: "",
		color: "emerald",
		targetAt: null,
		createdAt: now,
		updatedAt: now,
		...patch,
	};
};

export function normalizeProject(raw) {
	const base = emptyProject();
	const targetAt = Number(raw?.targetAt);
	const createdAt = Number(raw?.createdAt);
	const updatedAt = Number(raw?.updatedAt);
	return {
		id: String(raw?.id || base.id),
		name: clampName(raw?.name, tr("tasks.fallback.unnamed")),
		description: String(raw?.description ?? "").slice(0, 4000),
		color: clampColor(raw?.color),
		targetAt: Number.isFinite(targetAt) && targetAt > 0 ? targetAt : null,
		createdAt:
			Number.isFinite(createdAt) && createdAt > 0 ? createdAt : base.createdAt,
		updatedAt:
			Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : base.updatedAt,
	};
}

export const seedLabels = () => [
	{ id: nanoId(), name: tr("tasks.seed.labels.dev"), color: "emerald" },
	{ id: nanoId(), name: tr("tasks.seed.labels.bug"), color: "rose" },
	{ id: nanoId(), name: tr("tasks.seed.labels.learning"), color: "purple" },
];

// Both taxonomies are user-editable; these are only what a fresh install
// starts with. `rank` is the sort weight — 1 is the most urgent.
export const seedPriorities = () => [
	{
		id: nanoId(),
		name: tr("tasks.seed.priorities.urgent"),
		color: "rose",
		rank: 1,
	},
	{
		id: nanoId(),
		name: tr("tasks.seed.priorities.high"),
		color: "amber",
		rank: 2,
	},
	{
		id: nanoId(),
		name: tr("tasks.seed.priorities.medium"),
		color: "cyan",
		rank: 3,
	},
	{
		id: nanoId(),
		name: tr("tasks.seed.priorities.low"),
		color: "emerald",
		rank: 4,
	},
];

export function normalizeLabel(raw) {
	return {
		id: String(raw?.id || nanoId()),
		name: clampName(raw?.name, tr("tasks.fallback.unnamed")),
		color: clampColor(raw?.color),
	};
}

export function normalizePriority(raw, index = 0) {
	const rank = Number(raw?.rank);
	return {
		id: String(raw?.id || nanoId()),
		name: clampName(raw?.name, tr("tasks.fallback.unnamed")),
		color: clampColor(raw?.color),
		rank: Number.isFinite(rank)
			? Math.min(999, Math.max(1, Math.round(rank)))
			: index + 1,
	};
}

/** Renumbers ranks to 1..n in their current order, after a move or a delete. */
export function reRank(priorities) {
	return [...priorities]
		.sort((a, b) => a.rank - b.rank)
		.map((p, i) => ({ ...p, rank: i + 1 }));
}

/** Swaps a priority with its neighbour; `dir` is -1 (more urgent) or +1. */
export function movePriority(priorities, id, dir) {
	const ordered = reRank(priorities);
	const at = ordered.findIndex((p) => p.id === id);
	const to = at + dir;
	if (at === -1 || to < 0 || to >= ordered.length) return ordered;
	const swapped = [...ordered];
	[swapped[at], swapped[to]] = [swapped[to], swapped[at]];
	return swapped.map((p, i) => ({ ...p, rank: i + 1 }));
}

/* ----------------------------------------------------------------- task -- */

export const emptySubtask = (patch = {}) => ({
	id: nanoId(),
	title: "",
	done: false,
	...patch,
});

export const emptyTask = (patch = {}) => {
	const now = Date.now();
	return {
		id: nanoId(),
		title: "",
		notes: "",
		status: "open",
		// Which kanban column the task sits in while it is open. "Done" is
		// not a value here — see `taskStage`.
		stage: "todo",
		priorityId: null,
		projectId: null,
		labelIds: [],
		// Epoch ms. `hasTime` says whether the clock part means anything, so a
		// date-only task is not "overdue" at 00:01.
		dueAt: null,
		hasTime: false,
		reminderAt: null,
		recurrence: null,
		subtasks: [],
		focusSessions: 0,
		focusMinutes: 0,
		// Where the task sits in the hand-made order the manual sort shows. New
		// tasks share order 0 and fall back to createdAt, so they land on top
		// until the first drag gives the list explicit positions.
		order: 0,
		createdAt: now,
		updatedAt: now,
		completedAt: null,
		...patch,
	};
};

export function normalizeTask(raw) {
	const base = emptyTask();
	const done = raw?.status === "done" || raw?.done === true;
	const dueAt = Number(raw?.dueAt);
	const createdAt = Number(raw?.createdAt);
	const updatedAt = Number(raw?.updatedAt);
	const completedAt = Number(raw?.completedAt);
	const reminderAt = Number(raw?.reminderAt);
	const recurrence = raw?.recurrence;
	return {
		id: String(raw?.id || base.id),
		// `text` is the field name the first version of the checklist used.
		title: clampTitle(raw?.title ?? raw?.text, tr("tasks.fallback.untitled")),
		notes: String(raw?.notes ?? "").slice(0, 4000),
		status: done ? "done" : "open",
		stage: clampStage(raw?.stage),
		priorityId: raw?.priorityId ? String(raw.priorityId) : null,
		projectId: raw?.projectId ? String(raw.projectId) : null,
		labelIds: Array.isArray(raw?.labelIds) ? raw.labelIds.map(String) : [],
		dueAt: Number.isFinite(dueAt) && dueAt > 0 ? dueAt : null,
		hasTime: Boolean(raw?.hasTime),
		reminderAt:
			Number.isFinite(reminderAt) && reminderAt > 0 ? reminderAt : null,
		recurrence:
			recurrence &&
			["daily", "weekly", "monthly"].includes(recurrence.frequency)
				? {
						frequency: recurrence.frequency,
						interval: Number.isFinite(Number(recurrence.interval))
							? Math.min(
									365,
									Math.max(1, Math.round(Number(recurrence.interval))),
								)
							: 1,
						...(recurrence.frequency === "monthly"
							? {
									monthDay: Math.min(
										31,
										Math.max(
											1,
											Math.round(
												Number(recurrence.monthDay) ||
													(dueAt ? new Date(dueAt).getDate() : 1),
											),
										),
									),
								}
							: {}),
					}
				: null,
		subtasks: Array.isArray(raw?.subtasks)
			? raw.subtasks.map((s) => ({
					id: String(s?.id || nanoId()),
					title: clampTitle(s?.title, tr("tasks.fallback.untitled")),
					done: Boolean(s?.done),
				}))
			: [],
		focusSessions: Number.isFinite(Number(raw?.focusSessions))
			? Math.max(0, Math.floor(Number(raw.focusSessions)))
			: 0,
		focusMinutes: Number.isFinite(Number(raw?.focusMinutes))
			? Math.max(0, Math.floor(Number(raw.focusMinutes)))
			: 0,
		order: Number.isFinite(Number(raw?.order)) ? Number(raw.order) : 0,
		createdAt:
			Number.isFinite(createdAt) && createdAt > 0 ? createdAt : base.createdAt,
		updatedAt:
			Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : base.updatedAt,
		completedAt:
			Number.isFinite(completedAt) && completedAt > 0
				? completedAt
				: done
					? base.updatedAt
					: null,
	};
}

/** Drops label and priority references that no longer exist. */
export function pruneRefs(
	tasks,
	{ labels = [], priorities = [], projects = [] } = {},
) {
	const labelIds = new Set(labels.map((l) => l.id));
	const priorityIds = new Set(priorities.map((p) => p.id));
	const projectIds = new Set(projects.map((p) => p.id));
	return tasks.map((t) => ({
		...t,
		labelIds: t.labelIds.filter((id) => labelIds.has(id)),
		priorityId:
			t.priorityId && priorityIds.has(t.priorityId) ? t.priorityId : null,
		projectId: t.projectId && projectIds.has(t.projectId) ? t.projectId : null,
	}));
}

export function nextRecurringTask(task, now = Date.now()) {
	if (task.status !== "done" || !task.recurrence) return null;
	const { frequency, interval } = task.recurrence;
	let dueAt = task.dueAt;
	if (dueAt) {
		const nextDate = new Date(dueAt);
		const amount = frequency === "weekly" ? interval * 7 : interval;
		const advance = () => {
			if (frequency !== "monthly") {
				nextDate.setDate(nextDate.getDate() + amount);
				return;
			}
			const day = task.recurrence.monthDay ?? nextDate.getDate();
			nextDate.setDate(1);
			nextDate.setMonth(nextDate.getMonth() + amount);
			const lastDay = new Date(
				nextDate.getFullYear(),
				nextDate.getMonth() + 1,
				0,
			).getDate();
			nextDate.setDate(Math.min(day, lastDay));
		};
		do {
			advance();
		} while (nextDate.getTime() <= now);
		dueAt = nextDate.getTime();
	}
	const reminderAt =
		dueAt && task.dueAt && task.reminderAt
			? dueAt + (task.reminderAt - task.dueAt)
			: null;
	return emptyTask({
		title: task.title,
		notes: task.notes,
		priorityId: task.priorityId,
		projectId: task.projectId,
		labelIds: [...task.labelIds],
		dueAt,
		hasTime: Boolean(dueAt && task.hasTime),
		reminderAt,
		recurrence: { ...task.recurrence },
		subtasks: task.subtasks.map((subtask) => ({
			id: nanoId(),
			title: subtask.title,
			done: false,
		})),
	});
}

export function recordFocusTime(task, minutes, now = Date.now()) {
	if (!task || !Number.isFinite(minutes) || minutes <= 0) return task;
	return {
		...task,
		focusSessions: (task.focusSessions ?? 0) + 1,
		focusMinutes: (task.focusMinutes ?? 0) + Math.floor(minutes),
		updatedAt: now,
	};
}

/** Flips status and keeps `completedAt` in step. */
export function toggleStatus(task, now = Date.now()) {
	const done = task.status !== "done";
	return {
		...task,
		status: done ? "done" : "open",
		completedAt: done ? now : null,
		updatedAt: now,
	};
}

export function subtaskStats(task) {
	const total = task.subtasks.length;
	const done = task.subtasks.filter((s) => s.done).length;
	return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/* --------------------------------------------------------------- stages -- */

// The kanban columns. "Done" is deliberately not a stored stage — it is
// `status`, the same field the checkbox in the linear view writes — so the two
// views can never disagree about what is finished. A task keeps the working
// stage it was in while it was open, which is where un-ticking it puts it back.
//
// Every `label` below is a getter, so it is translated when read (at render
// time) and never frozen to the language active at module load.
export const STAGES = [
	{
		key: "todo",
		get label() {
			return tr("tasks.stages.todo");
		},
		tone: "cyan",
	},
	{
		key: "doing",
		get label() {
			return tr("tasks.stages.doing");
		},
		tone: "amber",
	},
	{
		key: "done",
		get label() {
			return tr("tasks.stages.done");
		},
		tone: "emerald",
	},
];

export const WORK_STAGES = ["todo", "doing"];

const clampStage = (value) => (WORK_STAGES.includes(value) ? value : "todo");

export const stageLabel = (key) =>
	STAGES.find((s) => s.key === key)?.label ?? "";

/** Which column a task belongs in: being done outranks the stored stage. */
export const taskStage = (task) =>
	task.status === "done" ? "done" : clampStage(task.stage);

/** One array per column, each already in the order it was handed in. */
export function groupByStage(tasks) {
	const columns = { todo: [], doing: [], done: [] };
	for (const task of tasks) columns[taskStage(task)].push(task);
	return columns;
}

/**
 * The task as it should look after being dropped in `stage`, or `null` if it is
 * already there. Dropping on the Done column is the same act as ticking the
 * checkbox, so it goes through `toggleStatus` — which is also what lets the
 * caller spawn the next occurrence of a recurring task from the result.
 */
export function moveToStage(task, stage, now = Date.now()) {
	if (taskStage(task) === stage) return null;
	if (stage === "done") return toggleStatus(task, now);
	return {
		...task,
		stage: clampStage(stage),
		status: "open",
		completedAt: null,
		updatedAt: now,
	};
}

/* ------------------------------------------------------------- due dates -- */

export const DAY_MS = 86400000;

export function startOfDay(ts) {
	const d = new Date(ts);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/** Whole calendar days between two instants; rounding absorbs DST shifts. */
export function dayDiff(a, b) {
	return Math.round((startOfDay(a) - startOfDay(b)) / DAY_MS);
}

export const DUE_BUCKETS = [
	"overdue",
	"today",
	"tomorrow",
	"week",
	"later",
	"none",
];

export function dueBucket(task, now = Date.now()) {
	if (!task.dueAt) return "none";
	const diff = dayDiff(task.dueAt, now);
	// A timed task is late the moment the clock passes it; a date-only task is
	// only late once the day itself is over.
	if (task.hasTime ? task.dueAt < now : diff < 0) return "overdue";
	if (diff === 0) return "today";
	if (diff === 1) return "tomorrow";
	if (diff <= 7) return "week";
	return "later";
}

export function dueLabelFa(task, now = Date.now(), fa = true) {
	if (!task.dueAt) return "";
	const date = new Date(task.dueAt);
	const diff = dayDiff(task.dueAt, now);
	const clock = task.hasTime
		? ` ${fa ? toFa(`${pad2(date.getHours())}:${pad2(date.getMinutes())}`) : `${pad2(date.getHours())}:${pad2(date.getMinutes())}`}`
		: "";
	if (diff === 0) return `${tr("tasks.due.today")}${clock}`;
	if (diff === 1) return `${tr("tasks.due.tomorrow")}${clock}`;
	if (diff === -1) return `${tr("tasks.due.yesterday")}${clock}`;
	const day =
		getLocale() === "fa"
			? persianDayMonth(date, fa)
			: new Intl.DateTimeFormat(getIntlLocale(), {
					day: "numeric",
					month: "short",
				}).format(date);
	return `${day}${clock}`;
}

/** Local `YYYY-MM-DD` / `HH:mm` — the shape `<input type="date|time">` wants. */
export const dateInputValue = (ts) => {
	const d = new Date(ts);
	return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

export const timeInputValue = (ts) => {
	const d = new Date(ts);
	return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** Back the other way: the two input values into one epoch. */
export function joinDueAt(dateValue, timeValue) {
	if (!dateValue) return { dueAt: null, hasTime: false };
	const [y, m, d] = dateValue.split("-").map(Number);
	if (!y || !m || !d) return { dueAt: null, hasTime: false };
	const [hh, mm] = (timeValue || "").split(":").map(Number);
	const hasTime = Number.isFinite(hh) && Number.isFinite(mm);
	const date = new Date(y, m - 1, d, hasTime ? hh : 0, hasTime ? mm : 0, 0, 0);
	return { dueAt: date.getTime(), hasTime };
}

/** Midnight `offsetDays` from now — behind the Today/Tomorrow quick picks. */
export function dueInDays(offsetDays, now = Date.now()) {
	const d = new Date(startOfDay(now));
	d.setDate(d.getDate() + offsetDays);
	return d.getTime();
}

/* ------------------------------------------------------ filter and sort -- */

// Option labels are getters so they translate at render time, not at import.
const option = (key, labelKey, extra) => ({
	key,
	get label() {
		return tr(labelKey);
	},
	...extra,
});

export const STATUS_FILTERS = [
	option("all", "tasks.filters.status.all"),
	option("open", "tasks.filters.status.open"),
	option("done", "tasks.filters.status.done"),
];

export const DUE_FILTERS = [
	option("all", "tasks.filters.due.all"),
	option("overdue", "tasks.filters.due.overdue"),
	option("today", "tasks.filters.due.today"),
	option("week", "tasks.filters.due.week"),
	option("none", "tasks.filters.due.none"),
];

// How the tasks card lays itself out. The linear list and the board
// read the same tasks through the same filters; only the grouping differs.
export const VIEWS = [
	option("list", "tasks.views.list"),
	option("board", "tasks.views.board"),
];

export const isView = (key) => VIEWS.some((v) => v.key === key);

export const SORTS = [
	option("manual", "tasks.sorts.manual"),
	option("priority", "tasks.sorts.priority"),
	option("due", "tasks.sorts.due"),
	option("created", "tasks.sorts.created"),
	option("alpha", "tasks.sorts.alpha"),
];

export const emptyFilters = () => ({
	text: "",
	status: "all",
	labelIds: [],
	priorityIds: [],
	projectIds: [],
	due: "all",
});

export function activeFilterCount(filters) {
	const f = { ...emptyFilters(), ...filters };
	return (
		(f.text.trim() ? 1 : 0) +
		(f.status !== "all" ? 1 : 0) +
		(f.due !== "all" ? 1 : 0) +
		f.labelIds.length +
		f.priorityIds.length +
		f.projectIds.length
	);
}

/** OR inside each group, AND across groups. */
export function filterTasks(tasks, filters = {}, now = Date.now()) {
	const { text, status, labelIds, priorityIds, projectIds, due } = {
		...emptyFilters(),
		...filters,
	};
	const needle = text.trim().toLowerCase();
	const weekish = ["overdue", "today", "tomorrow", "week"];

	return tasks.filter((task) => {
		if (status !== "all" && task.status !== status) return false;
		if (labelIds.length && !task.labelIds.some((id) => labelIds.includes(id)))
			return false;
		if (priorityIds.length && !priorityIds.includes(task.priorityId))
			return false;
		if (projectIds.length && !projectIds.includes(task.projectId)) return false;

		if (due !== "all") {
			const bucket = dueBucket(task, now);
			if (due === "week" ? !weekish.includes(bucket) : bucket !== due)
				return false;
		}

		if (needle) {
			const haystack = [
				task.title,
				task.notes,
				...task.subtasks.map((s) => s.title),
			]
				.join(" ")
				.toLowerCase();
			if (!haystack.includes(needle)) return false;
		}
		return true;
	});
}

export function sortTasks(tasks, mode = "priority", priorities = []) {
	const ranks = new Map(priorities.map((p) => [p.id, p.rank]));
	// No priority sorts after every priority that exists, in every mode.
	const rankOf = (t) =>
		t.priorityId && ranks.has(t.priorityId)
			? ranks.get(t.priorityId)
			: Infinity;
	const dueOf = (t) => t.dueAt ?? Infinity;

	return [...tasks].sort((a, b) => {
		const aDone = a.status === "done";
		if (aDone !== (b.status === "done")) return aDone ? 1 : -1;

		if (mode === "manual") {
			// The hand-made order wins outright; createdAt only breaks ties
			// between tasks that have never been dragged (all order 0).
			if (a.order !== b.order) return a.order - b.order;
		} else if (mode === "priority") {
			if (rankOf(a) !== rankOf(b)) return rankOf(a) - rankOf(b);
			if (dueOf(a) !== dueOf(b)) return dueOf(a) - dueOf(b);
		} else if (mode === "due") {
			if (dueOf(a) !== dueOf(b)) return dueOf(a) - dueOf(b);
			if (rankOf(a) !== rankOf(b)) return rankOf(a) - rankOf(b);
		} else if (mode === "alpha") {
			const byTitle = a.title.localeCompare(b.title, "fa");
			if (byTitle !== 0) return byTitle;
		}
		return b.createdAt - a.createdAt;
	});
}

/**
 * Drops `id` into `targetId`'s slot and renumbers `order` across the whole
 * list, so the result is stable no matter how the rows were numbered before.
 *
 * `visible` is the on-screen (filtered) order, which may be a subset of the
 * board: tasks a filter hides keep their relative places by being merged back
 * in at the end. Returns only the tasks whose `order` actually changed, so the
 * caller writes the minimum number of rows.
 */
export function moveTask(tasks, visible, id, targetId) {
	if (id === targetId) return [];
	const ids = visible.map((t) => t.id).filter((entry) => entry !== id);
	const at = ids.indexOf(targetId);
	if (at === -1 || !tasks.some((t) => t.id === id)) return [];
	ids.splice(at, 0, id);

	// Hidden tasks are not in `ids`; they keep their existing order and are
	// interleaved by sorting the full list on the new positions.
	const slot = new Map(ids.map((entry, index) => [entry, index]));
	const ordered = [...tasks].sort((a, b) => {
		const aSlot = slot.has(a.id) ? slot.get(a.id) : a.order;
		const bSlot = slot.has(b.id) ? slot.get(b.id) : b.order;
		if (aSlot !== bSlot) return aSlot - bSlot;
		return b.createdAt - a.createdAt;
	});

	const now = Date.now();
	return ordered
		.map((task, index) => ({ task, index }))
		.filter(({ task, index }) => task.order !== index)
		.map(({ task, index }) => ({ ...task, order: index, updatedAt: now }));
}

export function taskStats(tasks, now = Date.now()) {
	let open = 0;
	let done = 0;
	let overdue = 0;
	let today = 0;
	for (const task of tasks) {
		if (task.status === "done") {
			done += 1;
			continue;
		}
		open += 1;
		const bucket = dueBucket(task, now);
		if (bucket === "overdue") overdue += 1;
		else if (bucket === "today") today += 1;
	}
	const total = tasks.length;
	return {
		total,
		open,
		done,
		overdue,
		today,
		pct: total ? Math.round((done / total) * 100) : 0,
	};
}

/* --------------------------------------------------------------- export -- */

const localStamp = (ts, withTime) => {
	const d = new Date(ts);
	const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
	return withTime
		? `${date} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
		: date;
};

/** Full fidelity, and the only format `parseJsonImport` reads back. */
export function toJsonExport(
	{ tasks = [], labels = [], priorities = [], projects = [] },
	at = Date.now(),
) {
	return JSON.stringify(
		{
			app: "DevTab",
			kind: EXPORT_KIND,
			version: TASKS_SCHEMA_VERSION,
			exportedAt: new Date(at).toISOString(),
			priorities: reRank(priorities),
			projects,
			labels,
			tasks,
		},
		null,
		2,
	);
}

// RFC 4180: quote whenever the cell holds a separator, a quote or a newline,
// and double the quotes inside.
export function csvCell(value) {
	const s = String(value ?? "");
	return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsvExport({
	tasks = [],
	labels = [],
	priorities = [],
	projects = [],
}) {
	const labelName = new Map(labels.map((l) => [l.id, l.name]));
	const priorityName = new Map(priorities.map((p) => [p.id, p.name]));
	const projectName = new Map(projects.map((p) => [p.id, p.name]));
	const header = [
		"title",
		"status",
		"stage",
		"priority",
		"project",
		"labels",
		"due",
		"subtasksDone",
		"subtasksTotal",
		"notes",
		"created",
	].map((k) => tr(`tasks.export.csv.${k}`));
	const rows = tasks.map((t) => {
		const s = subtaskStats(t);
		return [
			t.title,
			t.status === "done"
				? tr("tasks.export.statusDone")
				: tr("tasks.export.statusOpen"),
			stageLabel(taskStage(t)),
			(t.priorityId && priorityName.get(t.priorityId)) || "",
			(t.projectId && projectName.get(t.projectId)) || "",
			t.labelIds
				.map((id) => labelName.get(id))
				.filter(Boolean)
				.join(" | "),
			t.dueAt ? localStamp(t.dueAt, t.hasTime) : "",
			s.done,
			s.total,
			t.notes,
			localStamp(t.createdAt, true),
		].map(csvCell);
	});
	// The BOM is what makes Excel read non-Latin headers as UTF-8.
	return `﻿${[header.map(csvCell), ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;
}

export function toMarkdownExport(
	{ tasks = [], labels = [], priorities = [], projects = [] },
	now = Date.now(),
) {
	const labelName = new Map(labels.map((l) => [l.id, l.name]));
	const priorityName = new Map(priorities.map((p) => [p.id, p.name]));
	const projectName = new Map(projects.map((p) => [p.id, p.name]));
	const groups = [
		[
			tr("tasks.export.md.overdue"),
			(t) => t.status === "open" && dueBucket(t, now) === "overdue",
		],
		[
			tr("tasks.export.md.today"),
			(t) => t.status === "open" && dueBucket(t, now) === "today",
		],
		[
			tr("tasks.export.md.upcoming"),
			(t) =>
				t.status === "open" &&
				["tomorrow", "week", "later"].includes(dueBucket(t, now)),
		],
		[tr("tasks.export.md.noDate"), (t) => t.status === "open" && !t.dueAt],
		[tr("tasks.export.md.done"), (t) => t.status === "done"],
	];

	const lines = [
		`# ${tr("tasks.export.md.title")}`,
		"",
		`_${tr("tasks.export.md.exported", { at: localStamp(now, true) })}_`,
		"",
	];
	for (const [title, match] of groups) {
		const group = tasks.filter(match);
		if (!group.length) continue;
		lines.push(`## ${title}`, "");
		for (const t of group) {
			const meta = [
				// Only "In progress" is worth a word: "To do" is what every open
				// task is by default, and the checkbox already says "Done".
				taskStage(t) === "doing"
					? `${tr("tasks.export.md.stage")}: ${stageLabel("doing")}`
					: "",
				t.priorityId && priorityName.get(t.priorityId)
					? `${tr("tasks.export.md.priority")}: ${priorityName.get(t.priorityId)}`
					: "",
				t.projectId && projectName.get(t.projectId)
					? `${tr("tasks.export.md.project")}: ${projectName.get(t.projectId)}`
					: "",
				t.dueAt
					? `${tr("tasks.export.md.due")}: ${localStamp(t.dueAt, t.hasTime)}`
					: "",
				t.labelIds.length
					? t.labelIds
							.map((id) => labelName.get(id))
							.filter(Boolean)
							.map((n) => `#${n}`)
							.join(" ")
					: "",
			].filter(Boolean);
			lines.push(
				`- [${t.status === "done" ? "x" : " "}] ${t.title}${meta.length ? ` — ${meta.join(" · ")}` : ""}`,
			);
			for (const s of t.subtasks)
				lines.push(`  - [${s.done ? "x" : " "}] ${s.title}`);
			if (t.notes.trim()) {
				for (const line of t.notes.trim().split("\n"))
					lines.push(`  > ${line}`);
			}
		}
		lines.push("");
	}
	return `${lines.join("\n").trimEnd()}\n`;
}

/* --------------------------------------------------------------- import -- */

export function parseJsonImport(text) {
	let payload;
	try {
		payload = JSON.parse(text);
	} catch {
		throw new Error(tr("tasks.errors.invalidJson"));
	}
	const looksRight =
		payload?.kind === EXPORT_KIND ||
		(Array.isArray(payload?.tasks) && payload?.app === "DevTab");
	if (!looksRight || !Array.isArray(payload.tasks)) {
		throw new Error(tr("tasks.errors.notTasksExport"));
	}
	const labels = (Array.isArray(payload.labels) ? payload.labels : []).map(
		normalizeLabel,
	);
	const priorities = reRank(
		(Array.isArray(payload.priorities) ? payload.priorities : []).map(
			normalizePriority,
		),
	);
	const projects = (
		Array.isArray(payload.projects) ? payload.projects : []
	).map(normalizeProject);
	const tasks = pruneRefs(payload.tasks.map(normalizeTask), {
		labels,
		priorities,
		projects,
	});
	return { tasks, labels, priorities, projects };
}

/**
 * Upsert by id: an imported record replaces the one it shares an id with and
 * everything else is appended, so importing a file twice is a no-op rather
 * than a duplicate list.
 */
export function mergeImport(current, incoming) {
	const merge = (mine, theirs) => {
		const byId = new Map(mine.map((item) => [item.id, item]));
		for (const item of theirs) byId.set(item.id, item);
		return [...byId.values()];
	};
	const labels = merge(current.labels ?? [], incoming.labels ?? []);
	const priorities = reRank(
		merge(current.priorities ?? [], incoming.priorities ?? []),
	);
	const projects = merge(current.projects ?? [], incoming.projects ?? []);
	const tasks = pruneRefs(merge(current.tasks ?? [], incoming.tasks ?? []), {
		labels,
		priorities,
		projects,
	});
	return { tasks, labels, priorities, projects };
}

/** One-time move of the old `state.tasks` checklist into the new model. */
export function fromLegacyTasks(legacy = []) {
	return legacy
		.filter((t) => t && (t.text || t.title))
		.map((t) =>
			normalizeTask({
				id: t.id,
				title: t.text ?? t.title,
				status: t.done ? "done" : "open",
			}),
		);
}
