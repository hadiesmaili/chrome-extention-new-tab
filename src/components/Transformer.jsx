import { useEffect, useMemo, useState } from "react";
import { toFa } from "../lib/datetime";
import {
	CLAIM_LABELS,
	decodeToken,
	HMAC_ALGORITHMS,
	humanSpan,
	signToken,
	TIME_CLAIMS,
	tokenTiming,
	verifyToken,
} from "../lib/jwt";
import {
	copyToClipboard,
	decodeBase64,
	encodeBase64,
	sha256,
} from "../lib/tools";
import {
	buildQuery,
	convertUrl,
	parseQuery,
	splitUrl,
	URL_MODE_KEYS,
	URL_MODES,
	withQuery,
} from "../lib/urlcodec";
import { useStore } from "../store";
import {
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	Select,
	Textarea,
	useStickyState,
	useToast,
} from "./ui";

/* The «مبدل» section. Base64/SHA-256, the URL codecs and the JWT tools used to
   be three separate rail entries, two of which were a one-line transform and a
   full panel of the same thing. They are one tool now: every family is the same
   «ورودی ← خروجی» pair with its own extras under it, so the page does not
   relayout when the family changes and a user who came for a URL encode finds
   the JWT decoder one pill away instead of three rail entries down. */

const num = (v, fa) => (fa ? toFa(String(v)) : String(v));

const pretty = (value) => {
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
};

/* -------------------------------------------------------- shared chrome -- */

/** Square icon button for the pane headers. Deliberately the same shape as the
    JSON editor's overlay buttons, so the two panels read as one toolbox. */
const PaneBtn = ({ title, onClick, disabled, tone = "default", children }) => (
	<button
		type="button"
		onClick={onClick}
		disabled={disabled}
		title={title}
		aria-label={title}
		className={`w-7 h-7 grid place-items-center rounded-lg border transition shrink-0 bg-surface/90 border-borderDark disabled:opacity-40 disabled:cursor-not-allowed ${
			tone === "brand"
				? "text-brand hover:border-emerald-500/50"
				: "text-fgMuted hover:text-fgBody"
		}`}
	>
		{children}
	</button>
);

/** One input or output column: a label row carrying the metrics and the pane's
    own actions, then whatever control the family puts under it. */
const Pane = ({ label, meta, actions, children }) => (
	<div className="flex flex-col min-w-0 gap-1.5">
		<div className="flex items-center justify-between gap-2 min-h-7">
			<span className="text-xs text-fgMuted truncate">{label}</span>
			<div className="flex items-center gap-1.5 shrink-0">
				{meta && (
					<span className="text-[10px] text-fgSubtle code-font">{meta}</span>
				)}
				{actions}
			</div>
		</div>
		{children}
	</div>
);

/** The two panes side by side. Every family goes through this, which is what
    makes the section feel like one tool rather than three. */
const Panes = ({ children }) => (
	<div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{children}</div>
);

/** The strip under the panes. Every family reports through it, so a failure
    always lands in the same place on the page. */
const StatusBar = ({ ok = true, message, meta }) => (
	<div
		className={`text-xs px-3.5 py-2 rounded-xl flex items-center justify-between gap-3 border ${
			ok
				? "text-brand bg-emerald-500/10 border-emerald-500/20"
				: "text-danger bg-rose-500/10 border-rose-500/20"
		}`}
	>
		<span className="min-w-0 truncate">
			{ok ? "✓" : "✕"} {message}
		</span>
		{meta && (
			<span className="text-[10px] text-fgMuted shrink-0 code-font">
				{meta}
			</span>
		)}
	</div>
);

/** Level-two navigation: the modes of the picked family. Tinted outline rather
    than the solid fill the family tabs use, so the two levels never look like
    one row of ten equal buttons. */
const ModeRail = ({ items, value, onChange }) => (
	<div className="flex flex-wrap gap-1.5">
		{items.map((item) => {
			const on = item.key === value;
			return (
				<button
					key={item.key}
					type="button"
					onClick={() => onChange(item.key)}
					aria-pressed={on}
					title={item.hint}
					className={`px-3 py-1.5 rounded-xl text-[11px] border transition whitespace-nowrap ${
						on
							? "bg-emerald-500/15 text-brand border-emerald-500/40 font-bold"
							: "bg-canvas text-fgMuted border-borderDark hover:text-fgBody"
					}`}
				>
					{item.label}
				</button>
			);
		})}
	</div>
);

/** The read-only output box, shared so the output never looks editable in one
    family and not in another. */
const OutputBox = ({ value, rows = 5, label }) => (
	<Textarea
		dir="ltr"
		rows={rows}
		readOnly
		value={value}
		aria-label={label}
		className="code-font bg-elevated/40"
	/>
);

/* --------------------------------------------------------- text and hash -- */

const TEXT_MODES = [
	{
		key: "base64-encode",
		label: "Base64 رمزگذاری",
		hint: "متن را به Base64 تبدیل می‌کند",
	},
	{
		key: "base64-decode",
		label: "Base64 رمزگشایی",
		hint: "Base64 را به متن برمی‌گرداند",
	},
	{
		key: "sha256",
		label: "هش SHA-256",
		// Marked one-way so the «خروجی به ورودی» button is not offered for it:
		// feeding a digest back in would just hash the hash.
		oneWay: true,
		hint: "اثر انگشت ۶۴ نویسه‌ای — بازگشت‌پذیر نیست",
	},
];

const TEXT_MODE_KEYS = TEXT_MODES.map((mode) => mode.key);

function TextFamily({ mode, fa, onCopy }) {
	const [input, setInput] = useState("DevTab Client");
	const [output, setOutput] = useState("");
	const [error, setError] = useState(null);
	const [ms, setMs] = useState(0);

	const active = TEXT_MODES.find((item) => item.key === mode) ?? TEXT_MODES[0];

	// `sha256` is async, so the result is written behind a cancellation flag:
	// without it a slow digest could land after the mode has already changed and
	// paint a Base64 pane with a hash.
	useEffect(() => {
		let cancelled = false;
		const started = performance.now();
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
					case "sha256":
						result = await sha256(input);
						break;
					default:
						result = "";
				}
				if (cancelled) return;
				setOutput(result);
				setError(null);
				setMs(Math.round(performance.now() - started));
			} catch (err) {
				if (cancelled) return;
				setOutput("");
				setError(err.message);
				setMs(Math.round(performance.now() - started));
			}
		};
		compute();
		return () => {
			cancelled = true;
		};
	}, [mode, input]);

	return (
		<div className="space-y-3">
			<Panes>
				<Pane
					label="ورودی"
					meta={`${num(input.length, fa)} نویسه`}
					actions={
						<PaneBtn
							title="پاک کردن ورودی"
							onClick={() => setInput("")}
							disabled={!input}
						>
							<Icons.eraser className="w-3.5 h-3.5" />
						</PaneBtn>
					}
				>
					<Textarea
						dir="ltr"
						rows={5}
						value={input}
						onChange={(e) => setInput(e.target.value)}
						spellCheck={false}
						aria-label="ورودی مبدل"
						className="code-font"
					/>
				</Pane>

				<Pane
					label="خروجی"
					meta={output ? `${num(output.length, fa)} نویسه` : ""}
					actions={
						<>
							{!active.oneWay && (
								<PaneBtn
									title="خروجی به ورودی"
									onClick={() => setInput(output)}
									disabled={!output}
								>
									<Icons.swap className="w-3.5 h-3.5" />
								</PaneBtn>
							)}
							<PaneBtn
								tone="brand"
								title="کپی خروجی"
								onClick={() => onCopy(output, "خروجی")}
								disabled={!output}
							>
								<Icons.copy className="w-3.5 h-3.5" />
							</PaneBtn>
						</>
					}
				>
					<OutputBox value={error ? "" : output} label="خروجی مبدل" />
				</Pane>
			</Panes>

			<StatusBar
				ok={!error}
				message={
					error ??
					(output
						? `${active.label} انجام شد`
						: "ورودی را بچسبانید یا بنویسید — تبدیل همان‌جا انجام می‌شود.")
				}
				meta={`${num(ms, fa)}ms`}
			/>
		</div>
	);
}

/* -------------------------------------------------------------------- URL -- */

const PART_LABELS = {
	protocol: "پروتکل",
	username: "نام کاربری",
	password: "گذرواژه",
	host: "میزبان",
	port: "پورت",
	path: "مسیر",
	query: "پرس‌وجو",
	hash: "لنگر",
};

const URL_SAMPLE =
	"https://example.com/جستجو?q=سلام دنیا&page=2&tag=a&tag=b#results";

function UrlFamily({ mode, fa, onCopy }) {
	const [input, setInput] = useState(URL_SAMPLE);

	const result = useMemo(() => convertUrl(mode, input), [mode, input]);
	const parts = useMemo(() => splitUrl(input), [input]);
	const pairs = useMemo(() => parseQuery(input), [input]);

	/** Edits one pair and writes the whole query back into the input, so the box
	    stays the single source of truth instead of the table drifting from it. A
	    plain query string in the box comes back as a query string; a full URL
	    keeps everything around its query untouched. */
	const writePairs = (next) =>
		setInput(parts ? withQuery(input, next) : buildQuery(next));

	const editPair = (index, patch) =>
		writePairs(
			pairs.map((pair, i) => (i === index ? { ...pair, ...patch } : pair)),
		);

	return (
		<div className="space-y-3">
			<Panes>
				<Pane
					label="ورودی"
					meta={`${num(input.length, fa)} نویسه`}
					actions={
						<PaneBtn
							title="پاک کردن ورودی"
							onClick={() => setInput("")}
							disabled={!input}
						>
							<Icons.eraser className="w-3.5 h-3.5" />
						</PaneBtn>
					}
				>
					<Textarea
						dir="ltr"
						rows={5}
						value={input}
						onChange={(e) => setInput(e.target.value)}
						spellCheck={false}
						aria-label="ورودی تبدیل آدرس"
						className="code-font"
					/>
				</Pane>

				<Pane
					label="خروجی"
					meta={
						result.ok && result.output
							? `${num(result.output.length, fa)} نویسه`
							: ""
					}
					actions={
						<>
							{/* Swapping the panes is what a codec tool is used for: encode,
							    then take the result straight back the other way. */}
							<PaneBtn
								title="خروجی به ورودی"
								onClick={() => setInput(result.output)}
								disabled={!result.ok || !result.output}
							>
								<Icons.swap className="w-3.5 h-3.5" />
							</PaneBtn>
							<PaneBtn
								tone="brand"
								title="کپی خروجی"
								onClick={() => onCopy(result.output, "خروجی")}
								disabled={!result.ok || !result.output}
							>
								<Icons.copy className="w-3.5 h-3.5" />
							</PaneBtn>
						</>
					}
				>
					<OutputBox
						value={result.ok ? result.output : ""}
						label="خروجی تبدیل آدرس"
					/>
				</Pane>
			</Panes>

			<StatusBar
				ok={result.ok}
				message={
					result.ok
						? parts
							? "آدرس معتبر است — اجزا و پارامترها پایین تفکیک شده‌اند."
							: "تبدیل انجام شد — رشته یک آدرس کامل نیست، پس تفکیک اجزا در دسترس نیست."
						: result.error
				}
				meta={`${num(pairs.length, fa)} پارامتر`}
			/>

			{parts && (
				<div className="pt-1 space-y-2">
					<h3 className="text-xs font-bold text-fgBody flex items-center gap-1.5">
						<Icons.grid className="w-3.5 h-3.5 text-fgMuted" />
						اجزای آدرس
					</h3>
					<div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
						{Object.entries(parts)
							.filter(([, value]) => value !== "")
							.map(([key, value]) => (
								<div
									key={key}
									className="min-w-0 bg-canvas border border-borderDark rounded-xl px-3 py-2"
								>
									<span className="block text-[10px] text-fgMuted">
										{PART_LABELS[key] ?? key}
									</span>
									<span
										dir="ltr"
										className="block text-xs code-font text-fgBody truncate"
										title={value}
									>
										{value}
									</span>
								</div>
							))}
					</div>
				</div>
			)}

			<div className="pt-1 space-y-2">
				<div className="flex items-center justify-between gap-2">
					<h3 className="text-xs font-bold text-fgBody flex items-center gap-1.5">
						<Icons.listBullet className="w-3.5 h-3.5 text-fgMuted" />
						پارامترهای پرس‌وجو
						<span className="font-normal text-[11px] text-fgSubtle">
							— ویرایش هر مقدار، آدرس بالا را بازنویسی می‌کند
						</span>
					</h3>
					<Button
						className="shrink-0"
						onClick={() => writePairs([...pairs, { key: "key", value: "" }])}
					>
						<Icons.plus className="w-3.5 h-3.5" />
						پارامتر تازه
					</Button>
				</div>

				{pairs.length === 0 ? (
					<p className="text-xs text-fgMuted py-2">
						پرس‌وجویی پیدا نشد — یک آدرس با ?key=value بچسبانید.
					</p>
				) : (
					<div className="space-y-2">
						{pairs.map((pair, index) => (
							<div
								// Keys repeat in a query string on purpose (`?tag=a&tag=b`), so
								// the position is the only stable identity a row has.
								// biome-ignore lint/suspicious/noArrayIndexKey: see above
								key={`${index}-${pair.raw ?? pair.key}`}
								className="flex flex-col sm:flex-row gap-2"
							>
								<Input
									dir="ltr"
									value={pair.key}
									onChange={(e) => editPair(index, { key: e.target.value })}
									aria-label={`نام پارامتر ${index + 1}`}
									className="sm:w-56 code-font"
								/>
								<Input
									dir="ltr"
									value={pair.value}
									onChange={(e) => editPair(index, { value: e.target.value })}
									aria-label={`مقدار پارامتر ${pair.key}`}
									className="flex-1 code-font"
								/>
								<button
									type="button"
									onClick={() =>
										writePairs(pairs.filter((_, i) => i !== index))
									}
									aria-label={`حذف پارامتر ${pair.key}`}
									className="p-2 rounded-xl bg-elevated text-fgMuted hover:text-danger transition shrink-0"
								>
									<Icons.trash className="w-3.5 h-3.5" />
								</button>
							</div>
						))}
						<div className="flex justify-end">
							<Button
								onClick={() => onCopy(buildQuery(pairs), "پرس‌وجو")}
								disabled={!buildQuery(pairs)}
							>
								<Icons.copy className="w-3.5 h-3.5" />
								کپی پرس‌وجوی کدگذاری‌شده
							</Button>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

/* -------------------------------------------------------------------- JWT -- */

const JWT_MODES = [
	{
		key: "decode",
		label: "رمزگشایی و بررسی",
		hint: "باز کردن توکن و بررسی امضا با کلید مخفی",
	},
	{
		key: "encode",
		label: "ساخت و امضا",
		hint: "ساخت توکن تازه با خانواده HMAC",
	},
];

const JWT_MODE_KEYS = JWT_MODES.map((mode) => mode.key);

/* A token that decodes to something recognisable, so the panel is never empty
   on first open. Signed with the string "secret", which is also what the verify
   box starts with — the classic example key, and worth nothing. */
const SAMPLE_TOKEN =
	"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkRldlRhYiIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoyMDAwMDAwMDAwfQ.KawJvCtE1ku-f8IDgCR-pFpX0k7vwlhU9D0UbDiWl-Q";

/* The three segments, coloured the way every JWT debugger colours them, so a
   token pasted here reads the same as it does everywhere else. */
const SEGMENT_TONES = ["text-rose-400", "text-info", "text-brand"];

function TokenSegments({ parts }) {
	if (parts.length < 2) return null;
	return (
		<p
			dir="ltr"
			className="text-[11px] code-font break-all leading-relaxed bg-canvas border border-borderDark rounded-xl p-3"
		>
			{parts.map((part, i) => (
				// A token has exactly three segments and they never reorder; the
				// position is what identifies each one.
				// biome-ignore lint/suspicious/noArrayIndexKey: see above
				<span key={`${i}-${part.slice(0, 8)}`}>
					{i > 0 && <span className="text-fgSubtle">.</span>}
					<span className={SEGMENT_TONES[i] ?? "text-fgMuted"}>{part}</span>
				</span>
			))}
		</p>
	);
}

/** A seconds-since-epoch claim as a readable local time. */
const stamp = (seconds, fa) => {
	const date = new Date(seconds * 1000);
	if (Number.isNaN(date.getTime())) return "—";
	return num(date.toLocaleString("fa-IR"), fa);
};

function JwtDecoder({ fa, onCopy }) {
	const [token, setToken] = useState(SAMPLE_TOKEN);
	const [secret, setSecret] = useState("secret");
	const [verdict, setVerdict] = useState(null);

	const decoded = useMemo(() => decodeToken(token), [token]);
	const timing = useMemo(() => tokenTiming(decoded.payload), [decoded.payload]);

	// The signature check is re-run whenever the token or the key changes, so the
	// verdict on screen is never about a token that is no longer there.
	useEffect(() => {
		let alive = true;
		if (!token.trim()) {
			setVerdict(null);
			return undefined;
		}
		verifyToken(token, secret).then((result) => {
			if (alive) setVerdict(result);
		});
		return () => {
			alive = false;
		};
	}, [token, secret]);

	const claims = Object.entries(decoded.payload ?? {});
	// Header and payload in one box: that is the whole decoded token, and it is
	// what gets pasted into a bug report.
	const output =
		decoded.header || decoded.payload
			? pretty({ header: decoded.header, payload: decoded.payload })
			: "";

	return (
		<div className="space-y-3">
			<Panes>
				<Pane
					label="توکن"
					meta={`${num(token.length, fa)} نویسه`}
					actions={
						<PaneBtn
							title="پاک کردن توکن"
							onClick={() => {
								setToken("");
								setVerdict(null);
							}}
							disabled={!token}
						>
							<Icons.eraser className="w-3.5 h-3.5" />
						</PaneBtn>
					}
				>
					<Textarea
						dir="ltr"
						rows={8}
						value={token}
						onChange={(e) => setToken(e.target.value)}
						spellCheck={false}
						placeholder="eyJhbGciOiJIUzI1NiJ9…"
						aria-label="توکن JWT"
						className="code-font"
					/>
				</Pane>

				<Pane
					label="هدر و محتوا"
					meta={output ? `${num(claims.length, fa)} ادعا` : ""}
					actions={
						<PaneBtn
							tone="brand"
							title="کپی خروجی رمزگشایی‌شده"
							onClick={() => onCopy(output, "توکن رمزگشایی‌شده")}
							disabled={!output}
						>
							<Icons.copy className="w-3.5 h-3.5" />
						</PaneBtn>
					}
				>
					{/* Eight rows rather than the five the other families use: a decoded
					    token is a nested object, and five rows cut it off mid-payload. */}
					<OutputBox value={output} rows={8} label="هدر و محتوای توکن" />
				</Pane>
			</Panes>

			{decoded.errors.length > 0 ? (
				<StatusBar ok={false} message={decoded.errors.join(" • ")} />
			) : (
				<StatusBar
					ok={Boolean(output)}
					message={
						output
							? `توکن باز شد — ${decoded.header?.alg ?? "بدون الگوریتم"}`
							: "یک توکن بچسبانید — رمزگشایی کاملاً محلی است و توکن از این صفحه خارج نمی‌شود."
					}
					meta={`${num(decoded.parts.length, fa)} بخش`}
				/>
			)}

			<TokenSegments parts={decoded.parts} />

			{/* The timing chips sit directly under the segments: whether a token is
			    expired is the first thing anyone pasting one wants to know. */}
			{(timing.expired || timing.premature || timing.exp !== undefined) && (
				<div className="flex flex-wrap gap-2">
					{timing.exp !== undefined && (
						<span
							className={`text-[11px] px-2.5 py-1 rounded-full border ${
								timing.expired
									? "text-danger bg-rose-500/10 border-rose-500/30"
									: "text-brand bg-emerald-500/10 border-emerald-500/30"
							}`}
						>
							{timing.expired
								? `منقضی شده — ${humanSpan(timing.expiresIn)} پیش`
								: `معتبر تا ${humanSpan(timing.expiresIn)} دیگر`}
						</span>
					)}
					{timing.premature && (
						<span className="text-[11px] px-2.5 py-1 rounded-full border text-warn bg-amber-500/10 border-amber-500/30">
							هنوز معتبر نشده (nbf)
						</span>
					)}
					{timing.age !== undefined && (
						<span className="text-[11px] px-2.5 py-1 rounded-full border text-fgMuted bg-canvas border-borderDark">
							{humanSpan(timing.age)} پیش صادر شده
						</span>
					)}
				</div>
			)}

			<div className="pt-1 space-y-2">
				<h3 className="text-xs font-bold text-fgBody flex items-center gap-1.5">
					<Icons.shield className="w-3.5 h-3.5 text-fgMuted" />
					بررسی امضا
					<span className="font-normal text-[11px] text-fgSubtle">
						— فقط خانواده HMAC
					</span>
				</h3>
				<div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
					<Field label="کلید مخفی">
						<Input
							dir="ltr"
							type="text"
							value={secret}
							onChange={(e) => setSecret(e.target.value)}
							placeholder="your-256-bit-secret"
							className="code-font"
						/>
					</Field>
					{verdict && (
						<p
							className={`text-xs px-3.5 py-2.5 rounded-xl border lg:mt-6 ${
								verdict.ok
									? "text-brand bg-emerald-500/10 border-emerald-500/30"
									: verdict.checked
										? "text-danger bg-rose-500/10 border-rose-500/20"
										: "text-warn bg-amber-500/10 border-amber-500/20"
							}`}
						>
							{verdict.ok ? "✓" : verdict.checked ? "✕" : "!"} {verdict.reason}
						</p>
					)}
				</div>
				<p className="text-[11px] text-fgMuted leading-relaxed">
					امضا فقط می‌گوید توکن دست‌کاری نشده. هر کسی که کلید را داشته باشد
					می‌تواند توکن معتبر بسازد — کلید واقعی را در هیچ ابزاری وارد نکنید.
				</p>
			</div>

			<div className="pt-1 space-y-2">
				<h3 className="text-xs font-bold text-fgBody flex items-center gap-1.5">
					<Icons.note className="w-3.5 h-3.5 text-fgMuted" />
					ادعاها (claims)
					<span className="font-normal text-[11px] text-fgSubtle">
						— {num(claims.length, fa)} مورد
					</span>
				</h3>
				{claims.length > 0 ? (
					<div className="overflow-x-auto">
						<table className="w-full text-xs border-collapse">
							<thead>
								<tr className="text-fgMuted text-[11px]">
									<th className="text-start font-medium py-1.5 px-2">ادعا</th>
									<th className="text-start font-medium py-1.5 px-2">مقدار</th>
									<th className="text-start font-medium py-1.5 px-2">معنی</th>
								</tr>
							</thead>
							<tbody>
								{claims.map(([key, value]) => (
									<tr key={key} className="border-t border-borderDark">
										<td className="py-1.5 px-2 code-font text-fg" dir="ltr">
											{key}
										</td>
										<td
											className="py-1.5 px-2 code-font text-fgBody break-all"
											dir="ltr"
										>
											{typeof value === "object"
												? JSON.stringify(value)
												: String(value)}
										</td>
										<td className="py-1.5 px-2 text-fgMuted">
											{TIME_CLAIMS.includes(key) && typeof value === "number"
												? `${CLAIM_LABELS[key] ?? "زمان"} — ${stamp(value, fa)}`
												: (CLAIM_LABELS[key] ?? "ادعای اختصاصی")}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				) : (
					<p className="text-xs text-fgMuted py-2">
						محتوایی برای نمایش نیست — یک توکن معتبر بچسبانید.
					</p>
				)}
			</div>
		</div>
	);
}

function JwtEncoder({ fa, onCopy, toast }) {
	const [alg, setAlg] = useState("HS256");
	const [secret, setSecret] = useState("secret");
	const [payload, setPayload] = useState(() =>
		JSON.stringify(
			{
				sub: "1234567890",
				name: "DevTab",
				iat: Math.floor(Date.now() / 1000),
				exp: Math.floor(Date.now() / 1000) + 3600,
			},
			null,
			2,
		),
	);
	const [extraHeader, setExtraHeader] = useState('{\n  "typ": "JWT"\n}');
	const [token, setToken] = useState("");
	const [error, setError] = useState(null);

	const build = async () => {
		setError(null);
		let parsedPayload;
		let parsedHeader;
		try {
			parsedPayload = JSON.parse(payload || "{}");
		} catch (err) {
			setError(`محتوا JSON معتبر نیست: ${err.message}`);
			return;
		}
		try {
			parsedHeader = JSON.parse(extraHeader || "{}");
		} catch (err) {
			setError(`هدر JSON معتبر نیست: ${err.message}`);
			return;
		}
		try {
			const signed = await signToken({
				header: parsedHeader,
				payload: parsedPayload,
				secret,
				alg,
			});
			setToken(signed);
			toast("توکن ساخته شد");
		} catch (err) {
			setError(err.message);
		}
	};

	/** Stamps `iat` on now and `exp` an hour out, which is the edit everyone
	    makes by hand after pasting an old payload. */
	const refreshTimes = () => {
		try {
			const now = Math.floor(Date.now() / 1000);
			const next = {
				...JSON.parse(payload || "{}"),
				iat: now,
				exp: now + 3600,
			};
			setPayload(JSON.stringify(next, null, 2));
		} catch (err) {
			setError(`محتوا JSON معتبر نیست: ${err.message}`);
		}
	};

	return (
		<div className="space-y-3">
			<Panes>
				<Pane
					label="محتوا (ادعاها، به شکل JSON)"
					actions={
						<PaneBtn title="iat و exp تازه" onClick={refreshTimes}>
							<Icons.timer className="w-3.5 h-3.5" />
						</PaneBtn>
					}
				>
					<Textarea
						dir="ltr"
						rows={8}
						value={payload}
						onChange={(e) => setPayload(e.target.value)}
						spellCheck={false}
						aria-label="محتوای توکن"
						className="code-font"
					/>
				</Pane>

				<Pane
					label="توکن ساخته‌شده"
					meta={token ? `${num(token.length, fa)} نویسه` : ""}
					actions={
						<PaneBtn
							tone="brand"
							title="کپی توکن"
							onClick={() => onCopy(token, "توکن")}
							disabled={!token}
						>
							<Icons.copy className="w-3.5 h-3.5" />
						</PaneBtn>
					}
				>
					<OutputBox value={token} rows={8} label="توکن ساخته‌شده" />
				</Pane>
			</Panes>

			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
				<Field label="الگوریتم">
					<Select value={alg} onChange={(e) => setAlg(e.target.value)}>
						{HMAC_ALGORITHMS.map((item) => (
							<option key={item.alg} value={item.alg}>
								{item.alg}
							</option>
						))}
					</Select>
				</Field>
				<Field label="کلید مخفی" hint="کلید از این صفحه خارج نمی‌شود">
					<Input
						dir="ltr"
						value={secret}
						onChange={(e) => setSecret(e.target.value)}
						placeholder="your-256-bit-secret"
						className="code-font"
					/>
				</Field>
				<Field label="هدر اضافه" hint="alg و typ خودکار نوشته می‌شوند">
					<Textarea
						dir="ltr"
						rows={3}
						value={extraHeader}
						onChange={(e) => setExtraHeader(e.target.value)}
						spellCheck={false}
						aria-label="هدر اضافه"
						className="code-font"
					/>
				</Field>
			</div>

			<Button variant="primary" className="w-full py-2.5" onClick={build}>
				<Icons.bolt className="w-4 h-4" />
				ساخت و امضای توکن
			</Button>

			{error ? (
				<StatusBar ok={false} message={error} />
			) : (
				token && (
					<>
						<StatusBar message={`توکن با ${alg} امضا شد`} />
						<TokenSegments parts={token.split(".")} />
					</>
				)
			)}
		</div>
	);
}

/* ------------------------------------------------------------------ tool -- */

/* Level-one navigation. Each family owns its own mode list and its own sticky
   key, so switching family and coming back lands on the mode that was picked
   there rather than resetting to the first one. */
const FAMILIES = [
	{
		key: "text",
		label: "متن و هش",
		icon: Icons.braces,
		stickyKey: "transform:text",
		modes: TEXT_MODES,
		modeKeys: TEXT_MODE_KEYS,
	},
	{
		key: "url",
		label: "URL",
		icon: Icons.external,
		stickyKey: "transform:url",
		modes: URL_MODES,
		modeKeys: URL_MODE_KEYS,
	},
	{
		key: "jwt",
		label: "JWT",
		icon: Icons.key,
		stickyKey: "transform:jwt",
		modes: JWT_MODES,
		modeKeys: JWT_MODE_KEYS,
	},
];

const FAMILY_KEYS = FAMILIES.map((item) => item.key);

export default function Transformer() {
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;

	const [family, setFamily] = useStickyState(
		"transform:family",
		"text",
		FAMILY_KEYS,
	);
	// One hook per family rather than a keyed map: hooks cannot be called in a
	// loop whose length could change, and three is the whole list.
	const [textMode, setTextMode] = useStickyState(
		"transform:text",
		TEXT_MODE_KEYS[0],
		TEXT_MODE_KEYS,
	);
	const [urlMode, setUrlMode] = useStickyState(
		"transform:url",
		URL_MODE_KEYS[0],
		URL_MODE_KEYS,
	);
	const [jwtMode, setJwtMode] = useStickyState(
		"transform:jwt",
		JWT_MODE_KEYS[0],
		JWT_MODE_KEYS,
	);

	const active = FAMILIES.find((item) => item.key === family) ?? FAMILIES[0];
	const [mode, setMode] =
		active.key === "url"
			? [urlMode, setUrlMode]
			: active.key === "jwt"
				? [jwtMode, setJwtMode]
				: [textMode, setTextMode];
	const activeMode =
		active.modes.find((item) => item.key === mode) ?? active.modes[0];

	const copy = async (value, label) => {
		if (!value) return;
		await copyToClipboard(value);
		toast(`${label} کپی شد`);
	};

	return (
		<Card className="p-5 sm:p-6 space-y-4">
			<CardHead
				icon="⇄"
				title="مبدل متن و رمزنگاری"
				subtitle="Base64، SHA-256، کدگذاری آدرس و ابزار کامل JWT — همگی در مرورگر"
			/>

			{/* The family tabs. Solid fill and an equal share of the row, so the
			    section's three tools read as three tabs rather than as a longer
			    version of the mode rail under them. */}
			<div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-canvas border border-borderDark">
				{FAMILIES.map((item) => {
					const on = item.key === family;
					const Icon = item.icon;
					return (
						<button
							key={item.key}
							type="button"
							onClick={() => setFamily(item.key)}
							aria-current={on ? "true" : undefined}
							className={`flex-1 min-w-28 flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs transition ${
								on
									? "bg-primary text-onPrimary font-bold shadow-sm"
									: "text-fgMuted hover:text-fg hover:bg-elevated"
							}`}
						>
							<Icon className="w-4 h-4 shrink-0" />
							{item.label}
						</button>
					);
				})}
			</div>

			<div className="space-y-2">
				<ModeRail
					items={active.modes}
					value={activeMode.key}
					onChange={setMode}
				/>
				<p className="text-[11px] text-fgSubtle">{activeMode.hint}</p>
			</div>

			{/* `key` on the family: each one holds its own input, and carrying a
			    pasted JWT over into the URL box would be nonsense. */}
			{active.key === "text" && (
				<TextFamily key="text" mode={activeMode.key} fa={fa} onCopy={copy} />
			)}
			{active.key === "url" && (
				<UrlFamily key="url" mode={activeMode.key} fa={fa} onCopy={copy} />
			)}
			{active.key === "jwt" &&
				(activeMode.key === "encode" ? (
					<JwtEncoder key="jwt-encode" fa={fa} onCopy={copy} toast={toast} />
				) : (
					<JwtDecoder key="jwt-decode" fa={fa} onCopy={copy} />
				))}
		</Card>
	);
}
