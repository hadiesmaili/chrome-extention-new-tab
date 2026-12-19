// The Schedules model: plans, their generated instalments, categories, alert
// rules, and the filtering/summing the four views need.
//
// Same shape as `tasks.js` — no IndexedDB and no React, so the whole model runs
// under `node --test` (see tests/schedules.test.mjs). Persistence lives in
// `schedulesdb.js`, UI state in `schedules.jsx`.
//
// A "plan" is one commitment: a loan, a bill, a subscription, an insurance
// premium, a domain renewal. Its instalments are generated rows, each with its
// own due date, amount and paid state. They are stored, not derived, because
// the user is allowed to edit any single one — the last instalment of a loan is
// almost always a different amount — and a derived list could not hold that.

// Extensions spelled out: the `node --test` loader does not resolve
// extensionless relative imports the way Vite does.
import { getLocale, t } from "../i18n/index.js";
import { toFa } from "./datetime.js";
import { addDays, addJalaliMonths, jalaliLabel, toJalali } from "./jalali.js";
import { nanoId } from "./tools.js";

export const SCHEDULES_SCHEMA_VERSION = 1;

/** Marks a file as ours on import; a foreign JSON is rejected. */
export const EXPORT_KIND = "devtab-schedules";

/** The accent names `ACCENTS` in components/ui.jsx already knows how to paint. */
export const COLORS = ["emerald", "cyan", "blue", "amber", "purple", "rose"];

const clampColor = (c) => (COLORS.includes(c) ? c : "emerald");

const clampName = (v, fallback = "") => {
	const s = String(v ?? "").trim();
	return s ? s.slice(0, 60) : fallback;
};

const TITLE_MAX = 300;
const clampTitle = (v, fallback = "") => {
	const s = String(v ?? "").trim();
	return s ? s.slice(0, TITLE_MAX) : fallback;
};

const clampNote = (v) => String(v ?? "").slice(0, 2000);

/** Amounts are integers in the smallest unit the user types (Toman by default). */
const clampAmount = (v) => {
	const n = Math.round(Number(v));
	if (!Number.isFinite(n) || n < 0) return 0;
	// Capped well above any realistic personal commitment, but low enough to
	// stay exact in a double — a silently rounded balance is worse than a
	// rejected one.
	return Math.min(n, 1e15);
};

const clampTs = (v) => {
	const n = Number(v);
	return Number.isFinite(n) && n > 0 ? n : null;
};

/* ------------------------------------------------------------ categories -- */

export const CATEGORY_ICONS = [
	"wallet",
	"receipt",
	"repeat",
	"shield",
	"home",
	"bell",
];

const clampIcon = (v) => (CATEGORY_ICONS.includes(v) ? v : "bell");

export const emptyCategory = (patch = {}) => ({
	id: nanoId(),
	name: "",
	color: "emerald",
	icon: "bell",
	...patch,
});

export function normalizeCategory(raw) {
	return {
		id: String(raw?.id || nanoId()),
		name: clampName(raw?.name, t("schedules.defaults.categoryName")),
		color: clampColor(raw?.color),
		icon: clampIcon(raw?.icon),
	};
}

/**
 * What a fresh install starts with; all of it is user-editable. Names are
 * stored data from here on, so they are translated once, in the language the
 * profile was created in.
 */
export const seedCategories = () => [
	{
		id: nanoId(),
		name: t("schedules.seed.categories.loan"),
		color: "rose",
		icon: "wallet",
	},
	{
		id: nanoId(),
		name: t("schedules.seed.categories.bill"),
		color: "amber",
		icon: "receipt",
	},
	{
		id: nanoId(),
		name: t("schedules.seed.categories.subscription"),
		color: "cyan",
		icon: "repeat",
	},
	{
		id: nanoId(),
		name: t("schedules.seed.categories.insurance"),
		color: "blue",
		icon: "shield",
	},
	{
		id: nanoId(),
		name: t("schedules.seed.categories.rent"),
		color: "purple",
		icon: "home",
	},
	{
		id: nanoId(),
		name: t("schedules.seed.categories.other"),
		color: "emerald",
		icon: "bell",
	},
];

/* --------------------------------------------------------------- periods -- */

/** Adds a `label` that resolves at read time, so it follows the active language. */
const withLabel = (item, key) =>
	Object.defineProperty(item, "label", {
		get: () => t(key),
		enumerable: true,
	});

// `months` drives Jalali month arithmetic; `days` drives plain day arithmetic.
// Weekly is days because a week is seven days in any calendar, while "monthly"
// must mean the same day-of-month in the next Jalali month.
export const PERIODS = [
	withLabel({ id: "monthly", months: 1 }, "schedules.periods.monthly"),
	withLabel({ id: "quarterly", months: 3 }, "schedules.periods.quarterly"),
	withLabel({ id: "biannual", months: 6 }, "schedules.periods.biannual"),
	withLabel({ id: "yearly", months: 12 }, "schedules.periods.yearly"),
	withLabel({ id: "weekly", days: 7 }, "schedules.periods.weekly"),
	withLabel({ id: "biweekly", days: 14 }, "schedules.periods.biweekly"),
	withLabel({ id: "once", months: 0 }, "schedules.periods.once"),
];

export const periodById = (id) =>
	PERIODS.find((p) => p.id === id) ?? PERIODS[0];

/** Advances a due date by `index` periods from `startAt`. */
export function dueDateFor(startAt, periodId, index, anchorDay) {
	const period = periodById(periodId);
	if (index === 0) return startAt;
	if (period.days) return addDays(startAt, period.days * index);
	if (!period.months) return startAt;
	return addJalaliMonths(startAt, period.months * index, {
		keepDay: anchorDay,
	});
}

/* ------------------------------------------------------------ instalments -- */

export const emptyInstalment = (patch = {}) => ({
	id: nanoId(),
	planId: null,
	// 1-based, and stable: it is what the row is called in the UI ("Instalment 3"),
	// so it survives editing an earlier instalment's date.
	index: 1,
	dueAt: null,
	amount: 0,
	paid: false,
	paidAt: null,
	note: "",
	// Set when the user pushes a missed instalment forward, so the original
	// date is not lost and the row can show that it moved.
	originalDueAt: null,
	...patch,
});

export function normalizeInstalment(raw) {
	const base = emptyInstalment();
	const index = Number(raw?.index);
	const paid = Boolean(raw?.paid);
	const paidAt = clampTs(raw?.paidAt);
	return {
		id: String(raw?.id || base.id),
		planId: raw?.planId ? String(raw.planId) : null,
		index: Number.isFinite(index) && index > 0 ? Math.round(index) : 1,
		dueAt: clampTs(raw?.dueAt),
		amount: clampAmount(raw?.amount),
		paid,
		// A paid row with no timestamp would sort and report as "paid, date
		// unknown"; fall back to the due date so totals-by-month stay meaningful.
		paidAt: paid ? (paidAt ?? clampTs(raw?.dueAt)) : null,
		note: clampNote(raw?.note),
		originalDueAt: clampTs(raw?.originalDueAt),
	};
}

/**
 * Builds the instalment rows for a plan.
 *
 * Amounts: `amount` is per instalment. When `total` is given and divides
 * unevenly, the remainder lands on the **last** instalment rather than being
 * spread — that is how an Iranian loan schedule is actually written, and it
 * keeps every other row a round number.
 *
 * Existing rows are preserved by index: regenerating after the user edited
 * instalment 3's amount, or paid it, must not silently discard that. Only the
 * fields the generator owns (the due date) are refreshed, and only on rows the
 * user has not paid.
 */
export function generateInstalments(plan, existing = []) {
	const count = Math.max(0, Math.round(Number(plan?.count) || 0));
	if (!count || !plan?.startAt) return [];
	const byIndex = new Map(existing.map((row) => [row.index, row]));
	const anchor = toJalali(new Date(plan.startAt))?.day;
	const per = clampAmount(plan.amount);
	const total = clampAmount(plan.total);
	// Only treat `total` as authoritative when it is actually set; otherwise the
	// per-instalment amount is the source of truth.
	const remainder = total > 0 ? total - per * count : 0;

	const rows = [];
	for (let i = 0; i < count; i += 1) {
		const prior = byIndex.get(i + 1);
		const dueAt = dueDateFor(plan.startAt, plan.period, i, anchor);
		const isLast = i === count - 1;
		const amount = isLast && remainder !== 0 ? per + remainder : per;
		rows.push(
			normalizeInstalment({
				...emptyInstalment(),
				...prior,
				id: prior?.id ?? nanoId(),
				planId: plan.id,
				index: i + 1,
				// A paid instalment is history: keep its date and amount exactly as
				// they were recorded.
				dueAt: prior?.paid ? prior.dueAt : (prior?.dueAt ?? dueAt),
				amount: prior ? prior.amount : clampAmount(amount),
			}),
		);
	}
	return rows;
}

/** Rebuilds dates from scratch, dropping user edits — the explicit "regenerate". */
export function regenerateInstalments(plan) {
	const count = Math.max(0, Math.round(Number(plan?.count) || 0));
	if (!count || !plan?.startAt) return [];
	const anchor = toJalali(new Date(plan.startAt))?.day;
	const per = clampAmount(plan.amount);
	const total = clampAmount(plan.total);
	const remainder = total > 0 ? total - per * count : 0;
	const rows = [];
	for (let i = 0; i < count; i += 1) {
		const isLast = i === count - 1;
		rows.push(
			normalizeInstalment({
				planId: plan.id,
				index: i + 1,
				dueAt: dueDateFor(plan.startAt, plan.period, i, anchor),
				amount: clampAmount(isLast && remainder !== 0 ? per + remainder : per),
			}),
		);
	}
	return rows;
}

/* ------------------------------------------------------------------ plans -- */

export const emptyPlan = (patch = {}) => {
	const now = Date.now();
	return {
		id: nanoId(),
		title: "",
		categoryId: null,
		// Optional, so a non-financial deadline (domain renewal, SSL, insurance
		// paperwork) is a first-class plan rather than a plan with a fake amount.
		amount: 0,
		total: 0,
		count: 1,
		period: "monthly",
		startAt: null,
		note: "",
		// Alert rules, each `{ id, days, hour, minute }`: how long before the due
		// date to fire, and at what wall-clock time.
		alerts: [],
		// Open-ended commitments (rent, a subscription) have no instalment count;
		// the generator rolls a window forward instead. See `rollingHorizon`.
		openEnded: false,
		archived: false,
		createdAt: now,
		updatedAt: now,
		...patch,
	};
};

export function normalizePlan(raw) {
	const base = emptyPlan();
	const count = Number(raw?.count);
	const createdAt = clampTs(raw?.createdAt);
	const updatedAt = clampTs(raw?.updatedAt);
	const openEnded = Boolean(raw?.openEnded);
	return {
		id: String(raw?.id || base.id),
		title: clampTitle(raw?.title, t("schedules.defaults.planTitle")),
		categoryId: raw?.categoryId ? String(raw.categoryId) : null,
		amount: clampAmount(raw?.amount),
		total: clampAmount(raw?.total),
		// An open-ended plan has no count at all. Otherwise a count of exactly 0
		// is kept as 0 — a plan with nothing scheduled yet is a real state, and
		// quietly promoting it to 1 would invent an instalment the user never
		// asked for. Only a missing or unreadable value falls back to 1.
		count: openEnded
			? 0
			: Number.isFinite(count) && count >= 0
				? Math.min(600, Math.round(count))
				: 1,
		period: periodById(raw?.period).id,
		startAt: clampTs(raw?.startAt),
		note: clampNote(raw?.note),
		alerts: normalizeAlerts(raw?.alerts),
		openEnded,
		archived: Boolean(raw?.archived),
		createdAt: createdAt ?? base.createdAt,
		updatedAt: updatedAt ?? base.updatedAt,
	};
}

/* ----------------------------------------------------------------- alerts -- */

export const emptyAlert = (patch = {}) => ({
	id: nanoId(),
	days: 1,
	hour: 10,
	minute: 0,
	...patch,
});

export function normalizeAlert(raw) {
	const days = Number(raw?.days);
	const hour = Number(raw?.hour);
	const minute = Number(raw?.minute);
	return {
		id: String(raw?.id || nanoId()),
		// 0 means "on the due date itself".
		days: Number.isFinite(days)
			? Math.min(365, Math.max(0, Math.round(days)))
			: 1,
		hour: Number.isFinite(hour)
			? Math.min(23, Math.max(0, Math.round(hour)))
			: 10,
		minute: Number.isFinite(minute)
			? Math.min(59, Math.max(0, Math.round(minute)))
			: 0,
	};
}

export function normalizeAlerts(raw) {
	const list = Array.isArray(raw) ? raw.map(normalizeAlert) : [];
	// Two alerts at the same offset and time would fire twice for one due date.
	const seen = new Set();
	const unique = [];
	for (const alert of list) {
		const key = `${alert.days}:${alert.hour}:${alert.minute}`;
		if (seen.has(key)) continue;
		seen.add(key);
		unique.push(alert);
	}
	return unique.sort((a, b) => b.days - a.days).slice(0, 6);
}

export const DEFAULT_ALERT = () => ({ days: 3, hour: 10, minute: 0 });

/**
 * When an alert for `instalment` should fire, or null when it already has.
 *
 * The offset is applied in whole days and the time of day is then set
 * explicitly, so "3 days before at 10:00" means 10:00 local — not the due
 * date's own time shifted back 72 hours, which drifts across a DST change.
 */
export function alertFireAt(instalment, alert) {
	if (!instalment?.dueAt) return null;
	const base = new Date(addDays(instalment.dueAt, -alert.days));
	base.setHours(alert.hour, alert.minute, 0, 0);
	return base.getTime();
}

/** Every pending alarm a plan's unpaid instalments still need. */
export function pendingAlerts(plan, instalments, now = Date.now()) {
	if (!plan || plan.archived || !plan.alerts?.length) return [];
	const out = [];
	for (const instalment of instalments) {
		if (instalment.planId !== plan.id || instalment.paid) continue;
		for (const alert of plan.alerts) {
			const when = alertFireAt(instalment, alert);
			if (when && when > now) {
				out.push({
					name: `devtab-due:${instalment.id}:${alert.id}`,
					when,
					planId: plan.id,
					instalmentId: instalment.id,
				});
			}
		}
	}
	return out;
}

/* ------------------------------------------------------------- status/sum -- */

export const DAY_MS = 86400000;

export function startOfDay(ts) {
	const d = new Date(ts);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/** Whole days from `a`'s day to `b`'s day, ignoring the time of day. */
export function dayDiff(a, b) {
	return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
}

export const STATUSES = {
	paid: withLabel({ id: "paid", tone: "emerald" }, "schedules.status.paid"),
	overdue: withLabel(
		{ id: "overdue", tone: "rose" },
		"schedules.status.overdue",
	),
	today: withLabel({ id: "today", tone: "amber" }, "schedules.status.today"),
	soon: withLabel({ id: "soon", tone: "amber" }, "schedules.status.soon"),
	upcoming: withLabel(
		{ id: "upcoming", tone: "cyan" },
		"schedules.status.upcoming",
	),
};

/** `soon` is the window the dashboard and the tab badge count as "needs attention". */
export const SOON_DAYS = 7;

export function instalmentStatus(instalment, now = Date.now()) {
	if (instalment.paid) return STATUSES.paid;
	if (!instalment.dueAt) return STATUSES.upcoming;
	const diff = dayDiff(now, instalment.dueAt);
	if (diff < 0) return STATUSES.overdue;
	if (diff === 0) return STATUSES.today;
	if (diff <= SOON_DAYS) return STATUSES.soon;
	return STATUSES.upcoming;
}

/** Days overdue, as a positive number; 0 when not overdue. */
export function daysOverdue(instalment, now = Date.now()) {
	if (instalment.paid || !instalment.dueAt) return 0;
	const diff = dayDiff(now, instalment.dueAt);
	return diff < 0 ? -diff : 0;
}

export function dueLabelFa(instalment, now = Date.now(), fa = true) {
	if (!instalment.dueAt) return t("schedules.due.noDate");
	const diff = dayDiff(now, instalment.dueAt);
	const n = (v) => (fa ? toFa(v) : String(v));
	if (diff === 0) return t("schedules.due.today");
	if (diff === 1) return t("schedules.due.tomorrow");
	if (diff === -1) return t("schedules.due.yesterday");
	if (diff < 0) return t("schedules.due.late", { count: -diff, n: n(-diff) });
	if (diff <= 30) return t("schedules.due.in", { count: diff, n: n(diff) });
	return jalaliLabel(instalment.dueAt, fa);
}

/** Per-plan rollup: what is paid, what is left, and what is next. */
export function planProgress(plan, instalments, now = Date.now()) {
	const rows = instalments
		.filter((row) => row.planId === plan.id)
		.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
	const paid = rows.filter((row) => row.paid);
	const unpaid = rows.filter((row) => !row.paid);
	const paidAmount = paid.reduce((sum, row) => sum + row.amount, 0);
	const totalAmount = rows.reduce((sum, row) => sum + row.amount, 0);
	const overdue = unpaid.filter(
		(row) => instalmentStatus(row, now).id === "overdue",
	);
	return {
		rows,
		count: rows.length,
		paidCount: paid.length,
		unpaidCount: unpaid.length,
		paidAmount,
		totalAmount,
		remainingAmount: Math.max(0, totalAmount - paidAmount),
		overdueCount: overdue.length,
		overdueAmount: overdue.reduce((sum, row) => sum + row.amount, 0),
		next: unpaid[0] ?? null,
		percent: totalAmount
			? Math.round((paidAmount / totalAmount) * 100)
			: rows.length
				? Math.round((paid.length / rows.length) * 100)
				: 0,
		done: rows.length > 0 && unpaid.length === 0,
	};
}

/** Totals across every active plan — what the dashboard widget and badge read. */
export function schedulesStats(plans, instalments, now = Date.now()) {
	const active = plans.filter((plan) => !plan.archived);
	const ids = new Set(active.map((plan) => plan.id));
	const rows = instalments.filter((row) => ids.has(row.planId));
	const unpaid = rows.filter((row) => !row.paid);

	let overdueCount = 0;
	let overdueAmount = 0;
	let soonCount = 0;
	let soonAmount = 0;
	for (const row of unpaid) {
		const status = instalmentStatus(row, now).id;
		if (status === "overdue") {
			overdueCount += 1;
			overdueAmount += row.amount;
		} else if (status === "today" || status === "soon") {
			soonCount += 1;
			soonAmount += row.amount;
		}
	}

	// "This Jalali month" rather than the next 30 days: a monthly budget is read
	// against the calendar month the user is living in.
	const parts = toJalali(new Date(now));
	const monthRows = parts
		? unpaid.filter((row) => {
				if (!row.dueAt) return false;
				const p = toJalali(new Date(row.dueAt));
				return p && p.year === parts.year && p.month === parts.month;
			})
		: [];

	const upcoming = unpaid
		.filter((row) => row.dueAt)
		.sort((a, b) => a.dueAt - b.dueAt);

	return {
		planCount: active.length,
		overdueCount,
		overdueAmount,
		soonCount,
		soonAmount,
		// What the tab badge shows: anything that needs action now.
		attentionCount: overdueCount + soonCount,
		monthCount: monthRows.length,
		monthAmount: monthRows.reduce((sum, row) => sum + row.amount, 0),
		remainingAmount: unpaid.reduce((sum, row) => sum + row.amount, 0),
		upcoming,
		next: upcoming[0] ?? null,
	};
}

/* ------------------------------------------------------- filters / views -- */

export const VIEWS = [
	withLabel({ id: "cards" }, "schedules.views.cards"),
	withLabel({ id: "timeline" }, "schedules.views.timeline"),
	withLabel({ id: "calendar" }, "schedules.views.calendar"),
	withLabel({ id: "table" }, "schedules.views.table"),
];

export const STATUS_FILTERS = [
	withLabel({ id: "all" }, "schedules.filters.all"),
	withLabel({ id: "unpaid" }, "schedules.filters.unpaid"),
	withLabel({ id: "overdue" }, "schedules.filters.overdue"),
	withLabel({ id: "paid" }, "schedules.filters.paid"),
];

export const emptyFilters = () => ({
	query: "",
	status: "all",
	categoryId: null,
	planId: null,
	showArchived: false,
});

export function activeFilterCount(filters = {}) {
	let n = 0;
	if (filters.query?.trim()) n += 1;
	if (filters.status && filters.status !== "all") n += 1;
	if (filters.categoryId) n += 1;
	if (filters.planId) n += 1;
	if (filters.showArchived) n += 1;
	return n;
}

export function filterPlans(plans, filters = {}) {
	const query = filters.query?.trim().toLowerCase() ?? "";
	return plans.filter((plan) => {
		if (!filters.showArchived && plan.archived) return false;
		if (filters.categoryId && plan.categoryId !== filters.categoryId)
			return false;
		if (filters.planId && plan.id !== filters.planId) return false;
		if (query) {
			const haystack = `${plan.title} ${plan.note}`.toLowerCase();
			if (!haystack.includes(query)) return false;
		}
		return true;
	});
}

/**
 * Flat instalment rows for the timeline, table and calendar views, each paired
 * with its plan so a row can render without a second lookup.
 */
export function filterInstalments(
	plans,
	instalments,
	filters = {},
	now = Date.now(),
) {
	const visible = filterPlans(plans, filters);
	const byId = new Map(visible.map((plan) => [plan.id, plan]));
	const rows = [];
	for (const row of instalments) {
		const plan = byId.get(row.planId);
		if (!plan) continue;
		const status = instalmentStatus(row, now);
		if (filters.status === "unpaid" && row.paid) continue;
		if (filters.status === "paid" && !row.paid) continue;
		if (filters.status === "overdue" && status.id !== "overdue") continue;
		rows.push({ ...row, plan, status });
	}
	return rows.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
}

export const TIMELINE_BUCKETS = [
	withLabel({ id: "overdue" }, "schedules.timeline.overdue"),
	withLabel({ id: "today" }, "schedules.timeline.today"),
	withLabel({ id: "week" }, "schedules.timeline.week"),
	withLabel({ id: "month" }, "schedules.timeline.month"),
	withLabel({ id: "later" }, "schedules.timeline.later"),
	withLabel({ id: "paid" }, "schedules.timeline.paid"),
];

export function timelineBucket(row, now = Date.now()) {
	if (row.paid) return "paid";
	if (!row.dueAt) return "later";
	const diff = dayDiff(now, row.dueAt);
	if (diff < 0) return "overdue";
	if (diff === 0) return "today";
	if (diff <= 7) return "week";
	const a = toJalali(new Date(now));
	const b = toJalali(new Date(row.dueAt));
	if (a && b && a.year === b.year && a.month === b.month) return "month";
	return "later";
}

/** Groups rows into the timeline's buckets, preserving due-date order. */
export function groupByTimeline(rows, now = Date.now()) {
	const groups = new Map(TIMELINE_BUCKETS.map((b) => [b.id, []]));
	for (const row of rows) groups.get(timelineBucket(row, now))?.push(row);
	return TIMELINE_BUCKETS.map((bucket) => ({
		...bucket,
		rows: groups.get(bucket.id) ?? [],
		amount: (groups.get(bucket.id) ?? []).reduce(
			(sum, row) => sum + row.amount,
			0,
		),
	})).filter((bucket) => bucket.rows.length);
}

/** Rows keyed by `YYYY/MM/DD` Jalali, for the calendar grid. */
export function groupByJalaliDay(rows) {
	const map = new Map();
	for (const row of rows) {
		if (!row.dueAt) continue;
		const p = toJalali(new Date(row.dueAt));
		if (!p) continue;
		const key = `${p.year}/${p.month}/${p.day}`;
		if (!map.has(key)) map.set(key, []);
		map.get(key).push(row);
	}
	return map;
}

export const dayKey = (year, month, day) => `${year}/${month}/${day}`;

/* ----------------------------------------------------------- mutations -- */

/** Marks paid/unpaid, recording when it was actually paid. */
export function togglePaid(instalment, now = Date.now()) {
	const paid = !instalment.paid;
	return normalizeInstalment({
		...instalment,
		paid,
		paidAt: paid ? now : null,
		// Clearing the note on un-paying would throw away what the user wrote
		// about the payment; it stays until they edit it.
	});
}

/**
 * Pushes a missed instalment to a new date, remembering where it started.
 * Only the first move records `originalDueAt`, so repeated deferrals still
 * report the date the plan originally promised.
 */
export function deferInstalment(instalment, nextDueAt) {
	const target = clampTs(nextDueAt);
	if (!target) return instalment;
	return normalizeInstalment({
		...instalment,
		dueAt: target,
		originalDueAt: instalment.originalDueAt ?? instalment.dueAt,
	});
}

/**
 * Extends an open-ended plan so it always has `horizon` unpaid rows ahead.
 * Rent and subscriptions have no instalment count, but the views still need
 * concrete rows to show — this keeps a rolling window materialized without
 * generating rows forever.
 */
export function rollingHorizon(plan, instalments, horizon = 12) {
	if (!plan?.openEnded || !plan.startAt) return [];
	const rows = instalments
		.filter((row) => row.planId === plan.id)
		.sort((a, b) => a.index - b.index);
	const unpaidAhead = rows.filter((row) => !row.paid).length;
	if (unpaidAhead >= horizon) return [];
	const anchor = toJalali(new Date(plan.startAt))?.day;
	const lastIndex = rows.length ? rows[rows.length - 1].index : 0;
	const missing = horizon - unpaidAhead;
	const out = [];
	for (let i = 1; i <= missing; i += 1) {
		const index = lastIndex + i;
		out.push(
			normalizeInstalment({
				planId: plan.id,
				index,
				dueAt: dueDateFor(plan.startAt, plan.period, index - 1, anchor),
				amount: clampAmount(plan.amount),
			}),
		);
	}
	return out;
}

/* ------------------------------------------------------------- currency -- */

export const CURRENCIES = [
	withLabel({ id: "toman" }, "schedules.currencies.toman"),
	withLabel({ id: "rial" }, "schedules.currencies.rial"),
	withLabel({ id: "usd" }, "schedules.currencies.usd"),
	withLabel({ id: "eur" }, "schedules.currencies.eur"),
];

export const currencyLabel = (id) =>
	CURRENCIES.find((c) => c.id === id)?.label ?? CURRENCIES[0].label;

/** Persian groups with the Arabic thousands separator; English with a comma. */
const groupDigits = (n) =>
	n.toLocaleString("en-US").replace(/,/g, getLocale() === "fa" ? "٬" : ",");

/** "12,500,000 Toman" — grouped, optionally in Persian digits. */
export function formatAmount(value, { currency = "toman", fa = true } = {}) {
	const n = clampAmount(value);
	const grouped = groupDigits(n);
	const digits = fa ? toFa(grouped) : grouped;
	return `${digits} ${currencyLabel(currency)}`;
}

/** Amount without the unit, for table cells that carry the unit in a header. */
export function formatNumber(value, fa = true) {
	const grouped = groupDigits(clampAmount(value));
	return fa ? toFa(grouped) : grouped;
}

/** Strips grouping so a pasted Persian-digit "12,500,000" is accepted in the amount box. */
export function parseAmountInput(text) {
	const latin = String(text ?? "")
		.replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d).toString())
		.replace(/[^\d]/g, "");
	return latin ? clampAmount(latin) : 0;
}

/* --------------------------------------------------------- export/import -- */

export function toJsonExport(
	{ plans = [], instalments = [], categories = [] },
	now = Date.now(),
) {
	return JSON.stringify(
		{
			kind: EXPORT_KIND,
			version: SCHEDULES_SCHEMA_VERSION,
			exportedAt: now,
			plans,
			instalments,
			categories,
		},
		null,
		2,
	);
}

export function parseJsonImport(text) {
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error(t("schedules.errors.invalidJson"));
	}
	if (data?.kind !== EXPORT_KIND) {
		throw new Error(t("schedules.errors.notExport"));
	}
	const categories = (
		Array.isArray(data.categories) ? data.categories : []
	).map(normalizeCategory);
	const plans = (Array.isArray(data.plans) ? data.plans : []).map(
		normalizePlan,
	);
	const instalments = (
		Array.isArray(data.instalments) ? data.instalments : []
	).map(normalizeInstalment);
	return pruneRefs({ plans, instalments, categories });
}

/**
 * Drops references that no longer resolve: a plan pointing at a deleted
 * category, or an instalment whose plan is gone. Without this an import can
 * leave rows that no view will ever show but every total still counts.
 */
export function pruneRefs({ plans = [], instalments = [], categories = [] }) {
	const categoryIds = new Set(categories.map((c) => c.id));
	const cleanPlans = plans.map((plan) => ({
		...plan,
		categoryId:
			plan.categoryId && categoryIds.has(plan.categoryId)
				? plan.categoryId
				: null,
	}));
	const planIds = new Set(cleanPlans.map((plan) => plan.id));
	return {
		plans: cleanPlans,
		instalments: instalments.filter((row) => planIds.has(row.planId)),
		categories,
	};
}

/** Union merge used by the JSON import: incoming rows win on id collision. */
export function mergeImport(current, incoming) {
	const merge = (a = [], b = []) => {
		const byId = new Map(a.map((row) => [row.id, row]));
		for (const row of b) byId.set(row.id, row);
		return [...byId.values()];
	};
	return pruneRefs({
		plans: merge(current.plans, incoming.plans),
		instalments: merge(current.instalments, incoming.instalments),
		categories: merge(current.categories, incoming.categories),
	});
}

export function toCsvExport({ plans = [], instalments = [], categories = [] }) {
	const planById = new Map(plans.map((plan) => [plan.id, plan]));
	const categoryById = new Map(categories.map((c) => [c.id, c]));
	const cell = (value) => {
		const s = String(value ?? "");
		return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	const header = [
		t("schedules.csv.plan"),
		t("schedules.csv.category"),
		t("schedules.csv.instalment"),
		t("schedules.csv.dueDate"),
		t("schedules.csv.amount"),
		t("schedules.csv.status"),
		t("schedules.csv.paidDate"),
		t("schedules.csv.note"),
	];
	const lines = [header.map(cell).join(",")];
	for (const row of [...instalments].sort(
		(a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0),
	)) {
		const plan = planById.get(row.planId);
		if (!plan) continue;
		lines.push(
			[
				plan.title,
				categoryById.get(plan.categoryId)?.name ?? "",
				row.index,
				jalaliLabel(row.dueAt, false),
				row.amount,
				row.paid ? t("schedules.status.paid") : t("schedules.filters.unpaid"),
				row.paidAt ? jalaliLabel(row.paidAt, false) : "",
				row.note,
			]
				.map(cell)
				.join(","),
		);
	}
	return lines.join("\n");
}
