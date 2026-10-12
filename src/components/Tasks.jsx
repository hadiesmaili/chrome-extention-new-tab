import { useEffect, useMemo, useRef, useState } from "react";
import { downloadText } from "../lib/crypto";
import { pad2, toFa } from "../lib/datetime";
import {
  activeFilterCount,
  COLORS,
  dateInputValue,
  DUE_FILTERS,
  dueBucket,
  dueInDays,
  dueLabelFa,
  emptyFilters,
  emptyLabel,
  emptyPriority,
  emptySubtask,
  emptyTask,
  filterTasks,
  joinDueAt,
  SORTS,
  sortTasks,
  STATUS_FILTERS,
  subtaskStats,
  timeInputValue,
  toCsvExport,
  toJsonExport,
  toMarkdownExport,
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
            ? "bg-emerald-500 text-emerald-950 font-bold"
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

/* ------------------------------------------------------------------ row -- */

function TaskRow({ task, labelMap, priorityMap, fa, onEdit }) {
  const { toggleTask, toggleSubtask, removeTask } = useTasks();
  const [open, setOpen] = useState(false);

  const done = task.status === "done";
  const stats = subtaskStats(task);
  const bucket = dueBucket(task);
  const priority = task.priorityId ? priorityMap.get(task.priorityId) : null;
  const rowLabels = task.labelIds.map((id) => labelMap.get(id)).filter(Boolean);
  const expandable = stats.total > 0 || Boolean(task.notes.trim());

  return (
    <div className="rounded-2xl bg-canvas border border-borderDark hover:border-slate-500 transition group">
      <div className="flex items-start gap-2.5 p-3">
        <input
          type="checkbox"
          checked={done}
          onChange={() => toggleTask(task.id)}
          aria-label={done ? "بازگشت به انجام‌نشده" : "انجام شد"}
          className="mt-0.5 w-4 h-4 rounded text-brand bg-surface border-borderDark focus:ring-0 cursor-pointer shrink-0"
        />

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onEdit(task)}
              className="text-right min-w-0 flex-1"
              title="ویرایش تسک"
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
                title="ویرایش"
              >
                <Icons.pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => removeTask(task.id)}
                className="text-fgSubtle hover:text-danger transition p-1"
                title="حذف"
              >
                <Icons.trash className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-1.5">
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

            {task.dueAt && (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full border ${accent(DUE_TONE[bucket] ?? "blue").pill}`}
                title={bucket === "overdue" ? "سررسید گذشته" : "سررسید"}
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

            {expandable && (
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="text-[10px] text-fgMuted hover:text-fg flex items-center gap-1 transition"
              >
                {stats.total > 0 && (
                  <span className="font-mono">
                    {num(stats.done, fa)}/{num(stats.total, fa)}
                  </span>
                )}
                <span>{stats.total > 0 ? "ساب‌تسک" : "یادداشت"}</span>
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

/* --------------------------------------------------------------- editor -- */

function TaskEditor({ task, onClose }) {
  const { labels, priorities, saveTask, removeTask, saveLabel } = useTasks();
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
  const timeValue = draft.dueAt && draft.hasTime ? timeInputValue(draft.dueAt) : "";

  const setDue = (date, time) => patch(joinDueAt(date, time));
  const quickDue = (days) => patch(joinDueAt(dateInputValue(dueInDays(days)), timeValue));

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
      subtasks: draft.subtasks.map((s) => (s.id === id ? { ...s, ...fields } : s)),
    });

  const save = async () => {
    if (!draft.title.trim()) return toast("عنوان تسک الزامی است", "error");
    // Empty rows are the normal residue of the add-subtask button.
    await saveTask({
      ...draft,
      subtasks: draft.subtasks.filter((s) => s.title.trim()),
    });
    toast("تسک ذخیره شد");
    onClose();
  };

  const destroy = async () => {
    await removeTask(draft.id);
    toast("تسک حذف شد");
    onClose();
  };

  return (
    <Modal
      open={Boolean(task)}
      size="lg"
      title={task?.isNew ? "تسک جدید" : "ویرایش تسک"}
      onClose={onClose}
      footer={
        <>
          {!task?.isNew && (
            <Button variant="danger" className="me-auto" onClick={destroy}>
              <Icons.trash className="w-3.5 h-3.5" />
              حذف
            </Button>
          )}
          <Button onClick={onClose}>انصراف</Button>
          <Button variant="primary" onClick={save}>
            ذخیره
          </Button>
        </>
      }
    >
      <Field label="عنوان">
        <Input
          autoFocus
          value={draft.title}
          maxLength={200}
          onChange={(e) => patch({ title: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && save()}
          placeholder="مثلاً: رفع باگ اسکرول در سایدبار"
        />
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="تاریخ سررسید">
          <Input
            type="date"
            dir="ltr"
            value={dateValue}
            onChange={(e) => setDue(e.target.value, timeValue)}
          />
        </Field>
        <Field label="ساعت" hint="خالی بگذارید تا تسک بدون ساعت بماند.">
          <Input
            type="time"
            dir="ltr"
            value={timeValue}
            disabled={!dateValue}
            onChange={(e) => setDue(dateValue, e.target.value)}
          />
        </Field>
      </div>

      <div className="flex items-center flex-wrap gap-1.5">
        <Chip onClick={() => quickDue(0)}>امروز</Chip>
        <Chip onClick={() => quickDue(1)}>فردا</Chip>
        <Chip onClick={() => quickDue(7)}>یک هفته بعد</Chip>
        <Chip
          onClick={() => patch({ dueAt: null, hasTime: false })}
          title="حذف تاریخ"
        >
          بدون تاریخ
        </Chip>
      </div>

      <Field label="اولویت">
        <div className="flex items-center flex-wrap gap-1.5">
          <Chip
            on={!draft.priorityId}
            onClick={() => patch({ priorityId: null })}
          >
            بدون اولویت
          </Chip>
          {priorities.map((p) => (
            <Chip
              key={p.id}
              tone={p.color}
              on={draft.priorityId === p.id}
              onClick={() => patch({ priorityId: p.id })}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${accent(p.color).dot}`} />
              {p.name}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="لیبل‌ها">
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
              هنوز لیبلی تعریف نشده است.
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
            placeholder="ساخت لیبل تازه و افزودن به همین تسک…"
          />
          <Button className="p-2.5 shrink-0" onClick={addLabel} title="افزودن لیبل">
            <Icons.plus className="w-4 h-4" />
          </Button>
        </div>
      </Field>

      <Field label="ساب‌تسک‌ها">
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
                placeholder="عنوان ساب‌تسک"
              />
              <button
                type="button"
                onClick={() =>
                  patch({ subtasks: draft.subtasks.filter((x) => x.id !== s.id) })
                }
                className="text-fgSubtle hover:text-danger transition p-1 shrink-0"
                title="حذف ساب‌تسک"
              >
                <Icons.close className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <Button
            className="w-full"
            onClick={() => patch({ subtasks: [...draft.subtasks, emptySubtask()] })}
          >
            <Icons.plus className="w-3.5 h-3.5" />
            افزودن ساب‌تسک
          </Button>
        </div>
      </Field>

      <Field label="یادداشت">
        <Textarea
          rows={3}
          value={draft.notes}
          onChange={(e) => patch({ notes: e.target.value })}
          placeholder="جزئیات، لینک یا هر چیزی که بعداً لازم می‌شود…"
        />
      </Field>
    </Modal>
  );
}

/* ------------------------------------------------------------- taxonomy -- */

/** One editable row: name saves on blur or Enter, colour saves immediately. */
function TaxonomyRow({ item, onSave, onRemove, onMove }) {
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
            title="مهم‌تر"
          >
            <Icons.chevron className="w-3.5 h-3.5 rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => onMove(item.id, 1)}
            className="text-fgSubtle hover:text-brand transition p-1"
            title="کم‌اهمیت‌تر"
          >
            <Icons.chevron className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={() => onRemove(item.id)}
        className="text-fgSubtle hover:text-danger transition p-1 shrink-0"
        title="حذف"
      >
        <Icons.trash className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function TaxonomyModal({ open, onClose }) {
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
    toast("لیبل اضافه شد");
  };

  const addPriority = async () => {
    const name = priorityDraft.trim();
    if (!name) return;
    await savePriority(
      emptyPriority({ name, color: COLORS[priorities.length % COLORS.length] }),
    );
    setPriorityDraft("");
    toast("سطح اولویت اضافه شد");
  };

  return (
    <Modal
      open={open}
      size="lg"
      title="لیبل‌ها و اولویت‌ها"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          تمام شد
        </Button>
      }
    >
      <p className="text-[11px] text-fgMuted leading-relaxed">
        هر دو فهرست را خودتان می‌سازید. حذف یک لیبل یا سطح اولویت، تسک‌ها را پاک
        نمی‌کند؛ فقط آن نشانه را از رویشان برمی‌دارد. ترتیب اولویت‌ها همان
        ترتیبی است که فهرست تسک‌ها با آن مرتب می‌شود.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold text-fg flex items-center gap-2">
            <Icons.tag className="w-4 h-4 text-brand" />
            لیبل‌ها
          </h4>
          {labels.map((l) => (
            <TaxonomyRow
              key={l.id}
              item={l}
              onSave={saveLabel}
              onRemove={async (id) => {
                await removeLabel(id);
                toast("لیبل حذف شد");
              }}
            />
          ))}
          {labels.length === 0 && (
            <p className="text-[11px] text-fgSubtle">فهرست خالی است.</p>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Input
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addLabel()}
              placeholder="لیبل جدید…"
            />
            <Button className="p-2.5 shrink-0" onClick={addLabel} title="افزودن">
              <Icons.plus className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="space-y-2.5">
          <h4 className="text-xs font-bold text-fg flex items-center gap-2">
            <Icons.filter className="w-4 h-4 text-warn" />
            سطوح اولویت
          </h4>
          {priorities.map((p) => (
            <TaxonomyRow
              key={p.id}
              item={p}
              onSave={savePriority}
              onMove={reorderPriority}
              onRemove={async (id) => {
                await removePriority(id);
                toast("سطح اولویت حذف شد");
              }}
            />
          ))}
          {priorities.length === 0 && (
            <p className="text-[11px] text-fgSubtle">فهرست خالی است.</p>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Input
              value={priorityDraft}
              onChange={(e) => setPriorityDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addPriority()}
              placeholder="سطح جدید…"
            />
            <Button
              className="p-2.5 shrink-0"
              onClick={addPriority}
              title="افزودن"
            >
              <Icons.plus className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- export -- */

function ExportModal({ open, onClose }) {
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
    toast("فایل خروجی ساخته شد");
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
        toast(`${toFa(counts.tasks)} تسک از فایل خوانده شد`);
        onClose();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        setBusy(false);
      }
    };
    reader.onerror = () => toast("خواندن فایل ناموفق بود", "error");
    reader.readAsText(file);
  };

  const ROWS = [
    {
      kind: "json",
      title: "JSON",
      hint: "کامل و قابل بازگرداندن — شامل ساب‌تسک‌ها، لیبل‌ها و اولویت‌ها.",
    },
    {
      kind: "csv",
      title: "CSV",
      hint: "برای اکسل و گوگل‌شیت؛ هر تسک یک ردیف.",
    },
    {
      kind: "md",
      title: "Markdown",
      hint: "چک‌لیست خوانا با گروه‌بندی سررسید، برای اشتراک‌گذاری.",
    },
  ];

  return (
    <Modal
      open={open}
      title="خروجی و ورود تسک‌ها"
      onClose={onClose}
      footer={<Button onClick={onClose}>بستن</Button>}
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
              دریافت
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
          {busy ? "در حال خواندن…" : "ورود از فایل JSON"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={pick}
        />
        <p className="text-[11px] text-fgSubtle leading-relaxed">
          ورود، تسک‌های هم‌شناسه را به‌روز می‌کند و بقیه را اضافه — پس خواندن دو
          بار یک فایل، فهرست را تکراری نمی‌کند. برای پشتیبان کامل و رمزنگاری‌شدهٔ
          همهٔ داده‌ها، بخش «تنظیمات» را ببینید.
        </p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ card -- */

export default function TasksCard({ className = "" }) {
  const { state } = useStore();
  const { tasks, labels, priorities, stats, ready, createTask, clearDone } =
    useTasks();
  const toast = useToast();
  const fa = state.settings.faDigits;

  const [filters, setFilters] = useState(emptyFilters);
  const [sort, setSort] = useState("priority");
  const [showFilters, setShowFilters] = useState(false);
  const [editing, setEditing] = useState(null);
  const [taxonomyOpen, setTaxonomyOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [quick, setQuick] = useState("");

  const labelMap = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const priorityMap = useMemo(
    () => new Map(priorities.map((p) => [p.id, p])),
    [priorities],
  );

  const visible = useMemo(
    () => sortTasks(filterTasks(tasks, filters), sort, priorities),
    [tasks, filters, sort, priorities],
  );

  const activeCount = activeFilterCount(filters);
  const patchFilters = (fields) => setFilters((f) => ({ ...f, ...fields }));
  const toggleIn = (list, id) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const addQuick = async () => {
    const title = quick.trim();
    if (!title) return;
    await createTask(title);
    setQuick("");
    toast("تسک جدید اضافه شد");
  };

  return (
    <Card className={`p-6 lg:p-7 space-y-4 flex flex-col ${className}`}>
      <CardHead
        icon="✓"
        className="shrink-0"
        title="تسک‌ها و اهداف"
        subtitle="ساب‌تسک، لیبل، سررسید و اولویت — همه در IndexedDB"
        aside={
          <div className="flex items-center gap-2 shrink-0">
            <Button
              className="px-2.5 py-1.5"
              onClick={() => setTaxonomyOpen(true)}
              title="مدیریت لیبل‌ها و اولویت‌ها"
            >
              <Icons.tag className="w-3.5 h-3.5" />
            </Button>
            <Button
              className="px-2.5 py-1.5"
              onClick={() => setExportOpen(true)}
              title="خروجی و ورود"
            >
              <Icons.download className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="primary"
              className="px-2.5 py-1.5"
              onClick={() => setEditing({ ...emptyTask(), isNew: true })}
              title="تسک جدید"
            >
              <Icons.plus className="w-3.5 h-3.5" />
            </Button>
          </div>
        }
      />

      {/* Counts first: what is late, what is due today, how much is left. */}
      <div className="flex items-center flex-wrap gap-1.5 shrink-0">
        <span className="text-[10px] px-2 py-0.5 rounded-full border bg-canvas border-borderDark text-fgMuted font-mono">
          {num(stats.open, fa)} باز
        </span>
        {stats.overdue > 0 && (
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full border font-mono ${accent("rose").pill}`}
          >
            {num(stats.overdue, fa)} عقب‌افتاده
          </span>
        )}
        {stats.today > 0 && (
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full border font-mono ${accent("amber").pill}`}
          >
            {num(stats.today, fa)} امروز
          </span>
        )}
        <span
          className={`text-[10px] px-2 py-0.5 rounded-full border font-mono ${accent("emerald").pill}`}
        >
          {num(stats.done, fa)} انجام‌شده
        </span>
        {stats.done > 0 && (
          <button
            type="button"
            onClick={async () => {
              const n = await clearDone();
              toast(`${num(n, fa)} تسک انجام‌شده پاک شد`);
            }}
            className="text-[10px] text-fgSubtle hover:text-danger transition"
          >
            پاک‌سازی انجام‌شده‌ها
          </button>
        )}
      </div>

      <div className="w-full bg-canvas rounded-full h-1.5 overflow-hidden shrink-0">
        <div
          className="bg-gradient-to-l from-emerald-400 to-cyan-400 h-1.5 rounded-full transition-all duration-300"
          style={{ width: `${stats.pct}%` }}
        />
      </div>

      <div className="flex items-center gap-2 flex-wrap shrink-0">
        <div className="flex-1 min-w-[10rem]">
          <Input
            value={filters.text}
            onChange={(e) => patchFilters({ text: e.target.value })}
            placeholder="جست‌وجو در عنوان، یادداشت و ساب‌تسک‌ها…"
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
          title="فیلترها"
        >
          <Icons.filter className="w-3.5 h-3.5" />
          {activeCount > 0 && (
            <span className="font-mono text-brand">{num(activeCount, fa)}</span>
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
                پاک‌کردن فیلترها
              </button>
            )}
          </div>

          {priorities.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="text-[10px] text-fgSubtle me-1">اولویت:</span>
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
              <span className="text-[10px] text-fgSubtle me-1">لیبل:</span>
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
        </div>
      )}

      {/* The only part of the card that grows: on desktop the page gives the
          card a fixed height, so the list takes what is left and scrolls. */}
      <div className="space-y-2.5 flex-1 min-h-0 max-h-[32rem] lg:max-h-none overflow-y-auto pl-1">
        {visible.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            labelMap={labelMap}
            priorityMap={priorityMap}
            fa={fa}
            onEdit={setEditing}
          />
        ))}
        {ready && visible.length === 0 && (
          <p className="text-xs text-fgSubtle text-center py-8">
            {tasks.length === 0
              ? "هنوز تسکی ندارید. اولینش را پایین اضافه کنید."
              : "هیچ تسکی با این فیلترها پیدا نشد."}
          </p>
        )}
        {!ready && (
          <p className="text-xs text-fgSubtle text-center py-8">
            در حال خواندن از IndexedDB…
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 pt-3 border-t border-borderDark/50 shrink-0">
        <Input
          value={quick}
          onChange={(e) => setQuick(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addQuick()}
          placeholder="افزودن سریع تسک… (برای جزئیات، دکمهٔ + بالا)"
        />
        <Button
          variant="primary"
          className="p-2.5 shrink-0"
          onClick={addQuick}
          title="افزودن"
        >
          <Icons.plus className="w-4 h-4" />
        </Button>
      </div>

      <TaskEditor task={editing} onClose={() => setEditing(null)} />
      <TaxonomyModal
        open={taxonomyOpen}
        onClose={() => setTaxonomyOpen(false)}
      />
      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
    </Card>
  );
}
