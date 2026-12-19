import { getIntlLocale, getLocale, localizeDigits, t } from "../i18n/index.js";

/** Persian digits when the UI is in Persian; Latin digits otherwise. */
export const toFa = (value) => localizeDigits(value);

const fmtCache = new Map();
/** Cached Intl formatter; `locale` may carry a `-u-nu-latn` extension. */
function formatter(locale, options) {
	const key = `${locale}|${JSON.stringify(options)}`;
	let fmt = fmtCache.get(key);
	if (!fmt) {
		fmt = new Intl.DateTimeFormat(locale, options);
		fmtCache.set(key, fmt);
	}
	return fmt;
}

/** "Saturday, March 4, 2026" in English; the Persian-calendar long date in Persian. */
export function persianDate(date = new Date()) {
	return formatter(getIntlLocale(), {
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
	}).format(date);
}

// Day + month only ("19 Mehr" in Persian, "Oct 11" in English) for due-date
// chips. In Persian the `-u-nu-latn` twin keeps the Latin-digit setting honest,
// since fa-IR numbers Persian by default.
export function persianDayMonth(date, fa = true) {
	const intl = getIntlLocale();
	const locale = getLocale() === "fa" && !fa ? `${intl}-u-nu-latn` : intl;
	return formatter(locale, { day: "numeric", month: "long" }).format(date);
}

export function timeZoneLabel() {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch {
		return "local";
	}
}

export const pad2 = (n) => String(n).padStart(2, "0");

export function clockParts(date = new Date()) {
	return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function mmss(totalSeconds) {
	const m = Math.floor(Math.max(0, totalSeconds) / 60);
	const s = Math.max(0, totalSeconds) % 60;
	return `${pad2(m)}:${pad2(s)}`;
}

/** "3 minutes ago" style relative labels for the ports panel. */
export function relativeFa(timestamp) {
	if (!timestamp) return "—";
	const diff = Math.round((Date.now() - timestamp) / 1000);
	if (diff < 5) return t("datetime.relative.now");
	if (diff < 60)
		return t("datetime.relative.seconds", { count: diff, n: toFa(diff) });
	if (diff < 3600) {
		const count = Math.floor(diff / 60);
		return t("datetime.relative.minutes", { count, n: toFa(count) });
	}
	const count = Math.floor(diff / 3600);
	return t("datetime.relative.hours", { count, n: toFa(count) });
}

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Full weekday name, for the lock-screen card. */
export const weekdayFa = (date = new Date()) =>
	t(`datetime.weekdays.${WEEKDAY_KEYS[date.getDay()]}`);

/* The four Iranian seasons, each three Jalali months long and in calendar
   order from Farvardin. Derived from the month number, so no date arithmetic is
   needed and the boundary always falls exactly on the 1st. */
const SEASON_KEYS = ["spring", "summer", "autumn", "winter"];

/** Season name for a Jalali month number (1-12). */
export function jalaliSeason(month) {
	const index = Math.floor((Number(month) - 1) / 3);
	return t(`datetime.seasons.${SEASON_KEYS[index] ?? SEASON_KEYS[0]}`);
}

export function greetingFa(date = new Date()) {
	const h = date.getHours();
	if (h < 5) return t("datetime.greeting.night");
	if (h < 12) return t("datetime.greeting.morning");
	if (h < 17) return t("datetime.greeting.noon");
	if (h < 20) return t("datetime.greeting.evening");
	return t("datetime.greeting.night");
}
