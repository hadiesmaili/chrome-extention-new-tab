import { useEffect, useMemo, useState } from "react";
import { useT } from "../i18n/react.jsx";
import {
	cacheLockWallpaperPreview,
	loadLockWallpaper,
	readLockWallpaperPreview,
	removeLockBackdrop,
} from "../lib/lockscreen";
import { LOCK_GRID_GAP, LOCK_GRID_PAD } from "../lib/lockwidgets";
import { wallpaperCss } from "../lib/wallpapers";
import { fetchWeather } from "../lib/weather";
import { cellStyle, WidgetBody, WidgetGrid } from "./LockWidgets";
import { Icons } from "./ui";

/* The weather the lock screen's widgets show, for the lock-screen settings
   given. Shared with the settings previews, so they show the same reading.

   Weather is decoration: a failed lookup leaves the chip out rather than
   showing an error over the clock. lib/weather.js caches, so remounting on
   every new tab does not mean a request every time. */
export function useLockWeather({
	showWeather = true,
	weatherCity = "",
	weatherCoords = null,
} = {}) {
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
	return weather;
}

/* `entering` is false when the tab opens on a state that was already locked:
   the screen is simply there, with no slide. The exit keeps its animation
   either way, since the animation's end is what unmounts the screen. */
export default function LockScreen({
	settings,
	onUnlock,
	onOpenWidgetSettings,
	entering = true,
	exiting,
	onExited,
}) {
	const t = useT();
	/* The cached preview is what the first frame shows: the real wallpaper is a
	   blob in IndexedDB, which cannot be read before this renders, and starting
	   on the bare ground colour would mean the photo popping in afterwards. The
	   full-resolution blob replaces the preview below — same image, so the swap
	   is not visible. */
	const [wallpaperUrl, setWallpaperUrl] = useState(
		() => readLockWallpaperPreview() ?? "",
	);
	const [now, setNow] = useState(() => new Date());

	useEffect(() => {
		let active = true;
		let objectUrl = "";
		loadLockWallpaper()
			.then((blob) => {
				if (!active || !blob) return;
				objectUrl = URL.createObjectURL(blob);
				setWallpaperUrl(objectUrl);
				// Fills the cache for an install whose wallpaper was set before the
				// preview existed; a wallpaper set since already has one.
				if (!readLockWallpaperPreview()) cacheLockWallpaperPreview(blob);
			})
			.catch((error) =>
				console.error("Failed to load lock-screen wallpaper", error),
			);
		return () => {
			active = false;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, []);

	/* This screen is now the thing covering the viewport, so the stand-in that
	   main.jsx painted before React mounted has done its job. */
	useEffect(() => {
		removeLockBackdrop();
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
		showWeather = true,
		weatherCity = "",
		weatherCoords = null,
		widgets = [],
	} = settings.lockScreen ?? {};
	/* The glass settings a widget reads, plus the one app-level setting it needs:
	   `faDigits` decides whether the countdown and the date labels are shown in
	   Persian digits, and it is not a lock-screen setting of its own. */
	const widgetSettings = {
		...(settings.lockScreen ?? {}),
		faDigits: settings.faDigits,
	};

	const weather = useLockWeather({ showWeather, weatherCity, weatherCoords });

	/* What the widgets read but do not own. `now` is a Date, not an epoch: the
	   clock widget formats it, and it is the clock's own tick, so no widget
	   needs a timer of its own. */
	const widgetData = useMemo(() => ({ now, weather }), [now, weather]);

	return (
		<section
			className={`fixed inset-0 z-[100] flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 text-white ${
				exiting ? "lock-exit pointer-events-none" : entering ? "lock-enter" : ""
			}`}
			aria-label={t("lock.screen")}
			// The exit animation is what unmounts this screen: the parent keeps it
			// mounted until this fires. Only the section's own animation counts —
			// the widgets and the aurora layer bubble theirs up here too.
			onAnimationEnd={(event) => {
				if (exiting && event.target === event.currentTarget) onExited?.();
			}}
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
					title={t("lock.unlock")}
					aria-label={t("lock.unlock")}
					onClick={onUnlock}
					// The lock screen owns the whole viewport, so sending focus to the
					// one way out is the intended behaviour here.
					// biome-ignore lint/a11y/noAutofocus: see above
					autoFocus
				>
					<Icons.unlock className="w-4 h-4" />
				</button>
			</header>

			{/* Everything on this screen is a widget now, the clock included, so
			    there is one layer rather than a card with a grid over it. The
			    layer ignores the pointer, which keeps the unlock button underneath
			    reachable; each widget takes the pointer back for itself. The top
			    row is kept clear of that button by the padding.

			    That gap and inset come from `LOCK_GRID_*` rather than from classes of
			    their own: the settings preview scales those same numbers by its own
			    factor, which is what makes it an exact model of this screen instead of
			    a layout that merely resembles it. */}
			{widgets.length > 0 && (
				<WidgetGrid
					className="pointer-events-none absolute inset-0 z-20"
					style={{
						gap: LOCK_GRID_GAP,
						paddingTop: LOCK_GRID_PAD.top,
						paddingBottom: LOCK_GRID_PAD.bottom,
						paddingInline: LOCK_GRID_PAD.inline,
						gridAutoRows: "minmax(0, 1fr)",
					}}
				>
					{widgets.map((widget) => (
						<div
							key={widget.id}
							className="pointer-events-auto min-w-0"
							style={cellStyle(widget)}
						>
							<WidgetBody
								widget={widget}
								settings={widgetSettings}
								data={widgetData}
								onOpenSettings={onOpenWidgetSettings}
							/>
						</div>
					))}
				</WidgetGrid>
			)}
		</section>
	);
}
