import assert from "node:assert/strict";
import { test } from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	fromJalali,
	jalaliInputValue,
	jalaliLabel,
} from "../src/lib/jalali.js";
import {
	alertFireAt,
	daysOverdue,
	deferInstalment,
	dueDateFor,
	emptyPlan,
	filterInstalments,
	formatAmount,
	formatNumber,
	generateInstalments,
	groupByJalaliDay,
	groupByTimeline,
	instalmentStatus,
	mergeImport,
	normalizeAlerts,
	normalizeInstalment,
	normalizePlan,
	parseAmountInput,
	parseJsonImport,
	pendingAlerts,
	planProgress,
	pruneRefs,
	regenerateInstalments,
	rollingHorizon,
	schedulesStats,
	seedCategories,
	timelineBucket,
	toCsvExport,
	togglePaid,
	toJsonExport,
} from "../src/lib/schedules.js";

// These assertions pin the Persian output; English has its own test below.
setLocale("fa");

const DAY = 86400000;

/** A 12-month loan starting 1 Farvardin 1404, 1,000,000 a month. */
const loan = (patch = {}) =>
	normalizePlan(
		emptyPlan({
			id: "loan",
			title: "وام مسکن",
			amount: 1000000,
			count: 12,
			period: "monthly",
			startAt: fromJalali(1404, 1, 1),
			...patch,
		}),
	);

/* -------------------------------------------------------- normalization -- */

test("normalizePlan fills defaults and clamps hostile input", () => {
	const plan = normalizePlan({});
	assert.equal(plan.title, "بدون عنوان");
	assert.equal(plan.amount, 0);
	assert.equal(plan.count, 1);
	assert.equal(plan.period, "monthly");
	assert.equal(plan.startAt, null);
	assert.deepEqual(plan.alerts, []);

	const hostile = normalizePlan({
		title: "x".repeat(5000),
		amount: -500,
		count: 9999,
		period: "nope",
		startAt: -1,
	});
	assert.equal(hostile.title.length, 300);
	assert.equal(hostile.amount, 0, "negative amounts floor at zero");
	assert.equal(hostile.count, 600, "instalment count is capped");
	assert.equal(hostile.period, "monthly", "unknown period falls back");
	assert.equal(hostile.startAt, null);
});

test("an open-ended plan carries no instalment count", () => {
	const plan = normalizePlan({ openEnded: true, count: 24 });
	assert.equal(plan.openEnded, true);
	assert.equal(plan.count, 0);
});

test("a paid instalment without a paidAt falls back to its due date", () => {
	const due = fromJalali(1404, 5, 10);
	const row = normalizeInstalment({ paid: true, dueAt: due, paidAt: null });
	assert.equal(row.paidAt, due);
	// Un-paid rows never keep a payment date.
	assert.equal(normalizeInstalment({ paid: false, paidAt: due }).paidAt, null);
});

test("normalizeAlerts dedupes, sorts and caps", () => {
	const alerts = normalizeAlerts([
		{ days: 1, hour: 10, minute: 0 },
		{ days: 1, hour: 10, minute: 0 },
		{ days: 7, hour: 9, minute: 0 },
		{ days: 0, hour: 8, minute: 30 },
	]);
	assert.equal(alerts.length, 3, "the duplicate is dropped");
	assert.deepEqual(
		alerts.map((a) => a.days),
		[7, 1, 0],
		"furthest-out first",
	);
	// Out-of-range values are clamped, not rejected.
	const [clamped] = normalizeAlerts([{ days: 9999, hour: 99, minute: -5 }]);
	assert.equal(clamped.days, 365);
	assert.equal(clamped.hour, 23);
	assert.equal(clamped.minute, 0);
	assert.equal(normalizeAlerts([]).length, 0);
	assert.equal(normalizeAlerts("nonsense").length, 0);
});

/* ---------------------------------------------------------- generation -- */

test("dueDateFor walks monthly periods on the Jalali calendar", () => {
	const start = fromJalali(1404, 1, 31);
	assert.equal(
		jalaliInputValue(dueDateFor(start, "monthly", 0, 31)),
		"1404/01/31",
	);
	// Mehr is 30 days: the 31st clamps rather than spilling into Aban.
	assert.equal(
		jalaliInputValue(dueDateFor(start, "monthly", 6, 31)),
		"1404/07/30",
	);
	// And it comes back to the 31st when the month is long enough again.
	assert.equal(
		jalaliInputValue(dueDateFor(start, "monthly", 12, 31)),
		"1405/01/31",
	);
});

test("dueDateFor handles weekly and yearly periods", () => {
	const start = fromJalali(1404, 1, 1);
	assert.equal(dueDateFor(start, "weekly", 2) - start, 14 * DAY);
	assert.equal(dueDateFor(start, "biweekly", 1) - start, 14 * DAY);
	assert.equal(
		jalaliInputValue(dueDateFor(start, "yearly", 1, 1)),
		"1405/01/01",
	);
	assert.equal(
		jalaliInputValue(dueDateFor(start, "quarterly", 1, 1)),
		"1404/04/01",
	);
	// "once" never advances.
	assert.equal(dueDateFor(start, "once", 5), start);
});

test("generateInstalments produces one dated row per instalment", () => {
	const rows = generateInstalments(loan());
	assert.equal(rows.length, 12);
	assert.deepEqual(
		rows.map((row) => row.index),
		Array.from({ length: 12 }, (_, i) => i + 1),
	);
	assert.equal(jalaliInputValue(rows[0].dueAt), "1404/01/01");
	assert.equal(jalaliInputValue(rows[11].dueAt), "1404/12/01");
	assert.ok(rows.every((row) => row.amount === 1000000));
	assert.ok(rows.every((row) => row.planId === "loan"));
	assert.ok(rows.every((row) => !row.paid));
});

test("an uneven total puts the remainder on the last instalment", () => {
	// 10,000,000 over 3 instalments of 3,333,333 leaves 1 behind.
	const rows = generateInstalments(
		loan({ amount: 3333333, count: 3, total: 10000000 }),
	);
	assert.deepEqual(
		rows.map((row) => row.amount),
		[3333333, 3333333, 3333334],
	);
	assert.equal(
		rows.reduce((sum, row) => sum + row.amount, 0),
		10000000,
		"the rows must sum to the stated total",
	);
});

test("regenerating preserves paid rows and user-edited amounts", () => {
	const plan = loan();
	const first = generateInstalments(plan);
	// The user pays instalment 1 and edits instalment 2's amount.
	const edited = first.map((row) => {
		if (row.index === 1) return togglePaid(row, fromJalali(1404, 1, 3));
		if (row.index === 2) return { ...row, amount: 1250000 };
		return row;
	});
	const again = generateInstalments(plan, edited);
	assert.equal(again[0].paid, true, "the payment survives");
	assert.equal(again[0].id, first[0].id, "row identity is stable");
	assert.equal(again[1].amount, 1250000, "the edited amount survives");
	// An explicit regenerate is the one that discards edits.
	const fresh = regenerateInstalments(plan);
	assert.equal(fresh[0].paid, false);
	assert.equal(fresh[1].amount, 1000000);
});

test("shortening a plan drops the trailing rows", () => {
	const plan = loan();
	const twelve = generateInstalments(plan);
	const six = generateInstalments(loan({ count: 6 }), twelve);
	assert.equal(six.length, 6);
	assert.equal(six[5].index, 6);
});

test("a plan with no start date or no count generates nothing", () => {
	assert.deepEqual(generateInstalments(loan({ startAt: null })), []);
	assert.deepEqual(generateInstalments(loan({ count: 0 })), []);
	assert.deepEqual(generateInstalments(null), []);
});

/* -------------------------------------------------------------- status -- */

test("instalmentStatus reads overdue, today, soon and upcoming", () => {
	const now = fromJalali(1404, 5, 10) + 12 * 3600000;
	const at = (offsetDays, patch = {}) =>
		normalizeInstalment({
			planId: "loan",
			dueAt: fromJalali(1404, 5, 10) + offsetDays * DAY,
			amount: 1,
			...patch,
		});
	assert.equal(instalmentStatus(at(-1), now).id, "overdue");
	assert.equal(instalmentStatus(at(0), now).id, "today");
	assert.equal(instalmentStatus(at(3), now).id, "soon");
	assert.equal(instalmentStatus(at(7), now).id, "soon");
	assert.equal(instalmentStatus(at(8), now).id, "upcoming");
	// Paid always wins, even long past the due date.
	assert.equal(instalmentStatus(at(-30, { paid: true }), now).id, "paid");
});

test("daysOverdue counts whole days and ignores the time of day", () => {
	const due = fromJalali(1404, 5, 10);
	const row = normalizeInstalment({ planId: "p", dueAt: due, amount: 1 });
	// Late the same evening is not yet overdue.
	assert.equal(daysOverdue(row, due + 22 * 3600000), 0);
	assert.equal(daysOverdue(row, due + 3 * DAY), 3);
	assert.equal(daysOverdue({ ...row, paid: true }, due + 3 * DAY), 0);
});

test("togglePaid records and clears the payment date", () => {
	const row = normalizeInstalment({ planId: "p", dueAt: 1000, amount: 5 });
	const paid = togglePaid(row, 5000);
	assert.equal(paid.paid, true);
	assert.equal(paid.paidAt, 5000);
	const back = togglePaid(paid, 9000);
	assert.equal(back.paid, false);
	assert.equal(back.paidAt, null);
});

test("deferring remembers the date originally promised", () => {
	const due = fromJalali(1404, 5, 10);
	const row = normalizeInstalment({ planId: "p", dueAt: due, amount: 1 });
	const once = deferInstalment(row, due + 5 * DAY);
	assert.equal(once.dueAt, due + 5 * DAY);
	assert.equal(once.originalDueAt, due);
	// A second deferral keeps the first original, not the intermediate date.
	const twice = deferInstalment(once, due + 10 * DAY);
	assert.equal(twice.originalDueAt, due);
	// An unusable date is ignored rather than clearing the due date.
	assert.equal(deferInstalment(row, null).dueAt, due);
});

/* ------------------------------------------------------------ progress -- */

test("planProgress sums paid, remaining and overdue", () => {
	const plan = loan({ count: 4 });
	const now = fromJalali(1404, 3, 15);
	const rows = generateInstalments(plan).map((row) =>
		row.index <= 2 ? togglePaid(row, row.dueAt) : row,
	);
	const progress = planProgress(plan, rows, now);
	assert.equal(progress.count, 4);
	assert.equal(progress.paidCount, 2);
	assert.equal(progress.unpaidCount, 2);
	assert.equal(progress.paidAmount, 2000000);
	assert.equal(progress.totalAmount, 4000000);
	assert.equal(progress.remainingAmount, 2000000);
	assert.equal(progress.percent, 50);
	assert.equal(progress.done, false);
	// Instalment 3 was due 1 Khordad, before "now".
	assert.equal(progress.overdueCount, 1);
	assert.equal(progress.overdueAmount, 1000000);
	assert.equal(progress.next.index, 3, "next is the earliest unpaid");
});

test("planProgress reports a finished plan as done", () => {
	const plan = loan({ count: 2 });
	const rows = generateInstalments(plan).map((row) =>
		togglePaid(row, row.dueAt),
	);
	const progress = planProgress(plan, rows, fromJalali(1405, 1, 1));
	assert.equal(progress.done, true);
	assert.equal(progress.percent, 100);
	assert.equal(progress.next, null);
});

test("planProgress ignores rows from other plans", () => {
	const plan = loan({ count: 2 });
	const mine = generateInstalments(plan);
	const theirs = generateInstalments(loan({ id: "other", count: 3 }));
	const progress = planProgress(plan, [...mine, ...theirs], Date.now());
	assert.equal(progress.count, 2);
});

/* --------------------------------------------------------------- stats -- */

test("schedulesStats totals attention, this month and remaining", () => {
	// "Now" is 10 Mordad 1404; the loan started 1 Farvardin 1404.
	const now = fromJalali(1404, 5, 10) + 9 * 3600000;
	const plan = loan();
	const rows = generateInstalments(plan).map((row) =>
		row.index <= 4 ? togglePaid(row, row.dueAt) : row,
	);
	const stats = schedulesStats([plan], rows, now);
	assert.equal(stats.planCount, 1);
	// Instalment 5 was due 1 Mordad — before the 10th.
	assert.equal(stats.overdueCount, 1);
	assert.equal(stats.overdueAmount, 1000000);
	assert.equal(stats.monthCount, 1, "one unpaid row falls in Mordad");
	assert.equal(stats.monthAmount, 1000000);
	assert.equal(stats.remainingAmount, 8000000, "8 of 12 remain unpaid");
	assert.equal(stats.attentionCount, stats.overdueCount + stats.soonCount);
	assert.equal(stats.next.index, 5);
});

test("archived plans count for nothing", () => {
	const plan = loan({ archived: true });
	const rows = generateInstalments(plan);
	const stats = schedulesStats([plan], rows, fromJalali(1404, 12, 1));
	assert.equal(stats.planCount, 0);
	assert.equal(stats.remainingAmount, 0);
	assert.equal(stats.attentionCount, 0);
	assert.equal(stats.next, null);
});

test("stats on an empty store are all zero", () => {
	const stats = schedulesStats([], [], Date.now());
	assert.equal(stats.planCount, 0);
	assert.equal(stats.attentionCount, 0);
	assert.equal(stats.remainingAmount, 0);
	assert.deepEqual(stats.upcoming, []);
});

/* --------------------------------------------------------------- views -- */

test("filterInstalments narrows by status, category and query", () => {
	const now = fromJalali(1404, 5, 10);
	const [wallet, bills] = seedCategories();
	const a = loan({
		id: "a",
		title: "وام مسکن",
		categoryId: wallet.id,
		count: 3,
	});
	const b = loan({ id: "b", title: "قبض برق", categoryId: bills.id, count: 2 });
	const rows = [
		...generateInstalments(a).map((row) =>
			row.index === 1 ? togglePaid(row, row.dueAt) : row,
		),
		...generateInstalments(b),
	];
	const plans = [a, b];

	assert.equal(filterInstalments(plans, rows, {}, now).length, 5);
	assert.equal(
		filterInstalments(plans, rows, { status: "paid" }, now).length,
		1,
	);
	assert.equal(
		filterInstalments(plans, rows, { status: "unpaid" }, now).length,
		4,
	);
	assert.equal(
		filterInstalments(plans, rows, { categoryId: bills.id }, now).length,
		2,
	);
	assert.equal(filterInstalments(plans, rows, { query: "برق" }, now).length, 2);
	assert.equal(filterInstalments(plans, rows, { planId: "a" }, now).length, 3);
	// Every row carries its plan and status, so a view needs no second lookup.
	const [first] = filterInstalments(plans, rows, {}, now);
	assert.ok(first.plan);
	assert.ok(first.status.id);
	// Sorted by due date.
	const dates = filterInstalments(plans, rows, {}, now).map((r) => r.dueAt);
	assert.deepEqual(
		dates,
		[...dates].sort((x, y) => x - y),
	);
});

test("archived plans are hidden unless asked for", () => {
	const plan = loan({ archived: true, count: 2 });
	const rows = generateInstalments(plan);
	assert.equal(filterInstalments([plan], rows, {}).length, 0);
	assert.equal(
		filterInstalments([plan], rows, { showArchived: true }).length,
		2,
	);
});

test("timeline buckets split overdue, today, week, month and later", () => {
	const base = fromJalali(1404, 5, 10);
	const now = base + 9 * 3600000;
	const row = (offsetDays, patch = {}) => ({
		...normalizeInstalment({
			planId: "p",
			dueAt: base + offsetDays * DAY,
			amount: 1000,
			...patch,
		}),
	});
	assert.equal(timelineBucket(row(-3), now), "overdue");
	assert.equal(timelineBucket(row(0), now), "today");
	assert.equal(timelineBucket(row(4), now), "week");
	assert.equal(timelineBucket(row(15), now), "month");
	assert.equal(timelineBucket(row(90), now), "later");
	assert.equal(timelineBucket(row(-3, { paid: true }), now), "paid");

	const groups = groupByTimeline(
		[row(-3), row(0), row(4), row(15), row(90)],
		now,
	);
	assert.deepEqual(
		groups.map((g) => g.id),
		["overdue", "today", "week", "month", "later"],
	);
	// Empty buckets are dropped, and each carries its own total.
	assert.ok(groups.every((g) => g.rows.length > 0));
	assert.equal(groups[0].amount, 1000);
});

test("calendar grouping keys rows by Jalali day", () => {
	const rows = [
		normalizeInstalment({
			planId: "p",
			dueAt: fromJalali(1404, 7, 5),
			amount: 1,
		}),
		normalizeInstalment({
			planId: "p",
			dueAt: fromJalali(1404, 7, 5),
			amount: 2,
		}),
		normalizeInstalment({
			planId: "p",
			dueAt: fromJalali(1404, 7, 9),
			amount: 3,
		}),
		normalizeInstalment({ planId: "p", dueAt: null, amount: 4 }),
	];
	const map = groupByJalaliDay(rows);
	assert.equal(map.get("1404/7/5").length, 2);
	assert.equal(map.get("1404/7/9").length, 1);
	assert.equal(map.size, 2, "a row with no date is not placed on a day");
});

/* -------------------------------------------------------------- alerts -- */

test("alertFireAt fires the right number of days early at the set time", () => {
	const due = fromJalali(1404, 7, 10);
	const row = normalizeInstalment({ planId: "p", dueAt: due, amount: 1 });
	const fire = new Date(alertFireAt(row, { days: 3, hour: 9, minute: 30 }));
	assert.equal(jalaliInputValue(fire.getTime()), "1404/07/07");
	assert.equal(fire.getHours(), 9);
	assert.equal(fire.getMinutes(), 30);
	// days: 0 means the due date itself.
	assert.equal(
		jalaliInputValue(alertFireAt(row, { days: 0, hour: 8, minute: 0 })),
		"1404/07/10",
	);
	assert.equal(
		alertFireAt({ dueAt: null }, { days: 1, hour: 8, minute: 0 }),
		null,
	);
});

test("pendingAlerts covers each unpaid instalment once per rule", () => {
	const now = fromJalali(1404, 1, 1);
	const plan = loan({
		count: 3,
		alerts: normalizeAlerts([
			{ days: 7, hour: 9, minute: 0 },
			{ days: 1, hour: 18, minute: 0 },
		]),
	});
	const rows = generateInstalments(plan);
	const pending = pendingAlerts(plan, rows, now);
	// Instalment 1 is due today, so its alerts are already in the past.
	assert.equal(pending.length, 4);
	assert.ok(pending.every((p) => p.when > now));
	// Names are unique and identify both the instalment and the rule.
	assert.equal(new Set(pending.map((p) => p.name)).size, pending.length);
	assert.ok(pending[0].name.startsWith("devtab-due:"));

	// Paid rows and archived plans schedule nothing.
	const paid = rows.map((row) => togglePaid(row, now));
	assert.equal(pendingAlerts(plan, paid, now).length, 0);
	assert.equal(pendingAlerts(loan({ archived: true }), rows, now).length, 0);
	assert.equal(pendingAlerts(loan({ alerts: [] }), rows, now).length, 0);
});

/* ------------------------------------------------------- open-ended --- */

test("rollingHorizon keeps a window of unpaid rows ahead", () => {
	const plan = normalizePlan(
		emptyPlan({
			id: "rent",
			title: "اجاره",
			amount: 5000000,
			openEnded: true,
			period: "monthly",
			startAt: fromJalali(1404, 1, 5),
		}),
	);
	const first = rollingHorizon(plan, [], 6);
	assert.equal(first.length, 6);
	assert.equal(jalaliInputValue(first[0].dueAt), "1404/01/05");
	assert.equal(jalaliInputValue(first[5].dueAt), "1404/06/05");
	// Already full: nothing more is generated.
	assert.equal(rollingHorizon(plan, first, 6).length, 0);
	// Paying the first two opens room for two more, continuing the indices.
	const paid = first.map((row) =>
		row.index <= 2 ? togglePaid(row, row.dueAt) : row,
	);
	const more = rollingHorizon(plan, paid, 6);
	assert.equal(more.length, 2);
	assert.equal(more[0].index, 7);
	assert.equal(jalaliInputValue(more[0].dueAt), "1404/07/05");
	// A plan that is not open-ended never rolls.
	assert.deepEqual(rollingHorizon(loan(), [], 6), []);
});

/* ------------------------------------------------------ money formatting -- */

test("formatAmount groups digits and names the unit", () => {
	assert.equal(formatAmount(12500000), "۱۲٬۵۰۰٬۰۰۰ تومان");
	assert.equal(formatAmount(12500000, { fa: false }), "12٬500٬000 تومان");
	assert.equal(formatAmount(0), "۰ تومان");
	assert.equal(formatAmount(1000, { currency: "rial" }), "۱٬۰۰۰ ریال");
	assert.equal(formatAmount(1000, { currency: "nope" }), "۱٬۰۰۰ تومان");
	assert.equal(formatNumber(2500, false), "2٬500");
});

test("parseAmountInput accepts grouped and Persian-digit input", () => {
	assert.equal(parseAmountInput("12,500,000"), 12500000);
	assert.equal(parseAmountInput("۱۲٬۵۰۰٬۰۰۰"), 12500000);
	assert.equal(parseAmountInput("۱۲۳"), 123);
	assert.equal(parseAmountInput(""), 0);
	assert.equal(parseAmountInput("abc"), 0);
	assert.equal(parseAmountInput(null), 0);
});

/* -------------------------------------------------------- export/import -- */

test("a JSON export round-trips through the importer", () => {
	const categories = seedCategories();
	const plan = loan({ count: 3, categoryId: categories[0].id });
	const instalments = generateInstalments(plan);
	const text = toJsonExport({ plans: [plan], instalments, categories });
	const back = parseJsonImport(text);
	assert.equal(back.plans.length, 1);
	assert.equal(back.instalments.length, 3);
	assert.equal(back.categories.length, categories.length);
	assert.equal(back.plans[0].title, "وام مسکن");
	assert.equal(back.instalments[0].dueAt, instalments[0].dueAt);
});

test("the importer rejects foreign and malformed files", () => {
	assert.throws(() => parseJsonImport("{"), /JSON/);
	assert.throws(() => parseJsonImport('{"kind":"other"}'), /سررسید/);
});

test("pruneRefs drops orphaned rows and dangling categories", () => {
	const categories = seedCategories();
	const plan = loan({ categoryId: "ghost" });
	const pruned = pruneRefs({
		plans: [plan],
		instalments: [
			normalizeInstalment({ planId: "loan", dueAt: 1, amount: 1 }),
			normalizeInstalment({ planId: "missing", dueAt: 1, amount: 1 }),
		],
		categories,
	});
	assert.equal(pruned.plans[0].categoryId, null, "unknown category is cleared");
	assert.equal(pruned.instalments.length, 1, "orphaned instalment is dropped");
});

test("mergeImport unions by id, with incoming winning", () => {
	const plan = loan({ count: 1 });
	const rows = generateInstalments(plan);
	const merged = mergeImport(
		{ plans: [plan], instalments: rows, categories: [] },
		{
			plans: [normalizePlan({ ...plan, title: "تغییر کرد" })],
			instalments: [],
			categories: [],
		},
	);
	assert.equal(merged.plans.length, 1);
	assert.equal(merged.plans[0].title, "تغییر کرد");
	assert.equal(merged.instalments.length, 1);
});

test("the CSV export has a header and one line per instalment", () => {
	const categories = seedCategories();
	const plan = loan({ count: 2, categoryId: categories[0].id });
	const rows = generateInstalments(plan);
	const csv = toCsvExport({ plans: [plan], instalments: rows, categories });
	const lines = csv.split("\n");
	assert.equal(lines.length, 3);
	assert.ok(lines[0].includes("مبلغ"));
	assert.ok(lines[1].includes("وام مسکن"));
	// A row whose plan is gone is skipped rather than written without a title.
	const orphan = toCsvExport({
		plans: [],
		instalments: rows,
		categories,
	});
	assert.equal(orphan.split("\n").length, 1);
});

test("a title containing a comma or quote stays one CSV field", () => {
	const plan = loan({ count: 1, title: 'وام, "ویژه"' });
	const csv = toCsvExport({
		plans: [plan],
		instalments: generateInstalments(plan),
		categories: [],
	});
	const line = csv.split("\n")[1];
	assert.ok(line.startsWith('"وام, ""ویژه"""'), `got ${line}`);
});

test("English output uses Latin digits, commas and English labels", () => {
	setLocale("en");
	try {
		assert.equal(formatAmount(12500000), "12,500,000 Toman");
		assert.equal(jalaliLabel(fromJalali(1405, 7, 26)), "26 Mehr 1405");
		assert.equal(normalizePlan({}).title, "Untitled");
	} finally {
		setLocale("fa");
	}
});
