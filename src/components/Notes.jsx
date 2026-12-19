import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n, useT } from "../i18n/react";
import { relativeFa, toFa } from "../lib/datetime";
import {
	addLabel,
	addNote,
	archiveNotes,
	boardCounts,
	checklistItems,
	colorNotes,
	duplicateNote,
	isNoteEmpty,
	LABEL_COLORS,
	labelCounts,
	labelNotes,
	MAX_NOTES,
	moveNote,
	NOTE_COLORS,
	noteColor,
	notePreview,
	noteTitle,
	patchLabel,
	patchNote,
	pinNotes,
	removeLabel,
	removeNote,
	removeNotes,
	restoreNote,
	SORTS,
	selectNotes,
	textToHtml,
	toggleChecklistItem,
	toggleNoteLabel,
	VIEWS,
} from "../lib/noteboard";
import {
	fontCss,
	NOTE_FONTS,
	NOTE_SIZES,
	noteDir,
	sanitizeHtml,
	sizeCss,
} from "../lib/richtext";
import { useStore } from "../store";
import { Button, Card, Icons, Input, Modal, Select, useToast } from "./ui";

/**
 * `contenteditable` + `document.execCommand`.
 *
 * execCommand is formally deprecated, but it is the only way to get selection
 * aware formatting without shipping an editor library, and this project has no
 * runtime dependencies beyond React. The target is a Chromium extension, where
 * the commands used here are all implemented. The cost is accepted knowingly:
 * if it is ever dropped, the replacement is a Selection/Range implementation
 * behind this same `exec` seam, not a rewrite of the editor.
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
// between a dark and a light theme. Separate from the card backgrounds in
// lib/noteboard.js, which tint a whole note at much lower contrast.
const HIGHLIGHTS = [
	{
		key: "emerald",
		labelKey: "notes.highlights.emerald",
		css: "rgba(52, 211, 153, 0.30)",
		dot: "bg-emerald-400",
	},
	{
		key: "cyan",
		labelKey: "notes.highlights.cyan",
		css: "rgba(34, 211, 238, 0.30)",
		dot: "bg-cyan-400",
	},
	{
		key: "blue",
		labelKey: "notes.highlights.blue",
		css: "rgba(96, 165, 250, 0.30)",
		dot: "bg-blue-400",
	},
	{
		key: "amber",
		labelKey: "notes.highlights.amber",
		css: "rgba(251, 191, 36, 0.32)",
		dot: "bg-amber-400",
	},
	{
		key: "rose",
		labelKey: "notes.highlights.rose",
		css: "rgba(251, 113, 133, 0.30)",
		dot: "bg-rose-400",
	},
	{
		key: "purple",
		labelKey: "notes.highlights.purple",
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

/** A round icon button, used on the cards and in the modal header. */
const IconButton = ({ label, onClick, on = false, tone = "", children }) => (
	<button
		type="button"
		onClick={(e) => {
			// The card itself opens the editor on click; an action on the card must
			// not also do that.
			e.stopPropagation();
			onClick(e);
		}}
		title={label}
		aria-label={label}
		aria-pressed={on}
		className={`w-7 h-7 rounded-lg flex items-center justify-center transition shrink-0 ${
			on
				? "text-brandSoft bg-emerald-500/15"
				: `text-fgMuted hover:bg-elevated ${tone || "hover:text-fg"}`
		}`}
	>
		{children}
	</button>
);

/* -------------------------------------------------------- colour picker -- */

const ColorRow = ({ value, onPick, className = "" }) => {
	const t = useT();
	return (
		<div className={`flex items-center gap-1.5 flex-wrap ${className}`}>
			{NOTE_COLORS.map((c) => (
				<button
					key={c.key}
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onPick(c.key);
					}}
					title={t(c.labelKey)}
					aria-label={t(c.labelKey)}
					aria-pressed={value === c.key}
					className={`w-5 h-5 rounded-full border-2 transition ${c.dot} ${
						value === c.key
							? "border-fg scale-110"
							: "border-transparent hover:scale-110"
					}`}
				/>
			))}
		</div>
	);
};

/* ------------------------------------------------------------ label chip -- */

const LabelChip = ({ label, count, on, onClick, onRemove }) => {
	const t = useT();
	const color = noteColor(label.color);
	return (
		<span
			className="inline-flex items-center rounded-full border text-[10px] transition"
			style={{
				backgroundColor: on ? color.border : color.bg,
				borderColor: color.border,
			}}
		>
			<button
				type="button"
				onClick={onClick}
				className={`px-2 py-1 ${on ? "text-fg font-bold" : "text-fgBody"}`}
			>
				{label.name}
				{count !== undefined && count > 0 && (
					<span className="text-fgSubtle"> · {count}</span>
				)}
			</button>
			{onRemove && (
				<button
					type="button"
					onClick={onRemove}
					title={t("notes.labels.removeLabel", { name: label.name })}
					aria-label={t("notes.labels.removeLabel", { name: label.name })}
					className="ps-1.5 pe-1 text-fgSubtle hover:text-danger transition"
				>
					<Icons.close className="w-3 h-3" />
				</button>
			)}
		</span>
	);
};

/* ------------------------------------------------------------ note card -- */

function NoteCard({
	note,
	labels,
	fa,
	compact,
	selected,
	selectMode,
	onOpen,
	onToggleSelect,
	onPin,
	onColor,
	onArchive,
	onDuplicate,
	onDelete,
	onToggleItem,
	dragging,
	onDragStart,
	onDragEnter,
	onDragEnd,
}) {
	const t = useT();
	const color = noteColor(note.color);
	const title = noteTitle(note);
	const preview = notePreview(note);
	const items = note.checklist ? checklistItems(note) : [];
	const chips = note.labels
		.map((id) => labels.find((l) => l.id === id))
		.filter(Boolean);

	return (
		// The whole card is the hit target for opening the editor, which is what
		// a sticky note should feel like; the keyboard gets the same through the
		// button role and the Enter/Space handler.
		// biome-ignore lint/a11y/useSemanticElements: a <button> cannot legally wrap the card's own action buttons
		<div
			role="button"
			tabIndex={0}
			draggable={!selectMode}
			onDragStart={onDragStart}
			onDragEnter={onDragEnter}
			onDragEnd={onDragEnd}
			onDragOver={(e) => e.preventDefault()}
			onClick={() => (selectMode ? onToggleSelect() : onOpen())}
			onKeyDown={(e) => {
				if (e.key !== "Enter" && e.key !== " ") return;
				e.preventDefault();
				if (selectMode) onToggleSelect();
				else onOpen();
			}}
			className={`group relative text-start rounded-2xl border p-3.5 flex flex-col gap-2 cursor-pointer transition hover:-translate-y-0.5 hover:shadow-bento focus:outline-none focus:ring-2 focus:ring-primary/50 ${
				selected ? "ring-2 ring-primary" : ""
			} ${dragging ? "opacity-40" : ""}`}
			style={{ backgroundColor: color.bg, borderColor: color.border }}
		>
			{selectMode && (
				<span
					className={`absolute top-2 start-2 w-5 h-5 rounded-md border flex items-center justify-center ${
						selected
							? "bg-primary border-primary text-onPrimary"
							: "bg-canvas/70 border-borderDark"
					}`}
				>
					{selected && <Icons.check className="w-3 h-3" />}
				</span>
			)}

			<div className="flex items-start gap-2">
				<h4
					className="flex-1 min-w-0 text-[13px] font-bold text-fg line-clamp-2 break-words"
					dir={noteDir(note.dir)}
				>
					{title || (
						<span className="text-fgSubtle font-normal">
							{t("notes.card.untitled")}
						</span>
					)}
				</h4>
				{!selectMode && (
					<IconButton
						label={t(note.pinned ? "notes.card.unpin" : "notes.card.pin")}
						on={note.pinned}
						onClick={onPin}
					>
						<Icons.bookmark className="w-3.5 h-3.5" />
					</IconButton>
				)}
			</div>

			{note.checklist ? (
				<ul className="space-y-1" dir={noteDir(note.dir)}>
					{items.slice(0, compact ? 3 : 6).map((item) => (
						<li key={item.at} className="flex items-start gap-1.5">
							<button
								type="button"
								onClick={(e) => {
									e.stopPropagation();
									onToggleItem(item.at);
								}}
								aria-label={item.text}
								aria-pressed={item.done}
								className={`mt-0.5 w-3.5 h-3.5 shrink-0 rounded border flex items-center justify-center transition ${
									item.done
										? "bg-primary border-primary text-onPrimary"
										: "border-borderDark hover:border-emerald-500"
								}`}
							>
								{item.done && <Icons.check className="w-2.5 h-2.5" />}
							</button>
							<span
								className={`text-[11px] leading-relaxed break-words ${
									item.done ? "text-fgSubtle line-through" : "text-fgBody"
								}`}
							>
								{item.text}
							</span>
						</li>
					))}
					{items.length > (compact ? 3 : 6) && (
						<li className="text-[10px] text-fgSubtle">
							{t("notes.card.moreItems", {
								count: items.length - (compact ? 3 : 6),
								n: fa
									? toFa(items.length - (compact ? 3 : 6))
									: items.length - (compact ? 3 : 6),
							})}
						</li>
					)}
				</ul>
			) : (
				preview && (
					<p
						className={`text-[11px] text-fgBody leading-relaxed whitespace-pre-line break-words ${
							compact ? "line-clamp-3" : "line-clamp-6"
						}`}
						dir={noteDir(note.dir)}
					>
						{preview}
					</p>
				)
			)}

			{chips.length > 0 && (
				<div className="flex items-center gap-1 flex-wrap">
					{chips.map((l) => {
						const c = noteColor(l.color);
						return (
							<span
								key={l.id}
								className="px-1.5 py-0.5 rounded-full border text-[9px] text-fgBody"
								style={{ backgroundColor: c.bg, borderColor: c.border }}
							>
								{l.name}
							</span>
						);
					})}
				</div>
			)}

			<div className="flex items-center justify-between gap-2 mt-auto pt-1">
				<span className="text-[9px] text-fgSubtle shrink-0">
					{note.updatedAt ? relativeFa(note.updatedAt) : ""}
				</span>
				{/* The per-card actions. Hidden until hover on a pointer device, but
				    always reachable by keyboard through `focus-within`. */}
				{!selectMode && (
					<div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition">
						<IconButton label={t("notes.card.color")} onClick={onColor}>
							<span
								className="w-3.5 h-3.5 rounded-full border border-borderDark"
								style={{ backgroundColor: color.border }}
							/>
						</IconButton>
						<IconButton label={t("notes.card.duplicate")} onClick={onDuplicate}>
							<Icons.copy className="w-3.5 h-3.5" />
						</IconButton>
						<IconButton
							label={t(
								note.archived ? "notes.card.restore" : "notes.card.archive",
							)}
							onClick={onArchive}
						>
							{note.archived ? (
								<Icons.upload className="w-3.5 h-3.5" />
							) : (
								<Icons.archive className="w-3.5 h-3.5" />
							)}
						</IconButton>
						<IconButton
							label={t("notes.card.delete")}
							tone="hover:text-danger"
							onClick={onDelete}
						>
							<Icons.trash className="w-3.5 h-3.5" />
						</IconButton>
					</div>
				)}
			</div>
		</div>
	);
}

/* --------------------------------------------------------- editor modal -- */

/**
 * The full editor. Mounted only while a note is open, so the `contentEditable`
 * surface is seeded once from storage and never fights the caret afterwards:
 * every later write goes the other way, to the store.
 */
function NoteEditor({
	note,
	labels,
	onPatch,
	onClose,
	onAddLabel,
	onToggleLabel,
}) {
	const t = useT();
	const editorRef = useRef(null);
	const saveTimer = useRef(null);
	const pending = useRef(false);
	const [marks, setMarks] = useState({});
	const [dirty, setDirty] = useState(false);
	const [labelDraft, setLabelDraft] = useState("");

	const onPatchRef = useRef(onPatch);
	onPatchRef.current = onPatch;

	const persist = useCallback((html) => {
		pending.current = false;
		onPatchRef.current({ html });
		setDirty(false);
	}, []);

	// Flushing on unmount matters: closing the dialog unmounts the editor, and
	// the debounce would otherwise drop the last few seconds of typing.
	useEffect(
		() => () => {
			clearTimeout(saveTimer.current);
			if (pending.current && editorRef.current)
				onPatchRef.current({ html: editorRef.current.innerHTML });
		},
		[],
	);

	// Seed once per opened note. Keyed on `note.id` and deliberately NOT on
	// `note.html`: this effect writes the editor's DOM, and re-running it when
	// our own debounced save lands would reset the caret to the start of the
	// note on every keystroke batch.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		const el = editorRef.current;
		if (!el) return;
		el.innerHTML = sanitizeHtml(note.html);
		el.focus();
	}, [note.id]);

	const queueSave = useCallback(() => {
		pending.current = true;
		setDirty(true);
		clearTimeout(saveTimer.current);
		saveTimer.current = setTimeout(() => {
			if (editorRef.current) persist(editorRef.current.innerHTML);
		}, 600);
	}, [persist]);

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

	// Paste is the one way foreign markup reaches a note, so it goes through the
	// sanitizer before it is inserted rather than only on the way to storage.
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

	const flushThen = (patch) => {
		// A toolbar change writes alongside the text: flush the pending text
		// first, or the patch's older `html` would clobber what was just typed.
		clearTimeout(saveTimer.current);
		const html =
			pending.current && editorRef.current
				? editorRef.current.innerHTML
				: undefined;
		pending.current = false;
		setDirty(false);
		onPatch(html === undefined ? patch : { ...patch, html });
	};

	const dir = noteDir(note.dir);
	const chips = note.labels
		.map((id) => labels.find((l) => l.id === id))
		.filter(Boolean);

	const submitLabel = (e) => {
		e.preventDefault();
		const name = labelDraft.trim();
		if (!name) return;
		onAddLabel(name, note.id);
		setLabelDraft("");
	};

	return (
		<Modal
			open
			size="lg"
			title={noteTitle(note) || t("notes.editor.title")}
			onClose={onClose}
			footer={
				<>
					<span className="me-auto text-[10px] text-fgSubtle">
						{dirty
							? t("notes.editor.saving")
							: note.updatedAt
								? t("notes.editor.edited", { when: relativeFa(note.updatedAt) })
								: t("notes.editor.autosave")}
					</span>
					<Button onClick={onClose}>{t("notes.editor.close")}</Button>
				</>
			}
		>
			{/* Card-level settings: colour, pin, checklist mode. */}
			<div className="flex items-center gap-3 flex-wrap">
				<ColorRow value={note.color} onPick={(color) => flushThen({ color })} />
				<Divider />
				<ToolButton
					on={note.pinned}
					label={t(note.pinned ? "notes.card.unpin" : "notes.card.pin")}
					onClick={() => flushThen({ pinned: !note.pinned })}
				>
					<Icons.bookmark className="w-3.5 h-3.5" />
				</ToolButton>
				<ToolButton
					on={note.checklist}
					label={t("notes.editor.checklistMode")}
					onClick={() => flushThen({ checklist: !note.checklist })}
				>
					<Icons.listBullet className="w-3.5 h-3.5" />
				</ToolButton>
			</div>

			<Input
				value={note.title}
				onChange={(e) => flushThen({ title: e.target.value })}
				placeholder={t("notes.editor.titlePlaceholder")}
				dir={dir}
				className="text-[13px] font-bold"
			/>

			{/* Labels. The field both creates a label and attaches it. */}
			<div className="space-y-2">
				<div className="flex items-center gap-1.5 flex-wrap">
					{chips.map((l) => (
						<LabelChip
							key={l.id}
							label={l}
							on
							onClick={() => onToggleLabel(note.id, l.id)}
							onRemove={() => onToggleLabel(note.id, l.id)}
						/>
					))}
					{labels
						.filter((l) => !note.labels.includes(l.id))
						.map((l) => (
							<LabelChip
								key={l.id}
								label={l}
								on={false}
								onClick={() => onToggleLabel(note.id, l.id)}
							/>
						))}
				</div>
				<form onSubmit={submitLabel} className="flex items-center gap-2">
					<Icons.tag className="w-3.5 h-3.5 text-fgSubtle shrink-0" />
					<Input
						value={labelDraft}
						onChange={(e) => setLabelDraft(e.target.value)}
						placeholder={t("notes.editor.newLabel")}
						className="text-[11px] py-1.5"
					/>
					<Button type="submit" className="px-3 py-1.5 text-[11px]">
						{t("notes.editor.addLabel")}
					</Button>
				</form>
			</div>

			{/* Document-level typography. */}
			<div className="flex items-center gap-2 flex-wrap">
				<Select
					value={note.font}
					onChange={(e) => flushThen({ font: e.target.value })}
					className="text-[11px] py-1.5"
					title={t("notes.editor.font")}
				>
					{NOTE_FONTS.map((f) => (
						<option key={f.key} value={f.key}>
							{t(f.labelKey)}
						</option>
					))}
				</Select>
				<Select
					value={note.size}
					onChange={(e) => flushThen({ size: e.target.value })}
					className="text-[11px] py-1.5"
					title={t("notes.editor.size")}
				>
					{NOTE_SIZES.map((s) => (
						<option key={s.key} value={s.key}>
							{t(s.labelKey)}
						</option>
					))}
				</Select>
				<div className="flex items-center gap-1 shrink-0">
					<ToolButton
						on={dir === "rtl"}
						label={t("notes.editor.rtl")}
						onClick={() => flushThen({ dir: "rtl" })}
					>
						{/* A glyph that is itself the right-to-left mark; not translatable UI text. */}
						<span className="font-bold">ع</span>
					</ToolButton>
					<ToolButton
						on={dir === "ltr"}
						label={t("notes.editor.ltr")}
						onClick={() => flushThen({ dir: "ltr" })}
					>
						<span className="font-bold">A</span>
					</ToolButton>
				</div>
			</div>

			{/* Selection-level formatting. */}
			<div className="flex items-center flex-wrap gap-1">
				<ToolButton
					on={marks.bold}
					label={t("notes.editor.bold")}
					onClick={() => exec("bold")}
				>
					<span className="font-black">B</span>
				</ToolButton>
				<ToolButton
					on={marks.italic}
					label={t("notes.editor.italic")}
					onClick={() => exec("italic")}
				>
					<span className="italic font-serif">I</span>
				</ToolButton>
				<ToolButton
					on={marks.underline}
					label={t("notes.editor.underline")}
					onClick={() => exec("underline")}
				>
					<span className="underline">U</span>
				</ToolButton>
				<ToolButton
					on={marks.strikeThrough}
					label={t("notes.editor.strike")}
					onClick={() => exec("strikeThrough")}
				>
					<span className="line-through">S</span>
				</ToolButton>

				<Divider />

				<ToolButton
					on={marks.insertUnorderedList}
					label={t("notes.editor.bullets")}
					onClick={() => exec("insertUnorderedList")}
				>
					<Icons.listBullet className="w-3.5 h-3.5" />
				</ToolButton>
				<ToolButton
					on={marks.insertOrderedList}
					label={t("notes.editor.numbers")}
					onClick={() => exec("insertOrderedList")}
				>
					<Icons.listNumber className="w-3.5 h-3.5" />
				</ToolButton>

				<Divider />

				<ToolButton
					on={marks.justifyRight}
					label={t("notes.editor.alignRight")}
					onClick={() => exec("justifyRight")}
				>
					<Icons.alignRight className="w-3.5 h-3.5" />
				</ToolButton>
				<ToolButton
					on={marks.justifyCenter}
					label={t("notes.editor.alignCenter")}
					onClick={() => exec("justifyCenter")}
				>
					<Icons.alignCenter className="w-3.5 h-3.5" />
				</ToolButton>
				<ToolButton
					on={marks.justifyLeft}
					label={t("notes.editor.alignLeft")}
					onClick={() => exec("justifyLeft")}
				>
					<Icons.alignLeft className="w-3.5 h-3.5" />
				</ToolButton>

				<Divider />

				{HIGHLIGHTS.map((h) => (
					<ToolButton
						key={h.key}
						label={t("notes.editor.highlight", { color: t(h.labelKey) })}
						onClick={() => exec("hiliteColor", h.css)}
					>
						<span className={`w-3 h-3 rounded-full ${h.dot}`} />
					</ToolButton>
				))}
				<ToolButton
					label={t("notes.editor.clearHighlight")}
					onClick={() => exec("hiliteColor", "transparent")}
				>
					<span className="w-3 h-3 rounded-full border border-borderDark" />
				</ToolButton>

				<Divider />

				<ToolButton
					label={t("notes.editor.clearFormat")}
					onClick={() => exec("removeFormat")}
				>
					<Icons.eraser className="w-3.5 h-3.5" />
				</ToolButton>
			</div>

			{/* A rich-text surface has to be contentEditable — a <textarea> cannot
			    hold the bold/italic/list markup this editor produces — so the
			    semantic-element suggestion does not apply. */}
			{/* biome-ignore lint/a11y/useSemanticElements: see above */}
			<div
				ref={editorRef}
				contentEditable
				suppressContentEditableWarning
				role="textbox"
				tabIndex={0}
				aria-multiline="true"
				aria-label={t("notes.editor.body")}
				dir={dir}
				data-placeholder={t(
					note.checklist
						? "notes.editor.placeholderChecklist"
						: "notes.editor.placeholder",
				)}
				onInput={queueSave}
				onBlur={() => {
					clearTimeout(saveTimer.current);
					if (pending.current && editorRef.current)
						persist(editorRef.current.innerHTML);
				}}
				onKeyUp={syncMarks}
				onMouseUp={syncMarks}
				onPaste={onPaste}
				className="rich-note min-h-[14rem] max-h-[50vh] overflow-y-auto bg-canvas border border-borderDark rounded-2xl px-3.5 py-3 text-fgBody leading-relaxed focus:outline-none focus:border-primary transition"
				style={{ fontFamily: fontCss(note.font), fontSize: sizeCss(note.size) }}
			/>
			<p className="text-[10px] text-fgSubtle">{t("notes.editor.pasteNote")}</p>
		</Modal>
	);
}

/* ------------------------------------------------------------- quick add -- */

/** The dashed "+" card. Typing here creates a note without the modal. */
function QuickAdd({ onCreate, compact }) {
	const t = useT();
	const [text, setText] = useState("");
	const [open, setOpen] = useState(false);

	const commit = (openEditor = false) => {
		const trimmed = text.trim();
		setText("");
		setOpen(false);
		if (!trimmed && !openEditor) return;
		onCreate(trimmed ? textToHtml(trimmed) : "", openEditor);
	};

	if (!open)
		return (
			<button
				type="button"
				onClick={() => setOpen(true)}
				className={`rounded-2xl border border-dashed border-borderDark text-fgMuted hover:text-fg hover:border-emerald-500/60 hover:bg-elevated/40 transition flex flex-col items-center justify-center gap-1.5 ${
					compact ? "min-h-[7rem]" : "min-h-[9rem]"
				}`}
			>
				<Icons.plus className="w-5 h-5" />
				<span className="text-[11px]">{t("notes.quickAdd.new")}</span>
			</button>
		);

	return (
		<div
			className={`rounded-2xl border border-emerald-500/50 bg-elevated/40 p-3 flex flex-col gap-2 ${
				compact ? "min-h-[7rem]" : "min-h-[9rem]"
			}`}
		>
			{/* A plain textarea, not the rich editor: the point of the quick-add is
			    that a one-line reminder costs no dialog. */}
			<textarea
				// biome-ignore lint/a11y/noAutofocus: the card only renders after a deliberate click on it
				autoFocus
				value={text}
				onChange={(e) => setText(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Escape") {
						setText("");
						setOpen(false);
					}
					// Enter saves, Shift+Enter adds a line — the sticky-note reflex.
					if (e.key === "Enter" && !e.shiftKey) {
						e.preventDefault();
						commit();
					}
				}}
				onBlur={() => commit()}
				dir="auto"
				placeholder={t("notes.quickAdd.placeholder")}
				className="flex-1 w-full bg-transparent text-[12px] text-fgBody placeholder:text-fgSubtle resize-none focus:outline-none leading-relaxed"
			/>
			<div className="flex items-center justify-end gap-2">
				<Button
					className="px-2.5 py-1 text-[10px]"
					// mousedown, not click: the textarea's blur would commit first and
					// unmount this button before a click could land.
					onMouseDown={(e) => {
						e.preventDefault();
						commit(true);
					}}
				>
					{t("notes.quickAdd.fullEditor")}
				</Button>
				<Button
					variant="primary"
					className="px-2.5 py-1 text-[10px]"
					onMouseDown={(e) => {
						e.preventDefault();
						commit();
					}}
				>
					{t("notes.quickAdd.save")}
				</Button>
			</div>
		</div>
	);
}

/* ------------------------------------------------------------------ tab -- */

export default function Notes() {
	const { t } = useI18n();
	const { state: store, update } = useStore();
	const toast = useToast();
	const board = store.noteBoard;
	const fa = store.settings.faDigits;

	const [query, setQuery] = useState("");
	const [labelFilter, setLabelFilter] = useState("");
	const [sort, setSort] = useState("manual");
	const [view, setView] = useState("cozy");
	const [shelf, setShelf] = useState("board");
	const [openId, setOpenId] = useState(null);
	const [colorForId, setColorForId] = useState(null);
	const [selected, setSelected] = useState([]);
	const [confirm, setConfirm] = useState(null);
	const [labelsOpen, setLabelsOpen] = useState(false);
	const [labelDraft, setLabelDraft] = useState("");
	const [labelColor, setLabelColor] = useState(LABEL_COLORS[0].key);
	const dragId = useRef(null);

	const setBoard = useCallback(
		(next) =>
			update((prev) => ({
				...prev,
				noteBoard: typeof next === "function" ? next(prev.noteBoard) : next,
			})),
		[update],
	);

	const archived = shelf === "archive";
	const counts = useMemo(() => boardCounts(board), [board]);
	const perLabel = useMemo(() => labelCounts(board), [board]);
	const { pinned, rest } = useMemo(
		() => selectNotes(board, { query, labelId: labelFilter, sort, archived }),
		[board, query, labelFilter, sort, archived],
	);

	const open = openId ? board.notes.find((n) => n.id === openId) : null;
	const selectMode = selected.length > 0;
	const compact = view === "compact";

	// A label that gets deleted while it is the active filter would leave the
	// wall looking empty with no way back.
	useEffect(() => {
		if (labelFilter && !board.labels.some((l) => l.id === labelFilter))
			setLabelFilter("");
	}, [board.labels, labelFilter]);

	// Likewise a note deleted from under the open dialog, or from under a
	// selection (a restored backup replaces the whole board).
	useEffect(() => {
		if (openId && !board.notes.some((n) => n.id === openId)) setOpenId(null);
		setSelected((prev) => {
			const live = prev.filter((id) => board.notes.some((n) => n.id === id));
			return live.length === prev.length ? prev : live;
		});
	}, [board.notes, openId]);

	/* ------------------------------------------------------------ actions */

	const create = (html, openEditor) => {
		let created = null;
		setBoard((prev) => {
			const { board: next, note } = addNote(prev, {
				html,
				// A note made while a label filter is on gets that label, so it does
				// not vanish from the view it was created in.
				labels: labelFilter ? [labelFilter] : [],
			});
			created = note;
			return next;
		});
		if (!created) {
			toast(
				t("notes.toasts.maxNotes", {
					count: MAX_NOTES,
					n: fa ? toFa(MAX_NOTES) : MAX_NOTES,
				}),
			);
			return;
		}
		if (openEditor) setOpenId(created.id);
	};

	const patch = (id, patchBody) =>
		setBoard((prev) => patchNote(prev, id, patchBody));

	/**
	 * Deleting is destructive and the only undo is this toast, so the note and
	 * its place in the manual order are captured before the write.
	 */
	const destroy = (id) => {
		const note = board.notes.find((n) => n.id === id);
		if (!note) return;
		const at = board.order.indexOf(id);
		setBoard((prev) => removeNote(prev, id));
		setOpenId((prev) => (prev === id ? null : prev));
		toast(t("notes.toasts.deleted"), {
			label: t("notes.toasts.undo"),
			onClick: () => setBoard((prev) => restoreNote(prev, note, at)),
		});
	};

	const duplicate = (id) => {
		let made = null;
		setBoard((prev) => {
			const { board: next, note } = duplicateNote(prev, id);
			made = note;
			return next;
		});
		toast(t(made ? "notes.toasts.duplicated" : "notes.toasts.full"));
	};

	const addBoardLabel = (name, attachTo) => {
		let made = null;
		setBoard((prev) => {
			const { board: next, label } = addLabel(prev, name, labelColor);
			made = label;
			if (!label) return prev;
			return attachTo ? labelNotes(next, [attachTo], label.id) : next;
		});
		if (!made) toast(t("notes.toasts.labelsFull"));
	};

	/* ------------------------------------------------------------- bulk */

	const clearSelection = () => setSelected([]);

	const toggleSelect = (id) =>
		setSelected((prev) =>
			prev.includes(id) ? prev.filter((entry) => entry !== id) : [...prev, id],
		);

	const bulkColor = (color) => {
		setBoard((prev) => colorNotes(prev, selected, color));
		clearSelection();
	};

	const bulkPin = (on) => {
		setBoard((prev) => pinNotes(prev, selected, on));
		clearSelection();
	};

	const bulkArchive = (on) => {
		setBoard((prev) => archiveNotes(prev, selected, on));
		toast(t(on ? "notes.toasts.archived" : "notes.toasts.unarchived"));
		clearSelection();
	};

	const bulkLabel = (labelId) => {
		setBoard((prev) => labelNotes(prev, selected, labelId));
		clearSelection();
	};

	const bulkDelete = () => {
		// Multi-delete has no undo toast — too much state to restore reliably —
		// so it is the one action that asks first.
		const ids = selected;
		setConfirm({
			title: t("notes.bulkDelete.title"),
			body: t("notes.bulkDelete.body", {
				count: ids.length,
				n: fa ? toFa(ids.length) : ids.length,
			}),
			confirmLabel: t("notes.bulkDelete.confirm"),
			onConfirm: () => {
				setBoard((prev) => removeNotes(prev, ids));
				clearSelection();
				setConfirm(null);
				toast(t("notes.toasts.bulkDeleted"));
			},
		});
	};

	/* ------------------------------------------------------------- drag */

	// Reordering writes through to the manual order, so a drag while a derived
	// sort is on would look like it did nothing. The handlers are wired only in
	// manual mode; the cards are not draggable otherwise.
	const manual = sort === "manual" && !archived;

	const onDragEnter = (id) => {
		if (!manual || !dragId.current || dragId.current === id) return;
		setBoard((prev) => moveNote(prev, dragId.current, id));
	};

	/* ------------------------------------------------------------ render */

	const gridClass = compact
		? "grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(10.5rem,1fr))] items-start"
		: "grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))] items-start";

	const cardProps = (note) => ({
		note,
		labels: board.labels,
		fa,
		compact,
		selected: selected.includes(note.id),
		selectMode,
		onOpen: () => setOpenId(note.id),
		onToggleSelect: () => toggleSelect(note.id),
		onPin: () => patch(note.id, { pinned: !note.pinned }),
		onColor: () => setColorForId(note.id),
		onArchive: () => {
			setBoard((prev) => archiveNotes(prev, [note.id], !note.archived));
			toast(
				t(note.archived ? "notes.toasts.unarchived" : "notes.toasts.archived"),
			);
		},
		onDuplicate: () => duplicate(note.id),
		onDelete: () => destroy(note.id),
		onToggleItem: (at) =>
			patch(note.id, { html: toggleChecklistItem(note, at) }),
		dragging: dragId.current === note.id,
		onDragStart: manual ? () => (dragId.current = note.id) : undefined,
		onDragEnter: manual ? () => onDragEnter(note.id) : undefined,
		onDragEnd: manual ? () => (dragId.current = null) : undefined,
	});

	const colorTarget = colorForId
		? board.notes.find((n) => n.id === colorForId)
		: null;

	return (
		<div className="space-y-5 fade-in">
			{/* The board's own toolbar: search, label filter, sort, density. */}
			<Card className="p-4 lg:p-5 space-y-3">
				<div className="flex items-center gap-2 flex-wrap">
					<div className="relative flex-1 min-w-[12rem]">
						<Icons.filter className="w-3.5 h-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-fgSubtle pointer-events-none" />
						<Input
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={t("notes.toolbar.search")}
							className="ps-9 text-[12px]"
						/>
					</div>
					<Select
						value={sort}
						onChange={(e) => setSort(e.target.value)}
						className="text-[11px] py-1.5 w-auto"
						title={t("notes.toolbar.sort")}
					>
						{SORTS.map((s) => (
							<option key={s.key} value={s.key}>
								{t(s.labelKey)}
							</option>
						))}
					</Select>
					<Select
						value={view}
						onChange={(e) => setView(e.target.value)}
						className="text-[11px] py-1.5 w-auto"
						title={t("notes.toolbar.layout")}
					>
						{VIEWS.map((v) => (
							<option key={v.key} value={v.key}>
								{t(v.labelKey)}
							</option>
						))}
					</Select>
					<div className="flex items-center gap-1 bg-canvas border border-borderDark rounded-full p-0.5 shrink-0">
						{[
							{
								key: "board",
								label: t("notes.toolbar.board"),
								count: counts.active,
							},
							{
								key: "archive",
								label: t("notes.toolbar.archive"),
								count: counts.archived,
							},
						].map((s) => (
							<button
								key={s.key}
								type="button"
								onClick={() => {
									setShelf(s.key);
									clearSelection();
								}}
								className={`px-3 py-1.5 rounded-full text-[11px] transition ${
									shelf === s.key
										? "bg-primary text-onPrimary font-bold"
										: "text-fgMuted hover:text-fg"
								}`}
							>
								{s.label}
								{s.count > 0 && ` · ${fa ? toFa(s.count) : s.count}`}
							</button>
						))}
					</div>
					<Button
						className="px-3 py-1.5 text-[11px] shrink-0"
						onClick={() => setLabelsOpen(true)}
					>
						<Icons.tag className="w-3.5 h-3.5" />
						<span>{t("notes.toolbar.labels")}</span>
					</Button>
				</div>

				{board.labels.length > 0 && (
					<div className="flex items-center gap-1.5 flex-wrap">
						<button
							type="button"
							onClick={() => setLabelFilter("")}
							className={`px-2.5 py-1 rounded-full border text-[10px] transition ${
								labelFilter
									? "border-borderDark text-fgMuted hover:text-fg"
									: "border-emerald-500/50 bg-emerald-500/15 text-brandSoft font-bold"
							}`}
						>
							{t("notes.toolbar.all")}
						</button>
						{board.labels.map((l) => (
							<LabelChip
								key={l.id}
								label={l}
								count={perLabel.get(l.id) ?? 0}
								on={labelFilter === l.id}
								onClick={() =>
									setLabelFilter((prev) => (prev === l.id ? "" : l.id))
								}
							/>
						))}
					</div>
				)}
			</Card>

			{/* The bulk bar. Only rendered while something is selected, so it never
			    takes space on an idle board. */}
			{selectMode && (
				<Card className="p-3 flex items-center gap-2 flex-wrap sticky top-2 z-20">
					<span className="text-[11px] font-bold text-fg">
						{t("notes.bulk.selected", {
							count: selected.length,
							n: fa ? toFa(selected.length) : selected.length,
						})}
					</span>
					<Divider />
					<ColorRow value={null} onPick={bulkColor} />
					<Divider />
					{!archived && (
						<>
							<Button
								className="px-2.5 py-1 text-[10px]"
								onClick={() => bulkPin(true)}
							>
								{t("notes.bulk.pin")}
							</Button>
							<Button
								className="px-2.5 py-1 text-[10px]"
								onClick={() => bulkPin(false)}
							>
								{t("notes.bulk.unpin")}
							</Button>
						</>
					)}
					<Button
						className="px-2.5 py-1 text-[10px]"
						onClick={() => bulkArchive(!archived)}
					>
						{t(archived ? "notes.card.restore" : "notes.card.archive")}
					</Button>
					{board.labels.length > 0 && (
						<Select
							value=""
							onChange={(e) => e.target.value && bulkLabel(e.target.value)}
							className="text-[10px] py-1 w-auto"
							title={t("notes.bulk.addLabel")}
						>
							<option value="">{t("notes.bulk.addLabelOption")}</option>
							{board.labels.map((l) => (
								<option key={l.id} value={l.id}>
									{l.name}
								</option>
							))}
						</Select>
					)}
					<Button
						variant="danger"
						className="px-2.5 py-1 text-[10px]"
						onClick={bulkDelete}
					>
						{t("notes.card.delete")}
					</Button>
					<Button
						className="px-2.5 py-1 text-[10px] ms-auto"
						onClick={clearSelection}
					>
						{t("notes.bulk.cancel")}
					</Button>
				</Card>
			)}

			{pinned.length > 0 && (
				<section className="space-y-2.5">
					<h3 className="flex items-center gap-1.5 text-[11px] font-bold text-fgMuted">
						<Icons.bookmark className="w-3.5 h-3.5" />
						{t("notes.sections.pinned")}
					</h3>
					<div className={gridClass}>
						{pinned.map((note) => (
							<NoteCard key={note.id} {...cardProps(note)} />
						))}
					</div>
				</section>
			)}

			<section className="space-y-2.5">
				{pinned.length > 0 && (
					<h3 className="text-[11px] font-bold text-fgMuted">
						{t("notes.sections.others")}
					</h3>
				)}
				<div className={gridClass}>
					{/* The quick-add sits first on the board, and is absent from the
					    archive, where a new note would make no sense. */}
					{!archived && <QuickAdd onCreate={create} compact={compact} />}
					{rest.map((note) => (
						<NoteCard key={note.id} {...cardProps(note)} />
					))}
				</div>
				{rest.length === 0 && pinned.length === 0 && (
					<p className="text-xs text-fgSubtle text-center py-6">
						{archived
							? t("notes.empty.archive")
							: query || labelFilter
								? t("notes.empty.noMatch")
								: t("notes.empty.board")}
					</p>
				)}
			</section>

			{open && (
				<NoteEditor
					note={open}
					labels={board.labels}
					onPatch={(body) => patch(open.id, body)}
					onClose={() => {
						// An untouched note left empty would otherwise litter the wall
						// with a blank card every time the dialog is opened by mistake.
						const current = board.notes.find((n) => n.id === open.id);
						if (current && isNoteEmpty(current))
							setBoard((prev) => removeNote(prev, open.id));
						setOpenId(null);
					}}
					onAddLabel={addBoardLabel}
					onToggleLabel={(noteId, labelId) =>
						setBoard((prev) => toggleNoteLabel(prev, noteId, labelId))
					}
				/>
			)}

			{/* The per-card colour picker, kept as its own small dialog so the card
			    does not need a popover layer of its own. */}
			<Modal
				open={Boolean(colorTarget)}
				size="sm"
				title={t("notes.card.color")}
				onClose={() => setColorForId(null)}
			>
				<ColorRow
					value={colorTarget?.color}
					onPick={(color) => {
						patch(colorForId, { color });
						setColorForId(null);
					}}
					className="justify-center py-2"
				/>
			</Modal>

			{/* Label management: rename, recolour, delete. */}
			<Modal
				open={labelsOpen}
				title={t("notes.labels.title")}
				onClose={() => setLabelsOpen(false)}
				footer={
					<Button onClick={() => setLabelsOpen(false)}>
						{t("notes.editor.close")}
					</Button>
				}
			>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						const name = labelDraft.trim();
						if (!name) return;
						addBoardLabel(name);
						setLabelDraft("");
					}}
					className="space-y-2"
				>
					<Input
						value={labelDraft}
						onChange={(e) => setLabelDraft(e.target.value)}
						placeholder={t("notes.labels.newName")}
						className="text-[12px]"
					/>
					<div className="flex items-center justify-between gap-2">
						<ColorRow value={labelColor} onPick={setLabelColor} />
						<Button
							type="submit"
							variant="primary"
							className="px-3 py-1.5 text-[11px]"
						>
							{t("notes.editor.addLabel")}
						</Button>
					</div>
				</form>

				{board.labels.length === 0 ? (
					<p className="text-xs text-fgSubtle">{t("notes.labels.none")}</p>
				) : (
					<ul className="space-y-2">
						{board.labels.map((l) => (
							<li key={l.id} className="flex items-center gap-2">
								<Input
									value={l.name}
									onChange={(e) =>
										setBoard((prev) =>
											patchLabel(prev, l.id, { name: e.target.value }),
										)
									}
									className="text-[11px] py-1.5"
								/>
								<ColorRow
									value={l.color}
									onPick={(color) =>
										setBoard((prev) => patchLabel(prev, l.id, { color }))
									}
								/>
								<IconButton
									label={t("notes.labels.removeLabel", { name: l.name })}
									tone="hover:text-danger"
									onClick={() =>
										setConfirm({
											title: t("notes.labels.deleteTitle"),
											body: t("notes.labels.deleteBody", { name: l.name }),
											confirmLabel: t("notes.labels.deleteConfirm"),
											onConfirm: () => {
												setBoard((prev) => removeLabel(prev, l.id));
												setConfirm(null);
											},
										})
									}
								>
									<Icons.trash className="w-3.5 h-3.5" />
								</IconButton>
							</li>
						))}
					</ul>
				)}
			</Modal>

			<Modal
				open={Boolean(confirm)}
				size="sm"
				title={confirm?.title ?? ""}
				onClose={() => setConfirm(null)}
				footer={
					<>
						<Button onClick={() => setConfirm(null)}>
							{t("notes.bulk.cancel")}
						</Button>
						<Button variant="danger" onClick={() => confirm?.onConfirm()}>
							{confirm?.confirmLabel ?? t("notes.confirm.ok")}
						</Button>
					</>
				}
			>
				<p className="text-xs text-fgBody leading-relaxed">{confirm?.body}</p>
			</Modal>
		</div>
	);
}
