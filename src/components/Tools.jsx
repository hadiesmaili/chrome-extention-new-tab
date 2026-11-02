import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
	decodeBase64,
	decodeJwt,
	encodeBase64,
	formatJson,
	generateLorem,
	generateNationalId,
	generatePostalCode,
	jsonStats,
	minifyJson,
	sha256,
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
   until the «ویرایش تصویر» section is actually picked. */
const ImageToolkit = lazy(() => import("./ImageToolkit"));

/* Split out for the same reason: the colour-space maths and the five panes
   are only needed once «استودیوی رنگ» is opened. */
const ColorStudio = lazy(() => import("./ColorStudio"));

/* And again for the PDF writer, which pulls in the canvas pipeline too. */
const ImageToPdf = lazy(() => import("./ImageToPdf"));

/* The clipboard history opens its own IndexedDB and decodes thumbnails, so it
   too waits until «کلیپ‌بورد» is picked. */
const ClipboardManager = lazy(() => import("./ClipboardManager"));

/* The JWT and URL panels are split out for weight rather than for cost: each
   is a full two-mode tool, and neither is needed to render the rail. */
const JwtTool = lazy(() => import("./JwtTool"));
const UrlTool = lazy(() => import("./UrlTool"));

/* ------------------------------------------------------------ JSON tool -- */

/** `text-xs` (12px) at `leading-relaxed` (1.625), pinned so the gutter, the
    textarea and the caret-line band share one row height. */
const LINE_PX = 19.5;

/** Colours for `tokenizeJson`'s token types. These are theme tokens, not raw
    hex: the editor sits on `bg-canvas`, which is near-black under Obsidian/OLED
    but near-white under «Obsidian Light» and «Sandstone», so a hardcoded white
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
				? "bg-emerald-500 border-emerald-500 text-white"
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
	const gutterRef = useRef(null);
	const highlightRef = useRef(null);
	const lineCount = useMemo(() => value.split("\n").length, [value]);
	const digits = String(lineCount).length;
	// The caret line is tracked by hand: a textarea cannot style one of its own
	// lines, so the highlight is a band painted behind the text.
	const [caretLine, setCaretLine] = useState(0);
	const [focused, setFocused] = useState(false);
	const [scrollTop, setScrollTop] = useState(0);

	// Only tokenized once highlighting is on, so the plain editor pays nothing.
	const tokens = useMemo(
		() => (highlight ? tokenizeJson(value) : null),
		[highlight, value],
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
					width: `calc(${digits}ch + 1.5rem)`,
					lineHeight: `${LINE_PX}px`,
				}}
			>
				{/* The horizontal padding sits on each row, not on the column, so a
				    highlighted row's background spans the full gutter width. */}
				{Array.from({ length: lineCount }, (_, i) => i).map((i) => (
					<div
						key={i}
						className={`px-2 ${
							focused && i === caretLine ? "bg-emerald-500/15 text-brand" : ""
						}`}
					>
						{i + 1}
					</div>
				))}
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
					value={value}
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
				<div
					dir="rtl"
					className="absolute top-2 start-4 z-10 flex flex-col gap-1 p-1 rounded-xl bg-surface/80 border border-borderDark backdrop-blur-sm"
				>
					{actions}
				</div>
			)}
		</div>
	);
}

function JsonStatusBar({ feedback, parsed, meta }) {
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
						: "✓ آماده — ورودی را بچسبانید یا ویرایش کنید."}
			</span>
			<span className="text-[10px] text-fgMuted  shrink-0 flex items-center gap-2">
				{feedback ? `${feedback.ms}ms` : ""}
				{meta}
			</span>
		</div>
	);
}

function JsonTool() {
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
				message: `${successMsg} — ${num(stats.keys, fa)} کلید، عمق ${num(stats.depth, fa)}`,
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
		parsed.ok === null ? "خالی" : parsed.ok ? "معتبر" : "خطای سینتکس";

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
				{num(text.length, fa)} کاراکتر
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
				title="زیباسازی"
				onClick={() => {
					// Only arm colouring when the document actually parsed: colouring a
					// document that failed to beautify would just stain the error.
					if (runner((t) => formatJson(t, indent), "زیباسازی شد"))
						onBeautified();
				}}
			>
				<Icons.check className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				title="فشرده‌سازی"
				onClick={() => runner(minifyJson, "فشرده شد")}
			>
				<Icons.zip className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				title="بررسی سینتکس"
				onClick={() =>
					runner((t) => {
						JSON.parse(t);
						return t;
					}, "سینتکس درست است")
				}
			>
				<Icons.braces className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn
				title="کپی این پنل"
				onClick={async () => {
					await copyToClipboard(paneText);
					toast("متن JSON کپی شد");
				}}
			>
				<Icons.copy className="w-3.5 h-3.5" />
			</JsonIconBtn>
			<JsonIconBtn tone="danger" title="پاک کردن متن" onClick={onClear}>
				<Icons.eraser className="w-3.5 h-3.5" />
			</JsonIconBtn>
			{split !== "off" && (
				<JsonIconBtn title="بستن اسپلیت" onClick={() => setSplit("off")}>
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
				title="اندازه ایندنت"
			>
				<option value={2}>۲ فاصله</option>
				<option value={4}>۴ فاصله</option>
			</Select>
			<div className="flex items-center gap-1.5">
				{/* Vertical and horizontal are a two-button switch: picking one
				    turns the other off, pressing the active one closes the split. */}
				<JsonIconBtn
					title="اسپلیت عمودی"
					active={split === "vertical"}
					onClick={() =>
						setSplit((v) => (v === "vertical" ? "off" : "vertical"))
					}
				>
					<Icons.splitVertical className="w-3.5 h-3.5" />
				</JsonIconBtn>
				<JsonIconBtn
					title="اسپلیت افقی"
					active={split === "horizontal"}
					onClick={() =>
						setSplit((v) => (v === "horizontal" ? "off" : "horizontal"))
					}
				>
					<Icons.splitHorizontal className="w-3.5 h-3.5" />
				</JsonIconBtn>
				<JsonIconBtn
					title={fullscreen ? "خروج از تمام‌صفحه" : "تمام‌صفحه"}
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
				meta={`${num(text.length, fa)} کاراکتر`}
			/>
		</div>
	);

	const paneB = (
		<div className="flex flex-col min-h-0 min-w-0 flex-1 gap-2">
			<JsonEditor
				value={textB}
				onChange={setTextB}
				placeholder="JSON دوم را برای مقایسه بچسبانید"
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
				meta={`${num(textB.length, fa)} کاراکتر`}
			/>
		</div>
	);

	const editors = (
		<div
			className={`flex gap-3 min-h-0 ${fullscreen ? "flex-1" : ""} ${
				/* The page is RTL, so reversing the row keeps the original pane on
				   the left and lands the added one on the right. */
				split === "vertical" ? "flex-row-reverse" : "flex-col"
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
							فرمتور و اعتبارسنجی JSON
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
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const [lang, setLang] = useState("fa");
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
				title="تولید متن لورم ایپسوم"
				aside={
					<div className="flex items-center bg-canvas p-1 rounded-xl border border-borderDark text-xs shrink-0">
						{[
							["fa", "فارسی"],
							["en", "Latin"],
						].map(([key, label]) => (
							<button
								key={key}
								type="button"
								onClick={() => setLang(key)}
								className={`px-2.5 py-1 rounded-lg transition ${
									lang === key
										? "bg-emerald-500 text-white font-bold"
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
				<Field label="تعداد پاراگراف">
					<Select
						value={paragraphs}
						onChange={(e) => setParagraphs(Number(e.target.value))}
					>
						{[1, 2, 3, 4, 5].map((n) => (
							<option key={n} value={n}>
								{num(n, fa)} پاراگراف
							</option>
						))}
					</Select>
				</Field>
				<Field label="طول متن">
					<Select value={length} onChange={(e) => setLength(e.target.value)}>
						<option value="short">کوتاه</option>
						<option value="medium">متوسط</option>
						<option value="long">طولانی</option>
					</Select>
				</Field>
			</div>

			<div className="bg-canvas border border-borderDark rounded-2xl p-3.5 space-y-2">
				<div className="flex items-center justify-between text-[11px] text-fgMuted">
					<span>
						{num(paragraphs, fa)} پاراگراف • {num(countWords(text), fa)} کلمه
					</span>
					<button
						type="button"
						className="text-brand hover:text-brandSoft font-medium text-xs"
						onClick={async () => {
							await copyToClipboard(text);
							toast("متن کپی شد");
						}}
					>
						کپی متن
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
				تولید مجدد متن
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
		label: "شناسه تصادفی UUID v4",
		copyLabel: "UUID",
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
		label: "تایم‌استمپ زنده (Epoch)",
		copyLabel: "تایم‌استمپ",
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
		label: "رمز عبور تصادفی امن",
		copyLabel: "رمز عبور",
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
		label: "کد ملی تصادفی (معتبر)",
		copyLabel: "کد ملی",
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
		label: "کد پستی تصادفی (معتبر)",
		copyLabel: "کد پستی",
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

const VIEWS = [
	{ key: "list", label: "لیستی", icon: Icons.listBullet },
	{ key: "grid", label: "جدولی", icon: Icons.grid },
];

function MicroTools() {
	const toast = useToast();
	const [view, setView] = useStickyState(
		"tools:micro-view",
		"list",
		VIEWS.map((v) => v.key),
	);
	const [epoch, setEpoch] = useState(() => Math.floor(Date.now() / 1000));

	useEffect(() => {
		const id = setInterval(() => setEpoch(Math.floor(Date.now() / 1000)), 1000);
		return () => clearInterval(id);
	}, []);

	const copy = async (value, label) => {
		await copyToClipboard(value);
		toast(`${label} کپی شد`);
	};

	const Item = view === "grid" ? MicroToolCard : MicroToolRow;

	return (
		<Card className="p-5 sm:p-6 space-y-3">
			<CardHead
				title="ابزارهای تک‌کلیکی"
				aside={
					<span className="flex items-center gap-2 shrink-0">
						<ViewSwitch value={view} onChange={setView} />
					</span>
				}
			/>

			<div
				className={
					view === "grid"
						? "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 items-stretch"
						: "space-y-3"
				}
			>
				{MICRO_TOOLS.map((tool) =>
					// A tool that brings its own panel draws itself in both views; the
					// rest go through the row/card pair.
					tool.Panel ? (
						<tool.Panel key={tool.key} tool={tool} view={view} onCopy={copy} />
					) : (
						<Item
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

const ViewSwitch = ({ value, onChange }) => (
	<span className="flex items-center gap-0.5 p-0.5 rounded-xl bg-canvas border border-borderDark">
		{VIEWS.map((v) => (
			<button
				key={v.key}
				type="button"
				onClick={() => onChange(v.key)}
				title={`نمایش ${v.label}`}
				aria-pressed={value === v.key}
				className={`p-1.5 rounded-lg transition ${
					value === v.key
						? "bg-emerald-500 text-white"
						: "text-fgMuted hover:text-fgBody"
				}`}
			>
				<v.icon className="w-3.5 h-3.5" />
			</button>
		))}
	</span>
);

/* Both views need the same value: either the clock pushed down from the parent
   or a locally re-rollable one. Returning the setter keeps the refresh button
   out of the hook so each view can place it where its layout wants. */
function useToolValue({ generate }, liveValue) {
	const [value, setValue] = useState(() => generate?.() ?? "");
	if (liveValue !== undefined) return [liveValue, null];
	return [value, () => setValue(generate())];
}

function MicroToolRow({ tool, liveValue, onCopy }) {
	const [value, reroll] = useToolValue(tool, liveValue);
	return (
		<Row label={tool.label} value={value} valueClass={tool.valueClass}>
			{reroll && (
				<IconBtn onClick={reroll} title="تولید مجدد">
					<Icons.refresh className="w-3.5 h-3.5" />
				</IconBtn>
			)}
			<SmallBtn onClick={() => onCopy(value, tool.copyLabel)}>کپی</SmallBtn>
		</Row>
	);
}

/* The card view mirrors the «ذخیره‌سازی» storage cards: a blurred tinted wash
   bleeding out of the top corner, a badge in the opposite corner, and a dot
   beside the title. */
function MicroToolCard({ tool, liveValue, onCopy }) {
	const [value, reroll] = useToolValue(tool, liveValue);
	const { tint, icon: Icon } = tool;
	return (
		<section
			className={`relative flex h-full flex-col overflow-hidden rounded-2xl border p-4 gap-3 ${tint.shell}`}
		>
			<div
				aria-hidden="true"
				className={`pointer-events-none absolute -top-16 start-[-3rem] h-40 w-40 rounded-full blur-2xl ${tint.glow}`}
			/>
			<div
				className={`absolute top-0 end-0 flex items-center rounded-bl-2xl rounded-br-2xl px-2.5 py-1.5 ${tint.badge}`}
			>
				<Icon className="w-4 h-4" />
			</div>
			<h4 className="relative text-[12px] font-bold text-fg flex items-center gap-2 pe-12">
				<span className={`w-2 h-2 rounded-full shrink-0 ${tint.dot}`} />
				{tool.label}
			</h4>
			{/* `flex-1` pushes the buttons to the bottom so every card in the row
			    lines its actions up, whatever the label wraps to. */}
			<div className="relative flex-1 flex items-center">
				<span
					dir="ltr"
					className={`block w-full text-xs font-semibold select-all truncate ${
						tool.valueClass ?? "text-fgBody"
					}`}
				>
					{value}
				</span>
			</div>
			<div className="relative flex items-center gap-1.5">
				<SmallBtn
					className="flex-1 text-center"
					onClick={() => onCopy(value, tool.copyLabel)}
				>
					کپی
				</SmallBtn>
				{reroll && (
					<IconBtn onClick={reroll} title="تولید مجدد">
						<Icons.refresh className="w-3.5 h-3.5" />
					</IconBtn>
				)}
			</div>
		</section>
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
 * Forced `dir="ltr"`: the page is RTL, but a strength meter that empties
 * towards the weak end is what the gradient's direction means, and every
 * other meter the user has seen fills to the right.
 */
const StrengthBar = ({ percent, label }) => (
	<div
		dir="ltr"
		className="relative h-2 rounded-full bg-elevated overflow-hidden"
		role="progressbar"
		aria-valuenow={percent}
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuetext={`${percent}٪ — ${label}`}
	>
		<div
			className="absolute inset-y-0 left-0 overflow-hidden rounded-full transition-[width] duration-300 ease-out"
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

function PasswordGenerator({ tool, view, onCopy }) {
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
	const { tint, icon: Icon } = tool;

	return (
		<section
			className={`relative flex flex-col overflow-hidden rounded-2xl border p-4 gap-3 ${tint.shell} ${
				view === "grid" ? "sm:col-span-2 xl:col-span-3" : ""
			}`}
		>
			<div
				aria-hidden="true"
				className={`pointer-events-none absolute -top-16 start-[-3rem] h-40 w-40 rounded-full blur-2xl ${tint.glow}`}
			/>
			<div
				className={`absolute top-0 end-0 flex items-center rounded-bl-2xl rounded-br-2xl px-2.5 py-1.5 ${tint.badge}`}
			>
				<Icon className="w-4 h-4" />
			</div>

			<h4 className="relative text-[12px] font-bold text-fg flex items-center gap-2 pe-12">
				<span className={`w-2 h-2 rounded-full shrink-0 ${tint.dot}`} />
				{tool.label}
			</h4>

			<div className="relative flex items-center gap-1.5">
				<output
					dir="ltr"
					aria-label="رمز عبور تولیدشده"
					className="flex-1 min-w-0 block text-sm font-mono font-semibold text-fgBody select-all truncate bg-canvas border border-borderDark rounded-xl px-3 py-2"
				>
					{value}
				</output>
				<IconBtn
					onClick={() => setValue(generatePassword(options))}
					title="تولید مجدد"
				>
					<Icons.refresh className="w-3.5 h-3.5" />
				</IconBtn>
				<SmallBtn onClick={() => onCopy(value, tool.copyLabel)}>کپی</SmallBtn>
			</div>

			{/* The meter, directly under the value it scores. */}
			<div className="relative space-y-1.5">
				<StrengthBar percent={score.percent} label={score.label} />
				<div className="flex items-center justify-between gap-2 text-[11px]">
					<span className={`font-bold ${score.tone}`}>
						{score.label} • {num(score.percent, fa)}٪
					</span>
					<span className="text-fgSubtle" dir="rtl">
						{num(score.bits, fa)} بیت آنتروپی • شکستن: {crackTime(score.bits)}
					</span>
				</div>
			</div>

			<div className="relative flex flex-col sm:flex-row sm:items-center gap-3">
				<label className="flex items-center gap-2 flex-1 min-w-0">
					<span className="text-[11px] text-fgMuted shrink-0">طول</span>
					<input
						type="range"
						min={MIN_LENGTH}
						max={MAX_LENGTH}
						value={options.length}
						onChange={(e) => apply({ length: Number(e.target.value) })}
						className="flex-1 accent-emerald-500 h-1.5 cursor-pointer"
					/>
					<span className="text-xs font-bold text-brand w-8 text-center shrink-0">
						{num(options.length, fa)}
					</span>
				</label>

				<div className="flex flex-wrap items-center gap-1.5">
					{CHARSETS.map((set) => (
						<button
							key={set.key}
							type="button"
							onClick={() => apply({ [set.key]: !options[set.key] })}
							aria-pressed={Boolean(options[set.key])}
							title={set.label}
							className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition ${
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
						title="حذف نویسه‌های شبیه به هم مانند I، l، 1، O و 0"
						className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
							options.avoidAmbiguous
								? "bg-emerald-500/15 text-brand border-emerald-500/40"
								: "bg-canvas text-fgSubtle border-borderDark hover:text-fgBody"
						}`}
					>
						بدون نویسه مبهم
					</button>
				</div>
			</div>
		</section>
	);
}

const Row = ({ label, value, valueClass = "text-fgBody", children }) => (
	<div className="bg-canvas p-3 rounded-2xl border border-borderDark flex items-center justify-between gap-2">
		<div className="min-w-0">
			<span className="block text-[11px] text-fgMuted">{label}</span>
			<span
				dir="ltr"
				className={`block  text-xs font-semibold select-all truncate ${valueClass}`}
			>
				{value}
			</span>
		</div>
		<div className="flex items-center gap-1.5 shrink-0">{children}</div>
	</div>
);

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

/* ---------------------------------------------------------- transformer -- */

const MODES = [
	{ key: "base64-encode", label: "Base64 رمزگذاری" },
	{ key: "base64-decode", label: "Base64 رمزگشایی" },
	{ key: "url-encode", label: "URL Encode" },
	{ key: "url-decode", label: "URL Decode" },
	{ key: "sha256", label: "هش SHA-256" },
	{ key: "jwt", label: "رمزگشایی JWT" },
];

function Transformer() {
	const toast = useToast();
	const [mode, setMode] = useState("base64-encode");
	const [input, setInput] = useState("DevTab Client");
	const [output, setOutput] = useState("");
	const [error, setError] = useState(null);

	useEffect(() => {
		let cancelled = false;
		const compute = async () => {
			try {
				let result;
				switch (mode) {
					case "base64-encode":
						result = encodeBase64(input);
						break;
					case "base64-decode":
						result = decodeBase64(input);
						break;
					case "url-encode":
						result = encodeURIComponent(input);
						break;
					case "url-decode":
						result = decodeURIComponent(input);
						break;
					case "sha256":
						result = await sha256(input);
						break;
					case "jwt":
						result = JSON.stringify(decodeJwt(input), null, 2);
						break;
					default:
						result = "";
				}
				if (!cancelled) {
					setOutput(result);
					setError(null);
				}
			} catch (err) {
				if (!cancelled) {
					setOutput("");
					setError(err.message);
				}
			}
		};
		compute();
		return () => {
			cancelled = true;
		};
	}, [mode, input]);

	return (
		<Card className="p-5 sm:p-6 space-y-4">
			<CardHead
				icon="⇄"
				title="مبدل متن و رمزنگاری"
				subtitle="Base64، URL، SHA-256 و بازگشایی JWT — همگی در مرورگر"
			/>

			<div className="flex flex-wrap gap-1.5">
				{MODES.map((m) => (
					<button
						key={m.key}
						type="button"
						onClick={() => setMode(m.key)}
						className={`px-3 py-1.5 rounded-xl text-xs transition border ${
							mode === m.key
								? "bg-emerald-500 text-white font-bold border-emerald-500"
								: "bg-canvas text-fgBody border-borderDark hover:bg-elevated"
						}`}
					>
						{m.label}
					</button>
				))}
			</div>

			<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
				<Field label="ورودی">
					<textarea
						dir="ltr"
						value={input}
						onChange={(e) => setInput(e.target.value)}
						spellCheck={false}
						className="w-full h-32 bg-canvas border border-borderDark rounded-2xl code-font text-xs p-3 text-fgBody focus:outline-none focus:border-emerald-500 resize-y"
					/>
				</Field>
				<Field label="خروجی">
					<div className="relative">
						<textarea
							dir="ltr"
							readOnly
							value={error ? "" : output}
							className="w-full h-32 bg-canvas border border-borderDark rounded-2xl code-font text-xs p-3 text-brandSoft focus:outline-none resize-y"
						/>
						<button
							type="button"
							onClick={async () => {
								await copyToClipboard(output);
								toast("خروجی کپی شد");
							}}
							disabled={!output}
							className="absolute bottom-2 left-2 px-2.5 py-1 rounded-lg bg-elevated text-xs text-fgBody hover:text-brand transition disabled:opacity-40"
						>
							کپی
						</button>
					</div>
				</Field>
			</div>

			{error && (
				<p className="text-xs text-danger bg-rose-500/10 border border-rose-500/20 px-3.5 py-2 rounded-xl">
					✕ {error}
				</p>
			)}
		</Card>
	);
}

/* ------------------------------------------------------------------ tab -- */

/* The rail's own order and labels — the same shape «تنظیمات» uses, so one tool
   fills the panel at a time instead of four cards competing for the page. */
const SECTIONS = [
	{
		id: "json",
		label: "JSON",
		hint: "زیباسازی، فشرده‌سازی و بررسی سینتکس",
		icon: Icons.grid,
		Panel: JsonTool,
	},
	{
		id: "transform",
		label: "مبدل",
		hint: "Base64، URL، SHA-256 و بازگشایی JWT",
		icon: Icons.bolt,
		Panel: Transformer,
	},
	{
		id: "micro",
		label: "تک‌کلیکی",
		hint: "UUID، تایم‌استمپ و رمز تصادفی",
		icon: Icons.refresh,
		Panel: MicroTools,
	},
	{
		id: "lorem",
		label: "لورم",
		hint: "تولید متن نمونه فارسی و لاتین",
		icon: Icons.pencil,
		Panel: LoremTool,
	},
	{
		id: "image",
		label: "ویرایش تصویر",
		hint: "تبدیل قالب، فشرده‌سازی، تغییر اندازه، برش و حذف حاشیه شفاف",
		icon: Icons.image,
		Panel: ImageToolkit,
	},
	{
		id: "jwt",
		label: "JWT",
		hint: "رمزگشایی، بررسی امضا و ساخت توکن با HMAC",
		icon: Icons.key,
		Panel: JwtTool,
	},
	{
		id: "url",
		label: "URL",
		hint: "کدگذاری و کدگشایی آدرس و ویرایش پارامترهای پرس‌وجو",
		icon: Icons.external,
		Panel: UrlTool,
	},
	{
		id: "clipboard",
		label: "کلیپ‌بورد",
		hint: "تاریخچه متن و تصویر با سنجاق، جست‌وجو و کپی دوباره",
		icon: Icons.clipboard,
		Panel: ClipboardManager,
	},
	{
		id: "pdf",
		label: "تصویر به PDF",
		hint: "چند تصویر را به یک PDF یا به PDF جداگانه تبدیل کنید",
		icon: Icons.pdf,
		Panel: ImageToPdf,
	},
	{
		id: "color",
		label: "استودیوی رنگ",
		hint: "انتخاب و تبدیل رنگ بین HEX، RGB، HSL، HSV، CMYK و LAB",
		icon: Icons.palette,
		Panel: ColorStudio,
	},
];

const SECTION_IDS = SECTIONS.map((item) => item.id);

export default function Tools() {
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
		toast("نمونه تستی بارگذاری شد");
	};

	return (
		// The rail is a sibling of the `.fade-in` wrapper, not a child: `.fade-in`
		// ends on `transform: translateY(0)` with `fill-mode: both`, and a non-`none`
		// transform makes an element the containing block for its fixed descendants.
		// Inside it, `lg:fixed` would pin to that `max-w-7xl` box instead of the
		// viewport and never reach the window's edge.
		<>
			{/* The same pill nav as the header, stood on end: from `lg` up it is
			    fixed to the right edge of the browser window and vertically centred.
			    The page is `dir="rtl"`, so the physical `right-0`/`rounded-r-none`
			    are deliberate — the logical `end-0`/`rounded-e-none` resolve to the
			    left. `rounded-3xl` rather than `rounded-full`: with the labels in,
			    the rail is tall and wide enough that a pill radius would curve into
			    the first and last rows' text. Below `lg` it stays in flow above the
			    panel and scrolls horizontally.

			    Centring is `top-0 bottom-0` + `my-auto` on a fixed element, NOT the
			    usual `top-1/2 -translate-y-1/2`: `.fade-in` animates `transform` and
			    ends on `translateY(0)` with `fill-mode: both`, and an animated value
			    beats a normal declaration in the cascade — it would overwrite the
			    `-translate-y-1/2` and drop the rail half its height too low. Resolving
			    the margin against both insets leaves no transform to clobber, and it
			    re-centres on its own when the item count or the window changes. */}
			<nav
				aria-label="دسته‌بندی ابزارها"
				className="fade-in shrink-0 lg:fixed lg:right-4 lg:top-0 lg:bottom-0 lg:my-auto lg:h-fit lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:z-30 lg:w-52 flex lg:flex-col min-w-0 bg-surface border border-borderDark rounded-3xl  p-1 shadow-inner gap-1 text-xs sm:text-sm font-medium overflow-x-auto"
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
							title={`${item.label} — ${item.hint}`}
							className={`flex items-center h-11 gap-2 px-3 sm:px-4 py-1.5 rounded-2xl transition whitespace-nowrap ${
								on
									? "bg-emerald-500 text-white font-bold shadow-sm"
									: "text-fgMuted hover:text-fg hover:bg-elevated"
							}`}
						>
							<Icon className="w-4 h-4 shrink-0" />
							<span>{item.label}</span>
						</button>
					);
				})}
			</nav>

			{/* The gutter that keeps the panel clear of the fixed rail: the rail's own
			    `lg:w-52` (13rem) less the 1.5rem `main` already pads at `sm` and up. */}
			<div className="fade-in mt-4 lg:mt-0 min-w-0 w-full space-y-6">
				<Card className="p-6">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div>
							<div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-brand text-xs font-semibold mb-2">
								<Icons.shield className="w-3.5 h-3.5" />
								<span>پردازش کامل در مرورگر • ۱۰۰٪ آفلاین</span>
							</div>
							<h1 className="text-2xl font-extrabold text-fg">
								جعبه‌ابزار فوری — {current.label}
							</h1>
							<p className="text-xs text-fgMuted mt-1">{current.hint}</p>
						</div>
						{/* The sample only has somewhere to land while the JSON tool is up. */}
						{current.id === "json" && (
							<Button className="shrink-0" onClick={loadSample}>
								بارگذاری JSON تستی
							</Button>
						)}
					</div>
				</Card>

				{/* `key` remounts on a category change, so a tool's local state (a picked
			    transformer mode, a generated password) does not leak into the next. */}
				<Suspense
					fallback={
						<Card className="p-6 text-center text-xs text-fgMuted">
							در حال بارگذاری ابزار…
						</Card>
					}
				>
					<Panel key={current.id} />
				</Suspense>
			</div>
		</>
	);
}
