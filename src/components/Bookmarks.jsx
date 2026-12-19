import { useCallback, useEffect, useMemo, useState } from "react";
import { useT } from "../i18n/react";
import {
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
 * One permission-gated panel. `load` fetches the rows; `render` draws one.
 * The panel owns its own permission state, so a denied panel never blocks
 * the others. `toolbar` is given the loaded rows for bulk actions.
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
	const t = useT();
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

	// A fixed height keeps the three panels aligned whatever their toolbars
	// and row counts are; the list inside scrolls instead of growing.
	return (
		<div className="bg-canvas border border-borderDark rounded-2xl p-4 flex flex-col gap-3 min-h-0 h-[32rem]">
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
							title={t("bookmarks.panel.refresh")}
						>
							<Icons.refresh
								className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
							/>
						</button>
					) : (
						<span className="text-[10px] text-fgSubtle">
							{t("bookmarks.panel.locked")}
						</span>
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
						{t("bookmarks.panel.grant")}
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
	const t = useT();
	const clearLabel = t("bookmarks.panel.clearSearch");
	return (
		<div className="flex flex-col gap-2 shrink-0">
			<div className="relative">
				<input
					value={query}
					onChange={(e) => onQuery(e.target.value)}
					placeholder={placeholder}
					className="w-full bg-surface border border-borderDark rounded-xl ps-7 pe-7 py-1.5 text-[11px] text-fgBody placeholder:text-fgSubtle focus:outline-none focus:border-primary/60 transition"
				/>
				<Icons.filter className="w-3 h-3 text-fgSubtle absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
				{query && (
					<button
						type="button"
						onClick={() => onQuery("")}
						title={clearLabel}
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
	<div className="space-y-2 overflow-y-auto flex-1 min-h-0 ps-1">
		{children}
	</div>
);

const EmptyNote = ({ children }) => (
	<p className="flex-1 min-h-0 grid place-items-center text-[11px] text-fgSubtle text-center py-6">
		{children}
	</p>
);

const LinkRow = ({ url, title, subtitle, onCopy }) => {
	const t = useT();
	const copyLabel = t("bookmarks.link.copyUrl");
	return (
		<div className="group relative">
			<button
				type="button"
				onClick={() => openUrl(url)}
				className="w-full text-start p-2.5 rounded-xl bg-surface hover:bg-elevated border border-borderDark transition flex items-center gap-2.5"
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
				title={copyLabel}
				className="absolute end-2 top-1/2 -translate-y-1/2 text-fgSubtle hover:text-brand opacity-0 group-hover:opacity-100 transition"
			>
				<Icons.copy className="w-3.5 h-3.5" />
			</button>
		</div>
	);
};

/* ------------------------------------------------------------ tabs panel -- */

/**
 * Open tabs with multi-select, bulk close, duplicate cleanup and copy.
 * Clicking a row focuses its tab; the checkbox at the start of the row selects it, so
 * selecting never navigates away from the page.
 */
function OpenTabsBody({ items, refresh, fa, toast }) {
	const t = useT();
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState([]);

	const visible = useMemo(
		() => items.filter((tab) => matches(query, tab.title, tab.url)),
		[items, query],
	);

	// A tab closed elsewhere must not stay selected, so the selection is pruned
	// against the rows that actually came back.
	const liveSelected = useMemo(
		() => selected.filter((id) => items.some((tab) => tab.id === id)),
		[selected, items],
	);

	// Keep the first tab of each URL; every later one is a duplicate.
	const duplicates = useMemo(() => {
		const seen = new Set();
		return items.filter((tab) => {
			if (seen.has(tab.url)) return true;
			seen.add(tab.url);
			return false;
		});
	}, [items]);

	const toggle = (id) =>
		setSelected((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);

	const allVisibleSelected =
		visible.length > 0 && visible.every((tab) => liveSelected.includes(tab.id));

	const toggleAllVisible = () =>
		setSelected(allVisibleSelected ? [] : visible.map((tab) => tab.id));

	const closeSelected = async () => {
		if (liveSelected.length === 0) return;
		const n = liveSelected.length;
		await closeTabs(liveSelected);
		setSelected([]);
		await refresh();
		toast(t("bookmarks.tabs.closed", { count: n, n: num(n, fa) }));
	};

	const closeDuplicates = async () => {
		if (duplicates.length === 0) return toast(t("bookmarks.tabs.noDuplicates"));
		const n = duplicates.length;
		await closeTabs(duplicates.map((tab) => tab.id));
		setSelected([]);
		await refresh();
		toast(t("bookmarks.tabs.duplicatesClosed", { count: n, n: num(n, fa) }));
	};

	return (
		<>
			<PanelToolbar
				query={query}
				onQuery={setQuery}
				placeholder={t("bookmarks.tabs.search")}
			>
				<PillBtn
					onClick={toggleAllVisible}
					disabled={visible.length === 0}
					title={t(
						allVisibleSelected
							? "bookmarks.tabs.deselectAllTitle"
							: "bookmarks.tabs.selectAllTitle",
					)}
				>
					<Icons.check className="w-3 h-3" />
					{t(
						allVisibleSelected
							? "bookmarks.tabs.deselectAll"
							: "bookmarks.tabs.selectAll",
					)}
				</PillBtn>
				<PillBtn
					tone="danger"
					onClick={closeSelected}
					disabled={liveSelected.length === 0}
					title={t("bookmarks.tabs.closeSelectedTitle")}
				>
					<Icons.close className="w-3 h-3" />
					{t("bookmarks.tabs.closeSelected", {
						n: num(liveSelected.length, fa),
					})}
				</PillBtn>
				<PillBtn
					tone="danger"
					onClick={closeDuplicates}
					disabled={duplicates.length === 0}
					title={t("bookmarks.tabs.closeDuplicatesTitle")}
				>
					<Icons.trash className="w-3 h-3" />
					{t("bookmarks.tabs.duplicates", { n: num(duplicates.length, fa) })}
				</PillBtn>
			</PanelToolbar>

			{visible.length === 0 ? (
				<EmptyNote>
					{items.length === 0
						? t("bookmarks.tabs.empty")
						: t("bookmarks.noMatch")}
				</EmptyNote>
			) : (
				<ScrollArea>
					{visible.map((tab) => {
						const isSelected = liveSelected.includes(tab.id);
						return (
							<div
								key={tab.id}
								className={`group flex items-center gap-2.5 p-2.5 rounded-xl border transition ${
									isSelected
										? "bg-emerald-500/10 border-emerald-500/50"
										: tab.active
											? "bg-emerald-500/5 border-emerald-500/30"
											: "bg-surface hover:bg-elevated border-borderDark"
								}`}
							>
								{/* The checkbox leads the row so a selection stays readable
								    without overlapping the title. */}
								<button
									type="button"
									onClick={() => toggle(tab.id)}
									title={t(
										isSelected
											? "bookmarks.tabs.deselect"
											: "bookmarks.tabs.select",
									)}
									aria-pressed={isSelected}
									className={`w-4 h-4 shrink-0 grid place-items-center rounded border transition ${
										isSelected
											? "bg-primary border-primary text-onPrimary"
											: "border-borderDark text-transparent hover:border-emerald-500/50"
									}`}
								>
									<Icons.check className="w-2.5 h-2.5" />
								</button>
								<button
									type="button"
									onClick={() => focusTab(tab.id)}
									className="min-w-0 flex-1 text-start flex items-center gap-2.5"
								>
									<img
										src={tab.favIconUrl || faviconUrl(tab.url, 32)}
										alt=""
										className="w-4 h-4 shrink-0 rounded"
										onError={(e) => {
											e.currentTarget.style.visibility = "hidden";
										}}
									/>
									<span className="min-w-0 flex-1">
										<span className="block text-xs font-semibold text-fg truncate">
											{tab.title}
										</span>
										<span
											className="block text-[10px] text-fgMuted truncate"
											dir="ltr"
										>
											{hostOf(tab.url)}
										</span>
									</span>
								</button>
							</div>
						);
					})}
				</ScrollArea>
			)}
		</>
	);
}

/* ------------------------------------------------------- link list panel -- */

/** Shared body for the bookmarks and top-sites panels: search plus per-row copy. */
function LinkListBody({ items, toast, placeholder, emptyText }) {
	const t = useT();
	const [query, setQuery] = useState("");

	const visible = useMemo(
		() => items.filter((i) => matches(query, i.title, i.url)),
		[items, query],
	);

	const copyOne = async (url) => {
		await copyToClipboard(url);
		toast(t("bookmarks.link.copied"));
	};

	return (
		<>
			<PanelToolbar
				query={query}
				onQuery={setQuery}
				placeholder={placeholder}
			/>

			{visible.length === 0 ? (
				<EmptyNote>
					{items.length === 0 ? emptyText : t("bookmarks.noMatch")}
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
	const t = useT();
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
					title={t("bookmarks.title")}
					subtitle={t("bookmarks.subtitle")}
				/>

				{/* `items-stretch` keeps the three panels the same height even though
				    their toolbars and row counts differ. */}
				<div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
					<LivePanel
						title={t("bookmarks.panels.tabs.title")}
						accentName="emerald"
						permission="tabs"
						emptyHint={t("bookmarks.panels.tabs.hint")}
						load={loadTabs}
						count={(items) =>
							t("bookmarks.panels.tabs.count", {
								count: items.length,
								n: num(items.length, fa),
							})
						}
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
						title={t("bookmarks.panels.bookmarks.title")}
						accentName="amber"
						permission="bookmarks"
						emptyHint={t("bookmarks.panels.bookmarks.hint")}
						load={loadBm}
						count={(items) =>
							t("bookmarks.panels.bookmarks.count", {
								count: items.length,
								n: num(items.length, fa),
							})
						}
						toolbar={({ items }) => (
							<LinkListBody
								items={items}
								toast={toast}
								placeholder={t("bookmarks.panels.bookmarks.search")}
								emptyText={t("bookmarks.panels.bookmarks.empty")}
							/>
						)}
					/>

					<LivePanel
						title={t("bookmarks.panels.top.title")}
						accentName="cyan"
						permission="topSites"
						emptyHint={t("bookmarks.panels.top.hint")}
						load={loadTop}
						count={(items) =>
							t("bookmarks.panels.top.count", {
								count: items.length,
								n: num(items.length, fa),
							})
						}
						toolbar={({ items }) => (
							<LinkListBody
								items={items}
								toast={toast}
								placeholder={t("bookmarks.panels.top.search")}
								emptyText={t("bookmarks.panels.top.empty")}
							/>
						)}
					/>
				</div>
			</Card>
		</div>
	);
}
