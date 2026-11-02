import { useCallback, useRef, useState } from "react";
import { clockParts, jalaliSeason, toFa, weekdayFa } from "../lib/datetime";
import { JALALI_MONTHS, toJalali } from "../lib/jalali";
import {
	CLOCK_COLORS,
	GRID_COLS,
	GRID_ROWS,
	hostLabel,
	MAX_LINKS,
	WIDGET_TYPES,
} from "../lib/lockwidgets";
import { Icons } from "./ui";
import WeatherGlyph from "./WeatherGlyph";

/** Stands in when a caller has no stores to offer, so a widget still renders. */
const EMPTY_DATA = { now: Date.now(), weather: null };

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

/* Scrolls an overflowing strip by dragging it, so the scrollbar can be hidden
   and the strip still reaches its last tile.

   The tiles are links, so a press is ambiguous until the pointer moves: under
   the 4px threshold the press stays a click and opens the site, past it the
   drag takes over and the click that ends the gesture is swallowed. Pointer
   capture keeps the gesture alive when the cursor leaves the strip, and the
   native image/link drag is suppressed so it cannot hijack the press. */
function useDragScroll() {
	const ref = useRef(null);
	const state = useRef({ down: false, moved: false, startX: 0, startLeft: 0 });

	const onPointerDown = useCallback((e) => {
		// Left button only: a middle click opens a tab, a right click opens the
		// context menu, and neither should start a scroll.
		if (e.button !== 0 || !ref.current) return;
		state.current = {
			down: true,
			moved: false,
			startX: e.clientX,
			startLeft: ref.current.scrollLeft,
		};
	}, []);

	const onPointerMove = useCallback((e) => {
		const s = state.current;
		const el = ref.current;
		if (!s.down || !el) return;
		const dx = e.clientX - s.startX;
		if (!s.moved) {
			if (Math.abs(dx) < 4) return;
			s.moved = true;
			el.setPointerCapture?.(e.pointerId);
		}
		// The strip may be laid out RTL, where scrollLeft runs negative; the
		// delta is applied as-is either way, so dragging follows the cursor.
		el.scrollLeft = s.startLeft - dx;
	}, []);

	const endGesture = useCallback((e) => {
		const s = state.current;
		if (!s.down) return;
		s.down = false;
		if (s.moved && e?.pointerId != null)
			ref.current?.releasePointerCapture?.(e.pointerId);
	}, []);

	// Fires after pointerup, so `moved` still reports the gesture that just
	// ended and a drag never navigates.
	const onClickCapture = useCallback((e) => {
		if (!state.current.moved) return;
		state.current.moved = false;
		e.preventDefault();
		e.stopPropagation();
	}, []);

	return {
		ref,
		handlers: {
			onPointerDown,
			onPointerMove,
			onPointerUp: endGesture,
			onPointerCancel: endGesture,
			onClickCapture,
			onDragStart: (e) => e.preventDefault(),
		},
	};
}

/* The «افزودن لینک» tile's icon, cut like a `Favicon` tile so the last slot of
   the strip reads as one of the row rather than as a button dropped into it —
   dashed, to say it is empty. */
const AddGlyph = ({ size }) => (
	<span
		className="relative shrink-0 inline-flex items-center justify-center rounded-xl border border-dashed border-white/50 bg-white/15 text-white"
		style={{ width: size, height: size }}
	>
		<Icons.plus
			style={{ width: Math.round(size * 0.5), height: Math.round(size * 0.5) }}
		/>
	</span>
);

/* A horizontal strip of sites, drawn straight onto the wallpaper: the tiles are
   the widget, with no card around them. Each tile is an icon with its name
   centred underneath, and the strip's last slot is the «افزودن لینک» tile — the
   lock screen offers no editing of its own, so that tile opens
   «تنظیمات → ویجت‌ها», where links are added and removed.

   `interactive` is false in the settings preview, where a click has to start a
   drag rather than leave the page: there the same tiles are drawn as plain
   spans at roughly the scale the preview shrinks the screen to. */
function LinksWidget({ widget, interactive, onOpenSettings }) {
	const { title, links } = widget.props;
	// Two rows of the finer grid is the height one row used to be, so the
	// title-plus-wrapped-tiles layout waits for a third row.
	const wide = widget.h > 2;
	// The threshold counts cells against GRID_COLS rather than a fixed number: a
	// widget under a quarter of the screen is about 64px of usable width, which
	// is one tile and nothing else, so its tiles and gaps are the tighter ones.
	const narrow = widget.w < GRID_COLS / 4;
	// One row is about 60px tall, which the full-size icon plus its name would
	// overflow — so a one-row widget keeps the layout and takes the smaller
	// icon, rather than laying the tile out some other way.
	const compact = widget.h < 2;
	// The strip hides its scrollbar, so the drag is the only way past the tiles
	// that overflow. The wrapped layout grows downward instead and is left to
	// the wheel, which needs no handle of its own.
	const drag = useDragScroll();
	const dragScrolls = interactive && !wide;

	/* Nine tiles at most, so the tenth slot is always the «افزودن لینک» one and
	   the strip stays readable at a glance. */
	const shown = links.slice(0, MAX_LINKS);

	/* One and a half times what the icon used to be. A one-row widget is about
	   60px tall, which an icon that size plus its name fills exactly — hence the
	   smaller step there rather than a different layout.

	   These are the only sizes: the settings preview draws this same strip at
	   these same numbers and scales the whole widget down, so it is a model of
	   the lock screen rather than a second layout of it. */
	const iconSize = compact ? 39 : 54;
	const tileClass = compact ? "w-14" : narrow ? "w-16" : "w-20";
	/* The card is gone, so a name now sits on the wallpaper itself: the shadow is
	   what keeps it legible over a light photo. */
	const labelClass = `${compact ? "text-[9px] leading-3" : "text-[11px] leading-4"} [text-shadow:0_1px_6px_rgba(0,0,0,0.55)]`;
	const tileClasses = `shrink-0 flex flex-col items-center ${compact ? "gap-0.5" : "gap-1"} ${tileClass} rounded-2xl px-0.5 py-1 ${
		interactive ? "transition hover:bg-white/15" : ""
	}`;
	const label = (text) => (
		<span className={`w-full text-center font-medium truncate ${labelClass}`}>
			{text}
		</span>
	);

	return (
		<div className="w-full h-full flex flex-col justify-center overflow-hidden">
			{wide && title && (
				<span className="shrink-0 pb-1.5 text-[11px] font-semibold text-white/80 truncate [text-shadow:0_1px_6px_rgba(0,0,0,0.55)]">
					{title}
				</span>
			)}
			{/* The scroll box. It is only the viewport onto the tiles: the row
			    itself is the element below, so the tiles can be centred without the
			    overflow being cut off at the start. */}
			<div
				// Dragging the strip is the lock screen's own affordance: the preview
				// is dragged to move the widget, so it keeps the layout but not the
				// gesture.
				ref={dragScrolls ? drag.ref : undefined}
				{...(dragScrolls ? drag.handlers : {})}
				className={`flex min-w-0 no-scrollbar ${
					wide
						? "overflow-y-auto"
						: `overflow-x-auto overflow-y-hidden ${
								dragScrolls ? "cursor-grab active:cursor-grabbing" : ""
							}`
				}`}
				style={
					dragScrolls
						? // Momentum scrolling would keep sliding after the pointer is
							// released and fight the next drag, and text selection inside
							// the labels would start instead of the drag.
							{ scrollBehavior: "auto", userSelect: "none" }
						: undefined
				}
			>
				{/* The tiles sit in the middle of the widget, whatever its width: one
				    link in a four-column widget is centred in it rather than parked at
				    the start. `m-auto` rather than `justify-center`, because an auto
				    margin collapses to zero once the tiles overflow — centring the
				    overflow instead would push the first tile out of the scroll box
				    where nothing could scroll back to it. */}
				<div
					className={`flex m-auto ${narrow ? "gap-2" : "gap-3"} ${
						wide ? "flex-wrap content-start justify-center" : "items-center"
					}`}
				>
					{shown.map((link) =>
						interactive ? (
							<a
								key={link.id}
								href={link.url}
								title={link.url}
								// Same tab, as the strip is a shortcut out of the lock
								// screen rather than a way to collect background tabs.
								target="_self"
								rel="noreferrer"
								className={`${tileClasses} text-white/90 hover:text-white`}
							>
								<Favicon url={link.url} label={link.label} size={iconSize} />
								{label(link.label)}
							</a>
						) : (
							// The preview is a scaled-down screen, so the tile is the same
							// shape at a smaller size rather than a different layout.
							<span key={link.id} className={`${tileClasses} text-white/85`}>
								<Favicon url={link.url} label={link.label} size={iconSize} />
								{label(link.label)}
							</span>
						),
					)}

					{/* The last slot. A button on the lock screen, a plain tile in the
					    preview — where the widget itself is already the click target. */}
					{interactive ? (
						<button
							type="button"
							onClick={() => onOpenSettings?.()}
							title="افزودن یا حذف لینک در تنظیمات → ویجت‌ها"
							className={`${tileClasses} text-white/80 hover:text-white`}
						>
							<AddGlyph size={iconSize} />
							{label("افزودن لینک")}
						</button>
					) : (
						<span className={`${tileClasses} text-white/80`}>
							<AddGlyph size={iconSize} />
							{label("افزودن لینک")}
						</span>
					)}
				</div>
			</div>
		</div>
	);
}

/* The clock. This is the card that used to be painted in the middle of the
   screen, markup and type scale unchanged — the glass, the calendar pill, the
   8xl digits, the date line, the divider and the weather chip.

   It is not laid out to its cell count. Scaling that card to an arbitrary
   number of cells is what broke the design, so the card keeps its own width
   (`min(92vw,32rem)`) and its own padding, and the widget's 4×4 box is only the
   anchor it is centred on — the card is free to reach past that box, which is
   why the cell must not clip it. The only thing the user moves is where the
   anchor sits; the only thing the user styles is the digit colour and which of
   the three lines show.

   The settings previews draw this very card and scale it down whole — the card
   itself knows nothing about them, so the preview is the design rather than a
   second layout of it. */
function ClockWidget({ widget, settings, data }) {
	const { color, showSeconds, showDate, showWeather } = widget.props;
	const now = data.now instanceof Date ? data.now : new Date(data.now);
	const fa = settings.faDigits !== false;
	const digits = clockParts(now).slice(0, showSeconds ? 8 : 5);

	const jalali = toJalali(now);
	const season = jalali ? jalaliSeason(jalali.month) : "";
	const dateLine = jalali
		? `${jalali.day} ${JALALI_MONTHS[jalali.month - 1]} ${jalali.year}`
		: "";
	const weather = showWeather ? data.weather : null;

	return (
		/* The anchor. It fills the cell, centres the card on it and lets the card
		   overflow, so a card wider than four columns is still whole. */
		<div
			className="relative flex h-full w-full items-center justify-center overflow-visible"
			aria-hidden="true"
		>
			<Glass
				settings={settings}
				/* The card's own size, not the cell's. */
				className="w-[min(92vw,32rem)] shrink-0 select-none rounded-[2rem] px-8 py-10 text-center sm:px-14 sm:py-12"
			>
				{/* {showDate && (
					<span className="inline-flex items-center gap-2 rounded-full bg-white/25 px-3.5 py-1 outline outline-1 -outline-offset-1 outline-white/40">
						<span className="text-xs font-semibold leading-4 text-white/90">
							تقویم خورشیدی
						</span>
						<Icons.calendar className="h-3.5 w-3.5 text-white/75" />
					</span>
				)} */}

				<time
					className="mt-4 block text-8xl font-black leading-[0.95] [text-shadow:0_4px_20px_rgba(0,0,0,0.25)]"
					style={{ color: CLOCK_COLORS[color]?.css ?? "#ffffff" }}
					dir="ltr"
				>
					{fa ? toFa(digits) : digits}
				</time>

				{/* Weekday, date and season read right-to-left as one line; the season
				    sits in its own pill at the end, as in the design. */}
				{showDate && (
					<>
						<p className="mt-4 flex flex-wrap items-center justify-center gap-2">
							<span className="text-lg font-bold leading-7 text-white">
								{weekdayFa(now)}،
							</span>
							<span className="text-lg font-medium leading-7 text-white/90">
								{fa ? toFa(dateLine) : dateLine}
							</span>
							<span className="rounded-md bg-white/25 px-2 py-0.5 text-xs font-medium leading-4 text-white/80 outline outline-1 -outline-offset-1 outline-white/20">
								{season}
							</span>
						</p>
						<span
							className="mx-auto mt-3 block h-px w-48 bg-white/30"
							aria-hidden="true"
						/>
					</>
				)}

				{weather && (
					<p className="mt-4 inline-flex items-center gap-2.5 rounded-full bg-white/20 px-4 py-1.5 shadow-sm outline outline-1 -outline-offset-1 outline-white/30 backdrop-blur-[6px]">
						<WeatherGlyph
							icon={weather.icon}
							className="h-5 w-5 text-amber-200"
						/>
						<span className="text-sm font-bold leading-5 text-white">
							{fa ? toFa(weather.temperature) : weather.temperature}°
						</span>
						<span className="text-xs font-medium leading-4 text-white/85">
							{weather.label}
						</span>
						<span className="h-1 w-1 rounded-full bg-white/50" />
						<span className="text-xs leading-4 text-white/70">
							{weather.city}
						</span>
					</p>
				)}
			</Glass>
		</div>
	);
}

const RENDERERS = {
	clock: ClockWidget,
	links: LinksWidget,
};

/* One widget's body, with no grid placement of its own.

   `data` is what a widget reads but does not own — the current time and the
   weather — gathered by the caller so a widget never reaches into a store
   itself and the settings preview can hand over samples instead. */
export function WidgetBody({
	widget,
	settings,
	interactive = true,
	data = EMPTY_DATA,
	onOpenSettings,
}) {
	const Renderer = RENDERERS[widget.type];
	if (!Renderer) return null;
	return (
		<Renderer
			widget={widget}
			settings={settings}
			interactive={interactive}
			data={data}
			// The one way out of a widget that the lock screen allows: «افزودن
			// لینک» opens the widget settings. Absent in the settings preview,
			// where the tile is not a button.
			onOpenSettings={onOpenSettings}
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
