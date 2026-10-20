import { useEffect, useMemo, useRef, useState } from "react";
import { toFa } from "../lib/datetime";
import {
	copyToClipboard,
	countWords,
	decodeBase64,
	decodeJwt,
	encodeBase64,
	formatJson,
	generateLorem,
	jsonStats,
	minifyJson,
	randomPassword,
	sha256,
	uuidV4,
} from "../lib/tools";
import { useStore } from "../store";
import { Button, Card, CardHead, Field, Icons, Select, useToast } from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/* ------------------------------------------------------------ JSON tool -- */

const parseJson = (src) => {
	if (!src.trim()) return { ok: null };
	try {
		return { ok: true, value: JSON.parse(src) };
	} catch (err) {
		return { ok: false, error: err.message };
	}
};

/** Scroll-synced gutter + textarea. Line numbers sit in a fixed-width column. */
function JsonEditor({
	value,
	onChange,
	showLines,
	fa,
	placeholder,
	className = "",
}) {
	const gutterRef = useRef(null);
	const lineCount = useMemo(() => value.split("\n").length, [value]);
	const digits = String(lineCount).length;

	const syncScroll = (e) => {
		if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop;
	};

	return (
		<div
			className={`relative flex min-h-0 bg-canvas border border-borderDark rounded-2xl overflow-hidden focus-within:border-emerald-500/70 transition ${className}`}
			dir="ltr"
		>
			{showLines && (
				<div
					ref={gutterRef}
					aria-hidden="true"
					className="shrink-0 overflow-hidden select-none bg-elevated/60 border-e border-borderDark text-fgMuted code-font text-xs py-4 text-end"
					style={{
						width: `calc(${digits}ch + 1.5rem)`,
						paddingInlineEnd: "0.5rem",
						paddingInlineStart: "0.5rem",
						lineHeight: "1.625",
					}}
				>
					{Array.from({ length: lineCount }, (_, i) => i + 1).map((n) => (
						<div key={n}>{num(n, fa)}</div>
					))}
				</div>
			)}
			<textarea
				value={value}
				onChange={(e) => onChange(e.target.value)}
				onScroll={syncScroll}
				spellCheck={false}
				dir="ltr"
				placeholder={placeholder}
				className="flex-1 min-w-0 h-full bg-transparent text-fgBody code-font text-xs p-4 focus:outline-none border-0 resize-none leading-relaxed"
			/>
		</div>
	);
}

function JsonStatusBar({ feedback, parsed, label }) {
	return (
		<div
			className={`text-xs px-3.5 py-2 rounded-xl flex items-center justify-between gap-3 border shrink-0 ${
				feedback?.ok === false || parsed.ok === false
					? "text-danger bg-rose-500/10 border-rose-500/20"
					: "text-brand bg-emerald-500/10 border-emerald-500/20"
			}`}
		>
			<span className="min-w-0 truncate">
				{label ? `${label}: ` : ""}
				{feedback
					? `${feedback.ok ? "✓" : "✕"} ${feedback.message}`
					: parsed.ok === false
						? `✕ ${parsed.error}`
						: "✓ آماده — ورودی را بچسبانید یا ویرایش کنید."}
			</span>
			<span className="text-[10px] text-fgMuted  shrink-0">
				{feedback ? `${feedback.ms}ms` : ""}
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
	const [beautified, setBeautified] = useState(false);
	const [fullscreen, setFullscreen] = useState(false);
	const [split, setSplit] = useState("off"); // off | vertical | horizontal
	const [textB, setTextB] = useState("");
	const [feedbackB, setFeedbackB] = useState(null);

	const setText = (value) =>
		update((prev) => ({ ...prev, scratch: { ...prev.scratch, json: value } }));

	const parsed = useMemo(() => parseJson(text), [text]);
	const parsedB = useMemo(() => parseJson(textB), [textB]);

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
		} catch (err) {
			setFb({
				ok: false,
				message: err.message,
				ms: Math.round(performance.now() - started),
			});
		}
	};

	const run = runOn(text, setText, setFeedback);
	const runB = runOn(textB, setTextB, setFeedbackB);

	const beautify = () => {
		run((t) => formatJson(t, indent), "زیباسازی شد");
		setBeautified(true);
	};

	const clearAll = () => {
		setText("");
		setFeedback(null);
	};

	// Escape leaves fullscreen.
	useEffect(() => {
		if (!fullscreen) return undefined;
		const onKey = (e) => {
			if (e.key === "Escape") setFullscreen(false);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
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

	const toolbar = (
		<div className="flex items-center justify-between gap-2 bg-canvas p-2 rounded-2xl border border-borderDark flex-wrap shrink-0">
			<div className="flex items-center gap-1.5 flex-wrap">
				<Button variant="primary" className="px-3 py-1.5" onClick={beautify}>
					زیباسازی
				</Button>
				<Button
					className="px-3 py-1.5"
					onClick={() => run(minifyJson, "فشرده شد")}
				>
					فشرده‌سازی
				</Button>
				<Button
					className="px-3 py-1.5"
					onClick={() =>
						run((t) => {
							JSON.parse(t);
							return t;
						}, "سینتکس درست است")
					}
				>
					بررسی سینتکس
				</Button>
				<Select
					value={indent}
					onChange={(e) => setIndent(Number(e.target.value))}
					className="w-auto shrink-0 text-[11px] px-2 py-1.5"
					title="اندازه ایندنت"
				>
					<option value={2}>۲ فاصله</option>
					<option value={4}>۴ فاصله</option>
				</Select>
			</div>
			<div className="flex items-center gap-1.5">
				{beautified && (
					<>
						<Button
							className="px-3 py-1.5"
							onClick={() => setFullscreen((v) => !v)}
							title={fullscreen ? "خروج از تمام‌صفحه" : "تمام‌صفحه"}
						>
							{fullscreen ? (
								<Icons.collapse className="w-3.5 h-3.5" />
							) : (
								<Icons.expand className="w-3.5 h-3.5" />
							)}
							{fullscreen ? "خروج" : "تمام‌صفحه"}
						</Button>
						<Button
							className="px-3 py-1.5"
							onClick={() =>
								setSplit((v) =>
									v === "off"
										? "vertical"
										: v === "vertical"
											? "horizontal"
											: "off",
								)
							}
							title="مقایسه با یک JSON دیگر (عمودی / افقی / خاموش)"
						>
							{split === "horizontal" ? (
								<Icons.splitHorizontal className="w-3.5 h-3.5" />
							) : (
								<Icons.splitVertical className="w-3.5 h-3.5" />
							)}
							{split === "off"
								? "اسپلیت"
								: split === "vertical"
									? "عمودی"
									: "افقی"}
						</Button>
					</>
				)}
				<Button
					className="px-3 py-1.5"
					onClick={async () => {
						await copyToClipboard(text);
						toast("متن JSON کپی شد");
					}}
				>
					<Icons.copy className="w-3.5 h-3.5" />
					کپی
				</Button>
				{beautified && (
					<button
						type="button"
						onClick={clearAll}
						className="text-fgMuted hover:text-danger p-1.5 rounded-lg transition"
						title="پاک کردن متن"
					>
						<Icons.trash className="w-4 h-4" />
					</button>
				)}
			</div>
		</div>
	);

	const paneB = (
		<div className="flex flex-col min-h-0 min-w-0 flex-1 gap-2">
			<div className="flex items-center gap-1.5 flex-wrap shrink-0">
				<span className="text-[11px] text-fgMuted">JSON دوم</span>
				<Button
					className="px-2.5 py-1"
					onClick={() => runB((t) => formatJson(t, indent), "زیباسازی شد")}
				>
					زیباسازی
				</Button>
				<Button
					className="px-2.5 py-1"
					onClick={() => runB(minifyJson, "فشرده شد")}
				>
					فشرده‌سازی
				</Button>
				<button
					type="button"
					onClick={() => {
						setTextB("");
						setFeedbackB(null);
					}}
					className="text-fgMuted hover:text-danger p-1.5 rounded-lg transition"
					title="پاک کردن متن"
				>
					<Icons.trash className="w-4 h-4" />
				</button>
				<button
					type="button"
					onClick={() => setSplit("off")}
					className="text-fgMuted hover:text-fgBody p-1.5 rounded-lg transition ms-auto"
					title="بستن اسپلیت"
				>
					<Icons.close className="w-4 h-4" />
				</button>
			</div>
			<JsonEditor
				value={textB}
				onChange={setTextB}
				showLines={beautified}
				fa={fa}
				placeholder="JSON دوم را برای مقایسه بچسبانید"
				className={fullscreen ? "flex-1" : "h-64"}
			/>
			<JsonStatusBar feedback={feedbackB} parsed={parsedB} label="دوم" />
		</div>
	);

	const paneA = (
		<div className="flex flex-col min-h-0 min-w-0 flex-1 gap-2">
			{split !== "off" && (
				<span className="text-[11px] text-fgMuted shrink-0">JSON اول</span>
			)}
			<JsonEditor
				value={text}
				onChange={setText}
				showLines={beautified}
				fa={fa}
				className={fullscreen ? "flex-1" : "h-64"}
			/>
			<JsonStatusBar
				feedback={feedback}
				parsed={parsed}
				label={split !== "off" ? "اول" : ""}
			/>
		</div>
	);

	const editors = (
		<div
			className={`flex gap-3 min-h-0 ${
				fullscreen ? "flex-1" : ""
			} ${split === "vertical" ? "flex-row" : "flex-col"}`}
		>
			{paneA}
			{split !== "off" && paneB}
		</div>
	);

	if (fullscreen) {
		return (
			<div className="fixed inset-0 z-50 bg-surface p-4 sm:p-6 flex flex-col gap-3">
				<div className="flex items-center justify-between gap-2 shrink-0">
					<h2 className="text-sm font-bold text-fgBody">
						فرمتور و اعتبارسنجی JSON
					</h2>
					{statusChip}
				</div>
				{toolbar}
				{editors}
			</div>
		);
	}

	return (
		<Card className="p-5 sm:p-6 space-y-4">
			<CardHead
				icon="{ }"
				title="فرمتور و اعتبارسنجی JSON"
				subtitle="زیباسازی ایندنت، فشرده‌سازی و بررسی سینتکس"
				aside={statusChip}
			/>
			{toolbar}
			{editors}
		</Card>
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

function MicroTools() {
	const toast = useToast();
	const [uuid, setUuid] = useState(uuidV4);
	const [epoch, setEpoch] = useState(() => Math.floor(Date.now() / 1000));

	useEffect(() => {
		const id = setInterval(() => setEpoch(Math.floor(Date.now() / 1000)), 1000);
		return () => clearInterval(id);
	}, []);

	const copy = async (value, label) => {
		await copyToClipboard(value);
		toast(`${label} کپی شد`);
	};

	return (
		<Card className="p-5 sm:p-6 space-y-3">
			<CardHead
				title="ابزارهای تک‌کلیکی"
				aside={
					<span className="text-[11px] text-fgMuted  shrink-0">
						Client-side
					</span>
				}
			/>

			<Row label="شناسه تصادفی UUID v4" value={uuid}>
				<IconBtn onClick={() => setUuid(uuidV4())} title="تولید مجدد">
					<Icons.refresh className="w-3.5 h-3.5" />
				</IconBtn>
				<SmallBtn onClick={() => copy(uuid, "UUID")}>کپی</SmallBtn>
			</Row>

			<Row
				label="تایم‌استمپ زنده (Epoch)"
				value={String(epoch)}
				valueClass="text-warn"
			>
				<SmallBtn onClick={() => copy(String(epoch), "تایم‌استمپ")}>
					کپی
				</SmallBtn>
			</Row>

			<PasswordRow onCopy={copy} />
		</Card>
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

const SmallBtn = ({ children, ...rest }) => (
	<button
		type="button"
		className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-brand text-xs font-semibold hover:bg-emerald-500/20 transition"
		{...rest}
	>
		{children}
	</button>
);

function PasswordRow({ onCopy }) {
	const [pw, setPw] = useState(() => randomPassword(20));
	return (
		<Row label="رمز عبور تصادفی امن" value={pw}>
			<IconBtn onClick={() => setPw(randomPassword(20))} title="تولید مجدد">
				<Icons.refresh className="w-3.5 h-3.5" />
			</IconBtn>
			<SmallBtn onClick={() => onCopy(pw, "رمز عبور")}>کپی</SmallBtn>
		</Row>
	);
}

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
];

export default function Tools() {
	const { update } = useStore();
	const toast = useToast();
	// Not persisted: reopening the tab starts at the top of the rail.
	const [section, setSection] = useState(SECTIONS[0].id);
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
		// The rail is the first child so that, in RTL, it sits against the right
		// edge — `lg:pe-2` gives it the same 32px gutter `lg:top-8` gives it from
		// the top. Below `lg` it scrolls horizontally above the panel.
		<div className="fade-in flex flex-col lg:flex-row items-start gap-4 lg:gap-6 lg:pe-2">
			<nav
				aria-label="دسته‌بندی ابزارها"
				className="shrink-0 lg:sticky lg:top-8 flex lg:flex-col min-w-0 bg-surface border border-borderDark rounded-full p-1 shadow-inner gap-y-1 text-xs sm:text-sm font-medium overflow-x-auto"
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
							className={`flex items-center h-11 gap-1.5 px-3 sm:px-4 py-1.5 rounded-full transition whitespace-nowrap ${
								on
									? "bg-emerald-500 text-white font-bold shadow-sm"
									: "text-fgMuted hover:text-fg hover:bg-elevated"
							}`}
						>
							<Icon className="w-4 h-4 shrink-0" />
						</button>
					);
				})}
			</nav>

			<div className="flex-1 min-w-0 w-full space-y-6">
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
				<Panel key={current.id} />
			</div>
		</div>
	);
}
