import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { getIntlLocale } from "../i18n/index.js";
import { useI18n, useT } from "../i18n/react.jsx";
import { clockParts, jalaliSeason, toFa, weekdayFa } from "../lib/datetime";
import {
	isLeapJalaliYear,
	JALALI_MONTHS,
	JALALI_WEEKDAYS,
	jalaliMonthGrid,
	jalaliToJdn,
	toJalali,
} from "../lib/jalali";
import {
	CLOCK_COLORS,
	GRID_COLS,
	GRID_ROWS,
	hostLabel,
	MAX_LINKS,
	SEARCH_ENGINES,
	searchUrl,
	WIDGET_TYPES,
} from "../lib/lockwidgets";
import { cityLabel, describeWeather } from "../lib/weather";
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

/* The "add link" tile's icon, cut like a `Favicon` tile so the last slot of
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
   centred underneath, and the strip's last slot is the "add link" tile — the
   lock screen offers no editing of its own, so that tile opens
   Settings > Widgets, where links are added and removed.

   `interactive` is false in the settings preview, where a click has to start a
   drag rather than leave the page: there the same tiles are drawn as plain
   spans at roughly the scale the preview shrinks the screen to. */
function LinksWidget({ widget, interactive, onOpenSettings }) {
	const t = useT();
	const { title, links } = widget.props;
	// Two rows of the finer grid is the height one row used to be, so the
	// title-plus-wrapped-tiles layout waits for a third row.
	const wide = widget.h > 4;
	// The threshold counts cells against GRID_COLS rather than a fixed number: a
	// widget under a quarter of the screen is about 64px of usable width, which
	// is one tile and nothing else, so its tiles and gaps are the tighter ones.
	const narrow = widget.w < GRID_COLS / 4;
	// One row is about 60px tall, which the full-size icon plus its name would
	// overflow — so a one-row widget keeps the layout and takes the smaller
	// icon, rather than laying the tile out some other way.
	const compact = widget.h < 3;
	// The strip hides its scrollbar, so the drag is the only way past the tiles
	// that overflow. The wrapped layout grows downward instead and is left to
	// the wheel, which needs no handle of its own.
	const drag = useDragScroll();
	const dragScrolls = interactive && !wide;

	/* Nine tiles at most, so the tenth slot is always the "add link" one and
	   the strip stays readable at a glance. */
	const shown = links.slice(0, MAX_LINKS);

	/* One and a half times what the icon used to be. A one-row widget is about
	   60px tall, which an icon that size plus its name fills exactly — hence the
	   smaller step there rather than a different layout.

	   These are the only sizes: the settings preview draws this same strip at
	   these same numbers and scales the whole widget down, so it is a model of
	   the lock screen rather than a second layout of it. */
	const iconSize = compact ? 30 : 42;
	const tileClass = compact ? "w-14" : narrow ? "w-14" : "w-16";
	/* The card is gone, so a name now sits on the wallpaper itself: the shadow is
	   what keeps it legible over a light photo. */
	const labelClass = `${compact ? "text-[9px] leading-3" : "text-[10px] leading-4"} [text-shadow:0_1px_6px_rgba(0,0,0,0.55)]`;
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
							title={t("lock.links.manage")}
							className={`${tileClasses} text-white/80 hover:text-white`}
						>
							<AddGlyph size={iconSize} />
							{label(t("lock.links.add"))}
						</button>
					) : (
						<span className={`${tileClasses} text-white/80`}>
							<AddGlyph size={iconSize} />
							{label(t("lock.links.add"))}
						</span>
					)}
				</div>
			</div>
		</div>
	);
}

/* What every clock and calendar layout reads off the current moment, worked
   out once so the layouts differ only in what they show and how. */
function dateFacts(now, settings) {
	const fa = settings.faDigits !== false;
	const jalali = toJalali(now);
	return {
		fa,
		num: (value) => (fa ? toFa(value) : String(value)),
		jalali,
		weekday: weekdayFa(now),
		monthName: jalali ? JALALI_MONTHS[jalali.month - 1] : "",
		season: jalali ? jalaliSeason(jalali.month) : "",
	};
}

const asDate = (value) => (value instanceof Date ? value : new Date(value));
const SHADOW = "[text-shadow:0_4px_20px_rgba(0,0,0,0.25)]";

/* The box a widget is drawn in, in CSS pixels, kept current as it is resized.
   Widgets size their content from it rather than from a named size, so a
   widget dragged a cell wider or taller re-lays itself to fill the new box.
   In the settings preview the widget is laid out at full size and scaled by a
   transform, which a ResizeObserver does not see — so the preview measures
   the same box the lock screen does. */
function useBox() {
	const ref = useRef(null);
	const [box, setBox] = useState({ w: 0, h: 0 });
	// A layout effect, measured once up front, so the first frame the user
	// sees is already laid out to the box rather than empty until the
	// observer's first callback. `clientWidth`/`clientHeight` are layout sizes,
	// which the settings preview's scale transform does not change.
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return undefined;
		setBox({ w: el.clientWidth, h: el.clientHeight });
		const observer = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			setBox((prev) =>
				prev.w === width && prev.h === height ? prev : { w: width, h: height },
			);
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	return [ref, box];
}

const clampN = (value, min, max) => Math.min(max, Math.max(min, value));

/* Roughly how wide one character of the clock's digits is, in em. Used to fit
   the time to the box's width; slightly generous so it never overflows. */
const DIGIT_EM = 0.62;

/* Today's row of the forecast strip, which carries the day's high and low. */
const todayOf = (weather) => weather?.days?.find((day) => day.isToday) ?? null;

/** "Yesterday" / "Today" for the two days that have their own name. */
const forecastLabel = (day, t) => {
	if (day.isToday) return t("lock.forecast.today");
	if (day.isPast) return t("lock.forecast.yesterday");
	return weekdayFa(new Date(day.date));
};

/* The Gregorian date, in the interface language, for the clock's richest date
   block. The numbering system follows the digits setting. */
const gregorianLocale = (fa) =>
	`${getIntlLocale()}-u-ca-gregory${fa ? "" : "-nu-latn"}`;

const gregorianDate = (now, fa) =>
	new Intl.DateTimeFormat(gregorianLocale(fa), {
		day: "numeric",
		month: "long",
		year: "numeric",
	}).format(now);

/* The day's high and low, as the dashboard hero shows them. Each figure is
   laid out left to right so its arrow stays in front of the number, also
   inside a right-to-left page. */
function HighLow({ day, num }) {
	if (!day) return null;
	return (
		<span className="inline-flex items-center gap-[0.6em] tabular-nums">
			<span dir="ltr" className="font-semibold text-rose-200">
				↑{num(day.max)}°
			</span>
			<span dir="ltr" className="text-sky-200">
				↓{num(day.min)}°
			</span>
		</span>
	);
}

/* The current reading at its largest: a big glyph and temperature, with the
   condition and the day's high and low stacked beside them. */
function WeatherCard({ weather, num, withCity }) {
	return (
		<span className="flex items-center justify-center gap-[0.6em]">
			<WeatherGlyph
				icon={weather.icon}
				className="h-[2.4em] w-[2.4em] shrink-0 text-amber-200"
			/>
			<span
				className={`text-[2em] font-black leading-none text-white ${SHADOW}`}
			>
				{num(weather.temperature)}°
			</span>
			<span className="flex min-w-0 flex-col items-start gap-[0.15em] text-start leading-tight">
				<span className="truncate font-semibold text-white">
					{describeWeather(weather.code).label}
					{withCity && (
						<span className="font-normal text-white/65">
							{" "}
							· {cityLabel(weather.city)}
						</span>
					)}
				</span>
				<HighLow day={todayOf(weather)} num={num} />
			</span>
		</span>
	);
}

/* Yesterday, today and the next three days side by side, today selected —
   the dashboard hero's strip, in the lock screen's glass. */
function WeatherStrip({ days, num, width }) {
	const t = useT();
	return (
		<span className="grid grid-cols-5 gap-[0.4em]" style={{ width }}>
			{days.map((day) => (
				<span
					key={day.date}
					className={`flex min-w-0 flex-col items-center gap-[0.25em] rounded-[0.6em] px-[0.2em] py-[0.4em] outline outline-1 -outline-offset-1 ${
						day.isToday
							? "bg-white/25 outline-white/40"
							: `bg-white/10 outline-white/15 ${day.isPast ? "opacity-60" : ""}`
					}`}
				>
					<span
						className={`max-w-full truncate text-[0.7em] leading-tight ${
							day.isToday ? "font-bold text-white" : "text-white/75"
						}`}
					>
						{forecastLabel(day, t)}
					</span>
					<WeatherGlyph
						icon={day.icon}
						className="h-[1.4em] w-[1.4em] shrink-0 text-amber-200"
					/>
					<span className="flex items-baseline gap-[0.25em] leading-tight tabular-nums">
						<span className="text-[0.9em] font-bold text-white">
							{num(day.max)}°
						</span>
						<span className="text-[0.7em] text-white/65">{num(day.min)}°</span>
					</span>
				</span>
			))}
		</span>
	);
}

/* Every way the parts under the clock's headline can be arranged, richest
   first. Each part has a few forms, each with its height and width in units
   of the sub-type size `m`; `score` ranks the arrangements, the weather's
   forms weighing most so a clock with room to spare spends it on the
   forecast. `gap` is the space between two stacked parts, also in `m`. */
const STACK_GAP = 0.5;
function clockArrangements({ date, weather, showTime, hasDays }) {
	const dateForms = date
		? [
				{ date: "rich", h: 4.8, w: 13, score: 1 },
				{ date: "row", h: 1.5, w: 12, score: 0 },
			]
		: [{ h: 0, w: 0, score: 0 }];
	let weatherForms = [{ h: 0, w: 0, score: 0 }];
	if (weather && !showTime && !date)
		// The temperature is the headline: what is left is the condition line
		// and the strip under it.
		weatherForms = [
			hasDays && {
				weather: "strip",
				h: 1.5 + STACK_GAP + 5.3,
				w: 19,
				score: 4,
			},
			{ weather: "info", h: 1.5, w: 14, score: 2 },
			{ h: 0, w: 0, score: 0 },
		];
	else if (weather)
		weatherForms = [
			hasDays && {
				weather: "strip",
				h: 2.6 + STACK_GAP + 5.3,
				w: 19,
				score: 4,
			},
			{ weather: "card", h: 2.6, w: 15, score: 2 },
			{ weather: "chip", h: 1.8, w: 12, score: 0 },
		];
	const out = [];
	for (const d of dateForms)
		for (const w of weatherForms.filter(Boolean)) {
			const both = d.h > 0 && w.h > 0;
			out.push({
				date: d.date,
				weather: w.weather,
				h: d.h + w.h + (both ? STACK_GAP : 0),
				w: Math.max(d.w, w.w),
				score: d.score + w.score,
			});
		}
	// The plainest date and chip side by side, on one line, when wide enough.
	if (date && weather)
		out.push({
			date: "row",
			weather: "chip",
			oneRow: true,
			h: 1.8,
			w: 26,
			score: 0.5,
		});
	return out.sort((a, b) => b.score - a.score);
}

/* The clock. One design that fills whatever box it is given:

   - In a wide, short box the time sits beside a column with the weekday, the
     date and the temperature.
   - Otherwise the time is the headline and the date and weather sit under
     it, on one line when there is room and stacked when there is not.

   The type is sized from the box: the time as large as fits, the rest grown
   to fill what the time leaves. Detail is added as room allows — the year,
   the season and the Gregorian date to the date; the condition, the day's
   high and low, a bigger glyph and the five-day strip to the weather — so a
   small clock is short rather than cramped and a large one is not empty.

   Each part — time, seconds, date, weather — can be turned off in settings,
   and the layout gives what is left the room: a clock without seconds or the
   date has a larger weather block, one without the weather a fuller date; a
   clock with the time off leads with the date, one with only the weather
   leads with the temperature. */
function ClockWidget({ widget, settings, data }) {
	useT(); // re-render when the language changes
	const [ref, box] = useBox();
	const { color, showTime, showSeconds, showDate, showWeather } = widget.props;
	const now = asDate(data.now);
	const { fa, num, jalali, weekday, monthName, season } = dateFacts(
		now,
		settings,
	);
	const time = num(clockParts(now).slice(0, showSeconds ? 8 : 5));
	const tint = { color: CLOCK_COLORS[color]?.css ?? "#ffffff" };
	const weather = showWeather ? data.weather : null;
	const date = showDate && jalali ? jalali : null;
	const days = weather?.days ?? [];

	const pad = clampN(Math.min(box.w, box.h) * 0.08, 6, 28);
	const iw = Math.max(0, box.w - pad * 2);
	const ih = Math.max(0, box.h - pad * 2);
	const chars = showSeconds ? 8 : 5;
	const sideways = showTime && (date || weather) && box.w >= box.h * 2.3;

	let body = null;
	if (box.w > 0 && sideways) {
		const T = Math.min(ih * 0.62, (iw * 0.5) / (chars * DIGIT_EM));
		const room = iw - T * chars * DIGIT_EM - pad * 1.8;
		const today = todayOf(weather);
		// The column's height in units of `m`: weekday and date, then the
		// weather — one line beside the date, a larger reading on its own.
		const base = (date ? 2.9 : 0) + (weather ? (date ? 1.4 : 3.2) : 0);
		const fit = (h) => Math.min(ih / h, room / 7, T * 0.38, 26);
		const withHighLow = Boolean(today) && fit(base + 1.4) >= 11;
		const m = clampN(fit(base + (withHighLow ? 1.4 : 0)), 9, 26);
		body = (
			<span className="flex items-center" style={{ gap: pad }}>
				<time
					className={`shrink-0 font-black leading-none ${SHADOW}`}
					style={{ ...tint, fontSize: T }}
					dir="ltr"
				>
					{time}
				</time>
				<span
					className="flex min-w-0 flex-col border-s border-white/25"
					style={{ fontSize: m, gap: m * 0.25, paddingInlineStart: pad * 0.8 }}
				>
					{date && (
						<>
							<span className="truncate font-bold text-white">{weekday}</span>
							<span className="truncate text-[0.85em] text-white/80">
								{num(date.day)} {monthName}
								{room > m * 9 ? ` ${num(date.year)}` : ""}
							</span>
						</>
					)}
					{weather &&
						(date ? (
							<span className="flex items-center gap-[0.35em] text-[0.85em] font-semibold text-white">
								<WeatherGlyph
									icon={weather.icon}
									className="h-[1.2em] w-[1.2em] shrink-0 text-amber-200"
								/>
								{num(weather.temperature)}°
								{room > m * 12 && (
									<span className="font-normal text-white/75">
										{describeWeather(weather.code).label}
									</span>
								)}
							</span>
						) : (
							<>
								<span className="flex items-center gap-[0.35em]">
									<WeatherGlyph
										icon={weather.icon}
										className="h-[1.6em] w-[1.6em] shrink-0 text-amber-200"
									/>
									<span className="text-[1.5em] font-black leading-none text-white">
										{num(weather.temperature)}°
									</span>
								</span>
								<span className="truncate text-[0.85em] text-white/80">
									{describeWeather(weather.code).label}
									{room > m * 11 ? ` · ${cityLabel(weather.city)}` : ""}
								</span>
							</>
						))}
					{withHighLow && (
						<span className="text-[0.8em]">
							<HighLow day={today} num={num} />
						</span>
					)}
				</span>
			</span>
		);
	} else if (box.w > 0) {
		// The headline: the time, or failing that the date, or the temperature.
		const leadChars = showTime ? chars : date ? 5 : 3.5;
		const weatherLead = !showTime && !date;
		const options = clockArrangements({
			date,
			weather,
			showTime,
			hasDays: days.length > 0,
		});
		const hasBelow = options.some((option) => option.h > 0);
		const widthT = (iw * 0.8) / (leadChars * DIGIT_EM);
		let T = Math.min(
			widthT,
			ih * (weatherLead ? 0.58 : hasBelow ? 0.48 : 0.68),
		);

		// The richest arrangement whose type still reads comfortably at the size
		// the room left under the headline allows — a rich form drawn small is
		// worse than a plain one drawn large. The plain forms settle for less.
		const avail = ih - T * 1.23;
		const sizeFor = (option) =>
			Math.min(avail / option.h, iw / option.w, T * 0.4, 30);
		let pick = options.find(
			(option) =>
				option.h === 0 || sizeFor(option) >= (option.score > 0 ? 13 : 10),
		);
		let m;
		if (pick?.h === 0) {
			// Nothing fits under the headline: it gets the whole box.
			T = Math.min(widthT, ih * 0.68);
			m = clampN(T * 0.22, 9, 18);
		} else if (pick) {
			m = sizeFor(pick);
		} else {
			// Not even the plainest form fits at a readable size: keep it at the
			// smallest and shrink the headline to make room.
			pick = options[options.length - 1];
			m = clampN(Math.min(T * 0.22, iw / pick.w), 9, 18);
			if (T * 1.23 + pick.h * m > ih)
				T = Math.max(14, (ih - pick.h * m) / 1.23);
		}
		const oneRow = Boolean(pick?.oneRow);
		const fullDate = iw >= m * 18;
		const withSeason = iw >= m * 24 && !oneRow;
		const dateText = showTime
			? fullDate
				? `${num(date?.day)} ${monthName} ${num(date?.year)}`
				: `${num(date?.day)} ${monthName}`
			: num(date?.year);
		const seasonPill = (
			<span className="rounded-md bg-white/25 px-[0.5em] py-[0.1em] text-[0.75em] text-white/80 outline outline-1 -outline-offset-1 outline-white/20">
				{season}
			</span>
		);

		let dateBlock = null;
		if (date && pick?.date === "rich")
			dateBlock = (
				<span className="flex flex-col items-center gap-[0.25em] leading-snug">
					<span className="text-[1.3em] font-bold leading-tight text-white">
						{weekday}
					</span>
					<span className="flex flex-wrap items-center justify-center gap-[0.4em] text-white/85">
						{dateText}
						{iw >= m * 14 && seasonPill}
					</span>
					<span className="text-[0.8em] text-white/65">
						{gregorianDate(now, fa)}
					</span>
				</span>
			);
		else if (date && pick?.date === "row")
			dateBlock = (
				<span className="flex flex-wrap items-center justify-center gap-[0.4em]">
					<span className="font-bold text-white">{weekday}</span>
					<span className="text-white/85">{dateText}</span>
					{withSeason && seasonPill}
				</span>
			);

		const stripWidth = Math.min(iw, m * 24);
		const strip = pick?.weather === "strip" && (
			<WeatherStrip days={days} num={num} width={stripWidth} />
		);
		let weatherBlock = null;
		if (!weather || !pick?.weather) weatherBlock = null;
		else if (weatherLead)
			// The temperature is already the headline: under it go the condition,
			// the day's high and low, and the strip when there is room.
			weatherBlock = (
				<span
					className="flex flex-col items-center"
					style={{ gap: m * STACK_GAP }}
				>
					<span className="flex flex-wrap items-center justify-center gap-x-[0.8em] gap-y-[0.2em]">
						<span className="font-semibold text-white">
							{describeWeather(weather.code).label}
							{iw >= m * 16 && (
								<span className="font-normal text-white/65">
									{" "}
									· {cityLabel(weather.city)}
								</span>
							)}
						</span>
						<HighLow day={todayOf(weather)} num={num} />
					</span>
					{strip}
				</span>
			);
		else if (pick.weather === "card" || pick.weather === "strip")
			weatherBlock = (
				<span
					className="flex flex-col items-center"
					style={{ gap: m * STACK_GAP }}
				>
					<WeatherCard weather={weather} num={num} withCity={iw >= m * 21} />
					{strip}
				</span>
			);
		else
			weatherBlock = (
				<span className="inline-flex items-center gap-[0.4em] rounded-full bg-white/15 px-[0.7em] py-[0.15em] outline outline-1 -outline-offset-1 outline-white/25">
					<WeatherGlyph
						icon={weather.icon}
						className="h-[1.15em] w-[1.15em] shrink-0 text-amber-200"
					/>
					<span className="font-bold text-white">
						{num(weather.temperature)}°
					</span>
					{iw >= m * 14 && (
						<span className="text-[0.85em] text-white/85">
							{describeWeather(weather.code).label}
						</span>
					)}
					{iw >= m * 22 && !oneRow && (
						<span className="text-[0.85em] text-white/65">
							· {cityLabel(weather.city)}
						</span>
					)}
				</span>
			);

		let lead;
		if (showTime)
			lead = (
				<time
					className={`block font-black leading-none ${SHADOW}`}
					style={{ ...tint, fontSize: T }}
					dir="ltr"
				>
					{time}
				</time>
			);
		else if (date)
			lead = (
				<span
					className={`block font-black leading-none ${SHADOW}`}
					style={{ ...tint, fontSize: T * 0.8 }}
				>
					{num(date.day)} {monthName}
				</span>
			);
		else
			lead = (
				<span className="flex items-center gap-[0.3em]" style={{ fontSize: T }}>
					<WeatherGlyph
						icon={weather?.icon}
						className="h-[0.9em] w-[0.9em] shrink-0 text-amber-200"
					/>
					<span className={`font-black leading-none ${SHADOW}`} style={tint}>
						{num(weather?.temperature ?? "")}°
					</span>
				</span>
			);

		body = (
			<span className="flex flex-col items-center" style={{ gap: T * 0.18 }}>
				{lead}
				{(dateBlock || weatherBlock) && (
					<span
						className={`flex items-center justify-center ${
							oneRow
								? "flex-row flex-wrap gap-x-[0.8em] gap-y-[0.4em]"
								: "flex-col"
						}`}
						style={{ fontSize: m, gap: oneRow ? undefined : m * STACK_GAP }}
					>
						{dateBlock}
						{weatherBlock}
					</span>
				)}
			</span>
		);
	}

	return (
		<div ref={ref} className="h-full w-full" aria-hidden="true">
			<Glass
				settings={settings}
				className="flex h-full w-full select-none items-center justify-center overflow-hidden text-center"
				style={{
					borderRadius: clampN(Math.min(box.w, box.h) * 0.16, 14, 32),
					padding: pad,
				}}
			>
				{body}
			</Glass>
		</div>
	);
}

/* One month, Saturday first, laid out to fill `width` × `height`: the title
   row, the weekday letters and one row per week share the height, the seven
   columns share the width, and the type and the day circles are sized from
   the resulting cell. Days of the neighbouring months are left blank and a
   trailing empty week is dropped. Today is filled with the accent colour and
   Fridays are tinted.

   The arrows and the "Today" button exist only on the lock screen: in the settings
   preview the whole widget is the drag handle, and a button may not sit
   inside the button that draws it. */
function MonthGrid({
	view,
	today,
	accent,
	num,
	interactive,
	onStep,
	width,
	height,
}) {
	const t = useT();
	const cells = useMemo(() => {
		const all = jalaliMonthGrid(view.year, view.month);
		const last = all.findLastIndex((cell) => cell.inMonth);
		return all.slice(0, Math.ceil((last + 1) / 7) * 7);
	}, [view.year, view.month]);
	const isCurrent = view.year === today.year && view.month === today.month;
	const weeks = cells.length / 7;
	// The title, the weekday letters and every week share one row pitch, so the
	// gap from the title to the letters, from the letters to the first week and
	// between weeks all read the same.
	const rowH = height / (weeks + 2);
	const colW = width / 7;
	const unit = Math.min(rowH, colW);
	const font = clampN(unit * 0.36, 8, 17);
	const dot = unit * 0.8;
	const arrow =
		"flex items-center justify-center rounded-full text-white/60 transition hover:bg-white/15 hover:text-white";

	return (
		<div className="flex flex-col" style={{ width, height, fontSize: font }}>
			<div
				className="flex items-center gap-[0.2em] px-[0.3em]"
				style={{ height: rowH }}
			>
				<span className="min-w-0 flex-1 truncate text-[1.15em] font-semibold text-white">
					{JALALI_MONTHS[view.month - 1]}
					<span className="ms-[0.4em] font-normal text-white/55">
						{num(view.year)}
					</span>
				</span>
				{interactive && (
					<>
						{!isCurrent && (
							<button
								type="button"
								onClick={() => onStep(0)}
								className="rounded-full px-[0.5em] py-[0.15em] text-[0.85em] font-semibold text-white/70 transition hover:bg-white/15 hover:text-white"
							>
								{t("lock.calendar.today")}
							</button>
						)}
						{/* The earlier month is at the start edge: left in LTR, right in RTL. */}
						<button
							type="button"
							onClick={() => onStep(-1)}
							title={t("lock.calendar.prev")}
							aria-label={t("lock.calendar.prev")}
							className={arrow}
							style={{ width: unit * 0.8, height: unit * 0.8 }}
						>
							<Icons.chevron className="h-[1em] w-[1em] rotate-90 rtl:-rotate-90" />
						</button>
						<button
							type="button"
							onClick={() => onStep(1)}
							title={t("lock.calendar.next")}
							aria-label={t("lock.calendar.next")}
							className={arrow}
							style={{ width: unit * 0.8, height: unit * 0.8 }}
						>
							<Icons.chevron className="h-[1em] w-[1em] -rotate-90 rtl:rotate-90" />
						</button>
					</>
				)}
			</div>

			<div
				className="grid flex-1 grid-cols-7 text-center"
				style={{ gridTemplateRows: `repeat(${weeks + 1}, 1fr)` }}
			>
				{JALALI_WEEKDAYS.map((name, index) => (
					<span
						key={name}
						className={`flex items-center justify-center text-[0.85em] font-medium ${
							index === 6 ? "text-rose-200/70" : "text-white/45"
						}`}
					>
						{name}
					</span>
				))}
				{cells.map((day, index) => {
					const key = `${day.year}-${day.month}-${day.day}`;
					if (!day.inMonth) return <span key={key} />;
					const isToday = isCurrent && day.day === today.day;
					return (
						<span key={key} className="flex items-center justify-center">
							<span
								className={`flex items-center justify-center rounded-full ${
									isToday
										? "font-bold text-slate-900"
										: index % 7 === 6
											? "text-rose-200/90"
											: "text-white/85"
								}`}
								style={{
									width: dot,
									height: dot,
									...(isToday ? { backgroundColor: accent } : {}),
								}}
							>
								{num(day.day)}
							</span>
						</span>
					);
				})}
			</div>
		</div>
	);
}

/* The solar (Jalali) calendar. One design that fills whatever box it is given:

   - Too small for a month, it is today as a tear-off tile — the month over
     a large day number, and beside it the weekday, month and year, and the
     Gregorian date when there is height for it.
   - Otherwise it is the month grid, stretched over the box.
   - In a box wide enough for both, a panel for today sits beside the grid —
     weekday, day, month and season, the Gregorian date and how far into the
     year it is.

   The month shown can be browsed on the lock screen; that view is not stored
   and returns to today the next time the screen is drawn. */
function CalendarWidget({ widget, settings, data, interactive }) {
	const t = useT();
	const [ref, box] = useBox();
	const { color, showGregorian } = widget.props;
	const now = asDate(data.now);
	const { fa, num, jalali, weekday, monthName, season } = dateFacts(
		now,
		settings,
	);
	const accent = CLOCK_COLORS[color]?.css ?? "#fcd34d";
	// Months away from today's; 0 is the current month.
	const [offset, setOffset] = useState(0);

	const pad = clampN(Math.min(box.w, box.h) * 0.07, 6, 20);
	const iw = Math.max(0, box.w - pad * 2);
	const ih = Math.max(0, box.h - pad * 2);
	const tile = ih < 150 || iw < 170;
	const panel = !tile && iw >= ih * 1.45 && iw >= 400;

	const gregorian = showGregorian
		? now.toLocaleDateString(gregorianLocale(fa), {
				day: "numeric",
				month: "long",
				year: "numeric",
			})
		: "";

	let body = null;
	/* A narrow or upright box: today stacked in one column — month, day,
	   weekday — since there is no width for the day and the text side by side. */
	if (jalali && box.w > 0 && tile && (iw < 180 || ih > iw * 0.9)) {
		const D = Math.min(ih * 0.5, iw * 0.55);
		const m = clampN(D * 0.3, 8, 14);
		body = (
			<span
				className="flex min-w-0 flex-col items-center text-center leading-tight"
				style={{ fontSize: m, gap: m * 0.2 }}
			>
				<span className="max-w-full truncate font-semibold text-white/75">
					{monthName}
				</span>
				<span
					className={`font-black leading-none ${SHADOW}`}
					style={{ color: accent, fontSize: D }}
				>
					{num(jalali.day)}
				</span>
				{ih >= D + m * 3 && (
					<span className="max-w-full truncate font-bold text-white">
						{weekday}
					</span>
				)}
			</span>
		);
	} else if (jalali && box.w > 0 && tile) {
		const D = Math.min(ih * 0.6, iw * 0.24);
		const m = clampN(D * 0.26, 9, 16);
		body = (
			<span className="flex items-center" style={{ gap: pad }}>
				<span className="flex shrink-0 flex-col items-center leading-none">
					<span
						className="font-semibold text-white/75"
						style={{ fontSize: m * 0.85 }}
					>
						{monthName}
					</span>
					<span
						className={`font-black ${SHADOW}`}
						style={{ color: accent, fontSize: D, marginTop: D * 0.06 }}
					>
						{num(jalali.day)}
					</span>
				</span>
				<span
					className="flex min-w-0 flex-col border-s border-white/25"
					style={{ fontSize: m, gap: m * 0.2, paddingInlineStart: pad }}
				>
					<span className="truncate text-[1.15em] font-bold text-white">
						{weekday}
					</span>
					<span className="truncate text-white/80">
						{monthName} {num(jalali.year)}
					</span>
					{gregorian && ih >= m * 4.2 && (
						<span className="truncate text-[0.85em] text-white/60">
							{gregorian}
						</span>
					)}
				</span>
			</span>
		);
	} else if (jalali && box.w > 0) {
		const total = jalali.year * 12 + (jalali.month - 1) + offset;
		const view = { year: Math.floor(total / 12), month: (total % 12) + 1 };
		const onStep = (step) =>
			setOffset((current) => (step === 0 ? 0 : current + step));
		const gap = panel ? pad * 1.2 : 0;
		const panelW = panel ? iw * 0.36 : 0;
		const grid = (
			<MonthGrid
				view={view}
				today={jalali}
				accent={accent}
				num={num}
				interactive={interactive}
				onStep={onStep}
				width={iw - panelW - gap}
				height={ih}
			/>
		);
		if (!panel) body = grid;
		else {
			const yearLength = isLeapJalaliYear(jalali.year) ? 366 : 365;
			const dayOfYear =
				jalaliToJdn(jalali.year, jalali.month, jalali.day) -
				jalaliToJdn(jalali.year, 1, 1) +
				1;
			const D = Math.min(panelW * 0.36, ih * 0.28);
			const m = clampN(D * 0.24, 9, 16);
			body = (
				<span className="flex items-stretch" style={{ gap, height: ih }}>
					<span
						className="flex shrink-0 flex-col items-center justify-center border-e border-white/15 text-center"
						style={{
							width: panelW,
							gap: m * 0.4,
							paddingInlineEnd: gap,
							fontSize: m,
						}}
					>
						<span className="text-[1.2em] font-bold text-white">{weekday}</span>
						<span
							className={`font-black leading-none ${SHADOW}`}
							style={{ color: accent, fontSize: D }}
						>
							{num(jalali.day)}
						</span>
						<span className="flex flex-wrap items-center justify-center gap-[0.4em]">
							<span className="font-medium text-white/90">
								{monthName} {num(jalali.year)}
							</span>
							<span className="rounded-md bg-white/25 px-[0.45em] py-[0.1em] text-[0.75em] text-white/80 outline outline-1 -outline-offset-1 outline-white/20">
								{season}
							</span>
						</span>
						{gregorian && (
							<span className="text-[0.8em] text-white/65">{gregorian}</span>
						)}
						{ih >= D * 3 && (
							<span className="mt-[0.4em] w-full max-w-[10em] space-y-[0.3em]">
								<span className="block h-1 overflow-hidden rounded-full bg-white/20">
									<span
										className="block h-full rounded-full"
										style={{
											width: `${(dayOfYear / yearLength) * 100}%`,
											backgroundColor: accent,
										}}
									/>
								</span>
								<span className="block text-[0.7em] text-white/65">
									{t("lock.calendar.dayOfYear", {
										day: num(dayOfYear),
										total: num(yearLength),
									})}
								</span>
							</span>
						)}
					</span>
					{grid}
				</span>
			);
		}
	}

	return (
		<div ref={ref} className="h-full w-full">
			<Glass
				settings={settings}
				className="flex h-full w-full select-none items-center justify-center overflow-hidden"
				style={{
					borderRadius: clampN(Math.min(box.w, box.h) * 0.12, 14, 28),
					padding: pad,
				}}
			>
				{body}
			</Glass>
		</div>
	);
}

/* The engine's own icon, small and bare — no tile around it, since it sits
   inside the bar. Falls back to the engine's first letter, as `Favicon` does. */
function EngineIcon({ engine, size }) {
	const [failed, setFailed] = useState(false);
	const spec = SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.google;
	if (failed)
		return (
			<span
				className="inline-flex shrink-0 items-center justify-center rounded-md bg-white/25 font-bold text-white"
				style={{ width: size, height: size, fontSize: Math.round(size * 0.6) }}
			>
				{spec.label.charAt(0).toUpperCase()}
			</span>
		);
	return (
		<img
			src={`https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(hostLabel(spec.home))}`}
			alt=""
			width={size}
			height={size}
			className="shrink-0 rounded-sm object-contain"
			onError={() => setFailed(true)}
		/>
	);
}

/* A search bar on glass. Enter sends the query to the selected engine in this
   same tab — not a new one, as asked of the widget. With more than one engine
   enabled, the icon at the start of the bar opens a menu to switch between
   them; the switch lasts until the lock screen is next drawn, and the engine
   set in settings is what it starts on.

   `interactive` is false in the settings preview, where the bar is drawn as a
   plain box so a press drags the widget instead of focusing a field. */
function SearchWidget({ widget, settings, interactive }) {
	const t = useT();
	const { dir } = useI18n();
	const { engines, engine: preferred } = widget.props;
	const [rootRef, box] = useBox();
	// Sized from the bar's own height, so a taller box is a larger bar.
	const font = clampN(box.h * 0.3, 10, 18);
	const iconPx = Math.round(font * 1.25);
	const [query, setQuery] = useState("");
	const [engine, setEngine] = useState(preferred);
	const [menu, setMenu] = useState(false);
	const inputRef = useRef(null);
	const switchable = engines.length > 1;

	// A change made in settings wins over a switch made on the bar.
	useEffect(() => setEngine(preferred), [preferred]);

	// The menu closes on a press anywhere outside the bar, or on Escape.
	useEffect(() => {
		if (!menu) return undefined;
		const onDown = (event) => {
			if (!rootRef.current?.contains(event.target)) setMenu(false);
		};
		const onKey = (event) => {
			if (event.key === "Escape") setMenu(false);
		};
		document.addEventListener("pointerdown", onDown);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("pointerdown", onDown);
			document.removeEventListener("keydown", onKey);
		};
	}, [menu, rootRef]);

	const submit = (event) => {
		event.preventDefault();
		const url = searchUrl(engine, query);
		if (url) window.location.assign(url);
	};

	const pick = (key) => {
		setEngine(key);
		setMenu(false);
		inputRef.current?.focus();
	};

	const label = SEARCH_ENGINES[engine]?.label ?? "";
	const barClass = "flex w-full items-center rounded-full";
	// The bar is its whole cell, so it is exactly the box it is placed in.
	const barStyle = {
		height: "100%",
		fontSize: font,
		gap: font * 0.6,
		paddingInline: clampN(box.h * 0.35, 8, 24),
	};

	if (!interactive)
		return (
			<div ref={rootRef} className="flex h-full w-full items-center">
				<Glass settings={settings} className={barClass} style={barStyle}>
					<EngineIcon engine={engine} size={iconPx} />
					<span className="min-w-0 flex-1 truncate text-white/60">
						{t("lock.search.placeholder", { engine: label })}
					</span>
					<Icons.search className="h-[1.15em] w-[1.15em] shrink-0 text-white/70" />
				</Glass>
			</div>
		);

	return (
		<div ref={rootRef} className="relative flex h-full w-full items-center">
			<Glass
				settings={settings}
				className={`${barClass} focus-within:border-white/60`}
				style={barStyle}
			>
				<form onSubmit={submit} className="contents">
					{switchable ? (
						<button
							type="button"
							onClick={() => setMenu((open) => !open)}
							aria-haspopup="true"
							aria-expanded={menu}
							title={t("lock.search.engineTitle", { engine: label })}
							className="flex shrink-0 items-center gap-1 rounded-full p-1 transition hover:bg-white/15"
						>
							<EngineIcon engine={engine} size={iconPx} />
							<Icons.chevron className="h-3 w-3 text-white/70" />
						</button>
					) : (
						<EngineIcon engine={engine} size={iconPx} />
					)}
					<input
						ref={inputRef}
						type="search"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder={t("lock.search.placeholder", { engine: label })}
						aria-label={t("lock.search.placeholder", { engine: label })}
						// An empty `dir="auto"` field resolves to LTR, which reverses a
						// Persian placeholder; it takes the page direction until something
						// is typed, and then follows what was typed.
						dir={query ? "auto" : dir}
						autoComplete="off"
						spellCheck={false}
						className="min-w-0 flex-1 bg-transparent text-white placeholder:text-white/60 outline-none [&::-webkit-search-cancel-button]:hidden"
					/>
					<button
						type="submit"
						title={t("lock.search.submit")}
						aria-label={t("lock.search.submit")}
						className="shrink-0 rounded-full p-1 text-white/75 transition hover:bg-white/15 hover:text-white"
					>
						<Icons.search className="h-[1.15em] w-[1.15em]" />
					</button>
				</form>
			</Glass>

			{menu && (
				<ul
					aria-label={t("lock.search.engine")}
					className="absolute top-full end-0 z-30 mt-2 min-w-44 overflow-hidden rounded-2xl border border-white/20 bg-slate-900/80 p-1 shadow-2xl backdrop-blur-xl"
				>
					{engines.map((key) => (
						<li key={key}>
							<button
								type="button"
								aria-pressed={key === engine}
								onClick={() => pick(key)}
								className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-white transition hover:bg-white/15 ${
									key === engine ? "bg-white/10 font-semibold" : ""
								}`}
							>
								<EngineIcon engine={key} size={18} />
								<span className="flex-1 text-start">
									{SEARCH_ENGINES[key].label}
								</span>
								{key === engine && (
									<Icons.check className="h-3.5 w-3.5 text-emerald-300" />
								)}
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

const RENDERERS = {
	clock: ClockWidget,
	calendar: CalendarWidget,
	links: LinksWidget,
	search: SearchWidget,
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
			// The one way out of a widget that the lock screen allows: the "add
			// link" tile opens the widget settings. Absent in the settings preview,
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
