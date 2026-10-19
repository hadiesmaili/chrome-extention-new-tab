import { useEffect, useState } from "react";
import { clockParts, jalaliSeason, toFa, weekdayFa } from "../lib/datetime";
import { JALALI_MONTHS, toJalali } from "../lib/jalali";
import { loadLockWallpaper } from "../lib/lockscreen";
import { wallpaperCss } from "../lib/wallpapers";
import { fetchWeather } from "../lib/weather";
import { Icons } from "./ui";
import WeatherGlyph from "./WeatherGlyph";

export default function LockScreen({ settings, onUnlock }) {
	const [wallpaperUrl, setWallpaperUrl] = useState("");
	const [now, setNow] = useState(() => new Date());

	useEffect(() => {
		let active = true;
		let objectUrl = "";
		loadLockWallpaper()
			.then((blob) => {
				if (!active || !blob) return;
				objectUrl = URL.createObjectURL(blob);
				setWallpaperUrl(objectUrl);
			})
			.catch((error) =>
				console.error("Failed to load lock-screen wallpaper", error),
			);
		return () => {
			active = false;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, []);

	useEffect(() => {
		const timer = window.setInterval(() => setNow(new Date()), 1000);
		return () => window.clearInterval(timer);
	}, []);

	// The app reserves a scrollbar gutter on <html>; this screen is `fixed` and
	// covers that gutter too, so the header is nudged over by the same amount to
	// keep the unlock button exactly where the lock button was.
	const [gutter, setGutter] = useState(0);
	useEffect(() => {
		const measure = () =>
			setGutter(
				Math.max(0, window.innerWidth - document.documentElement.clientWidth),
			);
		measure();
		window.addEventListener("resize", measure);
		return () => window.removeEventListener("resize", measure);
	}, []);

	const {
		wallpaper,
		wallpaperOpacity = 100,
		wallpaperBlur = 0,
		glassOpacity = 18,
		glassBlur = 24,
		showWeather = true,
		weatherCity = "",
		weatherCoords = null,
	} = settings.lockScreen ?? {};

	/* Weather is decoration: a failed lookup leaves the chip out rather than
	   showing an error over the clock. lib/weather.js caches, so remounting on
	   every new tab does not mean a request every time. */
	const [weather, setWeather] = useState(null);
	// Depended on as primitives: `weatherCoords` is a fresh object on every
	// store read, which as a dependency would refetch on every render.
	const lat = weatherCoords?.lat;
	const lon = weatherCoords?.lon;
	useEffect(() => {
		// Cleared up front so a stale city's reading never outlives a change.
		setWeather(null);
		if (!showWeather) return;
		const controller = new AbortController();
		fetchWeather({ name: weatherCity, lat, lon }, { signal: controller.signal })
			.then(setWeather)
			.catch((error) => {
				if (error.name !== "AbortError")
					console.error("Unable to load the lock-screen weather", error);
			});
		return () => controller.abort();
	}, [showWeather, weatherCity, lat, lon]);

	const jalali = toJalali(now);
	const season = jalali ? jalaliSeason(jalali.month) : "";
	const dateLine = jalali
		? toFa(`${jalali.day} ${JALALI_MONTHS[jalali.month - 1]} ${jalali.year}`)
		: "";

	return (
		<section
			className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 text-white"
			aria-label="صفحهٔ قفل"
		>
			<div
				className="absolute inset-0 scale-105 bg-cover bg-center transition-all duration-500"
				style={{
					// A user photo wins over the preset; `background` carries both, since
					// a solid preset is a plain colour rather than an image.
					background: wallpaperUrl
						? `url("${wallpaperUrl}") center / cover`
						: wallpaperCss(wallpaper),
					opacity: wallpaperOpacity / 100,
					filter: `blur(${wallpaperBlur}px)`,
				}}
			/>
			<div className="absolute inset-0 bg-slate-950/20" />

			{/* The unlock control sits exactly where the app header's lock button is,
          so the two swap in place as the screen locks and unlocks. The app row
          is as tall as its tab rail (h-11 buttons inside a p-1 bordered pill),
          which centres the 36px button lower than this header would on its own
          — so that height is restated here rather than inferred from content. */}
			<header
				className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-8"
				style={{ marginInlineStart: `${gutter}px` }}
			>
				<span className="h-[54px]" aria-hidden="true" />
				<button
					type="button"
					className="w-9 h-9 rounded-full bg-white/15 border border-white/25 flex items-center justify-center text-white/90 hover:text-white hover:border-white/60 transition backdrop-blur-md"
					title="بازگشت به برنامه"
					aria-label="بازگشت به برنامه"
					onClick={onUnlock}
					// The lock screen owns the whole viewport, so sending focus to the
					// one way out is the intended behaviour here.
					// biome-ignore lint/a11y/noAutofocus: see above
					autoFocus
				>
					<Icons.unlock className="w-4 h-4" />
				</button>
			</header>

			<div
				className="relative z-10 w-[min(92vw,32rem)] rounded-[2rem] border border-white/25 px-8 py-10 text-center shadow-2xl backdrop-saturate-150 sm:px-14 sm:py-12"
				style={{
					backgroundColor: `rgba(255,255,255,${glassOpacity / 100})`,
					backdropFilter: `blur(${glassBlur}px)`,
					WebkitBackdropFilter: `blur(${glassBlur}px)`,
				}}
			>
				<span className="inline-flex items-center gap-2 rounded-full bg-white/25 px-3.5 py-1 outline outline-1 -outline-offset-1 outline-white/40">
					<span className="text-xs font-semibold leading-4 text-white/90">
						تقویم خورشیدی
					</span>
					<Icons.calendar className="h-3.5 w-3.5 text-white/75" />
				</span>

				<time className="mt-4 block text-8xl font-black leading-[0.95] text-white [text-shadow:0_4px_20px_rgba(0,0,0,0.25)]">
					{toFa(clockParts(now).slice(0, 5))}
				</time>

				{/* Weekday, date and season read right-to-left as one line; the season
            sits in its own pill at the end, as in the design. */}
				<p className="mt-4 flex flex-wrap items-center justify-center gap-2">
					<span className="text-lg font-bold leading-7 text-white">
						{weekdayFa(now)}،
					</span>
					<span className="text-lg font-medium leading-7 text-white/90">
						{dateLine}
					</span>
					<span className="rounded-md bg-white/25 px-2 py-0.5 text-xs font-medium leading-4 text-white/80 outline outline-1 -outline-offset-1 outline-white/20">
						{season}
					</span>
				</p>
				<span
					className="mx-auto mt-3 block h-px w-48 --bg-white/30"
					aria-hidden="true"
				/>
				{weather && (
					<p className="mt-4 inline-flex items-center gap-2.5 rounded-full bg-white/20 px-4 py-1.5 shadow-sm outline outline-1 -outline-offset-1 outline-white/30 backdrop-blur-[6px]">
						<WeatherGlyph
							icon={weather.icon}
							className="h-5 w-5 text-amber-200"
						/>
						<span className="text-sm font-bold leading-5 text-white">
							{toFa(weather.temperature)}°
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
			</div>
		</section>
	);
}
