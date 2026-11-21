import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pad2, toFa, weekdayFa } from "../lib/datetime";
import {
	JALALI_MONTHS,
	JALALI_WEEKDAYS,
	jalaliMonthGrid,
	toJalali,
} from "../lib/jalali";
import WeatherGlyph from "./WeatherGlyph";

/* The «مدرن» lock screen: one fixed scene, not a layout. A living-room photo
   is the whole screen, and the live parts are drawn onto it where the design
   put them — the clock on the wall, the calendar beside it, the weather on the
   window, the dock of apps along the wall's foot.

   Nothing here is the user's to change: not the photo, not the layout, not
   the glass. The only inputs are the time, the weather and the app-wide digit
   setting.

   The photo shipped is the design with its clock, time, calendar and weather
   card painted out, so the live versions are not drawn over stale copies. The
   dock is left in the photo as it was — its icons never change — and only
   clickable hotspots are laid over it. */

export const MODERN_LOCK_IMAGE = "/images/lock-modern.jpg";

/* The photo's own size. Every position below is in these pixels, so the scene
   is laid out once against the photo rather than against the window. */
const IMG_W = 1746;
const IMG_H = 901;

/* Lengths in photo pixels. The scene is laid out on a layer exactly the
   photo's size, which is then scaled to the stage as one piece. */
const u = (px) => `${px}px`;

/* The dock's apps, at the centres of the icons in the photo. */
const DOCK = [
	{ label: "Gmail", url: "https://mail.google.com/", x: 648, y: 645 },
	{ label: "YouTube", url: "https://www.youtube.com/", x: 762, y: 643 },
	{ label: "GitHub", url: "https://github.com/", x: 860, y: 637 },
	{ label: "LinkedIn", url: "https://www.linkedin.com/", x: 952, y: 628 },
	{ label: "Notion", url: "https://www.notion.so/", x: 1035, y: 620 },
	{ label: "Instagram", url: "https://www.instagram.com/", x: 1110, y: 614 },
];

/* The frosted panel the design's cards are made of. Fixed, deliberately: the
   classic screen's glass sliders do not reach this scene. */
const GLASS = {
	backgroundColor: "rgba(255,255,255,0.12)",
	backdropFilter: "blur(10px) saturate(140%)",
	WebkitBackdropFilter: "blur(10px) saturate(140%)",
	boxShadow:
		"inset 0 0 0 1px rgba(255,255,255,0.45), inset 0 1px 0 rgba(255,255,255,0.6), 0 18px 50px -18px rgba(120,70,20,0.45)",
};

/* The room's geometry, measured on the photo. Horizontal lines on the back
   wall — the light strip under the ceiling, the floor line — meet at a point
   far to the right; those on the window wall meet far to the left. Both sit
   on the one horizon, at eye level. Verticals stay vertical in this photo.

   A panel hung on a wall is given by its near edge (x, top, bottom) and the x
   of its far edge; the far edge's ends lie on the lines from the near ends to
   the wall's vanishing point. That makes it shrink with depth exactly as the
   wall itself does. */
const BACK_WALL_VP = { x: 3500, y: 495 };
const WINDOW_WALL_VP = { x: -400, y: 495 };

function wallQuad(vp, nearX, top, bottom, farX) {
	const k = (vp.x - farX) / (vp.x - nearX);
	const farTop = vp.y + (top - vp.y) * k;
	const farBottom = vp.y + (bottom - vp.y) * k;
	const near = [
		[nearX, top],
		[nearX, bottom],
	];
	const far = [
		[farX, farTop],
		[farX, farBottom],
	];
	// Corners in the order TL, TR, BR, BL, whichever side is the near one.
	const [left, right] = nearX < farX ? [near, far] : [far, near];
	return [left[0], right[0], right[1], left[1]];
}

/* The CSS transform that lays a w×h box onto a quad (TL, TR, BR, BL) — the
   projective map from the unit square to the quad (Heckbert), scaled to the
   box. Applied with `transform-origin: 0 0` to a box at the layer's origin. */
function quadMatrix(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
	const dx1 = x1 - x2;
	const dx2 = x3 - x2;
	const dx3 = x0 - x1 + x2 - x3;
	const dy1 = y1 - y2;
	const dy2 = y3 - y2;
	const dy3 = y0 - y1 + y2 - y3;
	const det = dx1 * dy2 - dx2 * dy1;
	const g = (dx3 * dy2 - dx2 * dy3) / det;
	const hh = (dx1 * dy3 - dx3 * dy1) / det;
	const a = x1 - x0 + g * x1;
	const b = x3 - x0 + hh * x3;
	const d = y1 - y0 + g * y1;
	const e = y3 - y0 + hh * y3;
	const m = [
		a / w,
		d / w,
		0,
		g / w,
		b / h,
		e / h,
		0,
		hh / h,
		0,
		0,
		1,
		0,
		x0,
		y0,
		0,
		1,
	];
	return `matrix3d(${m.map((n) => +n.toFixed(8)).join(",")})`;
}

/* A box of the given size, mapped onto a quad of the room. */
const onPlane = (w, h, quad) => ({
	position: "absolute",
	left: 0,
	top: 0,
	width: u(w),
	height: u(h),
	transform: quadMatrix(w, h, quad),
	transformOrigin: "0 0",
});

/* Where each live part hangs. The box sizes are the parts' own, unforeshortened
   sizes; the quads are where the photo puts them. */
const CLOCK = onPlane(306, 306, wallQuad(BACK_WALL_VP, 269, 135, 441, 575));
const TIME = onPlane(306, 112, wallQuad(BACK_WALL_VP, 269, 452, 564, 575));
const CALENDAR = onPlane(300, 324, wallQuad(BACK_WALL_VP, 625, 186, 510, 908));
const WEATHER = onPlane(
	196,
	200,
	// The window wall recedes to the left, so its near edge is the right one.
	wallQuad(WINDOW_WALL_VP, 1622, 176, 384, 1432),
);

const digitsOf = (value, fa) => (fa ? toFa(value) : String(value));

/* The analog face. Pure SVG on a 200-unit box; `size` is any CSS length. */
export function AnalogClock({ now, size = 260, showSeconds = false }) {
	const h = now.getHours() % 12;
	const m = now.getMinutes();
	const s = now.getSeconds();
	const hourAngle = (h + m / 60) * 30;
	const minuteAngle = (m + s / 60) * 6;
	const ticks = Array.from({ length: 12 }, (_, i) => i * 30);
	// Several faces can be on one page (settings and the lock screen), and SVG
	// ids are document-wide.
	const glowId = `clock-glow-${useId().replace(/:/g, "")}`;

	return (
		<svg
			viewBox="0 0 200 200"
			width={size}
			height={size}
			className="block overflow-visible"
			aria-hidden="true"
		>
			<defs>
				<filter id={glowId} x="-40%" y="-40%" width="180%" height="180%">
					<feGaussianBlur stdDeviation="5" result="blur" />
					<feMerge>
						<feMergeNode in="blur" />
						<feMergeNode in="blur" />
						<feMergeNode in="SourceGraphic" />
					</feMerge>
				</filter>
			</defs>
			{/* The backlit wall behind the face. */}
			<circle cx="100" cy="100" r="99" fill="rgba(255,240,220,0.10)" />
			<circle
				cx="100"
				cy="100"
				r="99"
				fill="none"
				stroke="rgba(255,226,180,0.9)"
				strokeWidth="4"
				filter={`url(#${glowId})`}
			/>
			<circle
				cx="100"
				cy="100"
				r="99"
				fill="none"
				stroke="rgba(255,255,255,0.95)"
				strokeWidth="1.6"
			/>
			{ticks.map((angle) => (
				<line
					key={angle}
					x1="100"
					y1={angle % 90 === 0 ? 10 : 14}
					x2="100"
					y2={angle % 90 === 0 ? 30 : 26}
					stroke="rgba(255,255,255,0.95)"
					strokeWidth="1.8"
					strokeLinecap="round"
					transform={`rotate(${angle} 100 100)`}
				/>
			))}
			<g style={{ filter: "drop-shadow(1px 3px 2px rgba(60,30,10,0.45))" }}>
				<path
					d="M100 116 L97.5 100 L100 50 L102.5 100 Z"
					fill="white"
					transform={`rotate(${hourAngle} 100 100)`}
				/>
				<path
					d="M100 118 L98.4 100 L100 24 L101.6 100 Z"
					fill="white"
					transform={`rotate(${minuteAngle} 100 100)`}
				/>
				{showSeconds && (
					<line
						x1="100"
						y1="116"
						x2="100"
						y2="22"
						stroke="#f59e0b"
						strokeWidth="1"
						strokeLinecap="round"
						transform={`rotate(${s * 6} 100 100)`}
					/>
				)}
				<circle cx="100" cy="100" r="4" fill="white" />
				<circle cx="100" cy="100" r="1.6" fill="#57534e" />
			</g>
		</svg>
	);
}

/* The month card. Only this month's days are drawn — the neighbours' days in
   the leading and trailing cells stay blank, as in the design — and a trailing
   row that is all next month is dropped. */
function Calendar({ now, fa }) {
	const today = toJalali(now);
	// Keyed on the month as primitives: `today` is a new object every tick.
	const year = today?.year;
	const month = today?.month;
	const cells = useMemo(
		() => (year ? jalaliMonthGrid(year, month) : []),
		[year, month],
	);
	if (!today) return null;
	const rows = [];
	for (let i = 0; i < cells.length; i += 7) {
		const row = cells.slice(i, i + 7);
		if (row.some((cell) => cell.inMonth)) rows.push(row);
	}
	const title = `${JALALI_MONTHS[today.month - 1]} ${today.year}`;

	return (
		<div
			className="flex flex-col text-white"
			style={{
				...GLASS,
				...CALENDAR,
				borderRadius: u(26),
				padding: `${u(26)} ${u(22)} ${u(18)}`,
			}}
		>
			<p
				className="font-bold [text-shadow:0_1px_8px_rgba(90,50,20,0.55)]"
				style={{ fontSize: u(23), lineHeight: 1.2, marginBottom: u(10) }}
			>
				{fa ? toFa(title) : title}
			</p>
			<div
				className="grid flex-1 grid-cols-7 content-between text-center [text-shadow:0_1px_6px_rgba(90,50,20,0.6)]"
				style={{ rowGap: u(4) }}
			>
				{JALALI_WEEKDAYS.map((day) => (
					<span
						key={day}
						className="font-semibold text-white/90"
						style={{ fontSize: u(16) }}
					>
						{day}
					</span>
				))}
				{rows.flat().map((cell) => {
					const isToday = cell.inMonth && cell.day === today.day;
					return (
						<span
							key={cell.ts}
							className="flex items-center justify-center"
							aria-current={isToday ? "date" : undefined}
						>
							{cell.inMonth && (
								<span
									className={`flex items-center justify-center rounded-full ${
										isToday
											? "bg-blue-500 font-bold text-white shadow-[0_0_12px_rgba(59,130,246,0.75)]"
											: "font-semibold text-white"
									}`}
									style={{ width: u(32), height: u(32), fontSize: u(18) }}
								>
									{digitsOf(cell.day, fa)}
								</span>
							)}
						</span>
					);
				})}
			</div>
		</div>
	);
}

/* The weather card, hung on the window glass to the left of the tower. */
function Weather({ weather, fa }) {
	const today = weather?.days?.find((day) => day.isToday);
	const range = today
		? `H:${Math.round(today.max)}° L:${Math.round(today.min)}°`
		: "";
	return (
		<div
			className="flex flex-col text-white [text-shadow:0_1px_8px_rgba(60,30,10,0.55)]"
			style={{
				...GLASS,
				// Darker than the wall cards: this one sits on bright sky, where white
				// glass would wash the text out.
				backgroundColor: "rgba(120,80,45,0.22)",
				backdropFilter: "blur(14px) saturate(140%)",
				WebkitBackdropFilter: "blur(14px) saturate(140%)",
				...WEATHER,
				borderRadius: u(24),
				padding: `${u(20)} ${u(18)}`,
				gap: u(6),
			}}
		>
			{weather ? (
				<>
					<div className="flex items-center" style={{ gap: u(10) }} dir="ltr">
						<span style={{ width: u(46), height: u(46) }} className="shrink-0">
							<WeatherGlyph
								icon={weather.icon}
								className="h-full w-full text-amber-300 drop-shadow-[0_0_10px_rgba(251,191,36,0.8)]"
							/>
						</span>
						<span
							className="font-semibold leading-none"
							style={{ fontSize: u(44) }}
						>
							{digitsOf(weather.temperature, fa)}
							<span className="align-top" style={{ fontSize: u(18) }}>
								°C
							</span>
						</span>
					</div>
					<p
						className="font-semibold"
						style={{ fontSize: u(22), marginTop: u(6) }}
					>
						{weather.city}
					</p>
					<p className="font-medium text-white" style={{ fontSize: u(14) }}>
						{weather.label}
						{range && (
							<>
								{" · "}
								<span dir="ltr">{fa ? toFa(range) : range}</span>
							</>
						)}
					</p>
				</>
			) : (
				<p className="m-auto text-white/80" style={{ fontSize: u(13) }}>
					در حال دریافت…
				</p>
			)}
		</div>
	);
}

/* Where the scene's content sits in the photo, from the clock's left edge to
   the weather card's right edge. The framing keeps this span on screen. */
const SPAN_LEFT = 250;
const SPAN_RIGHT = 1640;

/* The stage's size and offset, in CSS so they track the viewport with no
   resize listener. Plain `cover` would cut the clock or the weather card off a
   4:3 or portrait screen, so the photo covers the screen only while the
   content span still fits across it; past that it is shrunk to the span, and
   the bands left above and below show a blurred copy of the same photo.
   Horizontally it is centred on the span, not the photo, and never slides far
   enough to show an edge. */
const RATIO = IMG_W / IMG_H;
const SPAN_SHARE = (SPAN_RIGHT - SPAN_LEFT) / IMG_W;
const SPAN_CENTRE = (SPAN_LEFT + SPAN_RIGHT) / 2 / IMG_W;
const STAGE_WIDTH = `max(100vw, min(calc(100vh * ${RATIO}), calc(100vw / ${SPAN_SHARE})))`;
const STAGE_STYLE = {
	"--stage-w": STAGE_WIDTH,
	width: "var(--stage-w)",
	height: `calc(var(--stage-w) / ${RATIO})`,
	left: `clamp(calc(100vw - var(--stage-w)), calc(50vw - var(--stage-w) * ${SPAN_CENTRE}), 0px)`,
	top: `calc(50vh - var(--stage-w) / ${RATIO * 2})`,
};
/* The photo only gets bands — and so only needs its edges melted into them —
   on a screen narrower than the content span's own aspect. */
const STAGE_CSS = `@media (max-aspect-ratio: ${SPAN_RIGHT - SPAN_LEFT}/${IMG_H}) {
	.modern-lock-stage {
		mask-image: linear-gradient(transparent, black 7%, black 93%, transparent);
		-webkit-mask-image: linear-gradient(transparent, black 7%, black 93%, transparent);
	}
}`;

/* The stage's width over the photo's, kept current by observing the stage:
   the layer of live parts is laid out in photo pixels and scaled by this. */
function useStageScale(ref) {
	const [scale, setScale] = useState(0);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return undefined;
		const measure = () => setScale(el.clientWidth / IMG_W);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return scale;
}

export default function ModernLock({ settings, data }) {
	const stageRef = useRef(null);
	const scale = useStageScale(stageRef);
	const now = data.now instanceof Date ? data.now : new Date(data.now);
	const fa = settings.faDigits !== false;
	const showWeather = settings.showWeather !== false;
	const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
	const jalali = toJalali(now);
	const date = jalali
		? `${weekdayFa(now)}، ${jalali.day} ${JALALI_MONTHS[jalali.month - 1]} ${jalali.year}`
		: "";

	return (
		/* The stage is the photo, placed by `STAGE_STYLE`; the live parts sit on
		   a photo-sized layer scaled to it. */
		<div className="absolute inset-0 overflow-hidden bg-[#e8d5bf]">
			<style>{STAGE_CSS}</style>
			<div
				className="absolute -inset-10"
				style={{
					background: `url("${MODERN_LOCK_IMAGE}") center / cover`,
					filter: "blur(28px) saturate(110%)",
				}}
				aria-hidden="true"
			/>
			<div
				ref={stageRef}
				className="modern-lock-stage absolute select-none"
				style={{
					...STAGE_STYLE,
					background: `url("${MODERN_LOCK_IMAGE}") center / 100% 100% no-repeat`,
				}}
			>
				<div
					className="absolute left-0 top-0"
					style={{
						width: u(IMG_W),
						height: u(IMG_H),
						transform: `scale(${scale})`,
						transformOrigin: "0 0",
						// Hidden until measured, so the parts never flash at photo size.
						visibility: scale ? "visible" : "hidden",
					}}
				>
					{/* Clock on the wall. */}
					<div style={CLOCK}>
						<AnalogClock now={now} size="100%" />
					</div>
					<div
						className="flex flex-col items-center justify-center text-center text-white [text-shadow:0_2px_14px_rgba(90,50,20,0.35)]"
						style={TIME}
					>
						<time
							className="block font-semibold leading-none"
							style={{ fontSize: u(64) }}
							dir="ltr"
						>
							{digitsOf(time, fa)}
						</time>
						<p
							className="font-medium"
							style={{ fontSize: u(18), marginTop: u(14) }}
						>
							{fa ? toFa(date) : date}
						</p>
					</div>

					<Calendar now={now} fa={fa} />
					{showWeather && <Weather weather={data.weather} fa={fa} />}

					{/* The dock is part of the photo; these are its keys. */}
					{DOCK.map((app) => (
						<a
							key={app.label}
							href={app.url}
							title={app.label}
							target="_self"
							rel="noreferrer"
							className="absolute rounded-[22%] transition hover:bg-white/20 hover:shadow-[0_0_0_2px_rgba(255,255,255,0.7),0_0_24px_rgba(255,220,170,0.8)] focus-visible:shadow-[0_0_0_2px_white]"
							style={{
								left: u(app.x - 36),
								top: u(app.y - 36),
								width: u(72),
								height: u(72),
							}}
						>
							<span className="sr-only">{app.label}</span>
						</a>
					))}
				</div>
			</div>
		</div>
	);
}
