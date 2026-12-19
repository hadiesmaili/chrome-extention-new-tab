/* The built-in lock-screen backgrounds. A preset is just a CSS `background`
   value, so it costs nothing to store — only the id lives in settings, while a
   user-supplied photo stays a Blob in IndexedDB (see lib/lockscreen.js).

   `DEFAULT_WALLPAPER` is the gradient the lock screen has always fallen back
   to, kept first so an install that never picked anything looks unchanged.

   Each colour blob fades over three stops — full colour, a half-strength
   midpoint, then transparent — and reaches further than its old single ramp
   did. A two-stop `colour 0, transparent N%` ramp has a visible edge where it
   lands; the midpoint plus the wider reach spreads that edge out, so the blobs
   read as blurred without any `filter`, which would also soften the widget
   drawn over them. */

import { t } from "../i18n/index.js";

export const WALLPAPER_PRESETS = [
	{
		id: "midnight",
		get label() {
			return t("lock.wallpapers.midnight");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 20% 20%, #2563eb 0, rgba(37,99,235,.45) 34%, transparent 72%), radial-gradient(circle at 80% 80%, #0f766e 0, rgba(15,118,110,.45) 30%, transparent 68%), linear-gradient(135deg, #111827, #020617)",
	},
	{
		id: "ember",
		get label() {
			return t("lock.wallpapers.ember");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 25% 25%, #f97316 0, rgba(249,115,22,.45) 36%, transparent 74%), radial-gradient(circle at 75% 80%, #be123c 0, rgba(190,18,60,.45) 34%, transparent 72%), linear-gradient(135deg, #27150f, #0c0a09)",
	},
	{
		id: "moss",
		get label() {
			return t("lock.wallpapers.moss");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 80% 20%, #22c55e 0, rgba(34,197,94,.45) 32%, transparent 70%), radial-gradient(circle at 20% 90%, #0d9488 0, rgba(13,148,136,.45) 36%, transparent 75%), linear-gradient(145deg, #0f1f1a, #04120d)",
	},
	{
		id: "aurora",
		get label() {
			return t("lock.wallpapers.aurora");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 15% 25%, #34d399 0, rgba(52,211,153,.42) 32%, transparent 70%), radial-gradient(circle at 70% 15%, #22d3ee 0, rgba(34,211,238,.42) 30%, transparent 68%), radial-gradient(circle at 85% 85%, #a855f7 0, rgba(168,85,247,.42) 34%, transparent 72%), linear-gradient(150deg, #0b1b2b, #061016)",
	},
	{
		id: "dusk",
		get label() {
			return t("lock.wallpapers.dusk");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 20% 85%, #f59e0b 0, rgba(245,158,11,.42) 32%, transparent 70%), radial-gradient(circle at 60% 55%, #ec4899 0, rgba(236,72,153,.42) 30%, transparent 68%), radial-gradient(circle at 85% 15%, #6366f1 0, rgba(99,102,241,.42) 36%, transparent 74%), linear-gradient(160deg, #1b1033, #0a0613)",
	},
	{
		id: "lagoon",
		get label() {
			return t("lock.wallpapers.lagoon");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 25% 20%, #38bdf8 0, rgba(56,189,248,.42) 34%, transparent 72%), radial-gradient(circle at 80% 35%, #2dd4bf 0, rgba(45,212,191,.42) 30%, transparent 68%), radial-gradient(circle at 50% 95%, #4f46e5 0, rgba(79,70,229,.42) 38%, transparent 76%), linear-gradient(135deg, #082032, #030b12)",
	},
	{
		id: "orchid",
		get label() {
			return t("lock.wallpapers.orchid");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 80% 20%, #c084fc 0, rgba(192,132,252,.42) 32%, transparent 70%), radial-gradient(circle at 20% 40%, #f472b6 0, rgba(244,114,182,.42) 30%, transparent 68%), radial-gradient(circle at 55% 90%, #7c3aed 0, rgba(124,58,237,.42) 36%, transparent 74%), linear-gradient(140deg, #1a1026, #090510)",
	},
	{
		id: "sandstone",
		get label() {
			return t("lock.wallpapers.sandstone");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 20% 20%, #fbbf24 0, rgba(251,191,36,.42) 32%, transparent 70%), radial-gradient(circle at 75% 30%, #fb7185 0, rgba(251,113,133,.42) 28%, transparent 66%), radial-gradient(circle at 60% 90%, #b45309 0, rgba(180,83,9,.42) 36%, transparent 74%), linear-gradient(150deg, #24150c, #0d0704)",
	},
	{
		id: "nebula",
		get label() {
			return t("lock.wallpapers.nebula");
		},
		kind: "gradient",
		css: "radial-gradient(circle at 30% 15%, #818cf8 0, rgba(129,140,248,.42) 30%, transparent 68%), radial-gradient(circle at 85% 45%, #e879f9 0, rgba(232,121,249,.42) 28%, transparent 66%), radial-gradient(circle at 15% 80%, #06b6d4 0, rgba(6,182,212,.42) 32%, transparent 70%), linear-gradient(135deg, #150f2b, #05030d)",
	},
	/* The former flat colours, kept under the same ids so an existing choice
	   survives — now a soft two-stop ramp of the same hue instead of one tone. */
	{
		id: "slate",
		get label() {
			return t("lock.wallpapers.slate");
		},
		kind: "gradient",
		css: "linear-gradient(160deg, #334155 0%, #1e293b 55%, #111827 100%)",
	},
	{
		id: "ink",
		get label() {
			return t("lock.wallpapers.ink");
		},
		kind: "gradient",
		css: "linear-gradient(160deg, #1e293b 0%, #0f172a 55%, #020617 100%)",
	},
	{
		id: "pine",
		get label() {
			return t("lock.wallpapers.pine");
		},
		kind: "gradient",
		css: "linear-gradient(160deg, #0f766e 0%, #064e3b 55%, #022c22 100%)",
	},
	{
		id: "ash",
		get label() {
			return t("lock.wallpapers.ash");
		},
		kind: "gradient",
		css: "linear-gradient(160deg, #6b7280 0%, #4b5563 55%, #27303f 100%)",
	},
	{
		id: "clay",
		get label() {
			return t("lock.wallpapers.clay");
		},
		kind: "gradient",
		css: "linear-gradient(160deg, #9a6a4f 0%, #6b4430 55%, #362117 100%)",
	},
	{
		id: "plum",
		get label() {
			return t("lock.wallpapers.plum");
		},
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
