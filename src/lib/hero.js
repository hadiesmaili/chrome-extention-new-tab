/*
 * The dashboard's hero card: what it shows (date chip, clock, greeting, quote,
 * weather) and how its aurora backdrop looks — how many colour blobs drift
 * behind it, their colours, how fast they move and how soft they are. Pure
 * data so the settings panel, the dashboard and the tests share one model.
 */

export const HERO_SPEED = { min: 4, max: 60 }; // seconds per drift loop
export const HERO_BLUR = { min: 0, max: 60 }; // px
export const HERO_INTENSITY = { min: 5, max: 60 }; // blob opacity, percent
export const HERO_BLOBS = { min: 0, max: 6 };

/** Colours offered when a blob is added; cycled by index. */
export const HERO_PALETTE = [
	"#10b981",
	"#06b6d4",
	"#f59e0b",
	"#8b5cf6",
	"#ec4899",
	"#3b82f6",
];

/** Which parts of the hero are shown; every switch defaults to on. */
export const HERO_PARTS = [
	{ key: "showDate", label: "تاریخ", hint: "نشان تاریخ شمسی بالای ساعت" },
	{ key: "showClock", label: "ساعت", hint: "ساعت بزرگ وسط کارت" },
	{ key: "showGreeting", label: "خوش‌آمد", hint: "سلام با نام نمایشی" },
	{ key: "showQuote", label: "سخن بزرگان", hint: "یک جمله یا بیت در هر تب" },
	{ key: "showWeather", label: "آب‌وهوا", hint: "دمای فعلی پایین کارت" },
	{
		key: "showForecast",
		label: "پیش‌بینی روزها",
		hint: "دیروز، امروز و سه روز بعد زیر دمای فعلی",
	},
	{
		key: "animate",
		label: "حرکت پس‌زمینه",
		hint: "خاموش، گرادیانت‌ها ثابت می‌مانند",
	},
];

/** What every install looked like before the hero became configurable. */
export const defaultHero = () => ({
	showDate: true,
	showClock: true,
	showGreeting: true,
	showQuote: true,
	showWeather: true,
	showForecast: true,
	animate: true,
	speed: 12,
	blur: 28,
	intensity: 25,
	colors: ["#10b981", "#06b6d4", "#f59e0b"],
});

const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (value, { min, max }, fallback) => {
	const n = Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, Math.round(n)));
};

/**
 * Repairs a stored hero config: missing or malformed fields fall back to the
 * defaults, numbers are clamped, bad colours dropped and the list capped.
 */
export function normalizeHero(raw) {
	const base = defaultHero();
	if (!raw || typeof raw !== "object") return base;
	const out = { ...base };
	for (const { key } of HERO_PARTS)
		if (typeof raw[key] === "boolean") out[key] = raw[key];
	out.speed = clamp(raw.speed, HERO_SPEED, base.speed);
	out.blur = clamp(raw.blur, HERO_BLUR, base.blur);
	out.intensity = clamp(raw.intensity, HERO_INTENSITY, base.intensity);
	if (Array.isArray(raw.colors))
		out.colors = raw.colors
			.filter((c) => typeof c === "string" && HEX.test(c))
			.map((c) => c.toLowerCase())
			.slice(0, HERO_BLOBS.max);
	return out;
}

/** Appends a blob with the next palette colour; no-op at the cap. */
export function addHeroBlob(hero) {
	if (hero.colors.length >= HERO_BLOBS.max) return hero;
	const color = HERO_PALETTE[hero.colors.length % HERO_PALETTE.length];
	return { ...hero, colors: [...hero.colors, color] };
}

export const removeHeroBlob = (hero, index) => ({
	...hero,
	colors: hero.colors.filter((_, i) => i !== index),
});

export function setHeroBlob(hero, index, color) {
	if (!HEX.test(color)) return hero;
	const colors = [...hero.colors];
	colors[index] = color.toLowerCase();
	return { ...hero, colors };
}

/*
 * Where blob `i` of `n` sits and how it moves. Spread on a loose ring so any
 * count fills the card; each gets its own loop length and phase so the mix
 * never repeats in step.
 */
export function blobLayout(i, n, speed) {
	const angle = (i / Math.max(n, 1)) * Math.PI * 2 + 0.6;
	return {
		left: 50 + Math.cos(angle) * 28,
		top: 50 + Math.sin(angle) * 26,
		duration: speed * (0.8 + ((i * 37) % 10) / 20),
		delay: -speed * (i / Math.max(n, 1)),
		reverse: i % 2 === 1,
	};
}
