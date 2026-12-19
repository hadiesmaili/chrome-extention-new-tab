import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { t } from "./i18n/index.js";
import { clearDueAlarmsFor, syncDueAlarms } from "./lib/browser";
import { fromJalali, todayJalali } from "./lib/jalali";
import {
	deferInstalment,
	emptyPlan,
	generateInstalments,
	mergeImport,
	normalizeCategory,
	normalizeInstalment,
	normalizePlan,
	parseJsonImport,
	pendingAlerts,
	pruneRefs,
	regenerateInstalments,
	rollingHorizon,
	schedulesStats,
	seedCategories,
	togglePaid,
} from "./lib/schedules";
import { schedulesDb } from "./lib/schedulesdb";

/**
 * Owns the Schedules plans, their instalments and their categories.
 *
 * Mounted above the tab switch like `TasksProvider`, for the same two reasons:
 * the dashboard widget and the tab badge read these totals from every tab, and
 * neither should pay for an IndexedDB read on each tab change.
 *
 * Every mutation computes the next list from a ref mirror rather than from a
 * `setState` updater, because each one also has to write the changed rows to
 * IndexedDB and re-sync the alarms — and an updater's return value is not
 * available to the code that follows it. The ref is the current list; React
 * state is the render of it.
 */

const SchedulesContext = createContext(null);

export const useSchedules = () => {
	const ctx = useContext(SchedulesContext);
	if (!ctx)
		throw new Error("useSchedules must be used inside <SchedulesProvider>");
	return ctx;
};

/** How many unpaid rows an open-ended plan keeps materialized ahead. */
const HORIZON = 12;

/** What a fresh install opens with — a tour of the model, not real data. */
function seedPlans(categories) {
	const today = todayJalali();
	if (!today) return { plans: [], instalments: [] };
	// Found by icon, not by name: category names are translated, editable data.
	const category = (icon) =>
		categories.find((c) => c.icon === icon)?.id ?? null;
	// Starts on the first of the current Jalali month, so the seeded rows always
	// straddle "now" and the views have something in every bucket.
	const firstOfMonth = fromJalali(today.year, today.month, 1);

	const loan = normalizePlan(
		emptyPlan({
			title: t("schedules.seed.loanTitle"),
			note: t("schedules.seed.loanNote"),
			categoryId: category("wallet"),
			amount: 2500000,
			count: 6,
			period: "monthly",
			startAt: firstOfMonth,
			alerts: [{ days: 3, hour: 10, minute: 0 }],
		}),
	);
	const subscription = normalizePlan(
		emptyPlan({
			title: t("schedules.seed.subscriptionTitle"),
			categoryId: category("repeat"),
			amount: 450000,
			period: "monthly",
			openEnded: true,
			startAt: firstOfMonth,
			alerts: [{ days: 1, hour: 9, minute: 0 }],
		}),
	);

	const instalments = [
		...generateInstalments(loan),
		...rollingHorizon(subscription, [], 3),
	];
	return { plans: [loan, subscription], instalments };
}

export function SchedulesProvider({ children }) {
	const [plans, setPlans] = useState([]);
	const [instalments, setInstalments] = useState([]);
	const [categories, setCategories] = useState([]);
	const [ready, setReady] = useState(false);

	const plansRef = useRef([]);
	const instalmentsRef = useRef([]);
	const categoriesRef = useRef([]);

	const putPlans = useCallback((next) => {
		plansRef.current = next;
		setPlans(next);
	}, []);

	const putInstalments = useCallback((next) => {
		instalmentsRef.current = next;
		setInstalments(next);
	}, []);

	const putCategories = useCallback((next) => {
		categoriesRef.current = next;
		setCategories(next);
	}, []);

	const apply = useCallback(
		({ plans: p = [], instalments: i = [], categories: c = [] }) => {
			putPlans(p);
			putInstalments(i);
			putCategories(c);
		},
		[putPlans, putInstalments, putCategories],
	);

	/**
	 * Rebuilds every alarm from the current data.
	 *
	 * Called after any mutation rather than diffed: the alarm list is small and
	 * `syncDueAlarms` clears the whole namespace first, which is what keeps a
	 * deleted instalment from leaving a reminder behind.
	 */
	const syncAlarms = useCallback(async () => {
		const pending = plansRef.current.flatMap((plan) =>
			pendingAlerts(plan, instalmentsRef.current),
		);
		return syncDueAlarms(pending);
	}, []);

	const reload = useCallback(async () => {
		const loaded = await schedulesDb.load();
		apply(loaded);
		return loaded;
	}, [apply]);

	/* ---------------------------------------------------------------- boot -- */

	// Runs once on mount; nothing it reads is a reactive dependency.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const loaded = await schedulesDb.load();
				let next = {
					plans: loaded.plans.map(normalizePlan),
					instalments: loaded.instalments.map(normalizeInstalment),
					categories: loaded.categories.map(normalizeCategory),
				};

				// First run in this profile: lay down the categories and the examples.
				if (!loaded.seeded && !next.plans.length) {
					const freshCategories = next.categories.length
						? next.categories
						: seedCategories();
					const seeded = seedPlans(freshCategories);
					next = {
						plans: seeded.plans,
						instalments: seeded.instalments,
						categories: freshCategories,
					};
					await schedulesDb.replaceAll(next);
				}

				if (cancelled) return;
				apply(next);
				await syncAlarms();
			} catch (error) {
				// A failed boot must not take the whole new-tab page down with it;
				// the tab renders empty and the rest of DevTab keeps working.
				console.error("Unable to load the schedules store", error);
			} finally {
				if (!cancelled) setReady(true);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	/* --------------------------------------------------------------- plans -- */

	/**
	 * Saves a plan and the instalments that follow from it.
	 *
	 * `regenerate` is the difference between editing the title (keep the rows
	 * exactly as they are) and changing the start date, period or count (rebuild
	 * the dates). Paid rows survive either way — see `generateInstalments`.
	 */
	const savePlan = useCallback(
		async (draft, { regenerate = false } = {}) => {
			const plan = normalizePlan({ ...draft, updatedAt: Date.now() });
			const existing = instalmentsRef.current.filter(
				(row) => row.planId === plan.id,
			);

			let rows;
			if (plan.openEnded) {
				const kept = regenerate ? existing.filter((row) => row.paid) : existing;
				rows = [...kept, ...rollingHorizon(plan, kept, HORIZON)];
			} else if (regenerate) {
				// Keep paid history, rebuild the rest from the new parameters.
				const paid = existing.filter((row) => row.paid);
				const fresh = regenerateInstalments(plan);
				const byIndex = new Map(paid.map((row) => [row.index, row]));
				rows = fresh.map((row) => byIndex.get(row.index) ?? row);
			} else {
				rows = generateInstalments(plan, existing);
			}

			const others = instalmentsRef.current.filter(
				(row) => row.planId !== plan.id,
			);
			const current = plansRef.current;
			putPlans(
				current.some((item) => item.id === plan.id)
					? current.map((item) => (item.id === plan.id ? plan : item))
					: [...current, plan],
			);
			putInstalments([...others, ...rows]);
			await schedulesDb.savePlan(plan, rows);
			await syncAlarms();
			return plan;
		},
		[putPlans, putInstalments, syncAlarms],
	);

	const createPlan = useCallback(
		async (patch) => savePlan(emptyPlan(patch), { regenerate: true }),
		[savePlan],
	);

	const removePlan = useCallback(
		async (id) => {
			putPlans(plansRef.current.filter((plan) => plan.id !== id));
			putInstalments(instalmentsRef.current.filter((row) => row.planId !== id));
			await schedulesDb.deletePlan(id);
			await syncAlarms();
		},
		[putPlans, putInstalments, syncAlarms],
	);

	/** Archiving keeps the history but stops the alarms and the totals. */
	const toggleArchived = useCallback(
		async (id) => {
			const found = plansRef.current.find((plan) => plan.id === id);
			if (!found) return null;
			const next = normalizePlan({
				...found,
				archived: !found.archived,
				updatedAt: Date.now(),
			});
			putPlans(plansRef.current.map((plan) => (plan.id === id ? next : plan)));
			const rows = instalmentsRef.current.filter((row) => row.planId === id);
			await schedulesDb.savePlan(next, rows);
			await syncAlarms();
			return next;
		},
		[putPlans, syncAlarms],
	);

	/* ---------------------------------------------------------- instalments -- */

	const saveInstalment = useCallback(
		async (draft) => {
			const row = normalizeInstalment(draft);
			putInstalments(
				instalmentsRef.current.map((item) => (item.id === row.id ? row : item)),
			);
			await schedulesDb.putInstalment(row);
			await syncAlarms();
			return row;
		},
		[putInstalments, syncAlarms],
	);

	/**
	 * Marks an instalment paid or unpaid.
	 *
	 * Paying the last unpaid row of an open-ended plan rolls the window forward,
	 * so rent and subscriptions never run out of scheduled rows.
	 */
	const togglePaidAt = useCallback(
		async (id) => {
			const found = instalmentsRef.current.find((row) => row.id === id);
			if (!found) return null;
			const next = togglePaid(found);
			let rows = instalmentsRef.current.map((row) =>
				row.id === id ? next : row,
			);

			const plan = plansRef.current.find((item) => item.id === next.planId);
			let added = [];
			if (plan?.openEnded) {
				const mine = rows.filter((row) => row.planId === plan.id);
				added = rollingHorizon(plan, mine, HORIZON);
				if (added.length) rows = [...rows, ...added];
			}

			putInstalments(rows);
			await schedulesDb.putInstalments([next, ...added]);
			// A paid row needs no reminder; clearing its alarms directly is cheaper
			// than waiting for the full re-sync to notice.
			if (next.paid) await clearDueAlarmsFor(next.id);
			await syncAlarms();
			return next;
		},
		[putInstalments, syncAlarms],
	);

	/** Pushes a missed instalment to a new date and re-arms its alarms. */
	const deferInstalmentTo = useCallback(
		async (id, nextDueAt) => {
			const found = instalmentsRef.current.find((row) => row.id === id);
			if (!found) return null;
			const next = deferInstalment(found, nextDueAt);
			putInstalments(
				instalmentsRef.current.map((row) => (row.id === id ? next : row)),
			);
			await schedulesDb.putInstalment(next);
			await syncAlarms();
			return next;
		},
		[putInstalments, syncAlarms],
	);

	/* ---------------------------------------------------------- categories -- */

	const saveCategory = useCallback(
		async (draft) => {
			const category = normalizeCategory(draft);
			const current = categoriesRef.current;
			putCategories(
				current.some((item) => item.id === category.id)
					? current.map((item) => (item.id === category.id ? category : item))
					: [...current, category],
			);
			await schedulesDb.putCategory(category);
			return category;
		},
		[putCategories],
	);

	const removeCategory = useCallback(
		async (id) => {
			// Clearing the category off its plans is part of the same delete, so the
			// two stores never disagree about which categories exist.
			const affected = plansRef.current
				.filter((plan) => plan.categoryId === id)
				.map((plan) => ({ ...plan, categoryId: null, updatedAt: Date.now() }));
			const byId = new Map(affected.map((plan) => [plan.id, plan]));
			putPlans(plansRef.current.map((plan) => byId.get(plan.id) ?? plan));
			putCategories(categoriesRef.current.filter((item) => item.id !== id));
			await schedulesDb.deleteCategory(id, affected);
		},
		[putPlans, putCategories],
	);

	/* -------------------------------------------------------- bulk transfer -- */

	const snapshot = useCallback(
		() => ({ plans, instalments, categories }),
		[plans, instalments, categories],
	);

	/** Used by the encrypted backup restore and the JSON import. */
	const replaceAll = useCallback(
		async (payload) => {
			const next = pruneRefs({
				plans: (payload?.plans ?? []).map(normalizePlan),
				instalments: (payload?.instalments ?? []).map(normalizeInstalment),
				categories: (payload?.categories ?? []).map(normalizeCategory),
			});
			await schedulesDb.replaceAll(next);
			apply(next);
			await syncAlarms();
			return next;
		},
		[apply, syncAlarms],
	);

	/** Wipes the store and re-seeds, so a reset looks like a fresh install. */
	const resetAll = useCallback(async () => {
		await schedulesDb.clear();
		const freshCategories = seedCategories();
		const seeded = seedPlans(freshCategories);
		const next = {
			plans: seeded.plans,
			instalments: seeded.instalments,
			categories: freshCategories,
		};
		await schedulesDb.replaceAll(next);
		apply(next);
		await syncAlarms();
	}, [apply, syncAlarms]);

	const importJson = useCallback(
		async (text) => {
			const incoming = parseJsonImport(text);
			const merged = mergeImport(
				{
					plans: plansRef.current,
					instalments: instalmentsRef.current,
					categories: categoriesRef.current,
				},
				incoming,
			);
			await replaceAll(merged);
			return {
				plans: incoming.plans.length,
				instalments: incoming.instalments.length,
				categories: incoming.categories.length,
			};
		},
		[replaceAll],
	);

	const stats = useMemo(
		() => schedulesStats(plans, instalments),
		[plans, instalments],
	);

	const value = {
		ready,
		plans,
		instalments,
		categories,
		stats,
		createPlan,
		savePlan,
		removePlan,
		toggleArchived,
		saveInstalment,
		togglePaid: togglePaidAt,
		deferInstalment: deferInstalmentTo,
		saveCategory,
		removeCategory,
		snapshot,
		replaceAll,
		resetAll,
		reload,
		syncAlarms,
		importJson,
	};

	return (
		<SchedulesContext.Provider value={value}>
			{children}
		</SchedulesContext.Provider>
	);
}
