import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n/react";
import { requestTaskReminderPermission } from "../lib/browser";
import { downloadText } from "../lib/crypto";
import { pad2, toFa } from "../lib/datetime";
import {
	activeFilterCount,
	COLORS,
	DUE_FILTERS,
	dateInputValue,
	dueBucket,
	dueInDays,
	dueLabelFa,
	emptyFilters,
	emptyLabel,
	emptyPriority,
	emptyProject,
	emptySubtask,
	emptyTask,
	filterTasks,
	groupByStage,
	isView,
	joinDueAt,
	SORTS,
	STAGES,
	STATUS_FILTERS,
	sortTasks,
	subtaskStats,
	taskStage,
	timeInputValue,
	toCsvExport,
	toJsonExport,
	toMarkdownExport,
	VIEWS,
} from "../lib/tasks";
import { useStore } from "../store";
import { useTasks } from "../tasks";
import {
	accent,
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	Modal,
	Select,
	Textarea,
	useToast,
} from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

// How a due chip is painted: late is alarming, today is warm, the rest is calm.
const DUE_TONE = {
	overdue: "rose",
	today: "amber",
	tomorrow: "cyan",
	week: "cyan",
	later: "blue",
};

const fileStamp = (date = new Date()) =>
	`${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
	`_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;

const dateTimeInputValue = (timestamp) => {
	if (!timestamp) return "";
	return `${dateInputValue(timestamp)}T${timeInputValue(timestamp)}`;
};

/* ------------------------------------------------------------ primitives -- */

const Chip = ({ on, tone = "emerald", onClick, title, children }) => {
	const a = accent(tone);
	return (
		<button
			type="button"
			onClick={onClick}
			title={title}
			aria-pressed={on}
			className={`text-[11px] px-2.5 py-1 rounded-full border transition flex items-center gap-1.5 shrink-0 ${
				on
					? a.pill
					: "bg-canvas border-borderDark text-fgMuted hover:text-fg hover:border-fgSubtle"
			}`}
		>
			{children}
		</button>
	);
};

const Segmented = ({ options, value, onChange, className = "" }) => (
	<div
		className={`flex items-center bg-canvas border border-borderDark rounded-xl p-0.5 text-[11px] ${className}`}
	>
		{options.map((o) => (
			<button
				key={o.key}
				type="button"
				onClick={() => onChange(o.key)}
				aria-pressed={value === o.key}
				className={`px-2.5 py-1.5 rounded-[0.6rem] transition whitespace-nowrap ${
					value === o.key
						? "bg-primary text-onPrimary font-bold"
						: "text-fgMuted hover:text-fg"
				}`}
			>
				{o.label}
			</button>
		))}
	</div>
);

const ColorPicker = ({ value, onChange }) => (
	<div className="flex items-center gap-1.5">
		{COLORS.map((c) => (
			<button
				key={c}
				type="button"
				onClick={() => onChange(c)}
				aria-label={c}
				aria-pressed={value === c}
				className={`w-5 h-5 rounded-full border transition ${accent(c).dot} ${
					value === c
						? "ring-2 ring-offset-1 ring-offset-canvas ring-fg/60 border-transparent"
						: "border-black/20 opacity-60 hover:opacity-100"
				}`}
			/>
		))}
	</div>
);

/* ----------------------------------------------------------------- meta -- */

/**
 * The chip strip under a task's title: priority, project, due date, labels and
 * the two reminders. Shared by the linear row and the board card so a chip
 * added here shows up in both views.
 */
function TaskMeta({ task, labelMap, priorityMap, projectMap, fa }) {
	const t = useT();
	const bucket = dueBucket(task);
	const priority = task.priorityId ? priorityMap.get(task.priorityId) : null;
	const project = task.projectId ? projectMap.get(task.projectId) : null;
	const rowLabels = task.labelIds.map((id) => labelMap.get(id)).filter(Boolean);

	return (
		<>
			{priority && (
				<span
					className={`text-[10px] px-2 py-0.5 rounded-full border flex items-center gap-1 ${accent(priority.color).pill}`}
				>
					<span
						className={`w-1.5 h-1.5 rounded-full ${accent(priority.color).dot}`}
					/>
					{priority.name}
				</span>
			)}

			{project && (
				<span
					className={`text-[10px] px-2 py-0.5 rounded-full ${accent(project.color).chip}`}
				>
					{project.name}
				</span>
			)}

			{task.dueAt && (
				<span
					className={`text-[10px] px-2 py-0.5 rounded-full border ${accent(DUE_TONE[bucket] ?? "blue").pill}`}
					title={
						bucket === "overdue" ? t("tasks.meta.overdue") : t("tasks.meta.due")
					}
				>
					{dueLabelFa(task, Date.now(), fa)}
				</span>
			)}

			{rowLabels.map((l) => (
				<span
					key={l.id}
					className={`text-[10px] px-2 py-0.5 rounded-full ${accent(l.color).chip}`}
				>
					{l.name}
				</span>
			))}

			{task.recurrence && (
				<span className="text-[10px] px-2 py-0.5 rounded-full bg-surface border border-borderDark text-fgMuted">
					{t("tasks.meta.recurring")}
				</span>
			)}

			{task.reminderAt && (
				<span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-warnSoft">
					{t("tasks.meta.reminder")}
				</span>
			)}

			{task.focusSessions > 0 && (
				<span
					className="text-[10px] text-fgMuted flex items-center gap-1"
					title={t("tasks.meta.focusSessions")}
				>
					<Icons.timer className="w-3 h-3" />
					{t("tasks.meta.sessions", {
						count: task.focusSessions,
						n: num(task.focusSessions, fa),
					})}{" "}
					·{" "}
					{t("tasks.meta.minutes", {
						count: task.focusMinutes,
						n: num(task.focusMinutes, fa),
					})}
				</span>
			)}
		</>
	);
}

/* ------------------------------------------------------------------ row -- */

function TaskRow({
	task,
	labelMap,
	priorityMap,
	projectMap,
	fa,
	onEdit,
	draggable,
	dragging,
	onDragStart,
	onDragEnter,
	onDragEnd,
}) {
	const t = useT();
	const { toggleTask, toggleSubtask, removeTask } = useTasks();
	const [open, setOpen] = useState(false);

	const done = task.status === "done";
	const stats = subtaskStats(task);
	const expandable = stats.total > 0 || Boolean(task.notes.trim());

	return (
		// The row is the drag target so the whole card follows the pointer; the
		// grip is the visual affordance, not a separate hit area. Dragging is
		// mouse-only — the other sort modes are the keyboard path to an order.
		// biome-ignore lint/a11y/noStaticElementInteractions: drag handlers on a card that already contains its own buttons
		<div
			draggable={draggable}
			onDragStart={onDragStart}
			onDragEnter={onDragEnter}
			onDragEnd={onDragEnd}
			onDragOver={draggable ? (e) => e.preventDefault() : undefined}
			className={`rounded-2xl bg-canvas border border-borderDark hover:border-slate-500 transition group ${
				dragging ? "opacity-50" : ""
			}`}
		>
			<div className="flex items-start gap-2.5 p-3">
				{draggable && (
					<span
						className="mt-0.5 shrink-0 cursor-grab text-fgSubtle opacity-0 group-hover:opacity-100 transition"
						title={t("tasks.row.dragToMove")}
						aria-hidden="true"
					>
						<Icons.grip className="w-3.5 h-3.5" />
					</span>
				)}
				<input
					type="checkbox"
					checked={done}
					onChange={() => toggleTask(task.id)}
					aria-label={done ? t("tasks.row.markOpen") : t("tasks.row.markDone")}
					className="mt-0.5 w-4 h-4 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
				/>

				<div className="min-w-0 flex-1 space-y-2">
					<div className="flex items-start justify-between gap-2">
						<button
							type="button"
							onClick={() => onEdit(task)}
							className="text-start min-w-0 flex-1"
							title={t("tasks.row.editTask")}
						>
							<span
								className={`block text-xs break-words ${
									done ? "text-fgSubtle line-through" : "text-fgBody"
								}`}
							>
								{task.title}
							</span>
						</button>

						<div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
							<button
								type="button"
								onClick={() => onEdit(task)}
								className="text-fgSubtle hover:text-brand transition p-1"
								title={t("tasks.row.edit")}
							>
								<Icons.pencil className="w-3.5 h-3.5" />
							</button>
							<button
								type="button"
								onClick={() => removeTask(task.id)}
								className="text-fgSubtle hover:text-danger transition p-1"
								title={t("tasks.row.delete")}
							>
								<Icons.trash className="w-3.5 h-3.5" />
							</button>
						</div>
					</div>

					<div className="flex items-center flex-wrap gap-1.5">
						<TaskMeta
							task={task}
							labelMap={labelMap}
							priorityMap={priorityMap}
							projectMap={projectMap}
							fa={fa}
						/>

						{expandable && (
							<button
								type="button"
								onClick={() => setOpen((v) => !v)}
								aria-expanded={open}
								className="text-[10px] text-fgMuted hover:text-fg flex items-center gap-1 transition"
							>
								{stats.total > 0 && (
									<span className=" ">
										{num(stats.done, fa)}/{num(stats.total, fa)}
									</span>
								)}
								<span>
									{stats.total > 0
										? t("tasks.row.subtasks")
										: t("tasks.row.notes")}
								</span>
								<Icons.chevron
									className={`w-3 h-3 transition ${open ? "rotate-180" : ""}`}
								/>
							</button>
						)}
					</div>

					{stats.total > 0 && !open && (
						<div className="w-full bg-surface rounded-full h-1 overflow-hidden">
							<div
								className="bg-emerald-400/70 h-1 rounded-full transition-all duration-300"
								style={{ width: `${stats.pct}%` }}
							/>
						</div>
					)}

					{open && (
						<div className="space-y-2 pt-2 border-t border-borderDark/60">
							{task.subtasks.map((s) => (
								<label
									key={s.id}
									className="flex items-start gap-2 text-[11px] cursor-pointer"
								>
									<input
										type="checkbox"
										checked={s.done}
										onChange={() => toggleSubtask(task.id, s.id)}
										className="mt-0.5 w-3.5 h-3.5 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
									/>
									<span
										className={
											s.done ? "text-fgSubtle line-through" : "text-fgBody"
										}
									>
										{s.title}
									</span>
								</label>
							))}
							{task.notes.trim() && (
								<p className="text-[11px] text-fgMuted leading-relaxed whitespace-pre-wrap bg-surface border border-borderDark rounded-xl px-2.5 py-2">
									{task.notes}
								</p>
							)}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

/* ----------------------------------------------------------------- board -- */

/** The same task as `TaskRow`, laid out for a narrow kanban column. */
function TaskBoardCard({
	task,
	labelMap,
	priorityMap,
	projectMap,
	fa,
	onEdit,
	dragging,
	onDragStart,
	onDragEnter,
	onDragEnd,
}) {
	const t = useT();
	const { toggleTask, toggleSubtask, removeTask } = useTasks();
	const [open, setOpen] = useState(false);
	const done = task.status === "done";
	const stats = subtaskStats(task);
	const expandable = stats.total > 0 || Boolean(task.notes.trim());

	return (
		// Every card on the board is draggable, in every sort mode: a drag across
		// columns changes the task's stage rather than its position, so it is not
		// the hand-made order the manual sort owns. Reordering inside a column
		// still is, which is why `onDragEnter` is only wired there.
		// biome-ignore lint/a11y/noStaticElementInteractions: drag handlers on a card that already contains its own buttons
		<div
			draggable
			onDragStart={onDragStart}
			onDragEnter={onDragEnter}
			onDragEnd={onDragEnd}
			onDragOver={(e) => e.preventDefault()}
			className={`rounded-2xl bg-canvas border border-borderDark hover:border-slate-500 transition group cursor-grab p-2.5 space-y-2 ${
				dragging ? "opacity-40" : ""
			}`}
		>
			<div className="flex items-start gap-2">
				<input
					type="checkbox"
					checked={done}
					onChange={() => toggleTask(task.id)}
					aria-label={done ? t("tasks.row.markOpen") : t("tasks.row.markDone")}
					className="mt-0.5 w-3.5 h-3.5 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
				/>
				<button
					type="button"
					onClick={() => onEdit(task)}
					className="text-start min-w-0 flex-1"
					title={t("tasks.row.editTask")}
				>
					<span
						className={`block text-[11px] leading-relaxed break-words ${
							done ? "text-fgSubtle line-through" : "text-fgBody"
						}`}
					>
						{task.title}
					</span>
				</button>
				<button
					type="button"
					onClick={() => removeTask(task.id)}
					className="text-fgSubtle hover:text-danger transition p-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
					title={t("tasks.row.delete")}
				>
					<Icons.trash className="w-3 h-3" />
				</button>
			</div>

			<div className="flex items-center flex-wrap gap-1">
				<TaskMeta
					task={task}
					labelMap={labelMap}
					priorityMap={priorityMap}
					projectMap={projectMap}
					fa={fa}
				/>
			</div>

			{stats.total > 0 && !open && (
				<div className="flex items-center gap-1.5">
					<div className="flex-1 bg-surface rounded-full h-1 overflow-hidden">
						<div
							className="bg-emerald-400/70 h-1 rounded-full transition-all duration-300"
							style={{ width: `${stats.pct}%` }}
						/>
					</div>
					<span className="text-[10px] text-fgSubtle shrink-0">
						{num(stats.done, fa)}/{num(stats.total, fa)}
					</span>
				</div>
			)}

			{expandable && (
				<button
					type="button"
					onClick={() => setOpen((v) => !v)}
					aria-expanded={open}
					className="text-[10px] text-fgMuted hover:text-fg flex items-center gap-1 transition"
				>
					{stats.total > 0 && (
						<span>
							{num(stats.done, fa)}/{num(stats.total, fa)}
						</span>
					)}
					<span>
						{stats.total > 0 ? t("tasks.row.subtasks") : t("tasks.row.notes")}
					</span>
					<Icons.chevron
						className={`w-3 h-3 transition ${open ? "rotate-180" : ""}`}
					/>
				</button>
			)}

			{open && (
				// The subtask rows sit inside a draggable card, so each one stops its
				// own pointerdown: otherwise a tick turns into the start of a drag.
				// biome-ignore lint/a11y/noStaticElementInteractions: drag suppression on a wrapper whose children carry the real controls
				<div
					className="space-y-1.5 pt-1.5 border-t border-borderDark/60"
					draggable={false}
					onPointerDown={(e) => e.stopPropagation()}
					onDragStart={(e) => e.preventDefault()}
				>
					{task.subtasks.map((s) => (
						<label
							key={s.id}
							className="flex items-start gap-2 text-[10px] cursor-pointer"
						>
							<input
								type="checkbox"
								checked={s.done}
								onChange={() => toggleSubtask(task.id, s.id)}
								className="mt-0.5 w-3 h-3 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
							/>
							<span
								className={
									s.done ? "text-fgSubtle line-through" : "text-fgBody"
								}
							>
								{s.title}
							</span>
						</label>
					))}
					{task.notes.trim() && (
						<p className="text-[10px] text-fgMuted leading-relaxed whitespace-pre-wrap bg-surface border border-borderDark rounded-xl px-2 py-1.5">
							{task.notes}
						</p>
					)}
				</div>
			)}
		</div>
	);
}

/**
 * Three columns over the same filtered list the linear view shows. A drop sets
 * the task's stage — and "Done" is `status`, so dropping there is exactly
 * what the checkbox does, recurrence included.
 */
function KanbanBoard({
	tasks,
	labelMap,
	priorityMap,
	projectMap,
	fa,
	manual,
	onEdit,
	onQuickAdd,
}) {
	const t = useT();
	const { setTaskStage, reorderTasks } = useTasks();
	const dragId = useRef(null);
	const [draggingId, setDraggingId] = useState(null);
	const [overStage, setOverStage] = useState(null);
	const [adding, setAdding] = useState(null);
	const [draft, setDraft] = useState("");

	const columns = useMemo(() => groupByStage(tasks), [tasks]);

	const clearDrag = () => {
		dragId.current = null;
		setDraggingId(null);
		setOverStage(null);
	};

	// A card that changes column is re-parented by the render, so the node the
	// browser is dragging is unmounted and its `dragend` never fires. The drag
	// state has to be cleared here, and by the document listener below for the
	// gestures that end without a drop on a column.
	useEffect(() => {
		if (!draggingId) return;
		const end = () => {
			dragId.current = null;
			setDraggingId(null);
			setOverStage(null);
		};
		document.addEventListener("dragend", end);
		document.addEventListener("drop", end);
		return () => {
			document.removeEventListener("dragend", end);
			document.removeEventListener("drop", end);
		};
	}, [draggingId]);

	const drop = async (stage) => {
		const id = dragId.current;
		clearDrag();
		if (!id) return;
		await setTaskStage(id, stage);
	};

	// Live reorder while the pointer passes over a sibling, the same gesture the
	// linear list uses — but only within one column and only under the manual sort.
	const hover = (task) => {
		const from = dragId.current;
		if (!manual || !from || from === task.id) return;
		const column = columns[taskStage(task)];
		if (!column.some((entry) => entry.id === from)) return;
		reorderTasks(from, task.id, column);
	};

	// Enter adds and leaves the box open for the next card, so the field is
	// cleared before the write rather than after it: otherwise a click away
	// during the await blurs a box that still holds the title it just saved, and
	// the blur adds it a second time.
	const submit = async (stage) => {
		const title = draft.trim();
		if (!title) return setAdding(null);
		setDraft("");
		await onQuickAdd(title, stage);
	};

	return (
		// Below `lg` the page stops handing the card a height, so the columns get
		// a floor of their own rather than collapsing onto their content.
		<div className="grid grid-cols-1 md:grid-cols-3 gap-3 flex-1 min-h-[22rem] lg:min-h-0">
			{STAGES.map((stage) => {
				const column = columns[stage.key];
				const tone = accent(stage.tone);
				return (
					// biome-ignore lint/a11y/noStaticElementInteractions: the drop target is the column body; the cards inside carry their own controls
					<div
						key={stage.key}
						onDragOver={(e) => {
							e.preventDefault();
							if (overStage !== stage.key) setOverStage(stage.key);
						}}
						onDragLeave={(e) => {
							// Only the column itself leaving matters; moving between the cards
							// inside it fires `dragleave` too.
							if (!e.currentTarget.contains(e.relatedTarget))
								setOverStage((current) =>
									current === stage.key ? null : current,
								);
						}}
						onDrop={() => drop(stage.key)}
						className={`flex flex-col min-h-0 rounded-2xl border transition ${
							overStage === stage.key
								? "border-emerald-500/60 bg-emerald-500/5"
								: "border-borderDark/60 bg-canvas/40"
						}`}
					>
						<div className="flex items-center justify-between gap-2 px-2.5 py-2 border-b border-borderDark/60 shrink-0">
							<div className="flex items-center gap-1.5 min-w-0">
								<span className={`w-2 h-2 rounded-full shrink-0 ${tone.dot}`} />
								<span className="text-[11px] font-bold text-fgBody truncate">
									{stage.label}
								</span>
								<span className="text-[10px] text-fgSubtle shrink-0">
									{num(column.length, fa)}
								</span>
							</div>
							{stage.key !== "done" && (
								<button
									type="button"
									onClick={() => {
										setDraft("");
										setAdding(stage.key);
									}}
									className="text-fgSubtle hover:text-brand transition p-0.5 shrink-0"
									title={t("tasks.board.addTo", { stage: stage.label })}
								>
									<Icons.plus className="w-3.5 h-3.5" />
								</button>
							)}
						</div>

						<div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
							{adding === stage.key && (
								<Input
									autoFocus
									value={draft}
									onChange={(e) => setDraft(e.target.value)}
									onBlur={() => submit(stage.key)}
									onKeyDown={(e) => {
										if (e.key === "Enter") submit(stage.key);
										if (e.key === "Escape") setAdding(null);
									}}
									placeholder={t("tasks.board.taskTitle")}
									className="text-[11px]"
								/>
							)}
							{column.map((task) => (
								<TaskBoardCard
									key={task.id}
									task={task}
									labelMap={labelMap}
									priorityMap={priorityMap}
									projectMap={projectMap}
									fa={fa}
									onEdit={onEdit}
									dragging={draggingId === task.id}
									onDragStart={() => {
										dragId.current = task.id;
										setDraggingId(task.id);
									}}
									onDragEnter={() => hover(task)}
									onDragEnd={() => {
										dragId.current = null;
										setDraggingId(null);
										setOverStage(null);
									}}
								/>
							))}
							{column.length === 0 && adding !== stage.key && (
								<p className="text-[10px] text-fgSubtle text-center py-6">
									{draggingId
										? t("tasks.board.dropHere")
										: t("tasks.board.empty")}
								</p>
							)}
						</div>
					</div>
				);
			})}
		</div>
	);
}

/* --------------------------------------------------------------- editor -- */

function TaskEditor({ task, onClose }) {
	const t = useT();
	const { labels, priorities, projects, saveTask, removeTask, saveLabel } =
		useTasks();
	const toast = useToast();
	const [draft, setDraft] = useState(task);
	const [newLabel, setNewLabel] = useState("");

	useEffect(() => {
		setDraft(task);
		setNewLabel("");
	}, [task]);

	if (!draft) return null;

	const patch = (fields) => setDraft((d) => ({ ...d, ...fields }));
	const dateValue = draft.dueAt ? dateInputValue(draft.dueAt) : "";
	const timeValue =
		draft.dueAt && draft.hasTime ? timeInputValue(draft.dueAt) : "";

	const setDue = (date, time) => {
		const due = joinDueAt(date, time);
		patch({
			...due,
			...(draft.recurrence?.frequency === "monthly" && due.dueAt
				? {
						recurrence: {
							...draft.recurrence,
							monthDay: new Date(due.dueAt).getDate(),
						},
					}
				: {}),
		});
	};
	const setReminder = (value) =>
		patch({ reminderAt: value ? new Date(value).getTime() : null });

	const toggleLabel = (id) =>
		patch({
			labelIds: draft.labelIds.includes(id)
				? draft.labelIds.filter((l) => l !== id)
				: [...draft.labelIds, id],
		});

	// Defining a label while filling in a task — the taxonomy manager is for
	// tidying up later, not a detour you must take first.
	const addLabel = async () => {
		const name = newLabel.trim();
		if (!name) return;
		const taken = labels.find((l) => l.name === name);
		const label =
			taken ??
			(await saveLabel(
				emptyLabel({ name, color: COLORS[labels.length % COLORS.length] }),
			));
		patch({
			labelIds: draft.labelIds.includes(label.id)
				? draft.labelIds
				: [...draft.labelIds, label.id],
		});
		setNewLabel("");
	};

	const setSubtask = (id, fields) =>
		patch({
			subtasks: draft.subtasks.map((s) =>
				s.id === id ? { ...s, ...fields } : s,
			),
		});

	const save = async () => {
		if (!draft.title.trim())
			return toast(t("tasks.editor.titleRequired"), "error");
		if (draft.reminderAt && draft.reminderAt <= Date.now()) {
			return toast(t("tasks.editor.reminderFuture"), "error");
		}
		if (draft.reminderAt && !(await requestTaskReminderPermission())) {
			return toast(t("tasks.editor.reminderPermission"), "error");
		}
		// Empty rows are the normal residue of the add-subtask button.
		try {
			await saveTask({
				...draft,
				subtasks: draft.subtasks.filter((s) => s.title.trim()),
			});
			toast(t("tasks.editor.saved"));
			onClose();
		} catch (error) {
			toast(error.message || t("tasks.editor.saveFailed"), "error");
		}
	};

	const destroy = async () => {
		await removeTask(draft.id);
		toast(t("tasks.editor.deleted"));
		onClose();
	};

	return (
		<Modal
			open={Boolean(task)}
			size="lg"
			title={
				task?.isNew ? t("tasks.editor.newTitle") : t("tasks.editor.editTitle")
			}
			onClose={onClose}
			footer={
				<>
					{!task?.isNew && (
						<Button variant="danger" className="me-auto" onClick={destroy}>
							<Icons.trash className="w-3.5 h-3.5" />
							{t("tasks.editor.delete")}
						</Button>
					)}
					<Button onClick={onClose}>{t("tasks.editor.cancel")}</Button>
					<Button variant="primary" onClick={save}>
						{t("tasks.editor.save")}
					</Button>
				</>
			}
		>
			<Field label={t("tasks.editor.fieldTitle")}>
				<Input
					autoFocus
					value={draft.title}
					onChange={(e) => patch({ title: e.target.value })}
					onKeyDown={(e) => e.key === "Enter" && save()}
					placeholder={t("tasks.editor.titlePlaceholder")}
				/>
			</Field>

			<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
				<Field label={t("tasks.editor.dueDate")}>
					<Input
						type="date"
						dir="ltr"
						value={dateValue}
						onChange={(e) => setDue(e.target.value, timeValue)}
					/>
				</Field>
				<Field label={t("tasks.editor.time")} hint={t("tasks.editor.timeHint")}>
					<Input
						type="time"
						dir="ltr"
						value={timeValue}
						disabled={!dateValue}
						onChange={(e) => setDue(dateValue, e.target.value)}
					/>
				</Field>
			</div>

			<Field label={t("tasks.editor.project")}>
				<Select
					value={draft.projectId ?? ""}
					onChange={(e) => patch({ projectId: e.target.value || null })}
				>
					<option value="">{t("tasks.editor.noProject")}</option>
					{projects.map((project) => (
						<option key={project.id} value={project.id}>
							{project.name}
						</option>
					))}
				</Select>
			</Field>

			<Field
				label={t("tasks.editor.reminder")}
				hint={t("tasks.editor.reminderHint")}
			>
				<Input
					type="datetime-local"
					dir="ltr"
					value={dateTimeInputValue(draft.reminderAt)}
					onChange={(e) => setReminder(e.target.value)}
				/>
			</Field>

			<div className="flex items-center flex-wrap gap-1.5">
				<Chip onClick={() => setDue(dateInputValue(dueInDays(0)), timeValue)}>
					{t("tasks.editor.today")}
				</Chip>
				<Chip onClick={() => setDue(dateInputValue(dueInDays(1)), timeValue)}>
					{t("tasks.editor.tomorrow")}
				</Chip>
				<Chip onClick={() => setDue(dateInputValue(dueInDays(7)), timeValue)}>
					{t("tasks.editor.nextWeek")}
				</Chip>
				<Chip
					onClick={() => setDue("", "")}
					title={t("tasks.editor.clearDate")}
				>
					{t("tasks.editor.noDate")}
				</Chip>
			</div>

			<Field label={t("tasks.editor.priority")}>
				<div className="flex items-center flex-wrap gap-1.5">
					<Chip
						on={!draft.priorityId}
						onClick={() => patch({ priorityId: null })}
					>
						{t("tasks.editor.noPriority")}
					</Chip>
					{priorities.map((p) => (
						<Chip
							key={p.id}
							tone={p.color}
							on={draft.priorityId === p.id}
							onClick={() => patch({ priorityId: p.id })}
						>
							<span
								className={`w-1.5 h-1.5 rounded-full ${accent(p.color).dot}`}
							/>
							{p.name}
						</Chip>
					))}
				</div>
			</Field>

			<Field label={t("tasks.editor.repeat")}>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
					<Select
						value={draft.recurrence?.frequency ?? ""}
						onChange={(e) =>
							patch({
								recurrence: e.target.value
									? {
											frequency: e.target.value,
											interval: draft.recurrence?.interval ?? 1,
										}
									: null,
							})
						}
					>
						<option value="">{t("tasks.editor.noRepeat")}</option>
						<option value="daily">{t("tasks.editor.daily")}</option>
						<option value="weekly">{t("tasks.editor.weekly")}</option>
						<option value="monthly">{t("tasks.editor.monthly")}</option>
					</Select>
					{draft.recurrence && (
						<label className="flex items-center gap-2 text-xs text-fgMuted">
							{t("tasks.editor.every")}
							<Input
								type="number"
								min="1"
								max="365"
								value={draft.recurrence.interval}
								onChange={(e) =>
									patch({
										recurrence: {
											...draft.recurrence,
											interval: Math.min(
												365,
												Math.max(1, Number(e.target.value) || 1),
											),
										},
									})
								}
							/>
							{t(`tasks.editor.unit.${draft.recurrence.frequency}`, {
								count: draft.recurrence.interval,
							})}
						</label>
					)}
				</div>
				<span className="block text-[11px] text-fgSubtle mt-1">
					{t("tasks.editor.repeatHint")}
				</span>
			</Field>

			<Field label={t("tasks.editor.labels")}>
				<div className="flex items-center flex-wrap gap-1.5">
					{labels.map((l) => (
						<Chip
							key={l.id}
							tone={l.color}
							on={draft.labelIds.includes(l.id)}
							onClick={() => toggleLabel(l.id)}
						>
							{l.name}
						</Chip>
					))}
					{labels.length === 0 && (
						<span className="text-[11px] text-fgSubtle">
							{t("tasks.editor.noLabels")}
						</span>
					)}
				</div>
				<div className="flex items-center gap-2 pt-2">
					<Input
						value={newLabel}
						onChange={(e) => setNewLabel(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								addLabel();
							}
						}}
						placeholder={t("tasks.editor.newLabelPlaceholder")}
					/>
					<Button
						className="p-2.5 shrink-0"
						onClick={addLabel}
						title={t("tasks.editor.addLabel")}
					>
						<Icons.plus className="w-4 h-4" />
					</Button>
				</div>
			</Field>

			<Field label={t("tasks.editor.subtasks")}>
				<div className="space-y-2">
					{draft.subtasks.map((s) => (
						<div key={s.id} className="flex items-center gap-2">
							<input
								type="checkbox"
								checked={s.done}
								onChange={() => setSubtask(s.id, { done: !s.done })}
								className="w-4 h-4 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
							/>
							<Input
								value={s.title}
								onChange={(e) => setSubtask(s.id, { title: e.target.value })}
								placeholder={t("tasks.editor.subtaskTitle")}
							/>
							<button
								type="button"
								onClick={() =>
									patch({
										subtasks: draft.subtasks.filter((x) => x.id !== s.id),
									})
								}
								className="text-fgSubtle hover:text-danger transition p-1 shrink-0"
								title={t("tasks.editor.removeSubtask")}
							>
								<Icons.close className="w-3.5 h-3.5" />
							</button>
						</div>
					))}
					<Button
						className="w-full"
						onClick={() =>
							patch({ subtasks: [...draft.subtasks, emptySubtask()] })
						}
					>
						<Icons.plus className="w-3.5 h-3.5" />
						{t("tasks.editor.addSubtask")}
					</Button>
				</div>
			</Field>

			<Field label={t("tasks.editor.notes")}>
				<Textarea
					rows={3}
					value={draft.notes}
					onChange={(e) => patch({ notes: e.target.value })}
					placeholder={t("tasks.editor.notesPlaceholder")}
				/>
			</Field>
		</Modal>
	);
}

/* ------------------------------------------------------------- taxonomy -- */

/** One editable row: name saves on blur or Enter, colour saves immediately. */
function TaxonomyRow({ item, onSave, onRemove, onMove }) {
	const t = useT();
	const [name, setName] = useState(item.name);
	useEffect(() => setName(item.name), [item.name]);

	const commit = () => {
		const next = name.trim();
		if (!next || next === item.name) return setName(item.name);
		onSave({ ...item, name: next });
	};

	return (
		<div className="flex items-center gap-2 bg-surface border border-borderDark rounded-xl px-2.5 py-2">
			<ColorPicker
				value={item.color}
				onChange={(color) => onSave({ ...item, color })}
			/>
			<Input
				value={name}
				onChange={(e) => setName(e.target.value)}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
				className="flex-1"
			/>
			{onMove && (
				<div className="flex items-center shrink-0">
					<button
						type="button"
						onClick={() => onMove(item.id, -1)}
						className="text-fgSubtle hover:text-brand transition p-1"
						title={t("tasks.taxonomy.moreImportant")}
					>
						<Icons.chevron className="w-3.5 h-3.5 rotate-180" />
					</button>
					<button
						type="button"
						onClick={() => onMove(item.id, 1)}
						className="text-fgSubtle hover:text-brand transition p-1"
						title={t("tasks.taxonomy.lessImportant")}
					>
						<Icons.chevron className="w-3.5 h-3.5" />
					</button>
				</div>
			)}
			<button
				type="button"
				onClick={() => onRemove(item.id)}
				className="text-fgSubtle hover:text-danger transition p-1 shrink-0"
				title={t("tasks.row.delete")}
			>
				<Icons.trash className="w-3.5 h-3.5" />
			</button>
		</div>
	);
}

function TaxonomyModal({ open, onClose }) {
	const t = useT();
	const {
		labels,
		priorities,
		saveLabel,
		removeLabel,
		savePriority,
		removePriority,
		reorderPriority,
	} = useTasks();
	const toast = useToast();
	const [labelDraft, setLabelDraft] = useState("");
	const [priorityDraft, setPriorityDraft] = useState("");

	const addLabel = async () => {
		const name = labelDraft.trim();
		if (!name) return;
		await saveLabel(
			emptyLabel({ name, color: COLORS[labels.length % COLORS.length] }),
		);
		setLabelDraft("");
		toast(t("tasks.taxonomy.labelAdded"));
	};

	const addPriority = async () => {
		const name = priorityDraft.trim();
		if (!name) return;
		await savePriority(
			emptyPriority({ name, color: COLORS[priorities.length % COLORS.length] }),
		);
		setPriorityDraft("");
		toast(t("tasks.taxonomy.priorityAdded"));
	};

	return (
		<Modal
			open={open}
			size="lg"
			title={t("tasks.taxonomy.title")}
			onClose={onClose}
			footer={
				<Button variant="primary" onClick={onClose}>
					{t("tasks.taxonomy.done")}
				</Button>
			}
		>
			<p className="text-[11px] text-fgMuted leading-relaxed">
				{t("tasks.taxonomy.intro")}
			</p>

			<div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
				<div className="space-y-2.5">
					<h4 className="text-xs font-bold text-fg flex items-center gap-2">
						<Icons.tag className="w-4 h-4 text-brand" />
						{t("tasks.taxonomy.labels")}
					</h4>
					{labels.map((l) => (
						<TaxonomyRow
							key={l.id}
							item={l}
							onSave={saveLabel}
							onRemove={async (id) => {
								await removeLabel(id);
								toast(t("tasks.taxonomy.labelRemoved"));
							}}
						/>
					))}
					{labels.length === 0 && (
						<p className="text-[11px] text-fgSubtle">
							{t("tasks.taxonomy.listEmpty")}
						</p>
					)}
					<div className="flex items-center gap-2 pt-1">
						<Input
							value={labelDraft}
							onChange={(e) => setLabelDraft(e.target.value)}
							onKeyDown={(e) => e.key === "Enter" && addLabel()}
							placeholder={t("tasks.taxonomy.newLabel")}
						/>
						<Button
							className="p-2.5 shrink-0"
							onClick={addLabel}
							title={t("tasks.taxonomy.add")}
						>
							<Icons.plus className="w-4 h-4" />
						</Button>
					</div>
				</div>

				<div className="space-y-2.5">
					<h4 className="text-xs font-bold text-fg flex items-center gap-2">
						<Icons.filter className="w-4 h-4 text-warn" />
						{t("tasks.taxonomy.priorities")}
					</h4>
					{priorities.map((p) => (
						<TaxonomyRow
							key={p.id}
							item={p}
							onSave={savePriority}
							onMove={reorderPriority}
							onRemove={async (id) => {
								await removePriority(id);
								toast(t("tasks.taxonomy.priorityRemoved"));
							}}
						/>
					))}
					{priorities.length === 0 && (
						<p className="text-[11px] text-fgSubtle">
							{t("tasks.taxonomy.listEmpty")}
						</p>
					)}
					<div className="flex items-center gap-2 pt-1">
						<Input
							value={priorityDraft}
							onChange={(e) => setPriorityDraft(e.target.value)}
							onKeyDown={(e) => e.key === "Enter" && addPriority()}
							placeholder={t("tasks.taxonomy.newPriority")}
						/>
						<Button
							className="p-2.5 shrink-0"
							onClick={addPriority}
							title={t("tasks.taxonomy.add")}
						>
							<Icons.plus className="w-4 h-4" />
						</Button>
					</div>
				</div>
			</div>
		</Modal>
	);
}

function ProjectsModal({ open, onClose }) {
	const t = useT();
	const { projects, tasks, saveProject, removeProject } = useTasks();
	const toast = useToast();
	const [draft, setDraft] = useState(null);

	useEffect(() => {
		if (open) setDraft(null);
	}, [open]);

	const save = async () => {
		if (!draft?.name.trim())
			return toast(t("tasks.projects.nameRequired"), "error");
		const normalized = {
			...draft,
			targetAt: draft.targetDate ? joinDueAt(draft.targetDate, "").dueAt : null,
		};
		delete normalized.targetDate;
		try {
			await saveProject(normalized);
			setDraft(null);
			toast(t("tasks.projects.saved"));
		} catch (error) {
			toast(error.message || t("tasks.projects.saveFailed"), "error");
		}
	};

	return (
		<Modal
			open={open}
			size="lg"
			title={t("tasks.projects.title")}
			onClose={onClose}
			footer={<Button onClick={onClose}>{t("tasks.close")}</Button>}
		>
			<div className="space-y-2">
				{projects.map((project) => {
					const linked = tasks.filter((task) => task.projectId === project.id);
					const done = linked.filter((task) => task.status === "done").length;
					const percent = linked.length
						? Math.round((done / linked.length) * 100)
						: 0;
					return (
						<div
							key={project.id}
							className="bg-canvas border border-borderDark rounded-xl p-3"
						>
							<div className="flex items-center gap-2">
								<span
									className={`w-2.5 h-2.5 rounded-full ${accent(project.color).dot}`}
								/>
								<button
									type="button"
									className="text-xs font-bold text-fgBody flex-1 text-start"
									onClick={() =>
										setDraft({
											...project,
											targetDate: project.targetAt
												? dateInputValue(project.targetAt)
												: "",
										})
									}
								>
									{project.name}
								</button>
								<span className="text-[10px] text-fgMuted">
									{t("tasks.projects.taskCount", {
										done: num(done, true),
										total: num(linked.length, true),
									})}
								</span>
								<button
									type="button"
									onClick={async () => {
										try {
											await removeProject(project.id);
											toast(t("tasks.projects.removed"));
										} catch (error) {
											toast(
												error.message || t("tasks.projects.removeFailed"),
												"error",
											);
										}
									}}
									className="text-fgSubtle hover:text-danger p-1"
									title={t("tasks.projects.remove")}
								>
									<Icons.trash className="w-3.5 h-3.5" />
								</button>
							</div>
							<div className="w-full bg-surface rounded-full h-1 overflow-hidden mt-2">
								<div
									className="bg-emerald-400/70 h-1 rounded-full"
									style={{ width: `${percent}%` }}
								/>
							</div>
							{project.targetAt && (
								<p className="text-[10px] text-fgSubtle mt-1">
									{t("tasks.projects.deadline", {
										date: dateInputValue(project.targetAt),
									})}
								</p>
							)}
							{project.description && (
								<p className="text-[11px] text-fgMuted mt-1 whitespace-pre-wrap">
									{project.description}
								</p>
							)}
						</div>
					);
				})}
				{projects.length === 0 && (
					<p className="text-[11px] text-fgSubtle">
						{t("tasks.projects.none")}
					</p>
				)}
			</div>

			<div className="pt-2 border-t border-borderDark/60 space-y-3">
				<h4 className="text-xs font-bold text-fg">
					{draft
						? t("tasks.projects.editHeading")
						: t("tasks.projects.newHeading")}
				</h4>
				<Field label={t("tasks.projects.name")}>
					<Input
						value={draft?.name ?? ""}
						onChange={(e) =>
							setDraft((current) => ({
								...(current ?? emptyProject()),
								name: e.target.value,
							}))
						}
						placeholder={t("tasks.projects.namePlaceholder")}
					/>
				</Field>
				<Field label={t("tasks.projects.target")}>
					<Input
						type="date"
						dir="ltr"
						value={draft?.targetDate ?? ""}
						onChange={(e) =>
							setDraft((current) => ({
								...(current ?? emptyProject()),
								targetDate: e.target.value,
							}))
						}
					/>
				</Field>
				<Field label={t("tasks.projects.description")}>
					<Textarea
						rows={2}
						value={draft?.description ?? ""}
						onChange={(e) =>
							setDraft((current) => ({
								...(current ?? emptyProject()),
								description: e.target.value,
							}))
						}
						placeholder={t("tasks.projects.descriptionPlaceholder")}
					/>
				</Field>
				<div className="flex items-center justify-between">
					<ColorPicker
						value={draft?.color ?? "emerald"}
						onChange={(color) =>
							setDraft((current) => ({ ...(current ?? emptyProject()), color }))
						}
					/>
					<div className="flex gap-2">
						{draft && (
							<Button onClick={() => setDraft(null)}>
								{t("tasks.projects.cancelEdit")}
							</Button>
						)}
						<Button variant="primary" onClick={save}>
							<Icons.plus className="w-3.5 h-3.5" />
							{draft && projects.some((project) => project.id === draft.id)
								? t("tasks.projects.saveChanges")
								: t("tasks.projects.add")}
						</Button>
					</div>
				</div>
			</div>
		</Modal>
	);
}

/* --------------------------------------------------------------- export -- */

function ExportModal({ open, onClose }) {
	const t = useT();
	const { snapshot, importJson } = useTasks();
	const toast = useToast();
	const fileRef = useRef(null);
	const [busy, setBusy] = useState(false);

	const save = (kind) => {
		const data = snapshot();
		const stamp = fileStamp();
		if (kind === "json")
			downloadText(`tasks-${stamp}.json`, toJsonExport(data));
		else if (kind === "csv")
			downloadText(`tasks-${stamp}.csv`, toCsvExport(data));
		else downloadText(`tasks-${stamp}.md`, toMarkdownExport(data));
		toast(t("tasks.export.created"));
	};

	const pick = (e) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		const reader = new FileReader();
		reader.onload = async () => {
			setBusy(true);
			try {
				const counts = await importJson(String(reader.result));
				toast(
					t("tasks.export.imported", {
						count: counts.tasks,
						n: toFa(counts.tasks),
					}),
				);
				onClose();
			} catch (err) {
				toast(err.message, "error");
			} finally {
				setBusy(false);
			}
		};
		reader.onerror = () => toast(t("tasks.export.readFailed"), "error");
		reader.readAsText(file);
	};

	const ROWS = [
		{
			kind: "json",
			title: "JSON",
			hint: t("tasks.export.jsonHint"),
		},
		{
			kind: "csv",
			title: "CSV",
			hint: t("tasks.export.csvHint"),
		},
		{
			kind: "md",
			title: "Markdown",
			hint: t("tasks.export.mdHint"),
		},
	];

	return (
		<Modal
			open={open}
			title={t("tasks.export.title")}
			onClose={onClose}
			footer={<Button onClick={onClose}>{t("tasks.close")}</Button>}
		>
			<div className="space-y-2">
				{ROWS.map((r) => (
					<div
						key={r.kind}
						className="flex items-center justify-between gap-3 bg-canvas border border-borderDark rounded-xl px-3 py-2.5"
					>
						<div className="min-w-0">
							<p className="text-xs font-bold text-fgBody">{r.title}</p>
							<p className="text-[11px] text-fgMuted mt-0.5">{r.hint}</p>
						</div>
						<Button className="shrink-0" onClick={() => save(r.kind)}>
							<Icons.download className="w-3.5 h-3.5" />
							{t("tasks.export.download")}
						</Button>
					</div>
				))}
			</div>

			<div className="pt-2 space-y-2">
				<Button
					className="w-full"
					disabled={busy}
					onClick={() => fileRef.current?.click()}
				>
					<Icons.upload className="w-3.5 h-3.5" />
					{busy ? t("tasks.export.reading") : t("tasks.export.importJson")}
				</Button>
				<input
					ref={fileRef}
					type="file"
					accept=".json,application/json"
					className="hidden"
					onChange={pick}
				/>
				<p className="text-[11px] text-fgSubtle leading-relaxed">
					{t("tasks.export.importNote")}
				</p>
			</div>
		</Modal>
	);
}

/* ------------------------------------------------------------------ card -- */

export default function TasksCard({ className = "" }) {
	const t = useT();
	const { state, setSettings } = useStore();
	const {
		tasks,
		labels,
		priorities,
		projects,
		stats,
		ready,
		createTask,
		clearDone,
		reorderTasks,
	} = useTasks();
	const toast = useToast();
	const fa = state.settings.faDigits;
	// The view lives in settings, not in local state: the Focus tab reads it too, to
	// decide whether the Pomodoro card keeps its own column or docks itself.
	const view = isView(state.settings.tasksView)
		? state.settings.tasksView
		: "list";

	const [filters, setFilters] = useState(emptyFilters);
	const [sort, setSort] = useState("priority");
	const [showFilters, setShowFilters] = useState(false);
	const [editing, setEditing] = useState(null);
	const [taxonomyOpen, setTaxonomyOpen] = useState(false);
	const [projectsOpen, setProjectsOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [quick, setQuick] = useState("");

	const labelMap = useMemo(
		() => new Map(labels.map((l) => [l.id, l])),
		[labels],
	);
	const priorityMap = useMemo(
		() => new Map(priorities.map((p) => [p.id, p])),
		[priorities],
	);
	const projectMap = useMemo(
		() => new Map(projects.map((p) => [p.id, p])),
		[projects],
	);

	const visible = useMemo(
		() => sortTasks(filterTasks(tasks, filters), sort, priorities),
		[tasks, filters, sort, priorities],
	);

	/* Drag-to-reorder writes through to the manual order, so a drag under a
	   derived sort would snap straight back; the handlers are wired only in
	   the manual sort. Done tasks always sink to the bottom, so they stay out of it. */
	const dragId = useRef(null);
	const [draggingId, setDraggingId] = useState(null);
	const manual = sort === "manual";

	const onDragEnter = (id) => {
		const from = dragId.current;
		if (!manual || !from || from === id) return;
		reorderTasks(from, id, visible);
	};

	const dragProps = (task) =>
		manual && task.status !== "done"
			? {
					draggable: true,
					dragging: draggingId === task.id,
					onDragStart: () => {
						dragId.current = task.id;
						setDraggingId(task.id);
					},
					onDragEnter: () => onDragEnter(task.id),
					onDragEnd: () => {
						dragId.current = null;
						setDraggingId(null);
					},
				}
			: null;

	const activeCount = activeFilterCount(filters);
	const patchFilters = (fields) => setFilters((f) => ({ ...f, ...fields }));
	const toggleIn = (list, id) =>
		list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

	const addQuick = async () => {
		const title = quick.trim();
		if (!title) return;
		await createTask(title);
		setQuick("");
		toast(t("tasks.card.added"));
	};

	return (
		<Card className={`p-6 lg:p-7 space-y-4 flex flex-col ${className}`}>
			<CardHead
				icon="✓"
				className="shrink-0"
				title={t("tasks.card.title")}
				subtitle={t("tasks.card.subtitle")}
				aside={
					<div className="flex items-center gap-2 shrink-0">
						<Button
							className="px-2.5 py-1.5"
							onClick={() => setProjectsOpen(true)}
							title={t("tasks.card.manageProjects")}
						>
							<Icons.grid className="w-3.5 h-3.5" />
						</Button>
						<Button
							className="px-2.5 py-1.5"
							onClick={() => setTaxonomyOpen(true)}
							title={t("tasks.card.manageTaxonomy")}
						>
							<Icons.tag className="w-3.5 h-3.5" />
						</Button>
						<Button
							className="px-2.5 py-1.5"
							onClick={() => setExportOpen(true)}
							title={t("tasks.card.exportImport")}
						>
							<Icons.download className="w-3.5 h-3.5" />
						</Button>
						<Button
							variant="primary"
							className="px-2.5 py-1.5"
							onClick={() => setEditing({ ...emptyTask(), isNew: true })}
							title={t("tasks.card.newTask")}
						>
							<Icons.plus className="w-3.5 h-3.5" />
						</Button>
					</div>
				}
			/>

			{/* Counts first: what is late, what is due today, how much is left. */}
			<div className="flex items-center flex-wrap gap-1.5 shrink-0">
				<span className="text-[10px] px-2 py-0.5 rounded-full border bg-canvas border-borderDark text-fgMuted ">
					{t("tasks.card.statOpen", { n: num(stats.open, fa) })}
				</span>
				{stats.overdue > 0 && (
					<span
						className={`text-[10px] px-2 py-0.5 rounded-full border  ${accent("rose").pill}`}
					>
						{t("tasks.card.statOverdue", { n: num(stats.overdue, fa) })}
					</span>
				)}
				{stats.today > 0 && (
					<span
						className={`text-[10px] px-2 py-0.5 rounded-full border  ${accent("amber").pill}`}
					>
						{t("tasks.card.statToday", { n: num(stats.today, fa) })}
					</span>
				)}
				<span
					className={`text-[10px] px-2 py-0.5 rounded-full border  ${accent("emerald").pill}`}
				>
					{t("tasks.card.statDone", { n: num(stats.done, fa) })}
				</span>
				{stats.done > 0 && (
					<button
						type="button"
						onClick={async () => {
							const n = await clearDone();
							toast(t("tasks.card.cleared", { count: n, n: num(n, fa) }));
						}}
						className="text-[10px] text-fgSubtle hover:text-danger transition"
					>
						{t("tasks.card.clearDone")}
					</button>
				)}
			</div>

			<div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden shrink-0">
				<div
					className="bg-gradient-to-r rtl:bg-gradient-to-l from-emerald-400 to-cyan-400 h-1.5 rounded-full transition-all duration-300"
					style={{ width: `${stats.pct}%` }}
				/>
			</div>

			<div className="flex items-center gap-2 flex-wrap shrink-0">
				<Segmented
					options={VIEWS}
					value={view}
					onChange={(tasksView) => setSettings({ tasksView })}
					className="shrink-0"
				/>
				<div className="flex-1 min-w-[10rem]">
					<Input
						value={filters.text}
						onChange={(e) => patchFilters({ text: e.target.value })}
						placeholder={t("tasks.card.search")}
					/>
				</div>
				<Segmented
					options={SORTS}
					value={sort}
					onChange={setSort}
					className="shrink-0"
				/>
				<Button
					className="px-2.5 py-2 shrink-0"
					onClick={() => setShowFilters((v) => !v)}
					title={t("tasks.card.filters")}
				>
					<Icons.filter className="w-3.5 h-3.5" />
					{activeCount > 0 && (
						<span className="  text-brand">{num(activeCount, fa)}</span>
					)}
				</Button>
			</div>

			{showFilters && (
				<div className="space-y-3 bg-canvas border border-borderDark rounded-2xl p-3.5 shrink-0">
					<div className="flex items-center justify-between gap-3 flex-wrap">
						<Segmented
							options={STATUS_FILTERS}
							value={filters.status}
							onChange={(status) => patchFilters({ status })}
						/>
						<Segmented
							options={DUE_FILTERS}
							value={filters.due}
							onChange={(due) => patchFilters({ due })}
						/>
						{activeCount > 0 && (
							<button
								type="button"
								onClick={() => setFilters(emptyFilters())}
								className="text-[11px] text-fgSubtle hover:text-danger transition"
							>
								{t("tasks.card.clearFilters")}
							</button>
						)}
					</div>

					{priorities.length > 0 && (
						<div className="flex items-center flex-wrap gap-1.5">
							<span className="text-[10px] text-fgSubtle me-1">
								{t("tasks.card.filterPriority")}
							</span>
							{priorities.map((p) => (
								<Chip
									key={p.id}
									tone={p.color}
									on={filters.priorityIds.includes(p.id)}
									onClick={() =>
										patchFilters({
											priorityIds: toggleIn(filters.priorityIds, p.id),
										})
									}
								>
									{p.name}
								</Chip>
							))}
						</div>
					)}

					{labels.length > 0 && (
						<div className="flex items-center flex-wrap gap-1.5">
							<span className="text-[10px] text-fgSubtle me-1">
								{t("tasks.card.filterLabel")}
							</span>
							{labels.map((l) => (
								<Chip
									key={l.id}
									tone={l.color}
									on={filters.labelIds.includes(l.id)}
									onClick={() =>
										patchFilters({ labelIds: toggleIn(filters.labelIds, l.id) })
									}
								>
									{l.name}
								</Chip>
							))}
						</div>
					)}

					{projects.length > 0 && (
						<div className="flex items-center flex-wrap gap-1.5">
							<span className="text-[10px] text-fgSubtle me-1">
								{t("tasks.card.filterProject")}
							</span>
							{projects.map((project) => (
								<Chip
									key={project.id}
									tone={project.color}
									on={filters.projectIds.includes(project.id)}
									onClick={() =>
										patchFilters({
											projectIds: toggleIn(filters.projectIds, project.id),
										})
									}
								>
									{project.name}
								</Chip>
							))}
						</div>
					)}
				</div>
			)}

			{/* The only part of the card that grows: on desktop the page gives the
          card a fixed height, so the list — or the board's columns — take what
          is left and scroll inside themselves. */}
			{view === "board" ? (
				<KanbanBoard
					tasks={visible}
					labelMap={labelMap}
					priorityMap={priorityMap}
					projectMap={projectMap}
					fa={fa}
					manual={manual}
					onEdit={setEditing}
					onQuickAdd={async (title, stage) => {
						await createTask({ title, stage });
						toast(t("tasks.card.added"));
					}}
				/>
			) : (
				<div className="space-y-2.5 flex-1 min-h-0 max-h-[32rem] lg:max-h-none overflow-y-auto ps-1">
					{visible.map((task) => (
						<TaskRow
							key={task.id}
							task={task}
							labelMap={labelMap}
							priorityMap={priorityMap}
							projectMap={projectMap}
							fa={fa}
							onEdit={setEditing}
							{...dragProps(task)}
						/>
					))}
					{ready && visible.length === 0 && (
						<p className="text-xs text-fgSubtle text-center py-8">
							{tasks.length === 0
								? t("tasks.card.emptyNone")
								: t("tasks.card.emptyFiltered")}
						</p>
					)}
					{!ready && (
						<p className="text-xs text-fgSubtle text-center py-8">
							{t("tasks.card.loading")}
						</p>
					)}
				</div>
			)}

			<div className="flex items-center gap-2 pt-3 border-t border-borderDark/50 shrink-0">
				<Input
					value={quick}
					onChange={(e) => setQuick(e.target.value)}
					onKeyDown={(e) => e.key === "Enter" && addQuick()}
					placeholder={t("tasks.card.quickAdd")}
				/>
				<Button
					variant="primary"
					className="p-2.5 shrink-0"
					onClick={addQuick}
					title={t("tasks.taxonomy.add")}
				>
					<Icons.plus className="w-4 h-4" />
				</Button>
			</div>

			<TaskEditor task={editing} onClose={() => setEditing(null)} />
			<ProjectsModal
				open={projectsOpen}
				onClose={() => setProjectsOpen(false)}
			/>
			<TaxonomyModal
				open={taxonomyOpen}
				onClose={() => setTaxonomyOpen(false)}
			/>
			<ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
		</Card>
	);
}
