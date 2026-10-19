const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export const toFa = (value) =>
	String(value).replace(/\d/g, (d) => FA_DIGITS[+d]);

const persianFmt = new Intl.DateTimeFormat("fa-IR", {
	weekday: "long",
	day: "numeric",
	month: "long",
	year: "numeric",
});

export function persianDate(date = new Date()) {
	return persianFmt.format(date);
}

// Day + month only ("۱۹ مهر") for due-date chips. The `-u-nu-latn` twin keeps
// the Latin-digit setting honest, since fa-IR numbers Persian by default.
const dayMonthFa = new Intl.DateTimeFormat("fa-IR", {
	day: "numeric",
	month: "long",
});
const dayMonthLatn = new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
	day: "numeric",
	month: "long",
});

export function persianDayMonth(date, fa = true) {
	return (fa ? dayMonthFa : dayMonthLatn).format(date);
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

/** "۳ دقیقه پیش" style relative labels for the ports panel. */
export function relativeFa(timestamp) {
	if (!timestamp) return "—";
	const diff = Math.round((Date.now() - timestamp) / 1000);
	if (diff < 5) return "همین الان";
	if (diff < 60) return `${toFa(diff)} ثانیه پیش`;
	if (diff < 3600) return `${toFa(Math.floor(diff / 60))} دقیقه پیش`;
	return `${toFa(Math.floor(diff / 3600))} ساعت پیش`;
}

/** Full Saturday-first weekday names, for the lock-screen card. */
const WEEKDAYS_FA = [
	"یکشنبه",
	"دوشنبه",
	"سه‌شنبه",
	"چهارشنبه",
	"پنجشنبه",
	"جمعه",
	"شنبه",
];

export const weekdayFa = (date = new Date()) => WEEKDAYS_FA[date.getDay()];

/* The four Iranian seasons, each three Jalali months long and in calendar
   order from فروردین. Derived from the month number, so no date arithmetic is
   needed and the boundary always falls exactly on the 1st. */
const SEASONS_FA = ["بهار", "تابستان", "پاییز", "زمستان"];

/** Season name for a Jalali month number (1-12). */
export function jalaliSeason(month) {
	const index = Math.floor((Number(month) - 1) / 3);
	return SEASONS_FA[index] ?? SEASONS_FA[0];
}

export function greetingFa(date = new Date()) {
	const h = date.getHours();
	if (h < 5) return "شب‌بخیر";
	if (h < 12) return "صبح‌بخیر";
	if (h < 17) return "ظهر بخیر";
	if (h < 20) return "عصر بخیر";
	return "شب‌بخیر";
}
