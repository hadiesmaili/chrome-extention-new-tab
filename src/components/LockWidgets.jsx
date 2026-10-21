import { useState } from "react";
import { clockParts, jalaliSeason, toFa, weekdayFa } from "../lib/datetime";
import { JALALI_MONTHS, toJalali } from "../lib/jalali";
import {
	CLOCK_COLORS,
	focusSecondsLeft,
	formatCountdown,
	GRID_COLS,
	GRID_ROWS,
	hostLabel,
	isTaskOverdue,
	selectOverdueTasks,
	selectWidgetInstalments,
	selectWidgetNotes,
	selectWidgetTasks,
	WIDGET_TYPES,
} from "../lib/lockwidgets";
import { notePreview, noteTitle } from "../lib/noteboard";
import {
	instalmentStatus,
	dueLabelFa as scheduleDueLabelFa,
} from "../lib/schedules";
import { dueLabelFa as taskDueLabelFa } from "../lib/tasks";
import { Icons } from "./ui";
import WeatherGlyph from "./WeatherGlyph";

/** Stands in when a caller has no stores to offer, so a widget still renders. */
const EMPTY_DATA = {
	now: Date.now(),
	tasks: [],
	plans: [],
	instalments: [],
	noteBoard: null,
	timer: null,
	pomodoro: null,
	weather: null,
};

/* The glass the clock card is made of, pulled out so a widget cannot drift
   away from it: both read the same two lock-screen settings. */
export function Glass({ settings, className = "", style, children, ...rest }) {
	const { glassOpacity = 18, glassBlur = 24 } = settings ?? {};
	return (
		<div
			className={`border border-white/25 shadow-2xl backdrop-saturate-150 ${className}`}
			style={{
				backgroundColor: `rgba(255,255,255,${glassOpacity / 100})`,
				backdropFilter: `blur(${glassBlur}px)`,
				WebkitBackdropFilter: `blur(${glassBlur}px)`,
				...style,
			}}
			{...rest}
		>
			{children}
		</div>
	);
}

/* The site icon. A real favicon needs a request to Google's favicon service —
   which tells Google the domain — so the letter tile is what renders until the
   image actually loads, and what stays if it fails or the user is offline. */
function Favicon({ url, label, size = 36 }) {
	const [failed, setFailed] = useState(false);
	const letter = (label || hostLabel(url) || "?").trim().charAt(0) || "?";
	const src = failed
		? ""
		: `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(hostLabel(url))}`;
	return (
		<span
			className="relative shrink-0 inline-flex items-center justify-center rounded-xl bg-white/25 text-white font-bold overflow-hidden outline outline-1 -outline-offset-1 outline-white/25"
			style={{
				width: size,
				height: size,
				fontSize: Math.round(size * 0.45),
				// The service returns a 32px icon at most; letting it fill a 36px
				// tile would blur it, so the image keeps a margin inside the tile.
				padding: Math.round(size * 0.14),
			}}
		>
			{failed ? (
				letter.toUpperCase()
			) : (
				<img
					src={src}
					alt=""
					width={size}
					height={size}
					loading="lazy"
					className="w-full h-full object-contain"
					onError={() => setFailed(true)}
				/>
			)}
		</span>
	);
}

/* A horizontal strip of sites. `interactive` is false in the settings
   preview, where a click has to start a drag rather than leave the page. */
function LinksWidget({ widget, settings, interactive }) {
	const { title, links } = widget.props;
	// Two rows of the finer grid is the height one row used to be, so the
	// title-plus-wrapped-tiles layout waits for a third row.
	const wide = widget.h > 2;
	// Columns are half the width they were on the coarser grid, so the
	// thresholds count cells against GRID_COLS rather than fixed numbers: a
	// widget under a quarter of the screen is about 64px of usable width, which
	// is one tile and nothing else — the roomy padding and the 2rem radius of
	// the wide sizes would leave no space for the tile at all.
	const narrow = widget.w < GRID_COLS / 4;
	// One row is too short for an icon with a label under it: that tile would
	// overflow and the strip would scroll vertically. So at one row the icon and
	// the label sit side by side in a pill instead, and the URL alone stays in
	// the tooltip.
	const compact = widget.h < 2;
	return (
		<Glass
			settings={settings}
			/* `rounded-[2rem]` and the border are the clock card's, so every glass
			   panel on the screen is cut the same way. The preview renders the same
			   panel at roughly a sixth of the size, where that radius would eat the
			   whole tile — hence the smaller one there. */
			className={`w-full h-full flex flex-col justify-center overflow-hidden ${
				interactive
					? `gap-2 ${
							narrow
								? "rounded-3xl px-2 py-2"
								: // One row of the grid is short, so the generous vertical
									// padding of the taller sizes would squeeze the icons out.
									`rounded-[2rem] px-5 ${compact ? "py-1" : "py-3"}`
						}`
					: "rounded-xl px-2 py-1 gap-1"
			}`}
		>
			{wide && title && (
				<span className="shrink-0 text-[11px] font-semibold text-white/75 truncate">
					{title}
				</span>
			)}
			{links.length === 0 ? (
				<span className="text-[11px] text-white/60 truncate">
					لینکی اضافه نشده است
				</span>
			) : (
				<div
					className={`flex min-w-0 ${
						wide
							? "items-start flex-wrap content-start gap-4 overflow-y-auto"
							: // One column holds a single tile, so the row is centred rather
								// than left-packed; wider sizes still read as a strip. A
								// one-row strip centres its pills on the row's own height.
								`overflow-x-auto overflow-y-hidden ${compact ? "items-center" : "items-start"} ${
									narrow ? "justify-center gap-2" : "gap-4"
								}`
					}`}
				>
					{links.map((link) =>
						interactive ? (
							<a
								key={link.id}
								href={link.url}
								title={link.url}
								// Same tab, as the strip is a shortcut out of the lock
								// screen rather than a way to collect background tabs.
								target="_self"
								rel="noreferrer"
								/* One row is too short to stack an icon over a label, so the
								   compact tile lays them side by side instead and becomes a
								   pill: its own tinted background, fully rounded, sized to
								   its text rather than to a fixed tile width. */
								className={`group shrink-0 flex items-center text-white/90 hover:text-white transition ${
									compact
										? "max-w-[11rem] gap-2 rounded-full bg-white/15 ps-1 pe-3 py-1 hover:bg-white/25"
										: `flex-col gap-1.5 rounded-2xl py-1.5 hover:bg-white/15 ${
												narrow ? "w-12 px-0.5" : "w-16 px-1"
											}`
								}`}
							>
								<Favicon
									url={link.url}
									label={link.label}
									size={compact ? 26 : 36}
								/>
								<span
									className={
										compact
											? "min-w-0 text-[12px] font-medium leading-4 truncate"
											: "w-full text-center text-[11px] font-medium leading-4 truncate"
									}
								>
									{link.label}
								</span>
							</a>
						) : (
							// The preview is a scaled-down screen, so the tile is the same
							// shape at a smaller size rather than a different layout.
							<span
								key={link.id}
								className={`shrink-0 flex items-center text-white/85 ${
									compact
										? "max-w-[5rem] gap-1 rounded-full bg-white/15 ps-0.5 pe-1.5"
										: "w-9 flex-col gap-0.5"
								}`}
							>
								<Favicon
									url={link.url}
									label={link.label}
									size={compact ? 13 : 18}
								/>
								<span
									className={
										compact
											? "min-w-0 text-[8px] leading-[10px] truncate"
											: "w-full text-center text-[8px] leading-[10px] truncate"
									}
								>
									{link.label}
								</span>
							</span>
						),
					)}
				</div>
			)}
		</Glass>
	);
}

/* ------------------------------------------------- read-only widget parts -- */

/* The chrome every read-only widget shares: the same glass as the clock card,
   a heading that disappears when the widget is too short to afford one, and a
   body that scrolls rather than spilling.

   None of it is focusable or clickable. The lock screen must not become a way
   around the lock, so these widgets show what the app already holds and offer
   no control at all — the only interactive things on the screen are the link
   tiles and the unlock button. */
function Panel({ widget, settings, interactive, icon: Icon, children, empty }) {
	// One row has space for a line of text and nothing else; the heading would
	// take all of it, so it is dropped before the content is.
	const showTitle = widget.h > 1 && Boolean(widget.props.title);
	const tiny = widget.w <= 1 || widget.h <= 1;
	return (
		<Glass
			settings={settings}
			className={`w-full h-full flex flex-col overflow-hidden select-none ${
				interactive
					? `gap-1.5 ${tiny ? "rounded-2xl px-2 py-1.5" : "rounded-[1.75rem] px-4 py-3"}`
					: "rounded-xl px-1.5 py-1 gap-0.5"
			}`}
			aria-hidden="true"
		>
			{showTitle && (
				<span
					className={`shrink-0 flex items-center gap-1.5 font-semibold text-white/75 ${
						interactive ? "text-[11px]" : "text-[7px]"
					}`}
				>
					{Icon && (
						<Icon
							className={interactive ? "w-3.5 h-3.5" : "w-2 h-2"}
							aria-hidden="true"
						/>
					)}
					<span className="truncate">{widget.props.title}</span>
				</span>
			)}
			{empty ? (
				<span
					className={`text-white/55 truncate ${interactive ? "text-[11px]" : "text-[7px]"}`}
				>
					{empty}
				</span>
			) : (
				<div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
			)}
		</Glass>
	);
}

/* One line of a list widget: a tone dot, the title, and a short trailing note.
   The title is the whole point of these widgets — «در حد عنوان» — so nothing
   below it is ever rendered. */
function Row({ title, meta, tone = "white", interactive }) {
	const dot = {
		white: "bg-white/50",
		rose: "bg-rose-400",
		amber: "bg-amber-300",
		emerald: "bg-emerald-300",
		cyan: "bg-cyan-300",
	}[tone];
	return (
		<div
			className={`flex items-baseline min-w-0 ${interactive ? "gap-2 py-0.5" : "gap-1"}`}
		>
			<span
				className={`shrink-0 rounded-full ${dot} ${
					interactive ? "w-1.5 h-1.5" : "w-1 h-1"
				}`}
			/>
			<span
				className={`flex-1 min-w-0 truncate text-white/90 ${
					interactive ? "text-[12px] leading-5" : "text-[7px] leading-[9px]"
				}`}
			>
				{title}
			</span>
			{meta && interactive && (
				<span className="shrink-0 text-[10px] text-white/55">{meta}</span>
			)}
		</div>
	);
}

/* The clock. It was a fixed card in the middle of the screen until it became a
   widget, so the markup is the card's — the glass, the calendar pill, the big
   digits, the date line and the weather chip — laid out to the widget's own
   cells instead of to a fixed width.

   Everything scales off the cell count rather than a breakpoint, so the same
   widget is legible at 2×2 and at 8×4, and each part drops out once the box is
   too small to hold it (or the user switches it off). */
function ClockWidget({ widget, settings, interactive, data }) {
	const { color, showSeconds, showDate, showWeather } = widget.props;
	const now = data.now instanceof Date ? data.now : new Date(data.now);
	const fa = settings.faDigits !== false;
	const digits = clockParts(now).slice(0, showSeconds ? 8 : 5);

	// The digits fit the narrower of the two axes: `ch` tracks how many there
	// are, so `12:30:45` is not clipped where `12:30` fit.
	const scale = interactive ? 1 : 0.28;
	const fontSize = `min(${(widget.h * 2.1 * scale).toFixed(2)}rem, ${(
		((widget.w * 3.3) / Math.max(5, digits.length)) * scale
	).toFixed(2)}rem)`;

	const jalali = toJalali(now);
	const season = jalali ? jalaliSeason(jalali.month) : "";
	const dateLine = jalali
		? `${jalali.day} ${JALALI_MONTHS[jalali.month - 1]} ${jalali.year}`
		: "";
	// Each trimming is a question of room, not of taste: the pill and the date
	// need rows the smallest boxes simply do not have.
	const roomy = widget.h >= 3 && widget.w >= 3;
	const weather = showWeather ? data.weather : null;

	return (
		<Glass
			settings={settings}
			className={`w-full h-full flex flex-col items-center justify-center overflow-hidden select-none text-center ${
				interactive
					? `gap-1 ${widget.w <= 2 || widget.h <= 2 ? "rounded-2xl px-2 py-2" : "rounded-[2rem] px-5 py-4"}`
					: "rounded-xl px-1.5 py-1"
			}`}
			aria-hidden="true"
		>
			{roomy && showDate && (
				<span
					className={`inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/25 outline outline-1 -outline-offset-1 outline-white/40 ${
						interactive ? "px-3 py-0.5" : "px-1 py-px"
					}`}
				>
					<span
						className={`font-semibold text-white/90 ${interactive ? "text-[11px] leading-4" : "text-[6px] leading-[8px]"}`}
					>
						تقویم خورشیدی
					</span>
					<Icons.calendar
						className={
							interactive
								? "h-3 w-3 text-white/75"
								: "h-1.5 w-1.5 text-white/75"
						}
					/>
				</span>
			)}

			<time
				className="block font-black leading-[0.95] [text-shadow:0_4px_20px_rgba(0,0,0,0.25)]"
				style={{ fontSize, color: CLOCK_COLORS[color]?.css ?? "#ffffff" }}
				dir="ltr"
			>
				{fa ? toFa(digits) : digits}
			</time>

			{showDate && widget.h >= 2 && (
				<p
					className={`flex flex-wrap items-center justify-center ${interactive ? "gap-1.5" : "gap-0.5"}`}
				>
					<span
						className={`font-bold text-white ${interactive ? "text-sm leading-5" : "text-[6px] leading-[8px]"}`}
					>
						{weekdayFa(now)}،
					</span>
					<span
						className={`font-medium text-white/90 ${interactive ? "text-sm leading-5" : "text-[6px] leading-[8px]"}`}
					>
						{fa ? toFa(dateLine) : dateLine}
					</span>
					{roomy && (
						<span
							className={`rounded-md bg-white/25 font-medium text-white/80 outline outline-1 -outline-offset-1 outline-white/20 ${
								interactive
									? "px-1.5 py-0.5 text-[10px] leading-4"
									: "px-0.5 text-[5px] leading-[7px]"
							}`}
						>
							{season}
						</span>
					)}
				</p>
			)}

			{weather && roomy && (
				<p
					className={`inline-flex shrink-0 items-center rounded-full bg-white/20 shadow-sm outline outline-1 -outline-offset-1 outline-white/30 ${
						interactive ? "mt-1 gap-2 px-3 py-1" : "gap-0.5 px-1"
					}`}
				>
					<WeatherGlyph
						icon={weather.icon}
						className={
							interactive
								? "h-4 w-4 text-amber-200"
								: "h-1.5 w-1.5 text-amber-200"
						}
					/>
					<span
						className={`font-bold text-white ${interactive ? "text-xs leading-4" : "text-[5px] leading-[7px]"}`}
					>
						{fa ? toFa(weather.temperature) : weather.temperature}°
					</span>
					<span
						className={`font-medium text-white/85 ${interactive ? "text-[11px] leading-4" : "text-[5px] leading-[7px]"}`}
					>
						{weather.label}
					</span>
				</p>
			)}
		</Glass>
	);
}

/* «سررسید» — the next instalments, title only. Deliberately no amounts: a
   locked screen is read by whoever walks past it. */
function SchedulesWidget({ widget, settings, interactive, data }) {
	const rows = selectWidgetInstalments(
		data.instalments,
		data.plans,
		widget.props,
		data.now,
	);
	return (
		<Panel
			widget={widget}
			settings={settings}
			interactive={interactive}
			icon={Icons.calendar}
			empty={rows.length === 0 ? "سررسیدی نزدیک نیست" : ""}
		>
			{rows.map(({ row, plan }) => {
				const status = instalmentStatus(row, data.now);
				return (
					<Row
						key={row.id}
						interactive={interactive}
						tone={status.tone}
						title={plan?.title || "بدون عنوان"}
						meta={scheduleDueLabelFa(
							row,
							data.now,
							settings.faDigits !== false,
						)}
					/>
				);
			})}
		</Panel>
	);
}

/* «تمرکز» — the pomodoro the «تمرکز» tab is running, mirrored. The digits are
   sized from the widget's own cells rather than from a breakpoint, so the same
   widget reads at 1×1 and at 8×4. */
function FocusWidget({ widget, settings, interactive, data }) {
	const seconds = focusSecondsLeft(data.timer, data.pomodoro, data.now);
	const text = formatCountdown(seconds);
	const running = data.timer?.endsAt != null;
	// The number has to fit the narrower of the two axes, or a wide short widget
	// would clip it. `ch` tracks the digit count, so `12:34` is not cut where
	// `9:05` fit. The preview is about a sixth of the size, hence the divisor.
	const scale = interactive ? 1 : 0.28;
	const fontSize = `min(${(widget.h * 2.4 * scale).toFixed(2)}rem, ${(
		((widget.w * 3.2) / Math.max(4, text.length)) * scale
	).toFixed(2)}rem)`;
	const mode = { focus: "تمرکز", short: "استراحت کوتاه", long: "استراحت بلند" }[
		data.timer?.mode ?? "focus"
	];
	return (
		<Panel
			widget={widget}
			settings={settings}
			interactive={interactive}
			icon={Icons.timer}
		>
			<div className="h-full flex flex-col items-center justify-center min-w-0">
				<span
					className={`font-light tabular-nums leading-none ${
						running ? "text-white" : "text-white/60"
					}`}
					style={{ fontSize }}
					dir="ltr"
				>
					{settings.faDigits === false ? text : toFa(text)}
				</span>
				{widget.props.showLabel && widget.h > 1 && (
					<span
						className={`mt-1 truncate text-white/60 ${
							interactive ? "text-[10px]" : "text-[6px]"
						}`}
					>
						{running ? mode : "متوقف"}
					</span>
				)}
			</div>
		</Panel>
	);
}

/* «کارهای جاری» — open tasks, title only. */
function TasksWidget({ widget, settings, interactive, data }) {
	const rows = selectWidgetTasks(data.tasks, widget.props, data.now);
	return (
		<Panel
			widget={widget}
			settings={settings}
			interactive={interactive}
			icon={Icons.check}
			empty={rows.length === 0 ? "کاری در این بازه نیست" : ""}
		>
			{rows.map((task) => (
				<Row
					key={task.id}
					interactive={interactive}
					tone={isTaskOverdue(task, data.now) ? "rose" : "cyan"}
					title={task.title || "بدون عنوان"}
					meta={
						task.dueAt
							? taskDueLabelFa(task, data.now, settings.faDigits !== false)
							: ""
					}
				/>
			))}
		</Panel>
	);
}

/* «کارهای با تأخیر» — late tasks. Renders nothing when none are late, so the
   widget is absent rather than reassuring. */
function OverdueTasksWidget({ widget, settings, interactive, data }) {
	const rows = selectOverdueTasks(data.tasks, widget.props, data.now);
	// In the settings preview it still draws, or there would be nothing to drag.
	if (rows.length === 0 && interactive) return null;
	return (
		<Panel
			widget={widget}
			settings={settings}
			interactive={interactive}
			icon={Icons.bell}
			empty={rows.length === 0 ? "کار عقب‌افتاده‌ای نیست" : ""}
		>
			{rows.map((task) => (
				<Row
					key={task.id}
					interactive={interactive}
					tone="rose"
					title={task.title || "بدون عنوان"}
					meta={taskDueLabelFa(task, data.now, settings.faDigits !== false)}
				/>
			))}
		</Panel>
	);
}

/* «یادداشت‌ها» — the notes picked in settings, as plain text. Read-only: no
   editor, no quick-add, nothing focusable. */
function NotesWidget({ widget, settings, interactive, data }) {
	const notes = selectWidgetNotes(data.noteBoard, widget.props);
	return (
		<Panel
			widget={widget}
			settings={settings}
			interactive={interactive}
			icon={Icons.note}
			empty={notes.length === 0 ? "یادداشتی انتخاب نشده است" : ""}
		>
			<div className={interactive ? "space-y-2" : "space-y-1"}>
				{notes.map((note) => {
					const heading = noteTitle(note);
					const body = notePreview(note);
					return (
						<div key={note.id} className="min-w-0">
							{heading && (
								<span
									className={`block truncate font-semibold text-white/90 ${
										interactive
											? "text-[12px] leading-5"
											: "text-[7px] leading-[9px]"
									}`}
								>
									{heading}
								</span>
							)}
							{body && widget.props.lines > 0 && (
								<span
									className={`block text-white/65 whitespace-pre-line ${
										interactive
											? "text-[11px] leading-4"
											: "text-[6px] leading-[8px]"
									}`}
									style={{
										display: "-webkit-box",
										WebkitBoxOrient: "vertical",
										WebkitLineClamp: widget.props.lines,
										overflow: "hidden",
									}}
								>
									{body}
								</span>
							)}
						</div>
					);
				})}
			</div>
		</Panel>
	);
}

const RENDERERS = {
	clock: ClockWidget,
	links: LinksWidget,
	schedules: SchedulesWidget,
	focus: FocusWidget,
	tasks: TasksWidget,
	overdueTasks: OverdueTasksWidget,
	notes: NotesWidget,
};

/* One widget's body, with no grid placement of its own.

   `data` is everything the read-only widgets read — tasks, plans, the note
   board, the pomodoro — gathered by the caller so a widget never reaches into
   a store itself and the settings preview can hand over samples instead. */
export function WidgetBody({
	widget,
	settings,
	interactive = true,
	data = EMPTY_DATA,
}) {
	const Renderer = RENDERERS[widget.type];
	if (!Renderer) return null;
	return (
		<Renderer
			widget={widget}
			settings={settings}
			interactive={interactive}
			data={data}
		/>
	);
}

export const widgetLabel = (type) => WIDGET_TYPES[type]?.label ?? type;

/* The placement layer. Both the lock screen and the settings preview lay
   widgets out with this, so a preview position is the real position. */
export function WidgetGrid({ className = "", style, innerRef, children }) {
	return (
		<div
			ref={innerRef}
			className={`grid ${className}`}
			style={{
				gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
				gridTemplateRows: `repeat(${GRID_ROWS}, minmax(0, 1fr))`,
				...style,
			}}
		>
			{children}
		</div>
	);
}

/* Grid lines are 1-based and `x`/`y` are 0-based; `span` keeps a widget from
   being stretched by the implicit row placement. */
export const cellStyle = (widget) => ({
	gridColumn: `${widget.x + 1} / span ${widget.w}`,
	gridRow: `${widget.y + 1} / span ${widget.h}`,
});
