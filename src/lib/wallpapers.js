/* The built-in lock-screen backgrounds. A preset is just a CSS `background`
   value, so it costs nothing to store — only the id lives in settings, while a
   user-supplied photo stays a Blob in IndexedDB (see lib/lockscreen.js).

   `DEFAULT_WALLPAPER` is the gradient the lock screen has always fallen back
   to, kept first so an install that never picked anything looks unchanged. */

export const WALLPAPER_PRESETS = [
	{
		id: "midnight",
		label: "نیمه‌شب",
		kind: "gradient",
		css: "radial-gradient(circle at 20% 20%, #2563eb 0, transparent 42%), radial-gradient(circle at 80% 80%, #0f766e 0, transparent 38%), linear-gradient(135deg, #111827, #020617)",
	},
	{
		id: "ember",
		label: "اخگر",
		kind: "gradient",
		css: "radial-gradient(circle at 25% 25%, #f97316 0, transparent 44%), radial-gradient(circle at 75% 80%, #be123c 0, transparent 42%), linear-gradient(135deg, #27150f, #0c0a09)",
	},
	{
		id: "moss",
		label: "خزه",
		kind: "gradient",
		css: "radial-gradient(circle at 80% 20%, #22c55e 0, transparent 40%), radial-gradient(circle at 20% 90%, #0d9488 0, transparent 45%), linear-gradient(145deg, #0f1f1a, #04120d)",
	},
	{
		id: "aurora",
		label: "شفق",
		kind: "gradient",
		css: "radial-gradient(circle at 15% 25%, #34d399 0, transparent 40%), radial-gradient(circle at 70% 15%, #22d3ee 0, transparent 38%), radial-gradient(circle at 85% 85%, #a855f7 0, transparent 42%), linear-gradient(150deg, #0b1b2b, #061016)",
	},
	{
		id: "dusk",
		label: "گرگ‌ومیش",
		kind: "gradient",
		css: "radial-gradient(circle at 20% 85%, #f59e0b 0, transparent 40%), radial-gradient(circle at 60% 55%, #ec4899 0, transparent 38%), radial-gradient(circle at 85% 15%, #6366f1 0, transparent 44%), linear-gradient(160deg, #1b1033, #0a0613)",
	},
	{
		id: "lagoon",
		label: "تالاب",
		kind: "gradient",
		css: "radial-gradient(circle at 25% 20%, #38bdf8 0, transparent 42%), radial-gradient(circle at 80% 35%, #2dd4bf 0, transparent 38%), radial-gradient(circle at 50% 95%, #4f46e5 0, transparent 46%), linear-gradient(135deg, #082032, #030b12)",
	},
	{
		id: "orchid",
		label: "ارکیده",
		kind: "gradient",
		css: "radial-gradient(circle at 80% 20%, #c084fc 0, transparent 40%), radial-gradient(circle at 20% 40%, #f472b6 0, transparent 38%), radial-gradient(circle at 55% 90%, #7c3aed 0, transparent 44%), linear-gradient(140deg, #1a1026, #090510)",
	},
	{
		id: "sandstone",
		label: "ماسه‌سنگ",
		kind: "gradient",
		css: "radial-gradient(circle at 20% 20%, #fbbf24 0, transparent 40%), radial-gradient(circle at 75% 30%, #fb7185 0, transparent 36%), radial-gradient(circle at 60% 90%, #b45309 0, transparent 44%), linear-gradient(150deg, #24150c, #0d0704)",
	},
	{
		id: "nebula",
		label: "سحابی",
		kind: "gradient",
		css: "radial-gradient(circle at 30% 15%, #818cf8 0, transparent 38%), radial-gradient(circle at 85% 45%, #e879f9 0, transparent 36%), radial-gradient(circle at 15% 80%, #06b6d4 0, transparent 40%), linear-gradient(135deg, #150f2b, #05030d)",
	},
	/* The former flat colours, kept under the same ids so an existing choice
	   survives — now a soft two-stop ramp of the same hue instead of one tone. */
	{
		id: "slate",
		label: "سنگی",
		kind: "gradient",
		css: "linear-gradient(160deg, #334155 0%, #1e293b 55%, #111827 100%)",
	},
	{
		id: "ink",
		label: "جوهری",
		kind: "gradient",
		css: "linear-gradient(160deg, #1e293b 0%, #0f172a 55%, #020617 100%)",
	},
	{
		id: "pine",
		label: "کاج",
		kind: "gradient",
		css: "linear-gradient(160deg, #0f766e 0%, #064e3b 55%, #022c22 100%)",
	},
	{
		id: "ash",
		label: "خاکستر",
		kind: "gradient",
		css: "linear-gradient(160deg, #6b7280 0%, #4b5563 55%, #27303f 100%)",
	},
	{
		id: "clay",
		label: "رس",
		kind: "gradient",
		css: "linear-gradient(160deg, #9a6a4f 0%, #6b4430 55%, #362117 100%)",
	},
	{
		id: "plum",
		label: "آلو",
		kind: "gradient",
		css: "linear-gradient(160deg, #6d28d9 0%, #4c1d95 55%, #2a1065 100%)",
	},
];

export const DEFAULT_WALLPAPER = WALLPAPER_PRESETS[0].id;

export function wallpaperCss(id) {
	const preset = WALLPAPER_PRESETS.find((item) => item.id === id);
	return (preset ?? WALLPAPER_PRESETS[0]).css;
}

export function isWallpaperPreset(id) {
	return WALLPAPER_PRESETS.some((item) => item.id === id);
}
