import { useMemo, useState } from "react";
import { copyToClipboard } from "../lib/tools";
import {
	buildQuery,
	convertUrl,
	parseQuery,
	splitUrl,
	URL_MODE_KEYS,
	URL_MODES,
	withQuery,
} from "../lib/urlcodec";
import {
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	Textarea,
	useStickyState,
	useToast,
} from "./ui";

const SAMPLE =
	"https://example.com/جستجو?q=سلام دنیا&page=2&tag=a&tag=b#results";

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

export default function UrlTool() {
	const toast = useToast();
	const [mode, setMode] = useStickyState(
		"url:mode",
		"encode-component",
		URL_MODE_KEYS,
	);
	const [input, setInput] = useState(SAMPLE);

	const active = URL_MODES.find((item) => item.key === mode) ?? URL_MODES[0];
	const result = useMemo(() => convertUrl(mode, input), [mode, input]);
	const parts = useMemo(() => splitUrl(input), [input]);
	const pairs = useMemo(() => parseQuery(input), [input]);

	const copy = async (value, label) => {
		if (!value) return;
		await copyToClipboard(value);
		toast(`${label} کپی شد`);
	};

	/** Edits one pair and writes the whole query back into the input, so the
	    box stays the single source of truth instead of the table drifting from
	    it. A plain query string in the box comes back as a query string; a full
	    URL keeps everything around its query untouched. */
	const editPair = (index, patch) => {
		const next = pairs.map((pair, i) =>
			i === index ? { ...pair, ...patch } : pair,
		);
		setInput(parts ? withQuery(input, next) : buildQuery(next));
	};

	const removePair = (index) => {
		const next = pairs.filter((_, i) => i !== index);
		setInput(parts ? withQuery(input, next) : buildQuery(next));
	};

	const addPair = () => {
		const next = [...pairs, { key: "key", value: "" }];
		setInput(parts ? withQuery(input, next) : buildQuery(next));
	};

	return (
		<div className="space-y-6">
			<Card className="p-5 space-y-4">
				<CardHead
					icon={<Icons.external className="w-4 h-4" />}
					title="تبدیل"
					subtitle={active.hint}
					aside={
						<Button
							onClick={() =>
								// Swapping the panes is what a codec tool is used for: encode,
								// then take the result straight back the other way.
								result.ok && setInput(result.output)
							}
							disabled={!result.ok || !result.output}
						>
							<Icons.swap className="w-3.5 h-3.5" />
							خروجی به ورودی
						</Button>
					}
				/>

				<div className="flex flex-wrap gap-1 p-1 rounded-2xl bg-canvas border border-borderDark w-fit">
					{URL_MODES.map((item) => {
						const on = item.key === mode;
						return (
							<button
								key={item.key}
								type="button"
								onClick={() => setMode(item.key)}
								aria-pressed={on}
								title={item.hint}
								className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap transition ${
									on
										? "bg-emerald-500 text-white font-bold"
										: "text-fgMuted hover:text-fg hover:bg-elevated"
								}`}
							>
								{item.label}
							</button>
						);
					})}
				</div>

				<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
					<Field label="ورودی">
						<Textarea
							dir="ltr"
							rows={5}
							value={input}
							onChange={(e) => setInput(e.target.value)}
							aria-label="ورودی تبدیل"
							className="code-font"
						/>
					</Field>
					<Field label="خروجی">
						<Textarea
							dir="ltr"
							rows={5}
							readOnly
							value={result.ok ? result.output : ""}
							aria-label="خروجی تبدیل"
							className="code-font bg-elevated/40"
						/>
					</Field>
				</div>

				{result.ok ? (
					<div className="flex justify-end">
						<Button
							variant="primary"
							disabled={!result.output}
							onClick={() => copy(result.output, "خروجی")}
						>
							<Icons.copy className="w-3.5 h-3.5" />
							کپی خروجی
						</Button>
					</div>
				) : (
					<p className="text-xs text-danger bg-rose-500/10 border border-rose-500/20 px-3.5 py-2 rounded-xl">
						✕ {result.error}
					</p>
				)}
			</Card>

			{parts && (
				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.grid className="w-4 h-4" />}
						title="اجزای آدرس"
						subtitle="تفکیک همان چیزی که در کادر بالاست"
					/>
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
				</Card>
			)}

			<Card className="p-5 space-y-3">
				<CardHead
					icon={<Icons.listBullet className="w-4 h-4" />}
					title="پارامترهای پرس‌وجو"
					subtitle="ویرایش هر مقدار، آدرس بالا را بازنویسی می‌کند"
					aside={
						<Button onClick={addPair}>
							<Icons.plus className="w-3.5 h-3.5" />
							پارامتر تازه
						</Button>
					}
				/>

				{pairs.length === 0 ? (
					<p className="text-xs text-fgMuted py-2">
						پرس‌وجویی پیدا نشد — یک آدرس با ?key=value بچسبانید.
					</p>
				) : (
					<div className="space-y-2">
						{pairs.map((pair, index) => (
							<div
								// Keys repeat in a query string on purpose (`?tag=a&tag=b`),
								// so the position is the only stable identity a row has.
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
									onClick={() => removePair(index)}
									aria-label={`حذف پارامتر ${pair.key}`}
									className="p-2 rounded-xl bg-elevated text-fgMuted hover:text-danger transition shrink-0"
								>
									<Icons.trash className="w-3.5 h-3.5" />
								</button>
							</div>
						))}
						<div className="flex justify-end">
							<Button onClick={() => copy(buildQuery(pairs), "پرس‌وجو")}>
								<Icons.copy className="w-3.5 h-3.5" />
								کپی پرس‌وجوی کدگذاری‌شده
							</Button>
						</div>
					</div>
				)}
			</Card>
		</div>
	);
}
