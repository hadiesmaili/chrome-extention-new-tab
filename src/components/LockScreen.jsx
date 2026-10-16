import { useEffect, useState } from "react";
import { clockParts, toFa } from "../lib/datetime";
import { loadLockWallpaper } from "../lib/lockscreen";
import { wallpaperCss } from "../lib/wallpapers";
import { Icons } from "./ui";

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
	} = settings.lockScreen ?? {};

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
				{/* <p className="text-sm font-medium tracking-wide text-white/75">DevTab</p> */}
				<time className="mt-3 block text-8xl sm:text-8xl">
					{toFa(clockParts(now).slice(0, 5))}
				</time>
				<p className="mt-2 text-sm text-white/80">
					{now.toLocaleDateString("fa-IR", {
						weekday: "long",
						year: "numeric",
						month: "long",
						day: "numeric",
					})}
				</p>
				{/* <p className="mt-4 text-[10px] text-white/55">
          این قفل برای پوشاندن صفحه است و جایگزین قفل امنیتی سیستم‌عامل نیست.
        </p> */}
			</div>
		</section>
	);
}
