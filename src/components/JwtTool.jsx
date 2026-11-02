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
import { copyToClipboard } from "../lib/tools";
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

/* A token that decodes to something recognisable, so the panel is never empty
   on first open. Signed with the string "secret", which is also what the
   verify box starts with — the classic example key, and worth nothing. */
const SAMPLE_TOKEN =
	"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkRldlRhYiIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoyMDAwMDAwMDAwfQ.KawJvCtE1ku-f8IDgCR-pFpX0k7vwlhU9D0UbDiWl-Q";

const MODES = [
	{ key: "decode", label: "رمزگشایی و بررسی", icon: Icons.unlock },
	{ key: "encode", label: "ساخت و امضا", icon: Icons.key },
];

const MODE_KEYS = MODES.map((mode) => mode.key);

const num = (v, fa) => (fa ? toFa(String(v)) : String(v));

const pretty = (value) => {
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
};

/** A seconds-since-epoch claim as a readable local time. */
const stamp = (seconds, fa) => {
	const date = new Date(seconds * 1000);
	if (Number.isNaN(date.getTime())) return "—";
	return num(date.toLocaleString("fa-IR"), fa);
};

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

/* ------------------------------------------------------------- decoder -- */

function Decoder({ fa, toast }) {
	const [token, setToken] = useState(SAMPLE_TOKEN);
	const [secret, setSecret] = useState("secret");
	const [verdict, setVerdict] = useState(null);

	const decoded = useMemo(() => decodeToken(token), [token]);
	const timing = useMemo(() => tokenTiming(decoded.payload), [decoded.payload]);

	// The signature check is re-run whenever the token or the key changes, so
	// the verdict on screen is never about a token that is no longer there.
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

	return (
		<div className="space-y-6">
			<Card className="p-5 space-y-3">
				<CardHead
					icon={<Icons.unlock className="w-4 h-4" />}
					title="توکن"
					subtitle="رمزگشایی کاملاً محلی است — توکن از این صفحه خارج نمی‌شود"
					aside={
						<Button
							onClick={() => {
								setToken("");
								setVerdict(null);
							}}
						>
							<Icons.eraser className="w-3.5 h-3.5" />
							پاک کردن
						</Button>
					}
				/>
				<Textarea
					dir="ltr"
					rows={4}
					value={token}
					onChange={(e) => setToken(e.target.value)}
					placeholder="eyJhbGciOiJIUzI1NiJ9…"
					aria-label="توکن JWT"
					className="code-font"
				/>
				<TokenSegments parts={decoded.parts} />

				{decoded.errors.map((error) => (
					<p
						key={error}
						className="text-xs text-danger bg-rose-500/10 border border-rose-500/20 px-3.5 py-2 rounded-xl"
					>
						✕ {error}
					</p>
				))}
			</Card>

			<div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.braces className="w-4 h-4" />}
						title="هدر"
						subtitle="الگوریتم و نوع توکن"
						aside={
							decoded.header && (
								<Button
									onClick={async () => {
										await copyToClipboard(pretty(decoded.header));
										toast("هدر کپی شد");
									}}
								>
									<Icons.copy className="w-3.5 h-3.5" />
									کپی
								</Button>
							)
						}
					/>
					<pre
						dir="ltr"
						className="text-[11px] code-font bg-canvas border border-borderDark rounded-xl p-3 overflow-x-auto whitespace-pre text-fgBody"
					>
						{decoded.header ? pretty(decoded.header) : "—"}
					</pre>
				</Card>

				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.shield className="w-4 h-4" />}
						title="امضا"
						subtitle="بررسی با کلید مخفی (خانواده HMAC)"
					/>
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
							className={`text-xs px-3.5 py-2 rounded-xl border ${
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
					<p className="text-[11px] text-fgMuted leading-relaxed">
						امضا فقط می‌گوید توکن دست‌کاری نشده. هر کسی که کلید را داشته باشد
						می‌تواند توکن معتبر بسازد — کلید واقعی را در هیچ ابزاری وارد نکنید.
					</p>
				</Card>
			</div>

			<Card className="p-5 space-y-3">
				<CardHead
					icon={<Icons.note className="w-4 h-4" />}
					title="محتوا"
					subtitle={`${num(claims.length, fa)} ادعا (claim)`}
					aside={
						decoded.payload && (
							<Button
								onClick={async () => {
									await copyToClipboard(pretty(decoded.payload));
									toast("محتوا کپی شد");
								}}
							>
								<Icons.copy className="w-3.5 h-3.5" />
								کپی
							</Button>
						)
					}
				/>

				{(timing.expired || timing.premature || timing.exp) && (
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
			</Card>
		</div>
	);
}

/* ------------------------------------------------------------- encoder -- */

function Encoder({ toast }) {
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
		<div className="space-y-6">
			<div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.note className="w-4 h-4" />}
						title="محتوا"
						subtitle="ادعاهای توکن، به شکل JSON"
						aside={
							<Button onClick={refreshTimes}>
								<Icons.timer className="w-3.5 h-3.5" />
								iat و exp تازه
							</Button>
						}
					/>
					<Textarea
						dir="ltr"
						rows={10}
						value={payload}
						onChange={(e) => setPayload(e.target.value)}
						aria-label="محتوای توکن"
						className="code-font"
					/>
				</Card>

				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.key className="w-4 h-4" />}
						title="امضا"
						subtitle="فقط خانواده HMAC — کلید از صفحه خارج نمی‌شود"
					/>
					<Field label="الگوریتم">
						<Select value={alg} onChange={(e) => setAlg(e.target.value)}>
							{HMAC_ALGORITHMS.map((item) => (
								<option key={item.alg} value={item.alg}>
									{item.alg}
								</option>
							))}
						</Select>
					</Field>
					<Field label="کلید مخفی">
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
							rows={4}
							value={extraHeader}
							onChange={(e) => setExtraHeader(e.target.value)}
							className="code-font"
						/>
					</Field>
					<Button variant="primary" className="w-full py-2.5" onClick={build}>
						<Icons.bolt className="w-4 h-4" />
						ساخت و امضای توکن
					</Button>
				</Card>
			</div>

			{error && (
				<p className="text-xs text-danger bg-rose-500/10 border border-rose-500/20 px-3.5 py-2 rounded-xl">
					✕ {error}
				</p>
			)}

			{token && (
				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.shield className="w-4 h-4" />}
						title="توکن ساخته‌شده"
						aside={
							<Button
								onClick={async () => {
									await copyToClipboard(token);
									toast("توکن کپی شد");
								}}
							>
								<Icons.copy className="w-3.5 h-3.5" />
								کپی
							</Button>
						}
					/>
					<TokenSegments parts={token.split(".")} />
				</Card>
			)}
		</div>
	);
}

/* ---------------------------------------------------------------- tool -- */

export default function JwtTool() {
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;
	const [mode, setMode] = useStickyState("jwt:mode", "decode", MODE_KEYS);

	return (
		<div className="space-y-6">
			<div className="flex gap-1 p-1 rounded-2xl bg-surface border border-borderDark w-fit">
				{MODES.map((item) => {
					const on = item.key === mode;
					const Icon = item.icon;
					return (
						<button
							key={item.key}
							type="button"
							onClick={() => setMode(item.key)}
							aria-pressed={on}
							className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs transition ${
								on
									? "bg-emerald-500 text-white font-bold"
									: "text-fgMuted hover:text-fg hover:bg-elevated"
							}`}
						>
							<Icon className="w-3.5 h-3.5" />
							{item.label}
						</button>
					);
				})}
			</div>

			{mode === "decode" ? (
				<Decoder fa={fa} toast={toast} />
			) : (
				<Encoder toast={toast} />
			)}
		</div>
	);
}
