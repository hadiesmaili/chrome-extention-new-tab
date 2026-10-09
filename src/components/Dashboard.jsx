import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  hasPermission,
  LOCALHOST_ORIGINS,
  notify,
  openUrl,
  probePort,
  requestPermission,
} from "../lib/browser";
import {
  clockParts,
  greetingFa,
  mmss,
  persianDate,
  relativeFa,
  timeZoneLabel,
  toFa,
} from "../lib/datetime";
import { nanoId } from "../lib/tools";
import { useStore } from "../store";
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
  useToast,
} from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* ------------------------------------------------------------- hero card -- */

function HeroCard({ onGoTools, onGoBookmarks }) {
  const { state } = useStore();
  const fa = state.settings.faDigits;
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const done = state.tasks.filter((t) => t.done).length;

  return (
    <Card className="flex-1 p-6 lg:p-7 flex flex-col justify-between relative overflow-hidden">
      <div className="absolute -top-24 -right-24 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="space-y-4 relative z-10">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-brand text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>
              {persianDate(now)} • {timeZoneLabel()}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-fgMuted font-mono bg-canvas/60 px-2.5 py-1 rounded-full border border-borderDark">
            <span>تسک‌های امروز:</span>
            <span className="text-brand font-bold">
              {num(done, fa)}/{num(state.tasks.length, fa)}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-4 pt-1">
          <span className="font-mono text-5xl sm:text-6xl font-black text-brand tracking-tight tabular-nums">
            {clockParts(now)}
          </span>
          <span className="text-fgBody text-base sm:text-lg font-medium">
            {greetingFa(now)}، {state.settings.displayName || "برنامه‌نویس"}!
          </span>
        </div>

        <p className="text-xs sm:text-sm text-fgMuted max-w-xl leading-relaxed">
          «کدنویسی تمیز مانند شعری است که ماشین آن را می‌فهمد و انسان از خواندنش
          لذت می‌برد.» تمام ابزارهای لوکال شما آماده و بدون تاخیر هستند.
        </p>
      </div>

      <div className="flex items-center flex-wrap gap-3 pt-6 border-t border-borderDark/50 mt-6 relative z-10">
        <Button
          variant="amber"
          className="px-5 py-2.5 rounded-full text-xs sm:text-sm"
          onClick={onGoTools}
        >
          <span>ورود به ابزارهای فوری</span>
          <Icons.arrow className="w-4 h-4 " />
        </Button>
        <Button
          className="px-4 py-2.5 rounded-full text-xs sm:text-sm"
          onClick={onGoBookmarks}
        >
          مشاهده تب‌ها و بوکمارک‌ها
        </Button>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------- pomodoro -- */

const MODES = [
  { key: "focus", label: "تمرکز", badge: "Deep Work" },
  { key: "short", label: "استراحت کوتاه", badge: "Short Break" },
  { key: "long", label: "استراحت طولانی", badge: "Long Break" },
];

function Pomodoro() {
  const { state, update } = useStore();
  const toast = useToast();
  const fa = state.settings.faDigits;
  const durations = state.settings.pomodoro;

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
    }
    const msg = isFocus
      ? "جلسه تمرکز تمام شد! زمان استراحت است ☕"
      : "استراحت تمام شد، برگرد به کد 💻";
    toast(msg);
    notify("DevTab", msg);
  }, [mode, durations.focus, update, toast]);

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

  // Focus mode dims the rest of the page while a focus session is running.
  useEffect(() => {
    const on = state.settings.focusMode && running && mode === "focus";
    document.body.dataset.focus = on ? "on" : "off";
    return () => {
      document.body.dataset.focus = "off";
    };
  }, [state.settings.focusMode, running, mode]);

  return (
    <Card className="lg:col-span-5 p-6 lg:p-7 flex flex-col justify-between relative overflow-hidden z-10">
      <div className="space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-borderDark/60">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full bg-amber-400 ${running ? "animate-pulse" : ""}`}
            />
            <span className="text-xs font-bold text-fgBody">
              تایمر پومودورو — {current.label}
            </span>
          </div>
          <span className="text-[10px] bg-amber-500/10 text-warn border border-amber-500/30 font-mono px-2 py-0.5 rounded-full">
            {current.badge}
          </span>
        </div>

        <div className="text-center py-2">
          <div className="font-mono text-5xl sm:text-6xl font-black text-warn tracking-wider tabular-nums">
            {mmss(left)}
          </div>
          <span className="text-xs text-fgMuted mt-1 block">
            {num(state.stats.pomodoroSessions, fa)} جلسه کامل‌شده •{" "}
            {num(state.stats.focusMinutes, fa)} دقیقه تمرکز
          </span>
        </div>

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

      <div className="flex items-center gap-2 pt-4 border-t border-borderDark/50 mt-4">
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

/* ----------------------------------------------------------------- ports -- */

const emptyPort = () => ({
  id: nanoId(),
  label: "",
  url: "http://localhost:3000",
  accent: "emerald",
});

function PortsCard() {
  const { state, update } = useStore();
  const toast = useToast();
  const fa = state.settings.faDigits;
  const [health, setHealth] = useState({});
  const [checking, setChecking] = useState(false);
  const [granted, setGranted] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    hasPermission({ origins: LOCALHOST_ORIGINS }).then(setGranted);
  }, []);

  const checkAll = useCallback(async (ports) => {
    setChecking(true);
    const results = await Promise.all(
      ports.map(async (p) => [
        p.id,
        { ...(await probePort(p.url)), at: Date.now() },
      ]),
    );
    setHealth(Object.fromEntries(results));
    setChecking(false);
  }, []);

  useEffect(() => {
    if (granted && state.settings.autoProbePorts) checkAll(state.ports);
    // Only on mount / permission change — manual refresh covers the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [granted, state.settings.autoProbePorts]);

  const grant = async () => {
    const ok = await requestPermission({ origins: LOCALHOST_ORIGINS });
    setGranted(ok);
    if (ok) {
      toast("دسترسی به localhost داده شد");
      checkAll(state.ports);
    } else toast("دسترسی داده نشد", "error");
  };

  const savePort = (port) => {
    if (!port.label.trim() || !port.url.trim())
      return toast("نام و آدرس الزامی است", "error");
    update((prev) => ({
      ...prev,
      ports: prev.ports.some((p) => p.id === port.id)
        ? prev.ports.map((p) => (p.id === port.id ? port : p))
        : [...prev.ports, port],
    }));
    setEditing(null);
    toast("سرویس ذخیره شد");
  };

  const removePort = (id) => {
    update((prev) => ({
      ...prev,
      ports: prev.ports.filter((p) => p.id !== id),
    }));
    toast("سرویس حذف شد");
  };

  const portOf = (url) => {
    try {
      const u = new URL(url);
      return u.port || (u.protocol === "https:" ? "443" : "80");
    } catch {
      return "—";
    }
  };

  return (
    <Card className="lg:col-span-7 p-6 lg:p-7 space-y-4 focus-dim">
      <CardHead
        icon="⚡"
        title="سرورهای لوکال فعال"
        subtitle="پایش واقعی پورت‌ها با درخواست HTTP"
        aside={
          <div className="flex items-center gap-2 shrink-0">
            <Button
              className="px-2.5 py-1.5"
              onClick={() => setEditing(emptyPort())}
              title="افزودن سرویس"
            >
              <Icons.plus className="w-3.5 h-3.5" />
            </Button>
            <Button
              className="px-2.5 py-1.5"
              onClick={() => (granted ? checkAll(state.ports) : grant())}
              disabled={checking}
            >
              <Icons.refresh
                className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">
                {granted ? "بررسی سلامت" : "فعال‌سازی پایش"}
              </span>
            </Button>
          </div>
        }
      />

      {!granted && (
        <p className="text-[11px] text-warnSoft/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
          برای بررسی واقعی وضعیت پورت‌ها، DevTab به اجازه دسترسی به{" "}
          <code className="font-mono">localhost</code> نیاز دارد. این اجازه
          اختیاری است و هر زمان از بخش تنظیمات قابل لغو است.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {state.ports.map((p) => {
          const h = health[p.id];
          const a = accent(p.accent);
          return (
            <div
              key={p.id}
              className={`p-3.5 rounded-2xl bg-canvas border border-borderDark transition group ${a.hover}`}
            >
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openUrl(p.url)}
                  className="flex items-center gap-2.5 min-w-0 text-right"
                >
                  <span
                    className={`w-9 h-9 shrink-0 rounded-xl font-mono text-[11px] font-bold flex items-center justify-center group-hover:scale-105 transition ${a.chip}`}
                  >
                    {portOf(p.url)}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-fg truncate">
                      {p.label}
                    </span>
                    <span
                      className="block text-[10px] text-fgMuted font-mono truncate"
                      dir="ltr"
                    >
                      {p.url}
                    </span>
                  </span>
                </button>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
                    !h
                      ? "bg-slate-500/15 text-fgMuted border-slate-500/30"
                      : h.up
                        ? "bg-emerald-500/20 text-brandSoft border-emerald-500/30"
                        : "bg-rose-500/15 text-dangerSoft border-rose-500/30"
                  }`}
                >
                  {!h
                    ? "UNKNOWN"
                    : h.up
                      ? `${h.status}`
                      : h.aborted
                        ? "TIMEOUT"
                        : "DOWN"}
                </span>
              </div>
              <div className="mt-3 pt-2 border-t border-borderDark/60 flex items-center justify-between text-[10px] text-fgMuted font-mono">
                <span>{h ? `${num(h.latency, fa)}ms` : "بررسی نشده"}</span>
                <div className="flex items-center gap-2">
                  <span>{relativeFa(h?.at)}</span>
                  <button
                    type="button"
                    onClick={() => setEditing(p)}
                    className="text-fgSubtle hover:text-brand transition"
                    title="ویرایش"
                  >
                    <Icons.gear className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePort(p.id)}
                    className="text-fgSubtle hover:text-danger transition"
                    title="حذف"
                  >
                    <Icons.trash className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {state.ports.length === 0 && (
          <p className="text-xs text-fgSubtle col-span-full text-center py-6">
            هنوز سرویسی اضافه نشده است.
          </p>
        )}
      </div>

      <PortModal
        port={editing}
        onClose={() => setEditing(null)}
        onSave={savePort}
      />
    </Card>
  );
}

function PortModal({ port, onClose, onSave }) {
  const [draft, setDraft] = useState(port);
  useEffect(() => setDraft(port), [port]);
  if (!draft) return null;

  return (
    <Modal
      open={Boolean(port)}
      title="سرویس لوکال"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>انصراف</Button>
          <Button variant="primary" onClick={() => onSave(draft)}>
            ذخیره
          </Button>
        </>
      }
    >
      <Field label="نام سرویس">
        <Input
          value={draft.label}
          autoFocus
          onChange={(e) => setDraft({ ...draft, label: e.target.value })}
          placeholder="Next.js Client"
        />
      </Field>
      <Field label="آدرس" hint="برای پایش سلامت باید آدرس HTTP باشد.">
        <Input
          dir="ltr"
          className="code-font"
          value={draft.url}
          onChange={(e) => setDraft({ ...draft, url: e.target.value })}
          placeholder="http://localhost:3000"
        />
      </Field>
      <Field label="رنگ">
        <Select
          value={draft.accent}
          onChange={(e) => setDraft({ ...draft, accent: e.target.value })}
        >
          <option value="emerald">سبز</option>
          <option value="cyan">فیروزه‌ای</option>
          <option value="blue">آبی</option>
          <option value="amber">کهربایی</option>
          <option value="purple">بنفش</option>
          <option value="rose">سرخ</option>
        </Select>
      </Field>
    </Modal>
  );
}

/* ----------------------------------------------------------------- tasks -- */

function TasksCard() {
  const { state, update } = useStore();
  const toast = useToast();
  const fa = state.settings.faDigits;
  const [text, setText] = useState("");

  const done = useMemo(
    () => state.tasks.filter((t) => t.done).length,
    [state.tasks],
  );
  const pct = state.tasks.length
    ? Math.round((done / state.tasks.length) * 100)
    : 0;

  const add = () => {
    const value = text.trim();
    if (!value) return;
    update((prev) => ({
      ...prev,
      tasks: [...prev.tasks, { id: nanoId(), text: value, done: false }],
    }));
    setText("");
    toast("تسک جدید اضافه شد");
  };

  const toggle = (id) =>
    update((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    }));

  const remove = (id) =>
    update((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== id),
    }));

  const clearDone = () => {
    update((prev) => ({ ...prev, tasks: prev.tasks.filter((t) => !t.done) }));
    toast("تسک‌های انجام‌شده پاک شدند");
  };

  return (
    <Card className="lg:col-span-5 p-6 lg:p-7 space-y-4 flex flex-col justify-between focus-dim">
      <div className="space-y-3 min-h-0">
        <CardHead
          title="اهداف و تسک‌های روزانه"
          aside={
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-fgMuted">
                {num(done, fa)} از {num(state.tasks.length, fa)}
              </span>
              {done > 0 && (
                <button
                  type="button"
                  onClick={clearDone}
                  className="text-fgSubtle hover:text-danger transition"
                  title="پاک‌سازی انجام‌شده‌ها"
                >
                  <Icons.trash className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          }
        />

        <div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden">
          <div
            className="bg-gradient-to-l from-emerald-400 to-cyan-400 h-1.5 rounded-full transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="space-y-2.5 text-xs pt-1 max-h-72 overflow-y-auto pl-1">
          {state.tasks.map((t) => (
            <div
              key={t.id}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-canvas border border-borderDark hover:border-slate-500 transition group"
            >
              <input
                type="checkbox"
                checked={t.done}
                onChange={() => toggle(t.id)}
                className="w-4 h-4 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
              />
              <span
                className={`flex-1 min-w-0 break-words ${
                  t.done ? "text-fgSubtle line-through" : "text-fgBody"
                }`}
              >
                {t.text}
              </span>
              <button
                type="button"
                onClick={() => remove(t.id)}
                className="text-fgSubtle hover:text-danger opacity-0 group-hover:opacity-100 transition shrink-0"
                title="حذف"
              >
                <Icons.close className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {state.tasks.length === 0 && (
            <p className="text-fgSubtle text-center py-6">
              همه چیز تمام شد. استراحت کن ☕
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 pt-3 border-t border-borderDark/50 mt-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="افزودن تسک یا یادداشت فوری..."
        />
        <Button
          variant="primary"
          className="p-2.5 shrink-0"
          onClick={add}
          title="افزودن"
        >
          <Icons.plus className="w-4 h-4" />
        </Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ tab -- */

export default function Dashboard({ onNavigate }) {
  return (
    <div className="space-y-6 fade-in">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 focus-dim flex">
          <HeroCard
            onGoTools={() => onNavigate("tools")}
            onGoBookmarks={() => onNavigate("bookmarks")}
          />
        </div>
        <Pomodoro />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <PortsCard />
        <TasksCard />
      </div>
    </div>
  );
}
