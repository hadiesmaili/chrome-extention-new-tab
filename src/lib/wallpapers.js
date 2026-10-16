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
		id: "aurora",
		label: "شفق",
		kind: "gradient",
		css: "radial-gradient(circle at 15% 85%, #7c3aed 0, transparent 45%), radial-gradient(circle at 85% 15%, #06b6d4 0, transparent 45%), linear-gradient(160deg, #1e1b4b, #0f172a)",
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
	{ id: "slate", label: "سنگی", kind: "solid", css: "#1e293b" },
	{ id: "ink", label: "جوهری", kind: "solid", css: "#0f172a" },
	{ id: "plum", label: "بادمجانی", kind: "solid", css: "#3b0764" },
	{ id: "pine", label: "کاج", kind: "solid", css: "#064e3b" },
];

export const DEFAULT_WALLPAPER = WALLPAPER_PRESETS[0].id;

export function wallpaperCss(id) {
	const preset = WALLPAPER_PRESETS.find((item) => item.id === id);
	return (preset ?? WALLPAPER_PRESETS[0]).css;
}

export function isWallpaperPreset(id) {
	return WALLPAPER_PRESETS.some((item) => item.id === id);
}
