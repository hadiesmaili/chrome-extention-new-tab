// Jalali (Hijri-Shamsi) calendar arithmetic, with no dependencies.
//
// `datetime.js` already formats a timestamp for display through Intl, which is
// enough for a chip that reads "19 Mehr". This module exists because the
// Schedules tab needs the other direction and the parts in between: build a
// timestamp from the year/month/day a user picked, lay out a month grid, and
// add a month to a due date and land on the same day-of-month in the next
// Jalali month — none of which Intl can do.
//
// Why not read the parts back out of `Intl.DateTimeFormat("fa-IR")`? Because
// formatting is lossy and locale-dependent: the output digits, the calendar a
// browser picks for `fa-IR`, and the era handling have all moved between
// versions. The conversion below is pure integer arithmetic over a day number,
// so it gives identical answers in the page, in `node --test`, and inside the
// service worker.
//
// Algorithm: both calendars are converted through the Julian Day Number. The
// Jalali leap rule is the 33-year cycle approximation used by the civil
// Iranian calendar, valid across the range a planner can hold (1178–1634 AP,
// i.e. 1799–2255 CE).

import { t } from "../i18n/index.js";
import { toFa } from "./datetime.js";

// Names are translated data, not constants: `datetime.jalaliMonths` is the
// Persian month list in Persian and transliterated names (Farvardin, ...) in
// English. The exports below are array-likes whose items resolve at access
// time, so a language switch is picked up without reloading.
const lazyList = (key, size) => {
	const list = Array.from({ length: size });
	for (let i = 0; i < size; i += 1) {
		Object.defineProperty(list, i, {
			get: () => t(key)[i],
			enumerable: true,
		});
	}
	return list;
};

/** Month names, index 0 = Farvardin. */
export const JALALI_MONTHS = lazyList("datetime.jalaliMonths", 12);

/** Saturday-first short weekday initials, matching how an Iranian calendar is drawn. */
export const JALALI_WEEKDAYS = lazyList("datetime.jalaliWeekdaysShort", 7);

const div = (a, b) => Math.floor(a / b);

/** Gregorian y/m/d (m is 1-12) to Julian Day Number. */
function gregorianToJdn(year, month, day) {
	const a = div(14 - month, 12);
	const y = year + 4800 - a;
	const m = month + 12 * a - 3;
	return (
		day +
		div(153 * m + 2, 5) +
		365 * y +
		div(y, 4) -
		div(y, 100) +
		div(y, 400) -
		32045
	);
}

function jdnToGregorian(jdn) {
	// Standard inverse of `gregorianToJdn`, expanded one cycle at a time —
	// 400-year, then 100-year, then 4-year, then single years. The `min` guards
	// are what keep the last year of a century from overflowing into the next
	// cycle.
	const j = jdn + 32044;
	const quadricent = div(j, 146097);
	const dq = j % 146097;
	const cent = Math.min(div(dq, 36524), 3);
	const dc = dq - cent * 36524;
	const quad = div(dc, 1461);
	const dquad = dc % 1461;
	const yearInQuad = Math.min(div(dquad, 365), 3);
	const dayInYear = dquad - yearInQuad * 365;
	const y = quadricent * 400 + cent * 100 + quad * 4 + yearInQuad;
	const m = div(dayInYear * 5 + 308, 153) - 2;
	const d = dayInYear - div((m + 4) * 153, 5) + 122;
	return {
		year: y - 4800 + div(m + 2, 12),
		month: ((m + 2) % 12) + 1,
		day: d + 1,
	};
}

/**
 * Days from the Jalali epoch (1 Farvardin 1 AP) to the start of `year`.
 * The civil Iranian calendar repeats on a 33-year cycle whose leap years are
 * the ones below; `isLeapJalaliYear` is derived from the same table.
 */
const BREAKS = [
	-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192,
	2262, 2324, 2394, 2456, 3178,
];

/**
 * The range this module will answer for. Far wider than any planner needs, but
 * bounded: a date outside it is a sign of corrupt data, and a wrong answer
 * there is worse than no answer. `Date` itself also stops being reliable long
 * before these edges.
 */
export const JALALI_MIN_YEAR = 1178;
export const JALALI_MAX_YEAR = 1634;

/** Jalali calendar parameters for `year`: leap offset and the cycle it sits in. */
function jalaliCal(year) {
	const gy = year + 621;
	let leapJ = -14;
	let jp = BREAKS[0];
	if (year < JALALI_MIN_YEAR || year > JALALI_MAX_YEAR) {
		// Outside the supported range the approximation is no longer trustworthy.
		// Returning null rather than a wrong date keeps a corrupt stored value
		// from producing a plausible-looking due date.
		return null;
	}
	let jump = 0;
	for (let i = 1; i < BREAKS.length; i += 1) {
		const jm = BREAKS[i];
		jump = jm - jp;
		if (year < jm) break;
		leapJ = leapJ + div(jump, 33) * 8 + div(jump % 33, 4);
		jp = jm;
	}
	let n = year - jp;
	leapJ = leapJ + div(n, 33) * 8 + div((n % 33) + 3, 4);
	if (jump % 33 === 4 && jump - n === 4) leapJ += 1;
	const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
	const march = 20 + leapJ - leapG;
	if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
	let leap = (((n + 1) % 33) - 1) % 4;
	if (leap === -1) leap = 4;
	return { leap, gy, march };
}

export function isLeapJalaliYear(year) {
	const cal = jalaliCal(year);
	return cal ? cal.leap === 0 : false;
}

/** Number of days in a Jalali month (month is 1-12). */
export function jalaliMonthLength(year, month) {
	if (month <= 6) return 31;
	if (month <= 11) return 30;
	return isLeapJalaliYear(year) ? 30 : 29;
}

/** Julian Day Number of 1 Farvardin of `year`. */
function jalaliNewYearJdn(year) {
	const cal = jalaliCal(year);
	if (!cal) return null;
	return gregorianToJdn(cal.gy, 3, cal.march);
}

/** Day-of-year (0-based) for a Jalali month/day. */
const jalaliDayOfYear = (month, day) =>
	(month <= 7 ? (month - 1) * 31 : 186 + (month - 7) * 30) + day - 1;

/** Jalali y/m/d to a Julian Day Number. */
export function jalaliToJdn(year, month, day) {
	const newYear = jalaliNewYearJdn(year);
	if (newYear === null) return null;
	return newYear + jalaliDayOfYear(month, day);
}

/**
 * Julian Day Number to Jalali parts.
 *
 * The candidate year is picked from the Gregorian year and then corrected by
 * comparing against its own new-year JDN. A date in Dey–Esfand falls in the
 * Gregorian January–March that belongs to the *previous* Jalali year, so the
 * `year - 621` guess is one too high for roughly a quarter of the calendar —
 * which is why this compares instead of assuming.
 */
export function jdnToJalali(jdn) {
	const g = jdnToGregorian(jdn);
	let year = g.year - 621;
	let newYear = jalaliNewYearJdn(year);
	if (newYear === null) return null;
	if (jdn < newYear) {
		year -= 1;
		newYear = jalaliNewYearJdn(year);
		if (newYear === null) return null;
	}
	let dayOfYear = jdn - newYear;
	// Guard against the far edge of a cycle, where the approximation can put
	// the new year a day out: roll forward rather than report day 367.
	const yearLength = isLeapJalaliYear(year) ? 366 : 365;
	if (dayOfYear >= yearLength) {
		year += 1;
		newYear = jalaliNewYearJdn(year);
		if (newYear === null) return null;
		dayOfYear = jdn - newYear;
	}
	if (dayOfYear < 186) {
		return {
			year,
			month: 1 + div(dayOfYear, 31),
			day: (dayOfYear % 31) + 1,
		};
	}
	const rest = dayOfYear - 186;
	return { year, month: 7 + div(rest, 30), day: (rest % 30) + 1 };
}

/* ------------------------------------------------- timestamp boundaries -- */

/**
 * Jalali parts for a timestamp, read in the user's local time zone.
 *
 * Local, not UTC: a due date is a wall-clock day. A payment due on 1 Aban is
 * due on that date wherever the user happens to be, and converting through UTC
 * would shift it by one day for anyone east of Greenwich late in the evening.
 */
export function toJalali(date = new Date()) {
	const d = date instanceof Date ? date : new Date(date);
	const jdn = gregorianToJdn(d.getFullYear(), d.getMonth() + 1, d.getDate());
	const parts = jdnToJalali(jdn);
	if (!parts) return null;
	return { ...parts, hours: d.getHours(), minutes: d.getMinutes() };
}

/** Jalali parts to a local-midnight timestamp (or a given wall-clock time). */
export function fromJalali(year, month, day, hours = 0, minutes = 0) {
	const jdn = jalaliToJdn(year, month, day);
	if (jdn === null) return null;
	const g = jdnToGregorian(jdn);
	const date = new Date(
		g.year,
		g.month - 1,
		g.day,
		Number(hours) || 0,
		Number(minutes) || 0,
		0,
		0,
	);
	const ts = date.getTime();
	return Number.isFinite(ts) ? ts : null;
}

/**
 * Adds `count` Jalali months to a timestamp, keeping the day-of-month where
 * the target month is long enough and clamping to its last day where it is not.
 *
 * Clamping, not spilling: an instalment due on the 31st of each month must
 * fall on 29/30 Esfand, never roll forward into Farvardin — that would silently
 * move a payment into the next year and reorder the schedule.
 */
export function addJalaliMonths(ts, count, { keepDay } = {}) {
	const parts = toJalali(new Date(ts));
	if (!parts) return null;
	const total = parts.year * 12 + (parts.month - 1) + count;
	const year = div(total, 12);
	const month = (total % 12) + 1;
	const wanted = keepDay ?? parts.day;
	const day = Math.min(wanted, jalaliMonthLength(year, month));
	return fromJalali(year, month, day, parts.hours, parts.minutes);
}

export function addJalaliYears(ts, count, options) {
	return addJalaliMonths(ts, count * 12, options);
}

export function addDays(ts, count) {
	const d = new Date(ts);
	d.setDate(d.getDate() + count);
	return d.getTime();
}

/** First weekday of a Jalali month as a Saturday-first column index (0-6). */
export function jalaliMonthStartWeekday(year, month) {
	const ts = fromJalali(year, month, 1);
	if (ts === null) return 0;
	// getDay(): 0 = Sunday. Saturday-first means Saturday maps to column 0.
	return (new Date(ts).getDay() + 1) % 7;
}

/**
 * A month grid for the calendar view: always six rows of seven, so the layout
 * never reflows between months, with the leading and trailing cells carrying
 * the neighbouring months' days.
 */
export function jalaliMonthGrid(year, month) {
	const length = jalaliMonthLength(year, month);
	const offset = jalaliMonthStartWeekday(year, month);
	const prevMonth = month === 1 ? 12 : month - 1;
	const prevYear = month === 1 ? year - 1 : year;
	const prevLength = jalaliMonthLength(prevYear, prevMonth);
	const cells = [];
	for (let i = 0; i < 42; i += 1) {
		const dayIndex = i - offset + 1;
		if (dayIndex < 1) {
			const day = prevLength + dayIndex;
			cells.push({
				year: prevYear,
				month: prevMonth,
				day,
				inMonth: false,
				ts: fromJalali(prevYear, prevMonth, day),
			});
		} else if (dayIndex > length) {
			const day = dayIndex - length;
			const nextMonth = month === 12 ? 1 : month + 1;
			const nextYear = month === 12 ? year + 1 : year;
			cells.push({
				year: nextYear,
				month: nextMonth,
				day,
				inMonth: false,
				ts: fromJalali(nextYear, nextMonth, day),
			});
		} else {
			cells.push({
				year,
				month,
				day: dayIndex,
				inMonth: true,
				ts: fromJalali(year, month, dayIndex),
			});
		}
	}
	return cells;
}

/** "1404/07/26" for an input box — Latin digits, so it stays parseable. */
export function jalaliInputValue(ts) {
	if (!Number.isFinite(ts) || ts <= 0) return "";
	const parts = toJalali(new Date(ts));
	if (!parts) return "";
	return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(
		parts.day,
	).padStart(2, "0")}`;
}

const FA_TO_LATIN = {
	"۰": "0",
	"۱": "1",
	"۲": "2",
	"۳": "3",
	"۴": "4",
	"۵": "5",
	"۶": "6",
	"۷": "7",
	"۸": "8",
	"۹": "9",
	"٠": "0",
	"١": "1",
	"٢": "2",
	"٣": "3",
	"٤": "4",
	"٥": "5",
	"٦": "6",
	"٧": "7",
	"٨": "8",
	"٩": "9",
};

/** Normalizes Persian and Arabic-Indic digits to ASCII before parsing. */
export const latinDigits = (text) =>
	String(text ?? "").replace(/[۰-۹٠-٩]/g, (d) => FA_TO_LATIN[d] ?? d);

/**
 * Parses "1404/07/26", "1404-7-26" or Persian-digit "1404/7/26" into a timestamp.
 * Returns null on anything it cannot read, so a half-typed box is not an error.
 */
export function parseJalaliInput(text, hours = 0, minutes = 0) {
	const match = latinDigits(text)
		.trim()
		.match(/^(\d{3,4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (year < JALALI_MIN_YEAR || year > JALALI_MAX_YEAR) return null;
	if (month < 1 || month > 12) return null;
	if (day < 1 || day > jalaliMonthLength(year, month)) return null;
	return fromJalali(year, month, day, hours, minutes);
}

/** "26 Mehr 1404" — the long label used on cards and rows. */
export function jalaliLabel(ts, fa = true) {
	if (!Number.isFinite(ts) || ts <= 0) return "—";
	const parts = toJalali(new Date(ts));
	if (!parts) return "—";
	const text = `${parts.day} ${JALALI_MONTHS[parts.month - 1]} ${parts.year}`;
	return fa ? toFa(text) : text;
}

export const jalaliMonthLabel = (year, month, fa = true) => {
	const text = `${JALALI_MONTHS[month - 1]} ${year}`;
	return fa ? toFa(text) : text;
};

/** Today's Jalali parts — the calendar's initial position. */
export const todayJalali = () => toJalali(new Date());
