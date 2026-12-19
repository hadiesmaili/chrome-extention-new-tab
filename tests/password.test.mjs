import assert from "node:assert/strict";
import test from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	activeSets,
	CHARSETS,
	crackTime,
	entropyBits,
	generatePassword,
	MAX_LENGTH,
	MIN_LENGTH,
	observedPoolSize,
	poolSize,
	scorePassword,
} from "../src/lib/password.js";

setLocale("fa");

test("the generated password honours length, sets and the ambiguity switch", () => {
	const password = generatePassword({ length: 24 });
	assert.equal(password.length, 24);
	// Every selected set is represented, which is the whole point of the
	// switches — a "symbols on" password with no symbol fails the policy it
	// was generated for.
	assert.match(password, /[a-z]/);
	assert.match(password, /[A-Z]/);
	assert.match(password, /\d/);
	assert.match(password, /[^a-zA-Z0-9]/);
	// The look-alike characters are gone by default.
	assert.doesNotMatch(password, /[iloIO01]/);

	const digitsOnly = generatePassword({
		length: 12,
		lower: false,
		upper: false,
		symbol: false,
		avoidAmbiguous: false,
	});
	assert.match(digitsOnly, /^\d{12}$/);
});

test("the length is clamped rather than trusted", () => {
	assert.equal(generatePassword({ length: 0 }).length, MIN_LENGTH);
	assert.equal(generatePassword({ length: 9999 }).length, MAX_LENGTH);
	assert.equal(generatePassword({ length: "18" }).length, 18);
});

test("every character set off still generates something", () => {
	const sets = activeSets({});
	assert.equal(sets.length, 1);
	assert.equal(sets[0].key, "lower");
	const password = generatePassword({
		lower: false,
		upper: false,
		digit: false,
		symbol: false,
	});
	assert.equal(password.length, 20);
	assert.match(password, /^[a-z]+$/);
});

test("the pool is the sum of the selected sets, minus look-alikes", () => {
	const full = poolSize({
		lower: true,
		upper: true,
		digit: true,
		symbol: true,
		avoidAmbiguous: false,
	});
	const expected = CHARSETS.reduce((sum, set) => sum + set.chars.length, 0);
	assert.equal(full, expected);
	// Dropping i, l, o, I, O, 0 and 1 takes seven characters out.
	assert.equal(
		poolSize({
			lower: true,
			upper: true,
			digit: true,
			symbol: true,
			avoidAmbiguous: true,
		}),
		expected - 7,
	);
});

test("entropy rises with length and with the alphabet", () => {
	assert.equal(entropyBits(10, 2), 10);
	assert.ok(entropyBits(20, 70) > entropyBits(10, 70));
	assert.ok(entropyBits(10, 95) > entropyBits(10, 26));
	// Nothing to measure.
	assert.equal(entropyBits(0, 95), 0);
	assert.equal(entropyBits(10, 1), 0);
});

test("the observed pool reads the classes the password actually uses", () => {
	assert.equal(observedPoolSize("abcdef"), 26);
	assert.equal(observedPoolSize("abcDEF"), 52);
	assert.equal(observedPoolSize("abcDEF123"), 62);
	assert.equal(observedPoolSize("abcDEF123!"), 94);
	assert.equal(observedPoolSize(""), 0);
});

test("scoring punishes repetition and rewards real randomness", () => {
	const strong = scorePassword("K7#vQ2mL!pX4tR9z");
	const repeated = scorePassword("aaaaaaaaaaaaaaaa");
	assert.ok(strong.percent > repeated.percent);
	assert.ok(strong.percent >= 60);
	assert.equal(repeated.percent < 20, true);
	// The percentage is bounded at both ends.
	assert.equal(scorePassword("").percent, 0);
	assert.equal(scorePassword(generatePassword({ length: 64 })).percent, 100);
	// Labels come from the percentage, not from the raw bit count.
	assert.equal(scorePassword("abc").label, "بسیار ضعیف");
});

test("crack time scales with the bits and never reads as a bare number", () => {
	assert.equal(crackTime(0), "بلافاصله");
	assert.equal(crackTime(10), "کمتر از یک ثانیه");
	assert.match(crackTime(50), /ساعت|روز|دقیقه|سال/);
	assert.equal(crackTime(200), "عملاً بی‌نهایت");
});
