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
import {
	removeTaskReminder,
	syncTaskReminder,
	syncTaskReminders,
} from "./lib/browser";
import {
	dueInDays,
	emptyTask,
	fromLegacyTasks,
	mergeImport,
	movePriority,
	moveTask,
	moveToStage,
	nextRecurringTask,
	normalizeLabel,
	normalizePriority,
	normalizeProject,
	normalizeTask,
	parseJsonImport,
	pruneRefs,
	recordFocusTime,
	reRank,
	seedLabels,
	seedPriorities,
	taskStats,
	toggleStatus,
} from "./lib/tasks";
import { tasksDb } from "./lib/tasksdb";
import { useStore } from "./store";

/**
 * Owns the task list, its labels and its priorities.
 *
 * Mounted above the tab switch for the same reason `ChatProvider` is: the
 * dashboard counts tasks that the Focus page edits, and neither should pay
 * for an IndexedDB read every time the user changes tab.
 *
 * Every mutation computes the next list from a ref mirror rather than from a
 * `setState` updater, because each one also has to write the changed rows to
 * IndexedDB — and an updater's return value is not available to the code that
 * follows it. The ref is the current list; React state is the render of it.
 * There is no debounce: a task edit is a deliberate act, not a keystroke.
 */

const TasksContext = createContext(null);

export const useTasks = () => {
	const ctx = useContext(TasksContext);
	if (!ctx) throw new Error("useTasks must be used inside <TasksProvider>");
	return ctx;
};

/** What a fresh install opens with — a tour of the model, not real work. */
function seedTasks(labels, priorities) {
	const label = (name) => labels.find((l) => l.name === name)?.id;
	const priority = (name) =>
		priorities.find((p) => p.name === name)?.id ?? null;
	return [
		emptyTask({
			title: t("tasks.seed.tasks.setup.title"),
			notes: t("tasks.seed.tasks.setup.notes"),
			priorityId: priority(t("tasks.seed.priorities.high")),
			labelIds: [label(t("tasks.seed.labels.dev"))].filter(Boolean),
			dueAt: dueInDays(0),
			subtasks: [
				{ id: "seed-s1", title: t("tasks.seed.tasks.setup.sub1"), done: true },
				{ id: "seed-s2", title: t("tasks.seed.tasks.setup.sub2"), done: false },
				{ id: "seed-s3", title: t("tasks.seed.tasks.setup.sub3"), done: false },
			],
		}),
		emptyTask({
			title: t("tasks.seed.tasks.firefox"),
			priorityId: priority(t("tasks.seed.priorities.urgent")),
			labelIds: [label(t("tasks.seed.labels.bug"))].filter(Boolean),
			dueAt: dueInDays(2),
		}),
		emptyTask({
			title: t("tasks.seed.tasks.indexeddb"),
			priorityId: priority(t("tasks.seed.priorities.low")),
			labelIds: [label(t("tasks.seed.labels.learning"))].filter(Boolean),
		}),
	];
}

export function TasksProvider({ children }) {
	const { state, update } = useStore();

	const [tasks, setTasks] = useState([]);
	const [labels, setLabels] = useState([]);
	const [priorities, setPriorities] = useState([]);
	const [projects, setProjects] = useState([]);
	const [ready, setReady] = useState(false);

	const tasksRef = useRef([]);
	const labelsRef = useRef([]);
	const prioritiesRef = useRef([]);
	const projectsRef = useRef([]);

	const putTasks = useCallback((next) => {
		tasksRef.current = next;
		setTasks(next);
	}, []);

	const putLabels = useCallback((next) => {
		labelsRef.current = next;
		setLabels(next);
	}, []);

	const putPriorities = useCallback((next) => {
		const ranked = reRank(next);
		prioritiesRef.current = ranked;
		setPriorities(ranked);
		return ranked;
	}, []);

	const putProjects = useCallback((next) => {
		projectsRef.current = next;
		setProjects(next);
	}, []);

	const apply = useCallback(
		({ tasks: t, labels: l, priorities: p, projects: g = [] }) => {
			putTasks(t);
			putLabels(l);
			putPriorities(p);
			putProjects(g);
		},
		[putTasks, putLabels, putPriorities, putProjects],
	);

	const reload = useCallback(async () => {
		const loaded = await tasksDb.load();
		apply(loaded);
		return loaded;
	}, [apply]);

	const syncReminders = useCallback(
		() => syncTaskReminders(tasksRef.current),
		[],
	);

	/* ---------------------------------------------------------------- boot -- */

	// Runs once; `state.tasks` and `apply`/`update` are only touched by the
	// one-time migration, which must not re-run when any of them changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		let cancelled = false;
		(async () => {
			const loaded = await tasksDb.load();
			let {
				tasks: nextTasks,
				labels: nextLabels,
				priorities: nextPriorities,
				projects: nextProjects,
			} = loaded;

			// First run in this profile: lay down the taxonomies, then either carry
			// over the old flat checklist from chrome.storage or seed the examples.
			if (!loaded.seeded && !nextTasks.length) {
				nextLabels = nextLabels.length ? nextLabels : seedLabels();
				nextPriorities = nextPriorities.length
					? nextPriorities
					: seedPriorities();
				const legacy = fromLegacyTasks(state.tasks);
				nextTasks = legacy.length
					? legacy
					: seedTasks(nextLabels, nextPriorities);
				await tasksDb.replaceAll({
					tasks: nextTasks,
					labels: nextLabels,
					priorities: nextPriorities,
					projects: nextProjects,
				});
			}

			// The legacy array has served its purpose either way; drop it so the
			// migration cannot run twice and chrome.storage stops carrying tasks.
			if (Array.isArray(state.tasks) && state.tasks.length) {
				update((prev) => ({ ...prev, tasks: [] }));
			}

			if (cancelled) return;
			apply({
				tasks: nextTasks,
				labels: nextLabels,
				priorities: nextPriorities,
				projects: nextProjects,
			});
			await syncTaskReminders(nextTasks);
			setReady(true);
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	/* ---------------------------------------------------------------- tasks -- */

	const saveTask = useCallback(
		async (draft) => {
			const task = normalizeTask({ ...draft, updatedAt: Date.now() });
			const current = tasksRef.current;
			putTasks(
				current.some((t) => t.id === task.id)
					? current.map((t) => (t.id === task.id ? task : t))
					: [...current, task],
			);
			await tasksDb.putTask(task);
			await syncTaskReminder(task);
			return task;
		},
		[putTasks],
	);

	/** Fast path for the quick-add box: a title is enough to make a task. */
	const createTask = useCallback(
		async (patch) =>
			saveTask(emptyTask(typeof patch === "string" ? { title: patch } : patch)),
		[saveTask],
	);

	const removeTask = useCallback(
		async (id) => {
			putTasks(tasksRef.current.filter((t) => t.id !== id));
			await tasksDb.deleteTask(id);
			await removeTaskReminder(id);
		},
		[putTasks],
	);

	const toggleTask = useCallback(
		async (id) => {
			const found = tasksRef.current.find((t) => t.id === id);
			if (!found) return;
			const next = toggleStatus(found);
			const following = nextRecurringTask(next);
			putTasks([
				...tasksRef.current.map((t) => (t.id === id ? next : t)),
				...(following ? [following] : []),
			]);
			await tasksDb.putTask(next);
			if (following) await tasksDb.putTask(following);
			await syncTaskReminder(next);
			if (following) await syncTaskReminder(following);
		},
		[putTasks],
	);

	const toggleSubtask = useCallback(
		async (taskId, subtaskId) => {
			const found = tasksRef.current.find((t) => t.id === taskId);
			if (!found) return;
			const next = {
				...found,
				subtasks: found.subtasks.map((s) =>
					s.id === subtaskId ? { ...s, done: !s.done } : s,
				),
				updatedAt: Date.now(),
			};
			putTasks(tasksRef.current.map((t) => (t.id === taskId ? next : t)));
			await tasksDb.putTask(next);
		},
		[putTasks],
	);

	const clearDone = useCallback(async () => {
		const removed = tasksRef.current
			.filter((t) => t.status === "done")
			.map((t) => t.id);
		if (!removed.length) return 0;
		putTasks(tasksRef.current.filter((t) => t.status !== "done"));
		await tasksDb.deleteTasks(removed);
		await syncTaskReminders(tasksRef.current);
		return removed.length;
	}, [putTasks]);

	/* Drag-to-reorder. Only the rows whose position actually moved are written,
	   and the list is replayed from the ref so a drag never races the render. */
	const reorderTasks = useCallback(
		async (id, targetId, visible = tasksRef.current) => {
			const changed = moveTask(tasksRef.current, visible, id, targetId);
			if (!changed.length) return false;
			const byId = new Map(changed.map((task) => [task.id, task]));
			putTasks(tasksRef.current.map((task) => byId.get(task.id) ?? task));
			await tasksDb.putTasks(changed);
			return true;
		},
		[putTasks],
	);

	/**
	 * Drop onto a kanban column. Landing in the Done column has to do everything
	 * `toggleTask` does — including spawning the next occurrence of a recurring
	 * task — because it is the same state change arrived at by dragging.
	 */
	const setTaskStage = useCallback(
		async (id, stage) => {
			const found = tasksRef.current.find((task) => task.id === id);
			if (!found) return false;
			const next = moveToStage(found, stage);
			if (!next) return false;
			const following = nextRecurringTask(next);
			putTasks([
				...tasksRef.current.map((task) => (task.id === id ? next : task)),
				...(following ? [following] : []),
			]);
			await tasksDb.putTask(next);
			if (following) await tasksDb.putTask(following);
			await syncTaskReminder(next);
			if (following) await syncTaskReminder(following);
			return true;
		},
		[putTasks],
	);

	const recordFocusSession = useCallback(
		async (id, minutes) => {
			const found = tasksRef.current.find((task) => task.id === id);
			if (!found || found.status === "done") return false;
			const next = recordFocusTime(found, minutes);
			putTasks(tasksRef.current.map((task) => (task.id === id ? next : task)));
			await tasksDb.putTask(next);
			return true;
		},
		[putTasks],
	);

	/* ----------------------------------------------------------- taxonomies -- */

	const saveLabel = useCallback(
		async (draft) => {
			const label = normalizeLabel(draft);
			const current = labelsRef.current;
			putLabels(
				current.some((l) => l.id === label.id)
					? current.map((l) => (l.id === label.id ? label : l))
					: [...current, label],
			);
			await tasksDb.putLabel(label);
			return label;
		},
		[putLabels],
	);

	const removeLabel = useCallback(
		async (id) => {
			// Stripping the label off its tasks is part of the same delete, so the
			// two stores never disagree about which labels exist.
			const affected = tasksRef.current
				.filter((t) => t.labelIds.includes(id))
				.map((t) => ({
					...t,
					labelIds: t.labelIds.filter((l) => l !== id),
					updatedAt: Date.now(),
				}));
			const byId = new Map(affected.map((t) => [t.id, t]));
			putTasks(tasksRef.current.map((t) => byId.get(t.id) ?? t));
			putLabels(labelsRef.current.filter((l) => l.id !== id));
			await tasksDb.deleteLabel(id, affected);
		},
		[putTasks, putLabels],
	);

	const savePriority = useCallback(
		async (draft) => {
			const current = prioritiesRef.current;
			const exists = current.some((p) => p.id === draft.id);
			const priority = normalizePriority({
				...draft,
				rank: exists ? draft.rank : current.length + 1,
			});
			const ranked = putPriorities(
				exists
					? current.map((p) => (p.id === priority.id ? priority : p))
					: [...current, priority],
			);
			// reRank may have adjusted the row that was just written.
			await tasksDb.putPriorities(ranked);
			return ranked.find((p) => p.id === priority.id) ?? priority;
		},
		[putPriorities],
	);

	const removePriority = useCallback(
		async (id) => {
			const affected = tasksRef.current
				.filter((t) => t.priorityId === id)
				.map((t) => ({ ...t, priorityId: null, updatedAt: Date.now() }));
			const byId = new Map(affected.map((t) => [t.id, t]));
			putTasks(tasksRef.current.map((t) => byId.get(t.id) ?? t));

			const remaining = putPriorities(
				prioritiesRef.current.filter((p) => p.id !== id),
			);
			await tasksDb.deletePriority(id, affected);
			// Deleting from the middle shifts every rank below it.
			if (remaining.length) await tasksDb.putPriorities(remaining);
		},
		[putTasks, putPriorities],
	);

	const reorderPriority = useCallback(
		async (id, dir) => {
			const moved = putPriorities(movePriority(prioritiesRef.current, id, dir));
			await tasksDb.putPriorities(moved);
		},
		[putPriorities],
	);

	/* --------------------------------------------------------------- projects -- */

	const saveProject = useCallback(
		async (draft) => {
			const project = normalizeProject({ ...draft, updatedAt: Date.now() });
			const current = projectsRef.current;
			putProjects(
				current.some((item) => item.id === project.id)
					? current.map((item) => (item.id === project.id ? project : item))
					: [...current, project],
			);
			await tasksDb.putProject(project);
			return project;
		},
		[putProjects],
	);

	const removeProject = useCallback(
		async (id) => {
			const affected = tasksRef.current
				.filter((task) => task.projectId === id)
				.map((task) => ({ ...task, projectId: null, updatedAt: Date.now() }));
			const byId = new Map(affected.map((task) => [task.id, task]));
			putTasks(tasksRef.current.map((task) => byId.get(task.id) ?? task));
			putProjects(projectsRef.current.filter((project) => project.id !== id));
			await tasksDb.deleteProject(id, affected);
		},
		[putTasks, putProjects],
	);

	/* -------------------------------------------------------- bulk transfer -- */

	const snapshot = useCallback(
		() => ({ tasks, labels, priorities: reRank(priorities), projects }),
		[tasks, labels, priorities, projects],
	);

	/** Used by the encrypted backup restore and the JSON import. */
	const replaceAll = useCallback(
		async (payload) => {
			const labelList = (payload?.labels ?? []).map(normalizeLabel);
			const priorityList = reRank(
				(payload?.priorities ?? []).map(normalizePriority),
			);
			const projectList = (payload?.projects ?? []).map(normalizeProject);
			const taskList = pruneRefs((payload?.tasks ?? []).map(normalizeTask), {
				labels: labelList,
				priorities: priorityList,
				projects: projectList,
			});
			const next = {
				tasks: taskList,
				labels: labelList,
				priorities: priorityList,
				projects: projectList,
			};
			await tasksDb.replaceAll(next);
			apply(next);
			await syncTaskReminders(taskList);
			return next;
		},
		[apply],
	);

	/** Wipes the store and re-seeds, so a reset looks like a fresh install. */
	const resetAll = useCallback(async () => {
		await tasksDb.clear();
		const freshLabels = seedLabels();
		const freshPriorities = seedPriorities();
		const next = {
			tasks: seedTasks(freshLabels, freshPriorities),
			labels: freshLabels,
			priorities: freshPriorities,
			projects: [],
		};
		await tasksDb.replaceAll(next);
		apply(next);
		await syncTaskReminders(next.tasks);
	}, [apply]);

	const importJson = useCallback(
		async (text) => {
			const incoming = parseJsonImport(text);
			const merged = mergeImport(
				{
					tasks: tasksRef.current,
					labels: labelsRef.current,
					priorities: prioritiesRef.current,
					projects: projectsRef.current,
				},
				incoming,
			);
			await replaceAll(merged);
			return {
				tasks: incoming.tasks.length,
				labels: incoming.labels.length,
				priorities: incoming.priorities.length,
				projects: incoming.projects.length,
			};
		},
		[replaceAll],
	);

	const stats = useMemo(() => taskStats(tasks), [tasks]);

	const value = {
		ready,
		tasks,
		labels,
		priorities,
		projects,
		stats,
		createTask,
		saveTask,
		removeTask,
		toggleTask,
		toggleSubtask,
		reorderTasks,
		setTaskStage,
		recordFocusSession,
		clearDone,
		saveLabel,
		removeLabel,
		savePriority,
		removePriority,
		reorderPriority,
		saveProject,
		removeProject,
		snapshot,
		replaceAll,
		resetAll,
		reload,
		syncReminders,
		importJson,
	};

	return (
		<TasksContext.Provider value={value}>{children}</TasksContext.Provider>
	);
}
