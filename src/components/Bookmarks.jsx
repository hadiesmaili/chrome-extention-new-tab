import { useCallback, useEffect, useMemo, useState } from "react";
import {
	closeTab,
	closeTabs,
	faviconUrl,
	focusTab,
	hasPermission,
	isExtension,
	listBookmarks,
	listOpenTabs,
	listTopSites,
	openUrl,
	requestPermission,
} from "../lib/browser";
import { toFa } from "../lib/datetime";
import { copyToClipboard } from "../lib/tools";
import { useStore } from "../store";
import { accent, Button, Card, CardHead, Icons, useToast } from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

const hostOf = (url) => {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
};

/** Case-insensitive match over the two strings a row actually shows. */
const matches = (query, title, url) => {
	const q = query.trim().toLowerCase();
	if (!q) return true;
	return `${title} ${url}`.toLowerCase().includes(q);
};

/* --------------------------------------------------- live browser panels -- */

/**
 * One permission-gated panel. `load` fetches the rows and `toolbar` renders
 * them, receiving `{ items, refresh }` so a bulk action can reload the panel.
 * Each panel owns its permission state, so a denied one never blocks the rest.
 */
function LivePanel({
	title,
	accentName,
	permission,
	emptyHint,
	load,
	count,
	toolbar,
}) {
	const [granted, setGranted] = useState(false);
	const [items, setItems] = useState([]);
	const [loading, setLoading] = useState(false);
	const a = accent(accentName);

	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			setItems(await load());
		} finally {
			setLoading(false);
		}
	}, [load]);

	useEffect(() => {
		hasPermission({ permissions: [permission] }).then((ok) => {
			setGranted(ok);
			if (ok) refresh();
		});
	}, [permission, refresh]);

	const grant = async () => {
		const ok = await requestPermission({ permissions: [permission] });
		setGranted(ok);
		if (ok) refresh();
	};

	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-4 flex flex-col gap-3 min-h-0">
			<div className="flex items-center justify-between gap-2 pb-2 border-b border-borderDark/70">
				<span
					className={`text-xs font-bold flex items-center gap-1.5 min-w-0 ${a.text}`}
				>
					<span className={`w-2 h-2 rounded-full shrink-0 ${a.dot}`} />
					<span className="truncate">{title}</span>
				</span>
				<div className="flex items-center gap-2 shrink-0">
					{granted && items.length > 0 && (
						<span className="text-[10px] text-fgSubtle">{count(items)}</span>
					)}
					{granted ? (
						<button
							type="button"
							onClick={refresh}
							className="text-fgSubtle hover:text-fg transition"
							title="بازخوانی"
						>
							<Icons.refresh
								className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
							/>
						</button>
					) : (
						<span className="text-[10px] text-fgSubtle">قفل</span>
					)}
				</div>
			</div>

			{!granted ? (
				<div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-6">
					<Icons.lock className="w-5 h-5 text-fgSubtle" />
					<p className="text-[11px] text-fgSubtle leading-relaxed">
						{emptyHint}
					</p>
					<Button
						className="px-3 py-1.5"
						onClick={grant}
						disabled={!isExtension}
					>
						اجازه دسترسی
					</Button>
				</div>
			) : (
				// The toolbar stays mounted on an empty list so its search box can be
				// cleared — an empty result is usually the filter's doing.
				toolbar({ items, refresh })
			)}
		</div>
	);
}

/** Search box plus any bulk buttons, shown above a panel's scroll area. */
function PanelToolbar({ query, onQuery, placeholder, children }) {
	return (
		<div className="flex flex-col gap-2 shrink-0">
			<div className="relative">
				<input
					value={query}
					onChange={(e) => onQuery(e.target.value)}
					placeholder={placeholder}
					className="w-full bg-surface border border-borderDark rounded-xl ps-7 pe-7 py-1.5 text-[11px] text-fgBody placeholder:text-fgSubtle focus:outline-none focus:border-emerald-500/60 transition"
				/>
				<Icons.filter className="w-3 h-3 text-fgSubtle absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
				{query && (
					<button
						type="button"
						onClick={() => onQuery("")}
						title="پاک کردن جست‌وجو"
						className="absolute end-2 top-1/2 -translate-y-1/2 text-fgSubtle hover:text-fg transition"
					>
						<Icons.close className="w-3 h-3" />
					</button>
				)}
			</div>
			{children && (
				<div className="flex items-center gap-1 flex-wrap">{children}</div>
			)}
		</div>
	);
}

/** Small pill button used by the panel toolbars. */
const PillBtn = ({ onClick, title, tone = "default", disabled, children }) => (
	<button
		type="button"
		onClick={onClick}
		title={title}
		disabled={disabled}
		className={`px-2 py-1 rounded-lg border text-[10px] font-semibold transition flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed ${
			tone === "danger"
				? "bg-surface border-borderDark text-fgMuted hover:text-danger hover:border-rose-500/40"
				: "bg-surface border-borderDark text-fgMuted hover:text-brand hover:border-emerald-500/40"
		}`}
	>
		{children}
	</button>
);

const ScrollArea = ({ children }) => (
	<div className="space-y-2 overflow-y-auto flex-1 min-h-0 max-h-[26rem] pl-1">
		{children}
	</div>
);

const EmptyNote = ({ children }) => (
	<p className="text-[11px] text-fgSubtle text-center py-6">{children}</p>
);

const LinkRow = ({ url, title, subtitle, onCopy }) => (
	<div className="group relative">
		<button
			type="button"
			onClick={() => openUrl(url)}
			className="w-full text-right p-2.5 rounded-xl bg-surface hover:bg-elevated border border-borderDark transition flex items-center gap-2.5"
		>
			<img
				src={faviconUrl(url, 32)}
				alt=""
				width={16}
				height={16}
				className="w-4 h-4 shrink-0 rounded"
				onError={(e) => {
					e.currentTarget.style.visibility = "hidden";
				}}
			/>
			<span className="min-w-0 flex-1">
				<span className="block text-xs font-semibold text-fg truncate">
					{title}
				</span>
				<span className="block text-[10px] text-fgMuted truncate" dir="ltr">
					{subtitle ?? hostOf(url)}
				</span>
			</span>
		</button>
		<button
			type="button"
			onClick={onCopy}
			title="کپی آدرس"
			className="absolute left-2 top-1/2 -translate-y-1/2 text-fgSubtle hover:text-brand opacity-0 group-hover:opacity-100 transition"
		>
			<Icons.copy className="w-3.5 h-3.5" />
		</button>
	</div>
);

/* ------------------------------------------------------------ tabs panel -- */

/**
 * Open tabs with multi-select, bulk close, duplicate cleanup and copy.
 * Clicking a row focuses its tab; the checkbox on the right selects it, so
 * selecting never navigates away from the page.
 */
function OpenTabsBody({ items, refresh, fa, toast }) {
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState([]);

	const visible = useMemo(
		() => items.filter((t) => matches(query, t.title, t.url)),
		[items, query],
	);

	// A tab closed elsewhere must not stay selected, so the selection is pruned
	// against the rows that actually came back.
	const liveSelected = useMemo(
		() => selected.filter((id) => items.some((t) => t.id === id)),
		[selected, items],
	);

	// Keep the first tab of each URL; every later one is a duplicate.
	const duplicates = useMemo(() => {
		const seen = new Set();
		return items.filter((t) => {
			if (seen.has(t.url)) return true;
			seen.add(t.url);
			return false;
		});
	}, [items]);

	const toggle = (id) =>
		setSelected((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);

	const allVisibleSelected =
		visible.length > 0 && visible.every((t) => liveSelected.includes(t.id));

	const toggleAllVisible = () =>
		setSelected(allVisibleSelected ? [] : visible.map((t) => t.id));

	const closeSelected = async () => {
		if (liveSelected.length === 0) return;
		const n = liveSelected.length;
		await closeTabs(liveSelected);
		setSelected([]);
		await refresh();
		toast(`${num(n, fa)} تب بسته شد`);
	};

	const closeDuplicates = async () => {
		if (duplicates.length === 0) return toast("تب تکراری نیست");
		const n = duplicates.length;
		await closeTabs(duplicates.map((t) => t.id));
		setSelected([]);
		await refresh();
		toast(`${num(n, fa)} تب تکراری بسته شد`);
	};

	const copyVisible = async () => {
		if (visible.length === 0) return;
		await copyToClipboard(visible.map((t) => t.url).join("\n"));
		toast(`${num(visible.length, fa)} آدرس کپی شد`);
	};

	return (
		<>
			<PanelToolbar
				query={query}
				onQuery={setQuery}
				placeholder="جست‌وجو در تب‌های باز…"
			>
				<PillBtn
					onClick={toggleAllVisible}
					disabled={visible.length === 0}
					title={allVisibleSelected ? "لغو انتخاب همه" : "انتخاب همه"}
				>
					<Icons.check className="w-3 h-3" />
					{allVisibleSelected ? "لغو انتخاب" : "انتخاب همه"}
				</PillBtn>
				<PillBtn
					tone="danger"
					onClick={closeSelected}
					disabled={liveSelected.length === 0}
					title="بستن تب‌های انتخاب‌شده"
				>
					<Icons.close className="w-3 h-3" />
					بستن ({num(liveSelected.length, fa)})
				</PillBtn>
				<PillBtn
					tone="danger"
					onClick={closeDuplicates}
					disabled={duplicates.length === 0}
					title="بستن تب‌های تکراری"
				>
					<Icons.trash className="w-3 h-3" />
					تکراری‌ها ({num(duplicates.length, fa)})
				</PillBtn>
				<PillBtn
					onClick={copyVisible}
					disabled={visible.length === 0}
					title="کپی آدرس تب‌های نمایش‌داده‌شده"
				>
					<Icons.copy className="w-3 h-3" />
					کپی لینک‌ها
				</PillBtn>
			</PanelToolbar>

			{visible.length === 0 ? (
				<EmptyNote>
					{items.length === 0 ? "تب بازی نیست." : "با این جست‌وجو چیزی نبود."}
				</EmptyNote>
			) : (
				<ScrollArea>
					{visible.map((t) => {
						const isSelected = liveSelected.includes(t.id);
						return (
							<div key={t.id} className="group relative">
								<button
									type="button"
									onClick={() => focusTab(t.id)}
									className={`w-full text-right p-2.5 pe-2.5 ps-16 rounded-xl border transition flex items-center gap-2.5 ${
										isSelected
											? "bg-emerald-500/10 border-emerald-500/50"
											: t.active
												? "bg-emerald-500/5 border-emerald-500/30"
												: "bg-surface hover:bg-elevated border-borderDark"
									}`}
								>
									<img
										src={t.favIconUrl || faviconUrl(t.url, 32)}
										alt=""
										className="w-4 h-4 shrink-0 rounded"
										onError={(e) => {
											e.currentTarget.style.visibility = "hidden";
										}}
									/>
									<span className="min-w-0 flex-1">
										<span className="block text-xs font-semibold text-fg truncate">
											{t.title}
										</span>
										<span
											className="block text-[10px] text-fgMuted truncate"
											dir="ltr"
										>
											{hostOf(t.url)}
										</span>
									</span>
								</button>
								{/* The checkbox is always visible so a selection stays readable;
								    the destructive per-row close only appears on hover. */}
								<div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
									<button
										type="button"
										onClick={() => closeTab(t.id).then(refresh)}
										title="بستن تب"
										className="text-fgSubtle hover:text-danger opacity-0 group-hover:opacity-100 transition"
									>
										<Icons.close className="w-3.5 h-3.5" />
									</button>
									<button
										type="button"
										onClick={() => toggle(t.id)}
										title={isSelected ? "لغو انتخاب" : "انتخاب تب"}
										aria-pressed={isSelected}
										className={`w-4 h-4 grid place-items-center rounded border transition ${
											isSelected
												? "bg-emerald-500 border-emerald-500 text-white"
												: "border-borderDark text-transparent hover:border-emerald-500/50"
										}`}
									>
										<Icons.check className="w-2.5 h-2.5" />
									</button>
								</div>
							</div>
						);
					})}
				</ScrollArea>
			)}
		</>
	);
}

/* ------------------------------------------------------- link list panel -- */

/** Shared body for the bookmarks and top-sites panels: search plus copy-all. */
function LinkListBody({ items, fa, toast, placeholder, emptyText }) {
	const [query, setQuery] = useState("");

	const visible = useMemo(
		() => items.filter((i) => matches(query, i.title, i.url)),
		[items, query],
	);

	const copyVisible = async () => {
		if (visible.length === 0) return;
		await copyToClipboard(visible.map((i) => i.url).join("\n"));
		toast(`${num(visible.length, fa)} آدرس کپی شد`);
	};

	const copyOne = async (url) => {
		await copyToClipboard(url);
		toast("آدرس کپی شد");
	};

	return (
		<>
			<PanelToolbar query={query} onQuery={setQuery} placeholder={placeholder}>
				<PillBtn
					onClick={copyVisible}
					disabled={visible.length === 0}
					title="کپی همه آدرس‌های نمایش‌داده‌شده"
				>
					<Icons.copy className="w-3 h-3" />
					کپی لینک‌ها
				</PillBtn>
			</PanelToolbar>

			{visible.length === 0 ? (
				<EmptyNote>
					{items.length === 0 ? emptyText : "با این جست‌وجو چیزی نبود."}
				</EmptyNote>
			) : (
				<ScrollArea>
					{visible.map((i) => (
						<LinkRow
							key={i.id ?? i.url}
							url={i.url}
							title={i.title}
							onCopy={() => copyOne(i.url)}
						/>
					))}
				</ScrollArea>
			)}
		</>
	);
}

/* ------------------------------------------------------------------ tab -- */

export default function Bookmarks() {
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;

	const loadTabs = useCallback(() => listOpenTabs(), []);
	const loadBm = useCallback(() => listBookmarks(60), []);
	const loadTop = useCallback(() => listTopSites(30), []);

	return (
		<div className="space-y-6 fade-in">
			<Card className="p-6 sm:p-8 space-y-6">
				<CardHead
					icon="🔖"
					title="مدیریت تب‌ها و بوکمارک‌ها"
					subtitle="تب‌های باز مرورگر، نشانک‌ها و پربازدیدها — با جست‌وجو و عملیات گروهی"
				/>

				<div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
					<LivePanel
						title="تب‌های باز مرورگر"
						accentName="emerald"
						permission="tabs"
						emptyHint="برای نمایش تب‌های باز، اجازه دسترسی به تب‌ها لازم است."
						load={loadTabs}
						count={(items) => `${num(items.length, fa)} تب`}
						toolbar={({ items, refresh }) => (
							<OpenTabsBody
								items={items}
								refresh={refresh}
								fa={fa}
								toast={toast}
							/>
						)}
					/>

					<LivePanel
						title="نشانک‌های اخیر مرورگر"
						accentName="amber"
						permission="bookmarks"
						emptyHint="برای خواندن نشانک‌های کروم، اجازه دسترسی لازم است."
						load={loadBm}
						count={(items) => `${num(items.length, fa)} نشانک`}
						toolbar={({ items }) => (
							<LinkListBody
								items={items}
								fa={fa}
								toast={toast}
								placeholder="جست‌وجو در نشانک‌ها…"
								emptyText="نشانکی یافت نشد."
							/>
						)}
					/>

					<LivePanel
						title="پربازدیدترین سایت‌ها"
						accentName="cyan"
						permission="topSites"
						emptyHint="برای نمایش سایت‌های پربازدید، اجازه دسترسی لازم است."
						load={loadTop}
						count={(items) => `${num(items.length, fa)} سایت`}
						toolbar={({ items }) => (
							<LinkListBody
								items={items}
								fa={fa}
								toast={toast}
								placeholder="جست‌وجو در پربازدیدها…"
								emptyText="موردی یافت نشد."
							/>
						)}
					/>
				</div>
			</Card>
		</div>
	);
}
