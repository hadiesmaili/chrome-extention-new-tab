import assert from "node:assert/strict";
import { test } from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	addDays,
	addJalaliMonths,
	fromJalali,
	isLeapJalaliYear,
	jalaliInputValue,
	jalaliLabel,
	jalaliMonthGrid,
	jalaliMonthLength,
	latinDigits,
	parseJalaliInput,
	toJalali,
} from "../src/lib/jalali.js";

// These assertions pin the Persian output; English has its own test below.
setLocale("fa");

/**
 * Anchors taken from dates with independently known Jalali equivalents —
 * Nowruz of several years, and two historical dates. If the conversion ever
 * drifts, these fail before anything else does.
 */
const ANCHORS = [
	[
		[2024, 3, 20],
		[1403, 1, 1],
	],
	[
		[2025, 3, 21],
		[1404, 1, 1],
	],
	[
		[2026, 3, 21],
		[1405, 1, 1],
	],
	[
		[2023, 3, 21],
		[1402, 1, 1],
	],
	[
		[2021, 3, 21],
		[1400, 1, 1],
	],
	[
		[1979, 2, 11],
		[1357, 11, 22],
	],
	[
		[2000, 1, 1],
		[1378, 10, 11],
	],
	[
		[2026, 10, 18],
		[1405, 7, 26],
	],
];

test("converts known Gregorian/Jalali pairs both ways", () => {
	for (const [[gy, gm, gd], [jy, jm, jd]] of ANCHORS) {
		const parts = toJalali(new Date(gy, gm - 1, gd));
		assert.deepEqual(
			[parts.year, parts.month, parts.day],
			[jy, jm, jd],
			`${gy}-${gm}-${gd} should be ${jy}/${jm}/${jd}`,
		);
		const back = new Date(fromJalali(jy, jm, jd));
		assert.deepEqual(
			[back.getFullYear(), back.getMonth() + 1, back.getDate()],
			[gy, gm, gd],
			`${jy}/${jm}/${jd} should be ${gy}-${gm}-${gd}`,
		);
	}
});

test("round-trips every day across 26 years", () => {
	let days = 0;
	for (let year = 1395; year <= 1420; year += 1) {
		for (let month = 1; month <= 12; month += 1) {
			for (let day = 1; day <= jalaliMonthLength(year, month); day += 1) {
				const parts = toJalali(new Date(fromJalali(year, month, day)));
				assert.deepEqual(
					[parts.year, parts.month, parts.day],
					[year, month, day],
				);
				days += 1;
			}
		}
	}
	// Sanity check on the loop itself: ~365.25 days a year.
	assert.ok(days > 9400 && days < 9600, `unexpected day count ${days}`);
});

test("month lengths follow the 6×31 / 5×30 / Esfand rule", () => {
	for (let year = 1395; year <= 1420; year += 1) {
		for (let month = 1; month <= 6; month += 1)
			assert.equal(jalaliMonthLength(year, month), 31);
		for (let month = 7; month <= 11; month += 1)
			assert.equal(jalaliMonthLength(year, month), 30);
		assert.equal(jalaliMonthLength(year, 12), isLeapJalaliYear(year) ? 30 : 29);
	}
});

test("the day after the last of Esfand is 1 Farvardin", () => {
	for (let year = 1395; year <= 1420; year += 1) {
		const last = fromJalali(year, 12, jalaliMonthLength(year, 12));
		const next = toJalali(new Date(addDays(last, 1)));
		assert.deepEqual([next.year, next.month, next.day], [year + 1, 1, 1]);
	}
});

test("knows which years are leap", () => {
	assert.equal(isLeapJalaliYear(1399), true);
	assert.equal(isLeapJalaliYear(1403), true);
	assert.equal(isLeapJalaliYear(1408), true);
	assert.equal(isLeapJalaliYear(1404), false);
	assert.equal(isLeapJalaliYear(1405), false);
});

test("every produced timestamp sits at local midnight", () => {
	for (let year = 1404; year <= 1406; year += 1) {
		for (let month = 1; month <= 12; month += 1) {
			for (let day = 1; day <= jalaliMonthLength(year, month); day += 1) {
				const date = new Date(fromJalali(year, month, day));
				assert.equal(date.getHours(), 0);
				assert.equal(date.getMinutes(), 0);
			}
		}
	}
});

test("adding months clamps to the target month instead of spilling over", () => {
	const start = fromJalali(1404, 1, 31);
	// Mehr has 30 days, so the 31st has to land on the 30th.
	assert.equal(jalaliInputValue(addJalaliMonths(start, 6)), "1404/07/30");
	// Esfand 1404 has 29 days.
	assert.equal(jalaliInputValue(addJalaliMonths(start, 11)), "1404/12/29");
	// A full year later the 31st exists again.
	assert.equal(jalaliInputValue(addJalaliMonths(start, 12)), "1405/01/31");
});

test("keepDay restores the original day after a clamped month", () => {
	const start = fromJalali(1404, 1, 31);
	const seen = [];
	for (let i = 1; i <= 12; i += 1) {
		seen.push(jalaliInputValue(addJalaliMonths(start, i, { keepDay: 31 })));
	}
	assert.equal(seen[5], "1404/07/30", "clamped in Mehr");
	assert.equal(seen[10], "1404/12/29", "clamped in Esfand");
	assert.equal(seen[11], "1405/01/31", "back to the 31st");
});

test("adding months crosses year boundaries in both directions", () => {
	assert.equal(
		jalaliInputValue(addJalaliMonths(fromJalali(1404, 11, 15), 3)),
		"1405/02/15",
	);
	assert.equal(
		jalaliInputValue(addJalaliMonths(fromJalali(1404, 1, 15), -1)),
		"1403/12/15",
	);
});

test("parses Latin and Persian digits, and rejects impossible dates", () => {
	assert.equal(jalaliInputValue(parseJalaliInput("1404/07/26")), "1404/07/26");
	assert.equal(jalaliInputValue(parseJalaliInput("۱۴۰۴/۷/۲۶")), "1404/07/26");
	assert.equal(jalaliInputValue(parseJalaliInput("1404-7-26")), "1404/07/26");
	assert.equal(parseJalaliInput("1404/13/01"), null, "month 13");
	assert.equal(
		parseJalaliInput("1404/12/30"),
		null,
		"Esfand 30 in a common year",
	);
	assert.equal(
		jalaliInputValue(parseJalaliInput("1403/12/30")),
		"1403/12/30",
		"Esfand 30 in a leap year",
	);
	assert.equal(parseJalaliInput(""), null);
	assert.equal(parseJalaliInput("junk"), null);
});

test("parsed dates can carry a wall-clock time", () => {
	const ts = parseJalaliInput("1404/07/26", 9, 30);
	const date = new Date(ts);
	assert.equal(date.getHours(), 9);
	assert.equal(date.getMinutes(), 30);
});

test("latinDigits normalizes Persian and Arabic-Indic digits", () => {
	assert.equal(latinDigits("۱۴۰۴"), "1404");
	assert.equal(latinDigits("١٤٠٤"), "1404");
	assert.equal(latinDigits("1404"), "1404");
});

test("month grid is always six weeks with the right days in month", () => {
	for (const [year, month] of [
		[1404, 1],
		[1404, 7],
		[1404, 12],
		[1403, 12],
		[1405, 7],
	]) {
		const cells = jalaliMonthGrid(year, month);
		assert.equal(cells.length, 42);
		assert.equal(
			cells.filter((cell) => cell.inMonth).length,
			jalaliMonthLength(year, month),
		);
		const first = cells.find((cell) => cell.inMonth);
		assert.equal(first.day, 1);
		// Saturday-first: day 1 sits in the column matching its weekday.
		const weekday = (new Date(fromJalali(year, month, 1)).getDay() + 1) % 7;
		assert.equal(cells.indexOf(first), weekday);
		// Leading and trailing cells belong to the neighbouring months.
		assert.equal(cells[0].inMonth, weekday === 0);
		for (const cell of cells) assert.ok(Number.isFinite(cell.ts));
	}
});

test("labels render in Persian digits by default", () => {
	assert.equal(jalaliLabel(fromJalali(1405, 7, 26)), "۲۶ مهر ۱۴۰۵");
	assert.equal(jalaliLabel(fromJalali(1405, 7, 26), false), "26 مهر 1405");
	assert.equal(jalaliLabel(null), "—");
	assert.equal(jalaliLabel(0), "—");
});

test("out-of-range years return null rather than a plausible wrong date", () => {
	assert.equal(fromJalali(900, 1, 1), null);
	assert.equal(fromJalali(4000, 1, 1), null);
});
