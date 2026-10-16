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

export function greetingFa(date = new Date()) {
	const h = date.getHours();
	if (h < 5) return "شب‌بخیر";
	if (h < 12) return "صبح‌بخیر";
	if (h < 17) return "ظهر بخیر";
	if (h < 20) return "عصر بخیر";
	return "شب‌بخیر";
}
