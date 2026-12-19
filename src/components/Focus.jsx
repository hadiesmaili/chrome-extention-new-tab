import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/react";
import { notify } from "../lib/browser";
import { mmss, toFa } from "../lib/datetime";
import { isView } from "../lib/tasks";
import { useStore } from "../store";
import { useTasks } from "../tasks";
import TasksCard from "./Tasks";
import { Button, Card, Icons, Select, useToast } from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* -------------------------------------------------------------- pomodoro -- */

const MODES = [
	{ key: "focus", labelKey: "focus.modes.focus" },
	{ key: "short", labelKey: "focus.modes.short" },
	{ key: "long", labelKey: "focus.modes.long" },
];

/**
 * The timer, in one of two shapes.
 *
 * As a card it owns a column of the page. Docked, it shrinks to a pill in the
 * corner that expands into the same controls as a floating panel — which is
 * what the kanban board needs, since a board wants the whole width.
 *
 * Both shapes are one component rather than two: the countdown effect must run
 * exactly once, and `finish` counts a session, so a second mounted copy would
 * count every session twice.
 */
function Pomodoro({ docked, onDock, onUndock }) {
	const t = useT();
	const { state, update } = useStore();
	const { tasks, recordFocusSession } = useTasks();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const durations = state.settings.pomodoro;
	const activeTask = tasks.find(
		(task) => task.id === state.settings.focusTaskId && task.status === "open",
	);

	// Whether the docked pill is showing its floating panel. Putting the dock
	// away closes the panel, so coming back to it starts collapsed.
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (!docked) setOpen(false);
	}, [docked]);

	const chooseTask = useCallback(
		(id) =>
			update((prev) => ({
				...prev,
				settings: { ...prev.settings, focusTaskId: id || null },
			})),
		[update],
	);

	useEffect(() => {
		const selectedId = state.settings.focusTaskId;
		if (
			selectedId &&
			!tasks.some((task) => task.id === selectedId && task.status === "open")
		) {
			chooseTask("");
		}
	}, [chooseTask, state.settings.focusTaskId, tasks]);

	// Switching tabs unmounts this card, so the timer lives in the store rather
	// than in local state: `endsAt` is an absolute epoch, which both survives the
	// remount and keeps a throttled background tab accurate. Only `left` — the
	// countdown itself — is local, recomputed from `endsAt` on every tick and on
	// every remount, so a running timer never writes to storage four times a
	// second.
	const timer = state.timer;
	const mode = timer.mode;
	const running = timer.endsAt != null;
	const total = (durations[mode] ?? 25) * 60;

	const remaining = useCallback(
		() =>
			timer.endsAt != null
				? Math.max(0, Math.round((timer.endsAt - Date.now()) / 1000))
				: (timer.left ?? total),
		[timer.endsAt, timer.left, total],
	);

	const [left, setLeft] = useState(remaining);

	const setTimer = useCallback(
		(next) =>
			update((prev) => ({ ...prev, timer: { ...prev.timer, ...next } })),
		[update],
	);

	// Re-sync on mount and whenever the stored timer changes: a remount, a mode
	// switch, or a change to the configured length for the paused mode.
	useEffect(() => {
		setLeft(remaining());
	}, [remaining]);

	const finish = useCallback(() => {
		setTimer({ endsAt: null, left: 0 });
		setLeft(0);
		const isFocus = mode === "focus";
		if (isFocus) {
			update((prev) => ({
				...prev,
				stats: {
					...prev.stats,
					pomodoroSessions: prev.stats.pomodoroSessions + 1,
					focusMinutes: prev.stats.focusMinutes + durations.focus,
					lastSessionAt: Date.now(),
				},
			}));
			if (activeTask) {
				recordFocusSession(activeTask.id, durations.focus).catch((error) => {
					toast(error.message || t("focus.errors.recordFailed"), "error");
				});
			}
		}
		const msg = isFocus
			? t("focus.notify.focusDone")
			: t("focus.notify.breakDone");
		toast(msg);
		notify("DevTab", msg);
	}, [
		mode,
		durations.focus,
		update,
		setTimer,
		toast,
		activeTask,
		recordFocusSession,
		t,
	]);

	// Tick off a wall-clock deadline so a throttled background tab stays accurate.
	useEffect(() => {
		if (!running) return;
		const id = setInterval(() => {
			const secondsLeft = Math.round((timer.endsAt - Date.now()) / 1000);
			if (secondsLeft <= 0) finish();
			else setLeft(secondsLeft);
		}, 250);
		return () => clearInterval(id);
	}, [running, timer.endsAt, finish]);

	const toggle = () => {
		if (running) {
			// Freeze the countdown where it stands, so resuming picks it back up.
			setTimer({ endsAt: null, left });
		} else {
			const start = left > 0 ? left : total;
			setLeft(start);
			setTimer({ endsAt: Date.now() + start * 1000, left: start });
		}
	};

	const reset = () => {
		setLeft(total);
		setTimer({ endsAt: null, left: null });
	};

	const pick = (key) => {
		setLeft((durations[key] ?? 25) * 60);
		setTimer({ mode: key, endsAt: null, left: null });
	};

	const progress = total > 0 ? ((total - left) / total) * 100 : 0;
	const current = MODES.find((m) => m.key === mode);
	const currentLabel = t(current.labelKey);

	// Focus mode dims the rest of the page while the timer runs — in any mode,
	// so a break is as undisturbed as a focus session.
	useEffect(() => {
		const on = state.settings.focusMode && running;
		document.body.dataset.focus = on ? "on" : "off";
		// `pointer-events: none` stops clicks but not keystrokes, so a caret left
		// inside a dimmed card (the note editor, a task field) would keep taking
		// input it no longer shows. Drop it; the note flushes its save on blur.
		if (on) {
			const el = document.activeElement;
			if (el && el !== document.body && el.closest?.(".focus-dim")) el.blur();
		}
		return () => {
			document.body.dataset.focus = "off";
		};
	}, [state.settings.focusMode, running]);

	/* The controls, identical in the column card and in the floating panel;
	   `actions` is the only difference — which corner button each one offers. */
	const controls = (actions) => (
		<>
			<div className="space-y-4 relative z-10">
				<div className="flex items-center justify-between gap-2 pb-3 border-b border-borderDark/60">
					<div className="flex items-center gap-2 min-w-0">
						<span
							className={`w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0 ${running ? "animate-pulse" : ""}`}
						/>
						<span className="text-xs font-bold text-fgBody truncate">
							{t("focus.timerTitle", { mode: currentLabel })}
						</span>
					</div>
					{actions}
				</div>

				<div className="text-center py-2">
					<div className="  text-5xl sm:text-6xl font-black text-warn tracking-wider tabular-nums">
						{mmss(left)}
					</div>
					<span className="text-xs text-fgMuted mt-1 block">
						{t("focus.sessionsDone", {
							count: state.stats.pomodoroSessions,
							n: num(state.stats.pomodoroSessions, fa),
						})}{" "}
						•{" "}
						{t("focus.focusMinutes", {
							count: state.stats.focusMinutes,
							n: num(state.stats.focusMinutes, fa),
						})}
					</span>
				</div>

				<label className="block space-y-1.5">
					<span className="block text-[11px] text-fgMuted">
						{t("focus.sessionTask")}
					</span>
					<Select
						value={activeTask?.id ?? ""}
						disabled={running}
						onChange={(e) => chooseTask(e.target.value)}
					>
						<option value="">{t("focus.noTask")}</option>
						{tasks
							.filter((task) => task.status === "open")
							.map((task) => (
								<option key={task.id} value={task.id}>
									{task.title}
								</option>
							))}
					</Select>
				</label>

				<div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden">
					<div
						className="bg-gradient-to-r rtl:bg-gradient-to-l from-amber-400 to-emerald-400 h-1.5 rounded-full transition-all duration-300"
						style={{ width: `${progress}%` }}
					/>
				</div>

				<div className="grid grid-cols-3 gap-2 pt-1 text-xs">
					{MODES.map((m) => (
						<button
							key={m.key}
							type="button"
							onClick={() => pick(m.key)}
							className={`py-1.5 px-2 rounded-xl border text-center font-medium transition ${
								mode === m.key
									? "bg-amber-500/15 border-amber-500/40 text-warnSoft"
									: "bg-surface border-borderDark text-fgBody hover:bg-elevated"
							}`}
						>
							{t("focus.minutesShort", { n: num(durations[m.key], fa) })}
						</button>
					))}
				</div>
			</div>

			<div className="flex items-center gap-2 pt-4 border-t border-borderDark/50 mt-4 relative z-10">
				<Button variant="primary" className="flex-1 py-2.5" onClick={toggle}>
					{running ? (
						<Icons.pause className="w-3.5 h-3.5" />
					) : (
						<Icons.play className="w-3.5 h-3.5" />
					)}
					<span>
						{running
							? t("focus.pause")
							: left === total
								? t("focus.start")
								: t("focus.resume")}
					</span>
				</Button>
				<Button className="px-4 py-2.5" onClick={reset}>
					{t("focus.reset")}
				</Button>
			</div>
		</>
	);

	if (!docked) {
		return (
			<Card className="p-6 lg:p-7 flex flex-col justify-between relative overflow-hidden z-10 shrink-0 fade-in">
				<div className="absolute -top-24 -left-24 w-72 h-72 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
				{controls(
					onDock && (
						<button
							type="button"
							onClick={onDock}
							className="text-fgSubtle hover:text-brand transition p-1 shrink-0"
							title={t("focus.dock")}
						>
							<Icons.collapse className="w-3.5 h-3.5" />
						</button>
					),
				)}
			</Card>
		);
	}

	// Through a portal, like the modals: the page's `fade-in` keeps a transform
	// on the tab wrapper even once it has finished, and a transformed ancestor
	// is what `position: fixed` resolves against — so a dock rendered in place
	// would hang off the grid instead of off the viewport. Being outside the
	// tab also keeps it clear of `.focus-dim`.
	return createPortal(
		// One fixed stack in the bottom corner: the pill in flow, the panel
		// absolutely placed above it. The panel is pinned to the inline start
		// edge rather than laid out by a flex column, whose cross-axis start
		// flips with the writing direction. Below the toast (z-60) and the modals
		// (z-70), above the page.
		<div className="fixed bottom-4 start-4 z-[55] print:hidden">
			{open && (
				<div className="dock-pop absolute bottom-full start-0 mb-2 w-[19rem] max-w-[calc(100vw-2rem)] glass-card rounded-3xl shadow-bento p-4 flex flex-col">
					{controls(
						<div className="flex items-center shrink-0">
							{onUndock && (
								<button
									type="button"
									onClick={onUndock}
									className="text-fgSubtle hover:text-brand transition p-1"
									title={t("focus.undock")}
								>
									<Icons.expand className="w-3.5 h-3.5" />
								</button>
							)}
							<button
								type="button"
								onClick={() => setOpen(false)}
								className="text-fgSubtle hover:text-fg transition p-1"
								title={t("focus.close")}
							>
								<Icons.close className="w-3.5 h-3.5" />
							</button>
						</div>,
					)}
				</div>
			)}

			<div className="dock-in w-fit flex items-center gap-1 glass-card rounded-full shadow-bento ps-2.5 pe-1.5 py-1.5">
				<button
					type="button"
					onClick={() => setOpen((v) => !v)}
					aria-expanded={open}
					className="flex items-center gap-2 pe-1"
					title={t("focus.openControls", { mode: currentLabel })}
				>
					<span
						className={`w-2 h-2 rounded-full bg-amber-400 shrink-0 ${running ? "animate-pulse" : ""}`}
					/>
					<span className="text-sm font-black text-warn tabular-nums tracking-wide">
						{mmss(left)}
					</span>
				</button>
				<button
					type="button"
					onClick={toggle}
					className="w-7 h-7 rounded-full bg-primary hover:bg-primaryHover text-onPrimary flex items-center justify-center transition shrink-0"
					title={running ? t("focus.pause") : t("focus.startShort")}
				>
					{running ? (
						<Icons.pause className="w-3 h-3" />
					) : (
						<Icons.play className="w-3 h-3" />
					)}
				</button>
			</div>
		</div>,
		document.body,
	);
}

/* ------------------------------------------------------------------ tab -- */

export default function Focus() {
	const { state, setSettings } = useStore();
	const board =
		(isView(state.settings.tasksView) ? state.settings.tasksView : "list") ===
		"board";
	// The board takes the full width, so there is no column left to hold the
	// timer: it docks itself, and the collapse button it would offer instead
	// has nowhere to put it back to.
	const docked = board || state.settings.pomodoroDocked;

	return (
		// On desktop the two columns share one fixed, viewport-tall row, so the
		// task list scrolls inside its own card instead of stretching the page and
		// both columns end level. Below `lg` the row height is dropped and the
		// stacks grow naturally.
		//
		// The scratchpad that used to sit under the timer now has its own
		// Notes tab, so the timer is alone in the side column.
		<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 fade-in lg:h-[calc(100vh-9rem)] lg:min-h-[34rem]">
			{/* Minimal mode (Settings) dims the task list; only the timer stays lit. */}
			<TasksCard
				className={`focus-dim min-h-0 ${docked ? "lg:col-span-12" : "lg:col-span-7"}`}
			/>
			{!docked && (
				<div className="lg:col-span-5 flex flex-col gap-6 min-h-0">
					<Pomodoro
						docked={false}
						onDock={() => setSettings({ pomodoroDocked: true })}
					/>
				</div>
			)}
			{docked && (
				<Pomodoro
					docked
					onUndock={board ? null : () => setSettings({ pomodoroDocked: false })}
				/>
			)}
		</div>
	);
}
