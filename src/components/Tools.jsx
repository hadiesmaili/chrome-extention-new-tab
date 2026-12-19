import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getLocale } from "../i18n/index.js";
import { useT } from "../i18n/react.jsx";
import { toFa } from "../lib/datetime";
import {
	CHARSETS,
	crackTime,
	DEFAULT_OPTIONS,
	generatePassword,
	MAX_LENGTH,
	MIN_LENGTH,
	poolSize,
	scorePassword,
} from "../lib/password";
import {
	copyToClipboard,
	countWords,
	formatJson,
	generateLorem,
	generateNationalId,
	generatePostalCode,
	jsonFoldRanges,
	jsonStats,
	minifyJson,
	tokenizeJson,
	uuidV4,
} from "../lib/tools";
import { useStore } from "../store";
import {
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Select,
	useStickyState,
	useToast,
} from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* The image toolkit carries the canvas pipeline and the ZIP writer, neither of
   which the other tools need. Split out so opening a new tab does not parse it
   until the Image Editor section is actually picked. */
const ImageToolkit = lazy(() => import("./ImageToolkit"));

/* Split out for the same reason: the colour-space maths and the five panes
   are only needed once the Color Studio is opened. */
const ColorStudio = lazy(() => import("./ColorStudio"));

/* And again for the PDF writer, which pulls in the canvas pipeline too. */
const ImageToPdf = lazy(() => import("./ImageToPdf"));

/* The clipboard history opens its own IndexedDB and decodes thumbnails, so it
   too waits until the Clipboard section is picked. */
const ClipboardManager = lazy(() => import("./ClipboardManager"));

/* The Transformer section carries the URL codecs and the whole JWT tool — the
   HMAC signing and the claim tables included — so it waits its turn too. */
const Transformer = lazy(() => import("./Transformer"));

/* ------------------------------------------------------------ JSON tool -- */

/** `text-xs` (12px) at `leading-relaxed` (1.625), pinned so the gutter, the
    textarea and the caret-line band share one row height. */
const LINE_PX = 19.5;

/** Shared empty fold set, so "nothing collapsed" is one stable reference. */
const NO_FOLDS = new Set();

/** Colours for `tokenizeJson`'s token types. These are theme tokens, not raw
    hex: the editor sits on `bg-canvas`, which is near-black under Obsidian/OLED
    but near-white under "Obsidian Light" and "Sandstone", so a hardcoded white
    key would vanish on the light themes. Each token below is already contrast
    checked per theme in `index.css` — keys take the brightest step of the text
    ramp and string values the brand accent, with the remaining literals on
    their own accents so a number is never mistaken for a string. */
const JSON_TOKEN_CLASS = {
	key: "text-fg font-semibold",
	string: "text-brand",
	number: "text-info",
	boolean: "text-insight",
	null: "text-fgMuted italic",
	punct: "text-fgMuted",
	plain: "text-fgBody",
};

const parseJson = (src) => {
	if (!src.trim()) return { ok: null };
	try {
		return { ok: true, value: JSON.parse(src) };
	} catch (err) {
		return { ok: false, error: err.message };
	}
};

/** Square icon button used by the JSON panes and their header. */
const JsonIconBtn = ({
	title,
	onClick,
	tone = "default",
	active,
	children,
}) => (
	<button
		type="button"
		onClick={onClick}
		title={title}
		aria-label={title}
		aria-pressed={active === undefined ? undefined : active}
		className={`w-7 h-7 grid place-items-center rounded-lg border transition shrink-0 ${
			active
				? "bg-primary border-primary text-onPrimary"
				: tone === "danger"
					? "bg-surface/90 border-borderDark text-fgMuted hover:text-danger hover:border-rose-500/40"
					: tone === "brand"
						? "bg-surface/90 border-borderDark text-brand hover:border-emerald-500/50"
						: "bg-surface/90 border-borderDark text-fgMuted hover:text-fgBody"
		}`}
	>
		{children}
	</button>
);

/**
 * Scroll-synced gutter + textarea. Line numbers sit in a fixed-width column;
 * the per-pane actions float over the text as a sticky overlay.
 */
function JsonEditor({
	value,
	onChange,
	placeholder,
	actions,
	highlight = false,
	className = "",
}) {
	const t = useT();
	const gutterRef = useRef(null);
	const highlightRef = useRef(null);
	const lines = useMemo(() => value.split("\n"), [value]);
	const digits = String(lines.length).length;
	const foldRanges = useMemo(() => jsonFoldRanges(value), [value]);
	// Opener lines the user has collapsed. Line numbers mean nothing once the
	// text changes, so any edit (format, minify, paste…) drops every fold.
	// The set is stamped with the text it was made for, so a stale one is
	// ignored on the very render the text changes instead of a frame later.
	const [foldState, setFoldState] = useState({ for: value, lines: NO_FOLDS });
	const folded = foldState.for === value ? foldState.lines : NO_FOLDS;
	const isFolded = folded.size > 0;

	const toggleFold = (line) => {
		const next = new Set(folded);
		if (next.has(line)) next.delete(line);
		else next.add(line);
		setFoldState({ for: value, lines: next });
	};

	// The rows actually shown: a collapsed block becomes one row, `{…}` joined
	// with whatever trails its closer (`},`). Folds nested inside a collapsed
	// block are skipped over with it but keep their state for when it reopens.
	const rows = useMemo(() => {
		if (!isFolded) return lines.map((text, line) => ({ line, text }));
		const out = [];
		for (let line = 0; line < lines.length; line++) {
			const range = folded.has(line) && foldRanges.get(line);
			if (range) {
				out.push({
					line,
					text: `${lines[line].slice(0, range.openCol + 1)}…${lines[range.end].slice(range.closeCol)}`,
				});
				line = range.end;
			} else out.push({ line, text: lines[line] });
		}
		return out;
	}, [lines, folded, foldRanges, isFolded]);
	// While anything is collapsed the textarea shows this folded copy read-only:
	// an edit there could not be mapped back onto the hidden text.
	const shown = isFolded ? rows.map((r) => r.text).join("\n") : value;
	// The caret line is tracked by hand: a textarea cannot style one of its own
	// lines, so the highlight is a band painted behind the text.
	const [caretLine, setCaretLine] = useState(0);
	const [focused, setFocused] = useState(false);
	const [scrollTop, setScrollTop] = useState(0);

	// Only tokenized once highlighting is on, so the plain editor pays nothing.
	const tokens = useMemo(
		() => (highlight ? tokenizeJson(shown) : null),
		[highlight, shown],
	);

	const syncScroll = (e) => {
		if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop;
		// The colour layer scrolls in both axes with the textarea. It is driven
		// imperatively rather than through state so it cannot lag a frame behind
		// the text the user is typing over it.
		if (highlightRef.current) {
			highlightRef.current.scrollTop = e.target.scrollTop;
			highlightRef.current.scrollLeft = e.target.scrollLeft;
		}
		setScrollTop(e.target.scrollTop);
	};

	// `wrap="off"` keeps one visual row per logical line, so the band and the
	// gutter stay aligned with `value.split("\n")`.
	const trackCaret = (e) => {
		const upto = e.target.value.slice(0, e.target.selectionStart);
		setCaretLine(upto.split("\n").length - 1);
	};

	return (
		<div
			className={`relative flex min-h-0 bg-canvas border border-borderDark rounded-2xl overflow-hidden focus-within:border-emerald-500/70 transition ${className}`}
			dir="ltr"
		>
			<div
				ref={gutterRef}
				aria-hidden="true"
				className="shrink-0 overflow-hidden select-none bg-elevated/60 border-e border-borderDark text-fgMuted code-font text-xs py-4 text-end"
				style={{
					width: `calc(${digits}ch + 1.5rem + 14px)`,
					lineHeight: `${LINE_PX}px`,
				}}
			>
				{/* The horizontal padding sits on each row, not on the column, so a
				    highlighted row's background spans the full gutter width. Rows
				    carry their original line number, so a fold leaves a visible gap
				    in the numbering just like a code editor. */}
				{rows.map(({ line }, i) => {
					const foldable = foldRanges.has(line);
					const closed = folded.has(line);
					return (
						<div
							key={line}
							className={`flex items-center justify-end gap-1 ps-2 pe-1 ${
								focused && i === caretLine ? "bg-emerald-500/15 text-brand" : ""
							}`}
						>
							<span>{line + 1}</span>
							{foldable ? (
								<button
									type="button"
									tabIndex={-1}
									onMouseDown={(e) => e.preventDefault()}
									onClick={() => toggleFold(line)}
									title={closed ? t("tools.json.unfold") : t("tools.json.fold")}
									className={`w-2.5 shrink-0 leading-none transition hover:text-brand ${
										closed ? "text-brand" : ""
									}`}
								>
									{closed ? "▸" : "▾"}
								</button>
							) : (
								<span className="w-2.5 shrink-0" />
							)}
						</div>
					);
				})}
			</div>
			<div className="relative flex-1 min-w-0 h-full">
				{/* The caret line's band. It lives behind the transparent textarea and
				    shifts with the scroll instead of scrolling itself. */}
				{focused && (
					<div
						aria-hidden="true"
						className="absolute inset-x-0 bg-emerald-500/10 pointer-events-none"
						style={{
							height: `${LINE_PX}px`,
							top: `calc(1rem + ${caretLine * LINE_PX}px - ${scrollTop}px)`,
						}}
					/>
				)}
				{/* The colour layer. A textarea cannot paint its own syntax, so the
				    coloured copy sits behind it and the textarea's own glyphs go
				    transparent — only its caret and selection stay visible. Every
				    metric below (`p-4 pe-12`, `text-xs`, `code-font`, `LINE_PX`,
				    no wrapping) must match the textarea exactly or the two copies
				    drift apart as the text gets longer. */}
				{tokens && (
					<pre
						ref={highlightRef}
						aria-hidden="true"
						dir="ltr"
						style={{ lineHeight: `${LINE_PX}px`, tabSize: 2 }}
						className="absolute inset-0 w-full h-full m-0 overflow-hidden pointer-events-none code-font text-xs p-4 pe-12 whitespace-pre"
					>
						{tokens.map((token) => (
							<span key={token.at} className={JSON_TOKEN_CLASS[token.type]}>
								{token.text}
							</span>
						))}
					</pre>
				)}
				<textarea
					value={shown}
					readOnly={isFolded}
					title={isFolded ? t("tools.json.foldedReadonly") : undefined}
					onChange={(e) => {
						onChange(e.target.value);
						trackCaret(e);
					}}
					onScroll={syncScroll}
					onSelect={trackCaret}
					onKeyUp={trackCaret}
					onClick={trackCaret}
					onFocus={(e) => {
						setFocused(true);
						trackCaret(e);
					}}
					onBlur={() => setFocused(false)}
					wrap="off"
					spellCheck={false}
					dir="ltr"
					placeholder={placeholder}
					style={{ lineHeight: `${LINE_PX}px`, tabSize: 2 }}
					className={`relative w-full h-full bg-transparent code-font text-xs p-4 pe-12 focus:outline-none border-0 resize-none overflow-auto ${
						tokens
							? "text-transparent caret-brand selection:bg-emerald-500/30"
							: "text-fgBody"
					}`}
				/>
			</div>
			{actions && (
				<div className="absolute top-2 end-4 z-10 flex flex-col gap-1 p-1 rounded-xl bg-surface/80 border border-borderDark backdrop-blur-sm">
					{actions}
				</div>
			)}
		</div>
	);
}

function JsonStatusBar({ feedback, parsed, meta }) {
	const t = useT();
	return (
		<div
			className={`text-xs px-3.5 py-2 rounded-xl flex items-center justify-between gap-3 border shrink-0 ${
				feedback?.ok === false || parsed.ok === false
					? "text-danger bg-rose-500/10 border-rose-500/20"
					: "text-brand bg-emerald-500/10 border-emerald-500/20"
			}`}
		>
			<span className="min-w-0 truncate">
				{feedback
					? `${feedback.ok ? "✓" : "✕"} ${feedback.message}`
					: parsed.ok === false
						? `✕ ${parsed.error}`
						: `✓ ${t("tools.json.ready")}`}
			</span>
			<span className="text-[10px] text-fgMuted  shrink-0 flex items-center gap-2">
				{feedback ? `${feedback.ms}ms` : ""}
				{meta}
			</span>
		</div>
	);
}

function JsonTool() {
	const t = useT();
	const { state, update } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const text = state.scratch.json;
	const [feedback, setFeedback] = useState(null);
	const [indent, setIndent] = useState(2);
	const [fullscreen, setFullscreen] = useState(false);
	const [split, setSplit] = useState("off"); // off | vertical | horizontal
	const [textB, setTextB] = useState("");
	const [feedbackB, setFeedbackB] = useState(null);
	// Syntax colouring is opt-in per pane and switched on by that pane's own
	// beautify button, as asked: until then the pane stays plain text.
	const [highlight, setHighlight] = useState(false);
	const [highlightB, setHighlightB] = useState(false);

	const setText = (value) =>
		update((prev) => ({ ...prev, scratch: { ...prev.scratch, json: value } }));

	const parsed = useMemo(() => parseJson(text), [text]);
	const parsedB = useMemo(() => parseJson(textB), [textB]);

	/** Returns whether the operation succeeded, so a caller can gate follow-up
	    work (arming the syntax colouring) on the document having actually
	    parsed — the throw is handled here, so it never reaches the caller. */
	const runOn = (src, write, setFb) => (fn, successMsg) => {
		const started = performance.now();
		try {
			write(fn(src));
			const stats = jsonStats(JSON.parse(src));
			setFb({
				ok: true,
				message: t("tools.json.stats", {
					message: successMsg,
					keys: num(stats.keys, fa),
					depth: num(stats.depth, fa),
				}),
				ms: Math.round(performance.now() - started),
			});
			return true;
		} catch (err) {
			setFb({
				ok: false,
				message: err.message,
				ms: Math.round(performance.now() - started),
			});
			return false;
		}
	};

	const run = runOn(text, setText, setFeedback);
	const runB = runOn(textB, setTextB, setFeedbackB);

	// Escape leaves fullscreen.
	useEffect(() => {
		if (!fullscreen) return undefined;
		const onKey = (e) => {
			if (e.key === "Escape") setFullscreen(false);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [fullscreen]);

	// The page shell animates with `fade-in`, whose `both` fill-mode leaves a
	// transform on an ancestor — that would make it the containing block for a
	// `fixed` overlay, so the fullscreen layer is portalled to <body> instead.
	useEffect(() => {
		if (!fullscreen) return undefined;
		const prev = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			document.body.style.overflow = prev;
		};
	}, [fullscreen]);

	const status =
		parsed.ok === null
			? t("tools.json.statusEmpty")
			: parsed.ok
				? t("tools.json.statusValid")
				: t("tools.json.statusError");

	const statusChip = (
		<div className="flex items-center gap-2 shrink-0">
			<span
				className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
					parsed.ok === false
						? "bg-rose-500/20 text-danger"
						: "bg-emerald-500/20 text-brand"
				}`}
			>
				{status}
			</span>
			<span className="text-[11px] text-fgMuted  hidden sm:inline">
				{t("tools.json.chars", { n: num(text.length, fa) })}
			</span>
		</div>
	);

	/** Per-pane overlay: beautify, minify, syntax check, copy, clear, and — while
	    the split is open — a close-split button on both panes. Copy takes only
	    that pane's own text. Beautifying turns that pane's syntax colouring on. */
	const paneActions = (runner, onClear, paneText, onBeautified) => (
		<>
			<JsonIconBtn
				tone="brand"
				title={t("tools.json.beautify")}
				onClick={() => {
					// Only arm colouring when the document actually parsed: colouring a
					// document that failed to beautify would just stain the error.
					if (
						runner((src) => formatJson(src, indent), t("tools.json.beautified"))
					)
						onBeautified();
				}}
			>
				<Icons.check className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				title={t("tools.json.minify")}
				onClick={() => runner(minifyJson, t("tools.json.minified"))}
			>
				<Icons.zip className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				title={t("tools.json.check")}
				onClick={() =>
					runner((src) => {
						JSON.parse(src);
						return src;
					}, t("tools.json.syntaxOk"))
				}
			>
				<Icons.braces className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				title={t("tools.json.copyPane")}
				onClick={async () => {
					await copyToClipboard(paneText);
					toast(t("tools.json.copied"));
				}}
			>
				<Icons.copy className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				tone="danger"
				title={t("tools.json.clear")}
				onClick={onClear}
			>
				<Icons.eraser className="w-3.5 h-3.5" />
			</JsonIconBtn>
			{split !== "off" && (
				<JsonIconBtn
					title={t("tools.json.closeSplit")}
					onClick={() => setSplit("off")}
				>
					<Icons.mergePanes className="w-3.5 h-3.5" />
				</JsonIconBtn>
			)}
		</>
	);

	const toolbar = (
		<div className="flex items-center justify-between gap-2 bg-canvas p-2 rounded-2xl border border-borderDark flex-wrap shrink-0">
			<Select
				value={indent}
				onChange={(e) => setIndent(Number(e.target.value))}
				className="w-auto shrink-0 text-[11px] px-2 py-1.5"
				title={t("tools.json.indentSize")}
			>
				<option value={2}>{t("tools.json.spaces", { n: num(2, fa) })}</option>
				<option value={4}>{t("tools.json.spaces", { n: num(4, fa) })}</option>
			</Select>
			<div className="flex items-center gap-1.5">
				{/* Vertical and horizontal are a two-button switch: picking one
				    turns the other off, pressing the active one closes the split. */}
				<JsonIconBtn
					title={t("tools.json.splitVertical")}
					active={split === "vertical"}
					onClick={() =>
						setSplit((v) => (v === "vertical" ? "off" : "vertical"))
					}
				>
					<Icons.splitVertical className="w-3.5 h-3.5" />
				</JsonIconBtn>
				<JsonIconBtn
					title={t("tools.json.splitHorizontal")}
					active={split === "horizontal"}
					onClick={() =>
						setSplit((v) => (v === "horizontal" ? "off" : "horizontal"))
					}
				>
					<Icons.splitHorizontal className="w-3.5 h-3.5" />
				</JsonIconBtn>
				<JsonIconBtn
					title={
						fullscreen
							? t("tools.json.exitFullscreen")
							: t("tools.json.fullscreen")
					}
					active={fullscreen}
					onClick={() => setFullscreen((v) => !v)}
				>
					{fullscreen ? (
						<Icons.collapse className="w-3.5 h-3.5" />
					) : (
						<Icons.expand className="w-3.5 h-3.5" />
					)}
				</JsonIconBtn>
			</div>
		</div>
	);

	const paneA = (
		<div className="flex flex-col min-h-0 min-w-0 flex-1 gap-2">
			<JsonEditor
				value={text}
				onChange={setText}
				highlight={highlight}
				actions={paneActions(
					run,
					() => {
						setText("");
						setFeedback(null);
						setHighlight(false);
					},
					text,
					() => setHighlight(true),
				)}
				className={fullscreen ? "flex-1" : "h-64"}
			/>
			<JsonStatusBar
				feedback={feedback}
				parsed={parsed}
				meta={t("tools.json.chars", { n: num(text.length, fa) })}
			/>
		</div>
	);

	const paneB = (
		<div className="flex flex-col min-h-0 min-w-0 flex-1 gap-2">
			<JsonEditor
				value={textB}
				onChange={setTextB}
				placeholder={t("tools.json.secondPlaceholder")}
				highlight={highlightB}
				actions={paneActions(
					runB,
					() => {
						setTextB("");
						setFeedbackB(null);
						setHighlightB(false);
					},
					textB,
					() => setHighlightB(true),
				)}
				className={fullscreen ? "flex-1" : "h-64"}
			/>
			<JsonStatusBar
				feedback={feedbackB}
				parsed={parsedB}
				meta={t("tools.json.chars", { n: num(textB.length, fa) })}
			/>
		</div>
	);

	const editors = (
		<div
			className={`flex gap-3 min-h-0 ${fullscreen ? "flex-1" : ""} ${
				/* In RTL the row's first item lands on the right, so the row is
				   reversed there to keep the original pane on the left and put the
				   added one on the right in both languages. */
				split === "vertical" ? "flex-row rtl:flex-row-reverse" : "flex-col"
			}`}
		>
			{paneA}
			{/* Never more than these two panes. */}
			{split !== "off" && paneB}
		</div>
	);

	const card = (
		<Card className="p-5 sm:p-6 space-y-4">
			{toolbar}
			{editors}
		</Card>
	);

	if (!fullscreen) return card;

	return (
		<>
			{card}
			{createPortal(
				<div className="fixed inset-0 z-[60] bg-surface p-4 sm:p-6 flex flex-col gap-3">
					<div className="flex items-center justify-between gap-2 shrink-0">
						<h2 className="text-sm font-bold text-fgBody">
							{t("tools.json.fullscreenTitle")}
						</h2>
						{statusChip}
					</div>
					{toolbar}
					{editors}
				</div>,
				document.body,
			)}
		</>
	);
}

/* ----------------------------------------------------------- lorem tool -- */

function LoremTool() {
	const t = useT();
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const [lang, setLang] = useState(() => (getLocale() === "fa" ? "fa" : "en"));
	const [paragraphs, setParagraphs] = useState(2);
	const [length, setLength] = useState("medium");
	const [text, setText] = useState("");

	useEffect(() => {
		setText(generateLorem({ lang, paragraphs, length }));
	}, [lang, paragraphs, length]);

	return (
		<Card className="p-5 sm:p-6 space-y-4">
			<CardHead
				icon="¶"
				title={t("tools.lorem.title")}
				aside={
					<div className="flex items-center bg-canvas p-1 rounded-xl border border-borderDark text-xs shrink-0">
						{[
							["fa", t("tools.lorem.persian")],
							["en", t("tools.lorem.latin")],
						].map(([key, label]) => (
							<button
								key={key}
								type="button"
								onClick={() => setLang(key)}
								className={`px-2.5 py-1 rounded-lg transition ${
									lang === key
										? "bg-primary text-onPrimary font-bold"
										: "text-fgMuted hover:text-fg"
								}`}
							>
								{label}
							</button>
						))}
					</div>
				}
			/>

			<div className="grid grid-cols-2 gap-3">
				<Field label={t("tools.lorem.paragraphCount")}>
					<Select
						value={paragraphs}
						onChange={(e) => setParagraphs(Number(e.target.value))}
					>
						{[1, 2, 3, 4, 5].map((n) => (
							<option key={n} value={n}>
								{t("tools.lorem.paragraphs", { count: n, n: num(n, fa) })}
							</option>
						))}
					</Select>
				</Field>
				<Field label={t("tools.lorem.length")}>
					<Select value={length} onChange={(e) => setLength(e.target.value)}>
						<option value="short">{t("tools.lorem.short")}</option>
						<option value="medium">{t("tools.lorem.medium")}</option>
						<option value="long">{t("tools.lorem.long")}</option>
					</Select>
				</Field>
			</div>

			<div className="bg-canvas border border-borderDark rounded-2xl p-3.5 space-y-2">
				<div className="flex items-center justify-between text-[11px] text-fgMuted">
					<span>
						{t("tools.lorem.paragraphs", {
							count: paragraphs,
							n: num(paragraphs, fa),
						})}{" "}
						•{" "}
						{t("tools.lorem.words", {
							count: countWords(text),
							n: num(countWords(text), fa),
						})}
					</span>
					<button
						type="button"
						className="text-brand hover:text-brandSoft font-medium text-xs"
						onClick={async () => {
							await copyToClipboard(text);
							toast(t("tools.lorem.copied"));
						}}
					>
						{t("tools.lorem.copy")}
					</button>
				</div>
				<div
					dir={lang === "fa" ? "rtl" : "ltr"}
					className="text-xs text-fgBody leading-relaxed max-h-36 overflow-y-auto whitespace-pre-line"
				>
					{text}
				</div>
			</div>

			<Button
				className="w-full py-2"
				onClick={() => setText(generateLorem({ lang, paragraphs, length }))}
			>
				<Icons.refresh className="w-3.5 h-3.5" />
				{t("tools.lorem.regenerate")}
			</Button>
		</Card>
	);
}

/* ----------------------------------------------------------- micro tools -- */

/* Each entry is one micro tool. `generate` absent means the value is not the
   user's to re-roll — the live Epoch clock owns its own value. `tint` is the
   card-view colour; it is unused by the list view, which stays monochrome. */
const MICRO_TOOLS = [
	{
		key: "uuid",
		labelKey: "tools.micro.uuid.label",
		copyKey: "tools.micro.uuid.copy",
		generate: uuidV4,
		icon: Icons.braces,
		tint: {
			shell: "bg-emerald-500/[0.04] border-emerald-500/40",
			glow: "bg-emerald-400/20",
			badge: "bg-emerald-500/20 text-brand",
			dot: "bg-emerald-400",
		},
	},
	{
		key: "epoch",
		labelKey: "tools.micro.epoch.label",
		copyKey: "tools.micro.epoch.copy",
		live: true,
		valueClass: "text-warn",
		icon: Icons.timer,
		tint: {
			shell: "bg-amber-500/[0.04] border-amber-500/40",
			glow: "bg-amber-400/20",
			badge: "bg-amber-500/20 text-warn",
			dot: "bg-amber-400",
		},
	},
	{
		key: "password",
		labelKey: "tools.micro.password.label",
		copyKey: "tools.micro.password.copy",
		// `Panel` means this entry draws itself instead of going through the
		// row/card pair: it carries its own length, character-set and strength
		// controls, which no other micro tool needs.
		Panel: PasswordGenerator,
		icon: Icons.key,
		tint: {
			shell: "bg-cyan-500/[0.04] border-cyan-500/40",
			glow: "bg-cyan-400/20",
			badge: "bg-cyan-500/20 text-infoSoft",
			dot: "bg-cyan-400",
		},
	},
	{
		key: "national-id",
		labelKey: "tools.micro.nationalId.label",
		copyKey: "tools.micro.nationalId.copy",
		generate: generateNationalId,
		icon: Icons.shield,
		tint: {
			shell: "bg-violet-500/[0.04] border-violet-500/40",
			glow: "bg-violet-400/20",
			badge: "bg-violet-500/20 text-violet-300",
			dot: "bg-violet-400",
		},
	},
	{
		key: "postal-code",
		labelKey: "tools.micro.postalCode.label",
		copyKey: "tools.micro.postalCode.copy",
		generate: generatePostalCode,
		icon: Icons.home,
		tint: {
			shell: "bg-rose-500/[0.04] border-rose-500/40",
			glow: "bg-rose-400/20",
			badge: "bg-rose-500/20 text-rose-300",
			dot: "bg-rose-400",
		},
	},
];

function MicroTools() {
	const t = useT();
	const toast = useToast();
	const [epoch, setEpoch] = useState(() => Math.floor(Date.now() / 1000));

	useEffect(() => {
		const id = setInterval(() => setEpoch(Math.floor(Date.now() / 1000)), 1000);
		return () => clearInterval(id);
	}, []);

	const copy = async (value, label) => {
		await copyToClipboard(value);
		toast(t("tools.micro.copied", { label }));
	};

	return (
		<Card className="p-5 sm:p-6 space-y-3">
			<CardHead title={t("tools.micro.title")} />

			{/* Two cards per row from `sm` up, three from `lg`. `auto-rows-fr` gives
			    every row the same track height and the cards stretch into it, so all
			    five end up one height — the tallest, which is the password card with
			    its meter and controls. */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-fr gap-3">
				{MICRO_TOOLS.map((tool) =>
					// A tool that brings its own panel draws itself; the rest go through
					// the shared card.
					tool.Panel ? (
						<tool.Panel key={tool.key} tool={tool} onCopy={copy} />
					) : (
						<MicroToolCard
							key={tool.key}
							tool={tool}
							// The live clock is driven by this component's interval, so its
							// value is passed down instead of being held per item.
							liveValue={tool.live ? String(epoch) : undefined}
							onCopy={copy}
						/>
					),
				)}
			</div>
		</Card>
	);
}

/* Either the clock pushed down from the parent or a locally re-rollable value.
   Returning the setter keeps the refresh button out of the hook. */
function useToolValue({ generate }, liveValue) {
	const [value, setValue] = useState(() => generate?.() ?? "");
	if (liveValue !== undefined) return [liveValue, null];
	return [value, () => setValue(generate())];
}

/* The card shell every micro tool shares — the password panel included, so no
   cell in the grid looks unlike its neighbours. It mirrors the Storage
   cards: a blurred tinted wash bleeding out of the top corner, a badge
   in the opposite corner, and a dot beside the title. Kept deliberately tight
   (`p-3.5`, 11px title) so a row of them reads as small cards. */
const ToolShell = ({ tool, children }) => {
	const t = useT();
	const { tint, icon: Icon } = tool;
	return (
		<section
			className={`relative flex h-full flex-col overflow-hidden rounded-2xl border p-3.5 gap-2.5 ${tint.shell}`}
		>
			<div
				aria-hidden="true"
				className={`pointer-events-none absolute -top-16 start-[-3rem] h-40 w-40 rounded-full blur-2xl ${tint.glow}`}
			/>
			<div
				className={`absolute top-0 end-0 flex items-center rounded-bl-2xl rounded-br-2xl px-2 py-1 ${tint.badge}`}
			>
				<Icon className="w-3.5 h-3.5" />
			</div>
			<h4 className="relative text-[11px] font-bold text-fg flex items-center gap-1.5 pe-9">
				<span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tint.dot}`} />
				{t(tool.labelKey)}
			</h4>
			{children}
		</section>
	);
};

/* The boxed value with its re-roll and copy buttons. Shared for the same
   reason as `ToolShell`: the password card set the shape, the rest follow it.
   `onReroll` absent means the value is not the user's to re-roll. */
const ToolValueRow = ({
	value,
	valueClass = "text-fgBody",
	ariaLabel,
	onReroll,
	onCopy,
	className = "",
}) => {
	const t = useT();
	return (
		<div className={`relative flex items-center gap-1.5 ${className}`}>
			<output
				dir="ltr"
				aria-label={ariaLabel}
				className={`flex-1 min-w-0 block code-font text-xs font-semibold select-all truncate bg-canvas border border-borderDark rounded-xl px-2.5 py-1.5 ${valueClass}`}
			>
				{value}
			</output>
			{onReroll && (
				<IconBtn onClick={onReroll} title={t("tools.micro.reroll")}>
					<Icons.refresh className="w-3.5 h-3.5" />
				</IconBtn>
			)}
			<SmallBtn onClick={onCopy}>{t("tools.micro.copy")}</SmallBtn>
		</div>
	);
};

function MicroToolCard({ tool, liveValue, onCopy }) {
	const t = useT();
	const [value, reroll] = useToolValue(tool, liveValue);
	return (
		<ToolShell tool={tool}>
			{/* `flex-1` on the only row below the title: the cards share one height,
			    so a card with no controls centres its value in the space instead of
			    leaving it all at the bottom. */}
			<ToolValueRow
				className="flex-1"
				value={value}
				valueClass={tool.valueClass}
				ariaLabel={t(tool.labelKey)}
				onReroll={reroll}
				onCopy={() => onCopy(value, t(tool.copyKey))}
			/>
		</ToolShell>
	);
}

/* ---------------------------------------------------- password generator -- */

/**
 * The strength bar.
 *
 * The gradient has to be read against the *track*, not against the filled
 * part: a red-to-green ramp squeezed into a 10% fill would paint a weak
 * password green at its right edge. So the fill is a window of `percent`
 * width and the gradient inside it is widened back out to the full track
 * (`100 / percent`), which pins every colour to a fixed position on the
 * track — 20% is always the same red whatever the score is.
 *
 * Forced `dir="ltr"`: even in a right-to-left page, a strength meter that
 * empties towards the weak end is what the gradient's direction means, and
 * every other meter the user has seen fills to the right.
 */
const StrengthBar = ({ percent, label }) => (
	<div
		dir="ltr"
		className="relative h-2 rounded-full bg-elevated overflow-hidden"
		role="progressbar"
		aria-valuenow={percent}
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuetext={`${percent}% — ${label}`}
	>
		<div
			className="absolute inset-y-0 start-0 overflow-hidden rounded-full transition-[width] duration-300 ease-out"
			style={{ width: `${percent}%` }}
		>
			<div
				className="h-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500"
				style={{ width: percent > 0 ? `${(100 / percent) * 100}%` : "100%" }}
			/>
		</div>
	</div>
);

const OPTION_KEYS = CHARSETS.map((set) => set.key);

function PasswordGenerator({ tool, onCopy }) {
	const t = useT();
	const { state } = useStore();
	const fa = state.settings.faDigits;
	const [options, setOptions] = useState(DEFAULT_OPTIONS);
	const [value, setValue] = useState(() => generatePassword(DEFAULT_OPTIONS));

	// Re-rolled on every change of the options, so the shown password always
	// matches the switches rather than lagging one click behind them.
	const apply = (patch) => {
		const next = { ...options, ...patch };
		// The last character set cannot be switched off — there would be
		// nothing left to draw from, and the generator would silently fall
		// back to lowercase while the switches claimed otherwise.
		if (!OPTION_KEYS.some((key) => next[key])) return;
		setOptions(next);
		setValue(generatePassword(next));
	};

	const score = scorePassword(value, poolSize(options));

	/* One grid cell wide, like every other micro tool: the controls stack
	   instead of sitting beside the meter, and the chips wrap under them. */
	return (
		<ToolShell tool={tool}>
			<ToolValueRow
				value={value}
				ariaLabel={t("tools.password.generated")}
				onReroll={() => setValue(generatePassword(options))}
				onCopy={() => onCopy(value, t(tool.copyKey))}
			/>

			{/* The meter, directly under the value it scores. */}
			<div className="relative space-y-1">
				<StrengthBar percent={score.percent} label={score.label} />
				<div className="flex items-center justify-between gap-2 text-[10px]">
					<span className={`font-bold ${score.tone}`}>
						{score.label} • {num(score.percent, fa)}%
					</span>
					<span className="text-fgSubtle truncate">
						{t("tools.password.bitsCrack", {
							bits: num(score.bits, fa),
							time: crackTime(score.bits),
						})}
					</span>
				</div>
			</div>

			<label className="relative flex items-center gap-2 min-w-0">
				<span className="text-[10px] text-fgMuted shrink-0">
					{t("tools.password.length")}
				</span>
				<input
					type="range"
					min={MIN_LENGTH}
					max={MAX_LENGTH}
					value={options.length}
					onChange={(e) => apply({ length: Number(e.target.value) })}
					className="flex-1 accent-emerald-500 h-1.5 cursor-pointer"
				/>
				<span className="text-[11px] font-bold text-brand w-6 text-center shrink-0">
					{num(options.length, fa)}
				</span>
			</label>

			<div className="relative flex flex-wrap items-center gap-1">
				{CHARSETS.map((set) => (
					<button
						key={set.key}
						type="button"
						onClick={() => apply({ [set.key]: !options[set.key] })}
						aria-pressed={Boolean(options[set.key])}
						title={t(set.labelKey)}
						className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border transition ${
							options[set.key]
								? "bg-emerald-500/15 text-brand border-emerald-500/40"
								: "bg-canvas text-fgSubtle border-borderDark hover:text-fgBody"
						}`}
					>
						{set.sample}
					</button>
				))}
				<button
					type="button"
					onClick={() => apply({ avoidAmbiguous: !options.avoidAmbiguous })}
					aria-pressed={options.avoidAmbiguous}
					title={t("tools.password.ambiguousHint")}
					className={`px-2 py-0.5 rounded-lg text-[10px] border transition ${
						options.avoidAmbiguous
							? "bg-emerald-500/15 text-brand border-emerald-500/40"
							: "bg-canvas text-fgSubtle border-borderDark hover:text-fgBody"
					}`}
				>
					{t("tools.password.ambiguous")}
				</button>
			</div>
		</ToolShell>
	);
}

const IconBtn = ({ children, ...rest }) => (
	<button
		type="button"
		className="p-1.5 rounded-lg bg-elevated text-fgBody hover:text-brand transition"
		{...rest}
	>
		{children}
	</button>
);

const SmallBtn = ({ children, className = "", ...rest }) => (
	<button
		type="button"
		className={`px-2.5 py-1 rounded-lg bg-emerald-500/10 text-brand text-xs font-semibold hover:bg-emerald-500/20 transition ${className}`}
		{...rest}
	>
		{children}
	</button>
);

/* ------------------------------------------------------------------ tab -- */

/* The rail's own order and labels — the same shape the Settings page uses, so one tool
   fills the panel at a time instead of four cards competing for the page. */
const SECTIONS = [
	{
		id: "json",
		labelKey: "tools.sections.json.label",
		hintKey: "tools.sections.json.hint",
		icon: Icons.grid,
		Panel: JsonTool,
	},
	{
		id: "transform",
		labelKey: "tools.sections.transform.label",
		hintKey: "tools.sections.transform.hint",
		icon: Icons.bolt,
		Panel: Transformer,
	},
	{
		id: "micro",
		labelKey: "tools.sections.micro.label",
		hintKey: "tools.sections.micro.hint",
		icon: Icons.refresh,
		Panel: MicroTools,
	},
	{
		id: "lorem",
		labelKey: "tools.sections.lorem.label",
		hintKey: "tools.sections.lorem.hint",
		icon: Icons.pencil,
		Panel: LoremTool,
	},
	{
		id: "image",
		labelKey: "tools.sections.image.label",
		hintKey: "tools.sections.image.hint",
		icon: Icons.image,
		Panel: ImageToolkit,
	},
	{
		id: "clipboard",
		labelKey: "tools.sections.clipboard.label",
		hintKey: "tools.sections.clipboard.hint",
		icon: Icons.clipboard,
		Panel: ClipboardManager,
	},
	{
		id: "pdf",
		labelKey: "tools.sections.pdf.label",
		hintKey: "tools.sections.pdf.hint",
		icon: Icons.pdf,
		Panel: ImageToPdf,
	},
	{
		id: "color",
		labelKey: "tools.sections.color.label",
		hintKey: "tools.sections.color.hint",
		icon: Icons.palette,
		Panel: ColorStudio,
	},
];

const SECTION_IDS = SECTIONS.map((item) => item.id);

export default function Tools() {
	const t = useT();
	const { update } = useStore();
	const toast = useToast();
	// Persisted so a tab switch or a refresh comes back to the same tool.
	const [section, setSection] = useStickyState(
		"tools:section",
		SECTIONS[0].id,
		SECTION_IDS,
	);
	const current = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];
	const Panel = current.Panel;

	const loadSample = () => {
		update((prev) => ({
			...prev,
			scratch: {
				...prev.scratch,
				json: JSON.stringify(
					{
						status: 200,
						api: "/v2/workspace/pulse",
						services: ["postgres", "redis", "nextjs"],
						healthy: true,
						meta: { requestId: uuidV4(), tookMs: 12 },
					},
					null,
					2,
				),
			},
		}));
		toast(t("tools.sampleLoaded"));
	};

	return (
		// Rail and panel are a flex row from `lg` up, both inside `main`'s
		// `max-w-7xl` box, so the panel stays centred in the width the rail
		// leaves it. The rail used to be `lg:fixed` to the window edge, which
		// overlapped the panel at every width where the centred page is wider
		// than the free side space (everything under ~1920px).
		<div className="lg:flex lg:flex-row lg:items-start lg:gap-4">
			{/* The same pill nav as the header, stood on end. In RTL the row's first
			    item is the rightmost, so the rail lands on the right; in LTR it
			    lands on the left. `rounded-3xl`
			    rather than `rounded-full`: with the labels in, the rail is tall and
			    wide enough that a pill radius would curve into the first and last
			    rows' text. Below `lg` it stays in flow above the panel and scrolls
			    horizontally.

			    Between `lg` and `2xl` the row is not wide enough for a 13rem rail
			    beside a readable panel, so there the rail is icons only
			    (`lg:w-14`) and the labels come back at `2xl`.

			    `lg:sticky` + `lg:self-start` keeps it in view down a long panel
			    without the fixed-position overlap. */}
			<nav
				aria-label={t("tools.navAria")}
				className="fade-in shrink-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:self-start lg:w-14 2xl:w-52 flex lg:flex-col min-w-0 bg-surface border border-borderDark rounded-3xl  p-1 shadow-inner gap-1 text-xs sm:text-sm font-medium overflow-x-auto"
			>
				{SECTIONS.map((item) => {
					const on = item.id === section;
					const Icon = item.icon;
					return (
						<button
							key={item.id}
							type="button"
							onClick={() => setSection(item.id)}
							aria-current={on ? "true" : undefined}
							title={`${t(item.labelKey)} — ${t(item.hintKey)}`}
							aria-label={t(item.labelKey)}
							className={`flex items-center h-11 gap-2 px-3 sm:px-4 lg:px-0 lg:justify-center 2xl:px-4 2xl:justify-start py-1.5 rounded-2xl transition whitespace-nowrap ${
								on
									? "bg-primary text-onPrimary font-bold shadow-sm"
									: "text-fgMuted hover:text-fg hover:bg-elevated"
							}`}
						>
							<Icon className="w-4 h-4 shrink-0" />
							{/* Hidden exactly where the rail is icons only. */}
							<span className="lg:hidden 2xl:inline">{t(item.labelKey)}</span>
						</button>
					);
				})}
			</nav>

			{/* `min-w-0` so a wide child (a code pane, a long token) shrinks the
			    panel's own box instead of pushing the rail off the row. */}
			<div className="fade-in mt-4 lg:mt-0 min-w-0 w-full space-y-6">
				<Card className="p-5 sm:p-6">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div>
							<div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-brand text-xs font-semibold mb-2">
								<Icons.shield className="w-3.5 h-3.5" />
								<span>{t("tools.offlineBadge")}</span>
							</div>
							<h1 className="text-2xl font-extrabold text-fg">
								{t("tools.heading", { section: t(current.labelKey) })}
							</h1>
							<p className="text-xs text-fgMuted mt-1">{t(current.hintKey)}</p>
						</div>
						{/* The sample only has somewhere to land while the JSON tool is up. */}
						{current.id === "json" && (
							<Button className="shrink-0" onClick={loadSample}>
								{t("tools.loadSample")}
							</Button>
						)}
					</div>
				</Card>

				{/* `key` remounts on a category change, so a tool's local state (a picked
			    transformer mode, a generated password) does not leak into the next. */}
				<Suspense
					fallback={
						<Card className="p-6 text-center text-xs text-fgMuted">
							{t("tools.loading")}
						</Card>
					}
				>
					<Panel key={current.id} />
				</Suspense>
			</div>
		</div>
	);
}
