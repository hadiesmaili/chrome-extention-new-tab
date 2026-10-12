import { useCallback, useEffect, useRef, useState } from "react";
import { relativeFa, toFa } from "../lib/datetime";
import {
  fontCss,
  isBlankHtml,
  NOTE_FONTS,
  NOTE_SIZES,
  noteDir,
  sanitizeHtml,
  sizeCss,
} from "../lib/richtext";
import { useStore } from "../store";
import { Button, Card, CardHead, Icons, Modal, Select, useToast } from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/**
 * `contenteditable` + `document.execCommand`.
 *
 * execCommand is formally deprecated, but it is the only way to get selection
 * aware formatting without shipping an editor library, and this project has no
 * runtime dependencies beyond React. The target is a Chromium extension, where
 * the commands used here are all implemented. The cost is accepted knowingly:
 * if it is ever dropped, the replacement is a Selection/Range implementation
 * behind this same `exec` seam, not a rewrite of the card.
 */
const run = (cmd, value = null) => {
  try {
    // Emit `<span style="font-weight: bold">` rather than `<b>`, which keeps
    // what gets stored inside the sanitizer's style whitelist.
    document.execCommand("styleWithCSS", false, true);
    return document.execCommand(cmd, false, value);
  } catch {
    return false;
  }
};

const state = (cmd) => {
  try {
    return document.queryCommandState(cmd);
  } catch {
    return false;
  }
};

// Highlights rather than text colours: a background tint leaves the text in
// the theme's own foreground colour, so a note stays readable after switching
// between a dark and a light theme.
const HIGHLIGHTS = [
  {
    key: "emerald",
    label: "سبز",
    css: "rgba(52, 211, 153, 0.30)",
    dot: "bg-emerald-400",
  },
  {
    key: "cyan",
    label: "فیروزه‌ای",
    css: "rgba(34, 211, 238, 0.30)",
    dot: "bg-cyan-400",
  },
  {
    key: "blue",
    label: "آبی",
    css: "rgba(96, 165, 250, 0.30)",
    dot: "bg-blue-400",
  },
  {
    key: "amber",
    label: "کهربایی",
    css: "rgba(251, 191, 36, 0.32)",
    dot: "bg-amber-400",
  },
  {
    key: "rose",
    label: "سرخ",
    css: "rgba(251, 113, 133, 0.30)",
    dot: "bg-rose-400",
  },
  {
    key: "purple",
    label: "بنفش",
    css: "rgba(192, 132, 252, 0.30)",
    dot: "bg-purple-400",
  },
];

const ToolButton = ({ on, label, onClick, children, className = "" }) => (
  <button
    type="button"
    // The editor must keep the selection: mousedown would blur it first.
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    aria-pressed={on}
    title={label}
    aria-label={label}
    className={`w-7 h-7 shrink-0 rounded-lg border text-[11px] flex items-center justify-center transition ${
      on
        ? "bg-emerald-500/15 border-emerald-500/40 text-brandSoft"
        : "bg-canvas border-borderDark text-fgBody hover:bg-elevated hover:text-fg"
    } ${className}`}
  >
    {children}
  </button>
);

const Divider = () => <span className="w-px h-5 bg-borderDark shrink-0" />;

export default function Notes({ className = "" }) {
  const { state: store, update } = useStore();
  const toast = useToast();
  const note = store.note;
  const fa = store.settings.faDigits;

  const editorRef = useRef(null);
  // What is currently in storage, so an edit here is not mistaken for an
  // external change (a backup restore) and does not reset the caret.
  const savedRef = useRef(note.html);
  const saveTimer = useRef(null);
  const pending = useRef(false);

  const [marks, setMarks] = useState({});
  const [dirty, setDirty] = useState(false);
  const [counts, setCounts] = useState({ words: 0, chars: 0 });
  const [clearOpen, setClearOpen] = useState(false);

  const recount = useCallback(() => {
    const text = editorRef.current?.innerText ?? "";
    const trimmed = text.trim();
    setCounts({
      words: trimmed ? trimmed.split(/\s+/).length : 0,
      chars: trimmed.length,
    });
  }, []);

  const persist = useCallback(
    (html) => {
      const clean = sanitizeHtml(html);
      savedRef.current = clean;
      pending.current = false;
      update((prev) => ({
        ...prev,
        note: { ...prev.note, html: clean, updatedAt: Date.now() },
      }));
      setDirty(false);
    },
    [update],
  );

  // Flushing on unmount matters: leaving the tab unmounts this panel, and the
  // debounce would otherwise drop the last few seconds of typing.
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(
    () => () => {
      clearTimeout(saveTimer.current);
      if (pending.current && editorRef.current) {
        persistRef.current(editorRef.current.innerHTML);
      }
    },
    [],
  );

  const queueSave = useCallback(() => {
    pending.current = true;
    setDirty(true);
    recount();
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (editorRef.current) persistRef.current(editorRef.current.innerHTML);
    }, 600);
  }, [recount]);

  const syncMarks = useCallback(() => {
    setMarks({
      bold: state("bold"),
      italic: state("italic"),
      underline: state("underline"),
      strikeThrough: state("strikeThrough"),
      insertUnorderedList: state("insertUnorderedList"),
      insertOrderedList: state("insertOrderedList"),
      justifyRight: state("justifyRight"),
      justifyCenter: state("justifyCenter"),
      justifyLeft: state("justifyLeft"),
    });
  }, []);

  /* Write stored HTML into the editor on mount, and again only when storage
     changed behind our back — never on our own keystrokes. */
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (note.html !== savedRef.current || !el.innerHTML) {
      el.innerHTML = sanitizeHtml(note.html);
      savedRef.current = note.html;
      recount();
    }
  }, [note.html, recount]);

  useEffect(() => {
    const onSelect = () => {
      const anchor = document.getSelection()?.anchorNode;
      if (anchor && editorRef.current?.contains(anchor)) syncMarks();
    };
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, [syncMarks]);

  const exec = (cmd, value) => {
    editorRef.current?.focus();
    run(cmd, value);
    syncMarks();
    queueSave();
  };

  const setNote = (patch) =>
    update((prev) => ({ ...prev, note: { ...prev.note, ...patch } }));

  // Paste is the one way foreign markup reaches the note, so it goes through
  // the sanitizer before it is inserted rather than only on the way to storage.
  const onPaste = (e) => {
    const html = e.clipboardData?.getData("text/html");
    const text = e.clipboardData?.getData("text/plain");
    if (!html && !text) return;
    e.preventDefault();
    editorRef.current?.focus();
    if (html) {
      const clean = sanitizeHtml(html);
      if (clean) run("insertHTML", clean);
      else if (text) run("insertText", text);
    } else {
      run("insertText", text);
    }
    queueSave();
  };

  const clearAll = () => {
    if (editorRef.current) editorRef.current.innerHTML = "";
    persist("");
    recount();
    setClearOpen(false);
    toast("یادداشت پاک شد");
  };

  const dir = noteDir(note.dir);
  const blank = isBlankHtml(note.html);

  return (
    // Whether minimal mode dims this card is the caller's call: the تمرکز tab
    // passes `focus-dim`, so a running timer leaves only the timer itself lit.
    // A column, so the editor can take whatever height the card is given when
    // the layout around it is height-constrained (the تمرکز tab on desktop).
    <Card className={`p-6 lg:p-7 flex flex-col gap-3 ${className}`}>
      <CardHead
        icon={<Icons.note className="w-4 h-4" />}
        title="یادداشت"
        subtitle="ذخیرهٔ خودکار در همین مرورگر"
        className="shrink-0"
        aside={
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] text-fgSubtle font-mono">
              {dirty
                ? "در حال ذخیره…"
                : note.updatedAt
                  ? relativeFa(note.updatedAt)
                  : "خالی"}
            </span>
            {!blank && (
              <button
                type="button"
                onClick={() => setClearOpen(true)}
                className="text-fgSubtle hover:text-danger transition"
                title="پاک‌کردن یادداشت"
              >
                <Icons.trash className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        }
      />

      {/* Document-level typography. */}
      <div className="flex items-center gap-2 shrink-0">
        <Select
          value={note.font}
          onChange={(e) => setNote({ font: e.target.value })}
          className="text-[11px] py-1.5"
          title="فونت یادداشت"
        >
          {NOTE_FONTS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </Select>
        <Select
          value={note.size}
          onChange={(e) => setNote({ size: e.target.value })}
          className="text-[11px] py-1.5"
          title="اندازهٔ متن"
        >
          {NOTE_SIZES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-1 shrink-0">
          <ToolButton
            on={dir === "rtl"}
            label="راست‌به‌چپ"
            onClick={() => setNote({ dir: "rtl" })}
          >
            <span className="font-bold">ع</span>
          </ToolButton>
          <ToolButton
            on={dir === "ltr"}
            label="چپ‌به‌راست"
            onClick={() => setNote({ dir: "ltr" })}
          >
            <span className="font-bold">A</span>
          </ToolButton>
        </div>
      </div>

      {/* Selection-level formatting. */}
      <div className="flex items-center flex-wrap gap-1 shrink-0">
        <ToolButton
          on={marks.bold}
          label="درشت (Ctrl+B)"
          onClick={() => exec("bold")}
        >
          <span className="font-black">B</span>
        </ToolButton>
        <ToolButton
          on={marks.italic}
          label="کج (Ctrl+I)"
          onClick={() => exec("italic")}
        >
          <span className="italic font-serif">I</span>
        </ToolButton>
        <ToolButton
          on={marks.underline}
          label="زیرخط (Ctrl+U)"
          onClick={() => exec("underline")}
        >
          <span className="underline">U</span>
        </ToolButton>
        <ToolButton
          on={marks.strikeThrough}
          label="خط روی متن"
          onClick={() => exec("strikeThrough")}
        >
          <span className="line-through">S</span>
        </ToolButton>

        <Divider />

        <ToolButton
          on={marks.insertUnorderedList}
          label="فهرست نقطه‌ای"
          onClick={() => exec("insertUnorderedList")}
        >
          <Icons.listBullet className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          on={marks.insertOrderedList}
          label="فهرست شماره‌دار"
          onClick={() => exec("insertOrderedList")}
        >
          <Icons.listNumber className="w-3.5 h-3.5" />
        </ToolButton>

        <Divider />

        <ToolButton
          on={marks.justifyRight}
          label="راست‌چین"
          onClick={() => exec("justifyRight")}
        >
          <Icons.alignRight className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          on={marks.justifyCenter}
          label="وسط‌چین"
          onClick={() => exec("justifyCenter")}
        >
          <Icons.alignCenter className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          on={marks.justifyLeft}
          label="چپ‌چین"
          onClick={() => exec("justifyLeft")}
        >
          <Icons.alignLeft className="w-3.5 h-3.5" />
        </ToolButton>

        <Divider />

        {HIGHLIGHTS.map((h) => (
          <ToolButton
            key={h.key}
            label={`هایلایت ${h.label}`}
            onClick={() => exec("hiliteColor", h.css)}
          >
            <span className={`w-3 h-3 rounded-full ${h.dot}`} />
          </ToolButton>
        ))}
        <ToolButton
          label="حذف هایلایت"
          onClick={() => exec("hiliteColor", "transparent")}
        >
          <span className="w-3 h-3 rounded-full border border-borderDark" />
        </ToolButton>

        <Divider />

        <ToolButton
          label="پاک‌کردن قالب‌بندی"
          onClick={() => exec("removeFormat")}
        >
          <Icons.eraser className="w-3.5 h-3.5" />
        </ToolButton>
      </div>

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="متن یادداشت"
        dir={dir}
        data-placeholder="هر چیزی که وسط تمرکز به ذهنتان می‌رسد اینجا بنویسید…"
        onInput={queueSave}
        onBlur={() => {
          clearTimeout(saveTimer.current);
          if (pending.current && editorRef.current)
            persist(editorRef.current.innerHTML);
        }}
        onKeyUp={syncMarks}
        onMouseUp={syncMarks}
        onPaste={onPaste}
        className="rich-note flex-1 min-h-[9rem] max-h-80 lg:max-h-none overflow-y-auto bg-canvas border border-borderDark rounded-2xl px-3.5 py-3 text-fgBody leading-relaxed focus:outline-none focus:border-emerald-500 transition"
        style={{ fontFamily: fontCss(note.font), fontSize: sizeCss(note.size) }}
      />

      {/* <div className="flex items-center justify-between text-[10px] text-fgSubtle font-mono pt-1">
        <span>
          {num(counts.words, fa)} واژه • {num(counts.chars, fa)} نویسه
        </span>
        <span>تصاویر و اسکریپت در چسباندن حذف می‌شوند</span>
      </div> */}

      <Modal
        open={clearOpen}
        title="پاک‌کردن یادداشت؟"
        onClose={() => setClearOpen(false)}
        footer={
          <>
            <Button onClick={() => setClearOpen(false)}>انصراف</Button>
            <Button variant="danger" onClick={clearAll}>
              بله، پاک شود
            </Button>
          </>
        }
      >
        <p className="text-xs text-fgBody leading-relaxed">
          کل متن یادداشت حذف می‌شود و بازگشت‌پذیر نیست. اگر لازمش دارید، اول از
          «تنظیمات» یک پشتیبان بگیرید.
        </p>
      </Modal>
    </Card>
  );
}
