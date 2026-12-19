import assert from "node:assert/strict";
import test from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	csvCell,
	dayDiff,
	dueBucket,
	dueInDays,
	emptyProject,
	emptyTask,
	filterTasks,
	fromLegacyTasks,
	groupByStage,
	joinDueAt,
	mergeImport,
	movePriority,
	moveTask,
	moveToStage,
	nextRecurringTask,
	normalizeProject,
	normalizeTask,
	parseJsonImport,
	pruneRefs,
	recordFocusTime,
	reRank,
	sortTasks,
	subtaskStats,
	taskStage,
	taskStats,
	toCsvExport,
	toJsonExport,
	toMarkdownExport,
} from "../src/lib/tasks.js";

// The fixtures and assertions below are Persian.
setLocale("fa");

const LABELS = [
	{ id: "l-dev", name: "توسعه", color: "emerald" },
	{ id: "l-bug", name: "باگ", color: "rose" },
];

const PRIORITIES = [
	{ id: "p-now", name: "فوری", color: "rose", rank: 1 },
	{ id: "p-low", name: "پایین", color: "emerald", rank: 2 },
];

const task = (patch) => emptyTask(patch);

test("date-only tasks are late only once the day is over, timed ones at the minute", () => {
	const now = new Date(2026, 9, 12, 14, 0).getTime();

	// Earlier today, no clock part: still "today", not overdue.
	const dateOnly = task({
		dueAt: new Date(2026, 9, 12, 0, 0).getTime(),
		hasTime: false,
	});
	assert.equal(dueBucket(dateOnly, now), "today");

	// Same instant, but the clock part is meaningful — 09:00 has passed.
	const timed = task({
		dueAt: new Date(2026, 9, 12, 9, 0).getTime(),
		hasTime: true,
	});
	assert.equal(dueBucket(timed, now), "overdue");

	const laterToday = task({
		dueAt: new Date(2026, 9, 12, 18, 30).getTime(),
		hasTime: true,
	});
	assert.equal(dueBucket(laterToday, now), "today");

	assert.equal(
		dueBucket(task({ dueAt: new Date(2026, 9, 11, 23, 0).getTime() }), now),
		"overdue",
	);
	assert.equal(
		dueBucket(task({ dueAt: new Date(2026, 9, 13, 9, 0).getTime() }), now),
		"tomorrow",
	);
	assert.equal(
		dueBucket(task({ dueAt: new Date(2026, 9, 18, 9, 0).getTime() }), now),
		"week",
	);
	assert.equal(
		dueBucket(task({ dueAt: new Date(2026, 10, 2, 9, 0).getTime() }), now),
		"later",
	);
	assert.equal(dueBucket(task({ dueAt: null }), now), "none");
});

test("day arithmetic survives a DST boundary", () => {
	// Europe/Berlin springs forward on 2026-03-29; that day is 23 hours long.
	const before = new Date(2026, 2, 28, 12, 0).getTime();
	const after = new Date(2026, 2, 30, 12, 0).getTime();
	assert.equal(dayDiff(after, before), 2);
	assert.equal(dayDiff(before, after), -2);

	const midnight = new Date(dueInDays(3, before));
	assert.equal(midnight.getHours(), 0);
	assert.equal(dayDiff(midnight.getTime(), before), 3);
});

test("joinDueAt round-trips the two inputs and drops an empty date", () => {
	const withTime = joinDueAt("2026-10-12", "14:30");
	assert.equal(withTime.hasTime, true);
	const d = new Date(withTime.dueAt);
	assert.equal(d.getFullYear(), 2026);
	assert.equal(d.getMonth(), 9);
	assert.equal(d.getDate(), 12);
	assert.equal(d.getHours(), 14);
	assert.equal(d.getMinutes(), 30);

	const dateOnly = joinDueAt("2026-10-12", "");
	assert.equal(dateOnly.hasTime, false);
	assert.equal(new Date(dateOnly.dueAt).getHours(), 0);

	assert.deepEqual(joinDueAt("", "14:30"), { dueAt: null, hasTime: false });
});

test("filters AND across groups and OR inside one", () => {
	const now = new Date(2026, 9, 12, 10, 0).getTime();
	const tasks = [
		task({
			id: "a",
			title: "رفع باگ اسکرول",
			labelIds: ["l-bug"],
			priorityId: "p-now",
			dueAt: new Date(2026, 9, 12, 9, 0).getTime(),
			hasTime: true,
		}),
		task({
			id: "b",
			title: "مطالعه مستندات",
			labelIds: ["l-dev"],
			priorityId: "p-low",
		}),
		task({
			id: "c",
			title: "ریفکتور استور",
			status: "done",
			labelIds: ["l-dev", "l-bug"],
		}),
	];

	const ids = (list) => list.map((t) => t.id);

	assert.deepEqual(ids(filterTasks(tasks, { status: "open" }, now)), [
		"a",
		"b",
	]);
	assert.deepEqual(ids(filterTasks(tasks, { labelIds: ["l-bug"] }, now)), [
		"a",
		"c",
	]);
	// Label OR label, AND status.
	assert.deepEqual(
		ids(
			filterTasks(tasks, { labelIds: ["l-bug", "l-dev"], status: "open" }, now),
		),
		["a", "b"],
	);
	assert.deepEqual(ids(filterTasks(tasks, { priorityIds: ["p-now"] }, now)), [
		"a",
	]);
	assert.deepEqual(ids(filterTasks(tasks, { due: "overdue" }, now)), ["a"]);
	assert.deepEqual(ids(filterTasks(tasks, { due: "none" }, now)), ["b", "c"]);
	// "This week" is a window, so it swallows overdue and today too.
	assert.deepEqual(ids(filterTasks(tasks, { due: "week" }, now)), ["a"]);
	assert.deepEqual(ids(filterTasks(tasks, {}, now)).length, 3);
	assert.deepEqual(
		ids(
			filterTasks(
				[
					task({ id: "p1", projectId: "project-1" }),
					task({ id: "p2", projectId: "project-2" }),
				],
				{ projectIds: ["project-1"] },
			),
		),
		["p1"],
	);
});

test("search reaches notes and subtask titles", () => {
	const tasks = [
		task({ id: "a", title: "تسک اول", notes: "یادداشت دربارهٔ Vite" }),
		task({
			id: "b",
			title: "تسک دوم",
			subtasks: [{ id: "s", title: "نصب Tailwind", done: false }],
		}),
		task({ id: "c", title: "تسک سوم" }),
	];
	assert.deepEqual(
		filterTasks(tasks, { text: "vite" }).map((t) => t.id),
		["a"],
	);
	assert.deepEqual(
		filterTasks(tasks, { text: "tailwind" }).map((t) => t.id),
		["b"],
	);
	assert.deepEqual(
		filterTasks(tasks, { text: "  سوم " }).map((t) => t.id),
		["c"],
	);
});

test("sorting sinks done tasks and orders by the chosen key", () => {
	const base = { createdAt: 1000, updatedAt: 1000 };
	const tasks = [
		task({ ...base, id: "none", title: "ب" }),
		task({ ...base, id: "low", title: "آ", priorityId: "p-low", dueAt: 5000 }),
		task({
			...base,
			id: "done",
			title: "الف",
			status: "done",
			priorityId: "p-now",
		}),
		task({ ...base, id: "now", title: "ت", priorityId: "p-now", dueAt: 9000 }),
	];

	assert.deepEqual(
		sortTasks(tasks, "priority", PRIORITIES).map((t) => t.id),
		["now", "low", "none", "done"],
	);
	// Due first, and a task with no date sorts after every dated one.
	assert.deepEqual(
		sortTasks(tasks, "due", PRIORITIES).map((t) => t.id),
		["low", "now", "none", "done"],
	);
	assert.equal(sortTasks(tasks, "alpha", PRIORITIES).at(-1).id, "done");
	assert.deepEqual(sortTasks([], "priority", PRIORITIES), []);
});

test("manual sort follows the dragged order and moveTask renumbers it", () => {
	const base = { createdAt: 1000, updatedAt: 1000 };
	const tasks = [
		task({ ...base, id: "a", order: 0 }),
		task({ ...base, id: "b", order: 1 }),
		task({ ...base, id: "c", order: 2 }),
	];
	const ids = (list) => list.map((t) => t.id);

	assert.deepEqual(ids(sortTasks(tasks, "manual", PRIORITIES)), [
		"a",
		"b",
		"c",
	]);

	// Dropping "c" onto "a" puts it first and renumbers 0..n.
	const changed = moveTask(tasks, tasks, "c", "a");
	const applied = tasks.map(
		(t) => changed.find((entry) => entry.id === t.id) ?? t,
	);
	assert.deepEqual(ids(sortTasks(applied, "manual", PRIORITIES)), [
		"c",
		"a",
		"b",
	]);
	assert.deepEqual(applied.map((t) => t.order).sort(), [0, 1, 2]);
	// Only the rows that actually moved are written back.
	assert.deepEqual(ids(changed).sort(), ["a", "b", "c"]);

	// A no-op drag and an unknown target both write nothing.
	assert.deepEqual(moveTask(tasks, tasks, "a", "a"), []);
	assert.deepEqual(moveTask(tasks, tasks, "a", "ghost"), []);

	// Done tasks still sink, whatever their manual order says.
	const withDone = [
		task({ ...base, id: "done", order: 0, status: "done" }),
		task({ ...base, id: "open", order: 1 }),
	];
	assert.deepEqual(ids(sortTasks(withDone, "manual", PRIORITIES)), [
		"open",
		"done",
	]);
});

test("moveTask keeps filtered-out tasks in place", () => {
	const base = { createdAt: 1000, updatedAt: 1000 };
	const tasks = [
		task({ ...base, id: "a", order: 0 }),
		task({ ...base, id: "hidden", order: 1 }),
		task({ ...base, id: "b", order: 2 }),
		task({ ...base, id: "c", order: 3 }),
	];
	// The user sees only a, b, c and drags c above b.
	const visible = [tasks[0], tasks[2], tasks[3]];
	const changed = moveTask(tasks, visible, "c", "b");
	const applied = tasks.map(
		(t) => changed.find((entry) => entry.id === t.id) ?? t,
	);
	const order = sortTasks(applied, "manual", PRIORITIES).map((t) => t.id);

	assert.deepEqual(
		order.filter((id) => id !== "hidden"),
		["a", "c", "b"],
	);
	// The hidden row survives the renumber rather than being dropped.
	assert.ok(order.includes("hidden"));
	assert.equal(new Set(applied.map((t) => t.order)).size, 4);
});

test("stats count open, overdue and today without double counting", () => {
	const now = new Date(2026, 9, 12, 12, 0).getTime();
	const stats = taskStats(
		[
			task({ dueAt: new Date(2026, 9, 10, 9, 0).getTime(), hasTime: true }),
			task({ dueAt: new Date(2026, 9, 12, 18, 0).getTime(), hasTime: true }),
			task({ dueAt: null }),
			task({
				status: "done",
				dueAt: new Date(2026, 9, 1, 9, 0).getTime(),
				hasTime: true,
			}),
		],
		now,
	);
	assert.deepEqual(stats, {
		total: 4,
		open: 3,
		done: 1,
		overdue: 1,
		today: 1,
		pct: 25,
	});
	assert.equal(taskStats([]).pct, 0);
});

test("subtask stats report a percentage", () => {
	assert.deepEqual(subtaskStats(task({ subtasks: [] })), {
		done: 0,
		total: 0,
		pct: 0,
	});
	assert.deepEqual(
		subtaskStats(
			task({
				subtasks: [
					{ id: "1", title: "a", done: true },
					{ id: "2", title: "b", done: true },
					{ id: "3", title: "c", done: false },
					{ id: "4", title: "d", done: false },
				],
			}),
		),
		{ done: 2, total: 4, pct: 50 },
	);
});

test("priorities renumber on reorder and stay 1..n", () => {
	const messy = [
		{ id: "a", name: "A", color: "rose", rank: 5 },
		{ id: "b", name: "B", color: "amber", rank: 9 },
		{ id: "c", name: "C", color: "cyan", rank: 1 },
	];
	assert.deepEqual(
		reRank(messy).map((p) => [p.id, p.rank]),
		[
			["c", 1],
			["a", 2],
			["b", 3],
		],
	);

	const moved = movePriority(messy, "b", -1);
	assert.deepEqual(
		moved.map((p) => [p.id, p.rank]),
		[
			["c", 1],
			["b", 2],
			["a", 3],
		],
	);

	// Moving past either end is a no-op rather than an error.
	assert.deepEqual(
		movePriority(messy, "c", -1).map((p) => p.id),
		["c", "a", "b"],
	);
	assert.deepEqual(
		movePriority(messy, "b", 1).map((p) => p.id),
		["c", "a", "b"],
	);
	assert.deepEqual(
		movePriority(messy, "missing", 1).map((p) => p.id),
		["c", "a", "b"],
	);
});

test("normalizeTask repairs junk and reads the legacy field names", () => {
	const t = normalizeTask({
		text: "  تسک قدیمی  ",
		done: true,
		dueAt: "nope",
		labelIds: "not-an-array",
		subtasks: [{ title: "ساب" }, null],
		priorityId: "",
	});
	assert.equal(t.title, "تسک قدیمی");
	assert.equal(t.status, "done");
	assert.ok(t.completedAt > 0);
	assert.equal(t.dueAt, null);
	assert.deepEqual(t.labelIds, []);
	assert.equal(t.priorityId, null);
	assert.equal(t.subtasks.length, 2);
	assert.equal(t.subtasks[0].title, "ساب");
	assert.equal(t.subtasks[1].title, "بدون عنوان");
	assert.equal(normalizeTask({}).title, "بدون عنوان");
});

test("projects normalize, remain linked only when present, and round-trip through JSON", () => {
	const project = normalizeProject({
		id: "project-1",
		name: "  انتشار محصول ",
		color: "invalid",
		targetAt: "1700000000000",
	});
	assert.equal(project.name, "انتشار محصول");
	assert.equal(project.color, "emerald");

	const linked = normalizeTask({ id: "task-1", projectId: project.id });
	assert.equal(
		pruneRefs([linked], { projects: [project] })[0].projectId,
		project.id,
	);
	assert.equal(pruneRefs([linked], { projects: [] })[0].projectId, null);

	const payload = {
		projects: [emptyProject({ id: project.id, name: project.name })],
		tasks: [linked],
		labels: [],
		priorities: [],
	};
	const roundTrip = parseJsonImport(toJsonExport(payload));
	assert.equal(roundTrip.projects[0].id, project.id);
	assert.equal(roundTrip.tasks[0].projectId, project.id);
});

test("recurring tasks create a clean next occurrence and advance past missed dates", () => {
	const now = new Date(2026, 9, 16, 9, 31).getTime();
	const original = normalizeTask({
		title: "جلسهٔ روزانه",
		status: "done",
		completedAt: now,
		dueAt: new Date(2026, 9, 16, 9, 30).getTime(),
		hasTime: true,
		reminderAt: new Date(2026, 9, 16, 9, 15).getTime(),
		recurrence: { frequency: "daily", interval: 1 },
		labelIds: ["l-dev"],
		projectId: "project-1",
		focusSessions: 3,
		focusMinutes: 75,
		subtasks: [{ id: "s1", title: "آماده‌سازی", done: true }],
	});
	const next = nextRecurringTask(original, now);
	assert.ok(next);
	assert.notEqual(next.id, original.id);
	assert.equal(next.status, "open");
	assert.equal(next.dueAt, new Date(2026, 9, 17, 9, 30).getTime());
	assert.equal(next.reminderAt, new Date(2026, 9, 17, 9, 15).getTime());
	assert.equal(next.focusSessions, 0);
	assert.equal(next.focusMinutes, 0);
	assert.deepEqual(next.labelIds, ["l-dev"]);
	assert.equal(next.projectId, "project-1");
	assert.deepEqual(
		next.subtasks.map(({ title, done }) => ({ title, done })),
		[{ title: "آماده‌سازی", done: false }],
	);

	const biweekly = nextRecurringTask(
		task({
			status: "done",
			dueAt: new Date(2026, 9, 1, 10).getTime(),
			hasTime: true,
			recurrence: { frequency: "weekly", interval: 2 },
		}),
		now,
	);
	assert.equal(biweekly.dueAt, new Date(2026, 9, 29, 10).getTime());

	const monthEndTask = normalizeTask({
		status: "done",
		dueAt: new Date(2026, 0, 31, 10).getTime(),
		hasTime: true,
		recurrence: { frequency: "monthly", interval: 1 },
	});
	const monthly = nextRecurringTask(
		monthEndTask,
		new Date(2026, 0, 31, 11).getTime(),
	);
	assert.equal(monthly.dueAt, new Date(2026, 1, 28, 10).getTime());
	const march = nextRecurringTask(
		normalizeTask({ ...monthly, status: "done" }),
		new Date(2026, 1, 28, 11).getTime(),
	);
	assert.equal(march.dueAt, new Date(2026, 2, 31, 10).getTime());
	assert.equal(
		nextRecurringTask(
			task({ status: "open", recurrence: { frequency: "daily" } }),
		),
		null,
	);
});

test("focus sessions accumulate against the selected task", () => {
	const base = task({ focusSessions: 2, focusMinutes: 50 });
	const updated = recordFocusTime(base, 25, 1234);
	assert.equal(updated.focusSessions, 3);
	assert.equal(updated.focusMinutes, 75);
	assert.equal(updated.updatedAt, 1234);
	assert.equal(recordFocusTime(base, 0), base);
});

test("a task's column follows its status, and a drop into one follows back", () => {
	const todo = task({ title: "در نوبت" });
	assert.equal(taskStage(todo), "todo");
	assert.equal(moveToStage(todo, "todo"), null, "already there");

	const doing = moveToStage(todo, "doing", 1000);
	assert.equal(doing.stage, "doing");
	assert.equal(doing.status, "open");
	assert.equal(doing.updatedAt, 1000);

	// Dropping into «انجام‌شده» is the checkbox: status, not stage, and the
	// working stage is kept so un-ticking knows where to put it back.
	const done = moveToStage(doing, "done", 2000);
	assert.equal(done.status, "done");
	assert.equal(done.stage, "doing");
	assert.equal(done.completedAt, 2000);
	assert.equal(taskStage(done), "done", "done outranks the stored stage");

	// …and dragging it back out reopens it in the column it was dropped on.
	const back = moveToStage(done, "todo", 3000);
	assert.equal(back.status, "open");
	assert.equal(back.stage, "todo");
	assert.equal(back.completedAt, null);

	// A done task dropped on «انجام‌شده» again is a no-op, not a reopen.
	assert.equal(moveToStage(done, "done"), null);
});

test("the board groups every task into exactly one column", () => {
	const list = [
		task({ title: "یک" }),
		task({ title: "دو", stage: "doing" }),
		task({ title: "سه", stage: "doing", status: "done" }),
		task({ title: "چهار", status: "done" }),
		// Junk from a hand-edited import lands in the first column, not nowhere.
		normalizeTask({ title: "پنج", stage: "در-حال-کار" }),
	];
	const columns = groupByStage(list);
	assert.deepEqual(
		columns.todo.map((t) => t.title),
		["یک", "پنج"],
	);
	assert.deepEqual(
		columns.doing.map((t) => t.title),
		["دو"],
	);
	assert.deepEqual(
		columns.done.map((t) => t.title),
		["سه", "چهار"],
	);
	assert.equal(
		columns.todo.length + columns.doing.length + columns.done.length,
		list.length,
	);
});

test("stage survives a JSON round-trip and a task from before it existed", () => {
	const payload = {
		tasks: [task({ title: "در جریان", stage: "doing" })],
		labels: [],
		priorities: [],
		projects: [],
	};
	const back = parseJsonImport(toJsonExport(payload));
	assert.equal(back.tasks[0].stage, "doing");

	// A row written before the field existed reads as «در نوبت».
	assert.equal(normalizeTask({ title: "قدیمی" }).stage, "todo");
	assert.equal(normalizeTask({ title: "قدیمی", stage: "done" }).stage, "todo");
});

test("a long title survives normalization — only an absurd one is cut", () => {
	const long = "ب".repeat(500);
	const t = normalizeTask({ title: long, subtasks: [{ title: long }] });
	assert.equal(t.title, long);
	assert.equal(t.subtasks[0].title, long);
	assert.equal(normalizeTask({ title: "ب".repeat(5000) }).title.length, 2000);
});

test("pruneRefs drops labels and priorities that no longer exist", () => {
	const [pruned] = pruneRefs(
		[task({ labelIds: ["l-dev", "ghost"], priorityId: "ghost" })],
		{ labels: LABELS, priorities: PRIORITIES },
	);
	assert.deepEqual(pruned.labelIds, ["l-dev"]);
	assert.equal(pruned.priorityId, null);
});

test("legacy checklist migrates and skips empty rows", () => {
	const migrated = fromLegacyTasks([
		{ id: "x", text: "اولی", done: true },
		{ id: "y", text: "دومی", done: false },
		{ id: "z", text: "" },
		null,
	]);
	assert.equal(migrated.length, 2);
	assert.equal(migrated[0].id, "x");
	assert.equal(migrated[0].status, "done");
	assert.deepEqual(migrated[1].subtasks, []);
});

test("CSV quotes only the cells that need it and carries a BOM", () => {
	assert.equal(csvCell("ساده"), "ساده");
	assert.equal(csvCell("a,b"), '"a,b"');
	assert.equal(csvCell('say "hi"'), '"say ""hi"""');
	assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
	assert.equal(csvCell(null), "");

	const csv = toCsvExport({
		tasks: [
			task({
				title: 'تسک با "نقل‌قول", و کاما',
				labelIds: ["l-dev", "l-bug"],
				priorityId: "p-now",
				subtasks: [{ id: "s", title: "یک", done: true }],
			}),
		],
		labels: LABELS,
		priorities: PRIORITIES,
	});
	assert.ok(csv.startsWith("﻿"), "Excel needs the BOM to read UTF-8");
	assert.ok(csv.includes('"تسک با ""نقل‌قول"", و کاما"'));
	assert.ok(csv.includes("توسعه | باگ"));
	assert.ok(csv.includes("فوری"));
	// Header plus one row, CRLF terminated.
	assert.equal(csv.trimEnd().split("\r\n").length, 2);
});

test("markdown groups by due state and nests subtasks", () => {
	const now = new Date(2026, 9, 12, 10, 0).getTime();
	const md = toMarkdownExport(
		{
			tasks: [
				task({
					title: "عقب‌افتاده",
					dueAt: new Date(2026, 9, 10, 9, 0).getTime(),
					hasTime: true,
					labelIds: ["l-bug"],
					priorityId: "p-now",
					subtasks: [
						{ id: "1", title: "گام یک", done: true },
						{ id: "2", title: "گام دو", done: false },
					],
				}),
				task({
					title: "امروز",
					dueAt: new Date(2026, 9, 12, 20, 0).getTime(),
					hasTime: true,
				}),
				task({ title: "بی‌تاریخ", notes: "یک خط یادداشت" }),
				task({ title: "تمام‌شده", status: "done" }),
			],
			labels: LABELS,
			priorities: PRIORITIES,
		},
		now,
	);
	assert.ok(md.includes("## عقب‌افتاده"));
	assert.ok(md.includes("## امروز"));
	assert.ok(md.includes("## بی‌تاریخ"));
	assert.ok(md.includes("## انجام‌شده"));
	assert.ok(md.includes("- [ ] عقب‌افتاده — اولویت: فوری"));
	assert.ok(md.includes("#باگ"));
	assert.ok(md.includes("  - [x] گام یک"));
	assert.ok(md.includes("  > یک خط یادداشت"));
	assert.ok(md.includes("- [x] تمام‌شده"));
});

test("JSON export round-trips through the importer", () => {
	const payload = {
		tasks: [
			task({
				id: "t1",
				title: "تسک",
				labelIds: ["l-dev"],
				priorityId: "p-now",
			}),
		],
		labels: LABELS,
		priorities: PRIORITIES,
	};
	const parsed = parseJsonImport(toJsonExport(payload));
	assert.equal(parsed.tasks.length, 1);
	assert.equal(parsed.tasks[0].id, "t1");
	assert.deepEqual(parsed.tasks[0].labelIds, ["l-dev"]);
	assert.equal(parsed.tasks[0].priorityId, "p-now");
	assert.equal(parsed.labels.length, 2);
	assert.deepEqual(
		parsed.priorities.map((p) => p.rank),
		[1, 2],
	);
});

test("the importer refuses foreign files with a readable message", () => {
	assert.throws(() => parseJsonImport("{nope"), /JSON معتبر نیست/);
	assert.throws(
		() => parseJsonImport('{"tasks":[]}'),
		/خروجی تسک‌های DevTab نیست/,
	);
	assert.throws(
		() =>
			parseJsonImport(JSON.stringify({ kind: "something-else", tasks: [] })),
		/خروجی تسک‌های DevTab نیست/,
	);
});

test("import upserts by id, so reading one file twice is not a duplicate", () => {
	const current = {
		tasks: [
			task({ id: "t1", title: "نسخهٔ قدیمی" }),
			task({ id: "t2", title: "دست‌نخورده" }),
		],
		labels: LABELS,
		priorities: PRIORITIES,
	};
	const incoming = {
		tasks: [
			normalizeTask({ id: "t1", title: "نسخهٔ تازه" }),
			normalizeTask({ id: "t3", title: "تازه" }),
		],
		labels: [{ id: "l-new", name: "تازه", color: "cyan" }],
		priorities: [],
	};

	const once = mergeImport(current, incoming);
	assert.equal(once.tasks.length, 3);
	assert.equal(once.tasks.find((t) => t.id === "t1").title, "نسخهٔ تازه");
	assert.equal(once.labels.length, 3);

	const twice = mergeImport(once, incoming);
	assert.equal(twice.tasks.length, 3);
	assert.equal(twice.labels.length, 3);
});
