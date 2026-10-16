import { useCallback, useEffect, useRef, useState } from "react";
import { notify } from "../lib/browser";
import { mmss, toFa } from "../lib/datetime";
import { useStore } from "../store";
import { useTasks } from "../tasks";
import Notes from "./Notes";
import TasksCard from "./Tasks";
import { Button, Card, Icons, useToast } from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* -------------------------------------------------------------- pomodoro -- */

const MODES = [
	{ key: "focus", label: "تمرکز", badge: "Deep Work" },
	{ key: "short", label: "استراحت کوتاه", badge: "Short Break" },
	{ key: "long", label: "استراحت طولانی", badge: "Long Break" },
];

function Pomodoro() {
	const { state, update } = useStore();
	const { tasks, recordFocusSession } = useTasks();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const durations = state.settings.pomodoro;
	const activeTask = tasks.find(
		(task) => task.id === state.settings.focusTaskId && task.status === "open",
	);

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

	const [mode, setMode] = useState("focus");
	const [left, setLeft] = useState(durations.focus * 60);
	const [running, setRunning] = useState(false);
	const deadline = useRef(null);

	const total = (durations[mode] ?? 25) * 60;

	// Reset whenever the configured length for the active mode changes.
	useEffect(() => {
		if (!running) setLeft(total);
	}, [total, running]);

	const finish = useCallback(() => {
		setRunning(false);
		deadline.current = null;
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
					toast(error.message || "ثبت زمان تسک ناموفق بود", "error");
				});
			}
		}
		const msg = isFocus
			? "جلسه تمرکز تمام شد! زمان استراحت است ☕"
			: "استراحت تمام شد، برگرد به کد 💻";
		toast(msg);
		notify("DevTab", msg);
	}, [mode, durations.focus, update, toast, activeTask, recordFocusSession]);

	// Tick off a wall-clock deadline so a throttled background tab stays accurate.
	useEffect(() => {
		if (!running) return;
		const id = setInterval(() => {
			const remaining = Math.round((deadline.current - Date.now()) / 1000);
			if (remaining <= 0) finish();
			else setLeft(remaining);
		}, 250);
		return () => clearInterval(id);
	}, [running, finish]);

	const toggle = () => {
		if (running) {
			setRunning(false);
			deadline.current = null;
		} else {
			const start = left > 0 ? left : total;
			setLeft(start);
			deadline.current = Date.now() + start * 1000;
			setRunning(true);
		}
	};

	const reset = () => {
		setRunning(false);
		deadline.current = null;
		setLeft(total);
	};

	const pick = (key) => {
		setMode(key);
		setRunning(false);
		deadline.current = null;
		setLeft((durations[key] ?? 25) * 60);
	};

	const progress = total > 0 ? ((total - left) / total) * 100 : 0;
	const current = MODES.find((m) => m.key === mode);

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

	return (
		<Card className="p-6 lg:p-7 flex flex-col justify-between relative overflow-hidden z-10 shrink-0">
			<div className="absolute -top-24 -left-24 w-72 h-72 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
			<div className="space-y-4 relative z-10">
				<div className="flex items-center justify-between pb-3 border-b border-borderDark/60">
					<div className="flex items-center gap-2">
						<span
							className={`w-2.5 h-2.5 rounded-full bg-amber-400 ${running ? "animate-pulse" : ""}`}
						/>
						<span className="text-xs font-bold text-fgBody">
							تایمر پومودورو — {current.label}
						</span>
					</div>
					<span className="text-[10px] bg-amber-500/10 text-warn border border-amber-500/30  px-2 py-0.5 rounded-full">
						{current.badge}
					</span>
				</div>

				<div className="text-center py-2">
					<div className="  text-5xl sm:text-6xl font-black text-warn tracking-wider tabular-nums">
						{mmss(left)}
					</div>
					<span className="text-xs text-fgMuted mt-1 block">
						{num(state.stats.pomodoroSessions, fa)} جلسه کامل‌شده •{" "}
						{num(state.stats.focusMinutes, fa)} دقیقه تمرکز
					</span>
				</div>

				<label className="block space-y-1.5">
					<span className="block text-[11px] text-fgMuted">تسک این جلسه</span>
					<select
						value={activeTask?.id ?? ""}
						disabled={running}
						onChange={(e) => chooseTask(e.target.value)}
						className="w-full bg-canvas border border-borderDark text-xs text-fg rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
					>
						<option value="">بدون اتصال به تسک</option>
						{tasks
							.filter((task) => task.status === "open")
							.map((task) => (
								<option key={task.id} value={task.id}>
									{task.title}
								</option>
							))}
					</select>
				</label>

				<div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden">
					<div
						className="bg-gradient-to-l from-amber-400 to-emerald-400 h-1.5 rounded-full transition-all duration-300"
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
							{num(durations[m.key], fa)} د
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
						{running ? "توقف موقت" : left === total ? "شروع تمرکز" : "ادامه"}
					</span>
				</Button>
				<Button className="px-4 py-2.5" onClick={reset}>
					بازنشانی
				</Button>
			</div>
		</Card>
	);
}

/* ------------------------------------------------------------------ tab -- */

export default function Focus() {
	return (
		// On desktop the two columns share one fixed, viewport-tall row: the timer
		// keeps its natural height and the note fills what is left beside the task
		// list, so both columns end level and the long lists scroll inside their
		// own card instead of stretching the page. Below `lg` the row height is
		// dropped and the stacks grow naturally.
		<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 fade-in lg:h-[calc(100vh-9rem)] lg:min-h-[34rem]">
			<div className="lg:col-span-5 flex flex-col gap-6 min-h-0">
				<Pomodoro />
				<Notes className="flex-1 min-h-0 focus-dim" />
			</div>
			{/* Minimal mode (تنظیمات) dims both of these; only the timer stays lit. */}
			<TasksCard className="lg:col-span-7 focus-dim min-h-0" />
		</div>
	);
}
