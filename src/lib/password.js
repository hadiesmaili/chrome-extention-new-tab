// Password generation and strength scoring for the one-click tools.

import { t } from "../i18n/index.js";
//
// Offline and dependency-free, like the rest of the toolkit. The randomness
// comes from `crypto.getRandomValues` and is drawn without modulo bias; the
// scoring is plain arithmetic over the alphabet the password actually uses,
// so it is unit testable and so it stays honest if the string was typed
// rather than generated.

export const CHARSETS = [
	{
		key: "lower",
		labelKey: "tools.password.sets.lower",
		sample: "a-z",
		chars: "abcdefghijklmnopqrstuvwxyz",
		ambiguous: "ilo",
	},
	{
		key: "upper",
		labelKey: "tools.password.sets.upper",
		sample: "A-Z",
		chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
		ambiguous: "IO",
	},
	{
		key: "digit",
		labelKey: "tools.password.sets.digit",
		sample: "0-9",
		chars: "0123456789",
		ambiguous: "01",
	},
	{
		key: "symbol",
		labelKey: "tools.password.sets.symbol",
		sample: "!@#$",
		chars: "!@#$%^&*-_=+?.,:;()[]{}<>/|~",
		ambiguous: "",
	},
];

export const MIN_LENGTH = 6;
export const MAX_LENGTH = 64;

/** The entropy a password is considered "full marks" at. 120 bits is far past
    what any offline attack reaches, so the bar filling up means "stop adding
    characters", not "this is the maximum possible". */
export const FULL_STRENGTH_BITS = 120;

/* ---------------------------------------------------------------- random -- */

/**
 * A uniform integer below `max`.
 *
 * `random % max` is the obvious version and is biased whenever `max` does not
 * divide 2³²: the low values come up slightly more often. Values from the top
 * partial block are drawn again instead, which costs a re-roll with
 * probability under `max / 2³²` and removes the bias entirely.
 */
function randomBelow(max) {
	const limit = Math.floor(0xffffffff / max) * max;
	const buffer = new Uint32Array(1);
	let value;
	do {
		crypto.getRandomValues(buffer);
		value = buffer[0];
	} while (value >= limit);
	return value % max;
}

const shuffle = (items) => {
	// Fisher-Yates, so the guaranteed characters do not sit at fixed positions.
	for (let i = items.length - 1; i > 0; i--) {
		const j = randomBelow(i + 1);
		[items[i], items[j]] = [items[j], items[i]];
	}
	return items;
};

/* ----------------------------------------------------------------- pool -- */

export const DEFAULT_OPTIONS = {
	length: 20,
	lower: true,
	upper: true,
	digit: true,
	symbol: true,
	avoidAmbiguous: true,
};

/** The character sets a set of options turns on, with the look-alike
    characters stripped when asked. Never returns an empty list: with every
    set switched off, lowercase comes back so there is still something to
    generate from. */
export function activeSets(options = {}) {
	const picked = CHARSETS.filter((set) => options[set.key]).map((set) => ({
		...set,
		chars: options.avoidAmbiguous
			? [...set.chars].filter((c) => !set.ambiguous.includes(c)).join("")
			: set.chars,
	}));
	return picked.length ? picked : [{ ...CHARSETS[0] }];
}

export const poolSize = (options) =>
	activeSets(options).reduce((sum, set) => sum + set.chars.length, 0);

/* ------------------------------------------------------------ generation -- */

/**
 * A random password honouring `options`.
 *
 * Every selected set is guaranteed at least one character — a password with
 * "symbols on" that happens to contain none would fail the very policies the
 * switch is there to satisfy — and the whole thing is then shuffled so those
 * guaranteed characters are not pinned to the first positions.
 */
export function generatePassword(options = {}) {
	const config = { ...DEFAULT_OPTIONS, ...options };
	const length = Math.min(
		MAX_LENGTH,
		Math.max(MIN_LENGTH, Math.round(Number(config.length) || 0)),
	);
	const sets = activeSets(config);
	const all = sets.map((set) => set.chars).join("");

	const chars = Array.from({ length }, () => all[randomBelow(all.length)]);
	// One from each set, as far as the length allows.
	sets.slice(0, length).forEach((set, i) => {
		chars[i] = set.chars[randomBelow(set.chars.length)];
	});
	return shuffle(chars).join("");
}

/* -------------------------------------------------------------- strength -- */

/** The alphabet a password looks like it was drawn from, judged by the classes
    of character it actually contains. Used so a typed or edited password is
    scored on what it is, not on what the switches say. */
export function observedPoolSize(password) {
	const text = String(password ?? "");
	let size = 0;
	if (/[a-z]/.test(text)) size += 26;
	if (/[A-Z]/.test(text)) size += 26;
	if (/\d/.test(text)) size += 10;
	// Anything left that is not a letter, a digit or a space: treated as the
	// printable-symbol block rather than counted character by character.
	if (/[^a-zA-Z0-9\s]/.test(text)) size += 32;
	if (/\s/.test(text)) size += 1;
	return size;
}

/** Shannon entropy of a uniformly random string, in bits. */
export const entropyBits = (length, pool) =>
	length > 0 && pool > 1 ? length * Math.log2(pool) : 0;

const LEVELS = [
	{
		max: 35,
		key: "weak",
		labelKey: "tools.password.levels.weak",
		tone: "text-danger",
	},
	{
		max: 55,
		key: "fair",
		labelKey: "tools.password.levels.fair",
		tone: "text-danger",
	},
	{
		max: 75,
		key: "good",
		labelKey: "tools.password.levels.good",
		tone: "text-warn",
	},
	{
		max: 95,
		key: "strong",
		labelKey: "tools.password.levels.strong",
		tone: "text-brand",
	},
	{
		max: Infinity,
		key: "elite",
		labelKey: "tools.password.levels.elite",
		tone: "text-brand",
	},
];

/**
 * Scores a password.
 *
 * The number that matters is the entropy; the percentage is only that entropy
 * read against `FULL_STRENGTH_BITS` so it can drive a bar. Two penalties keep
 * the score from flattering a string that is long but predictable: one for a
 * password built from very few distinct characters, and one for a run of the
 * same character repeated.
 */
export function scorePassword(password, pool = null) {
	const text = String(password ?? "");
	const size = pool ?? observedPoolSize(text);
	let bits = entropyBits(text.length, size);

	if (text.length > 0) {
		// "aaaaaaaaaa" has the length of a strong password and the content of a
		// single character; the ratio of distinct characters scales it back.
		const distinct = new Set(text).size;
		const variety = Math.min(1, distinct / Math.min(text.length, 12));
		bits *= 0.5 + 0.5 * variety;
		// A repeated run ("aaa", "111") carries no more entropy than its first
		// character, so each extra repeat is discounted.
		const repeats = (text.match(/(.)\1+/g) ?? []).reduce(
			(sum, run) => sum + run.length - 1,
			0,
		);
		bits = Math.max(0, bits - repeats * Math.log2(Math.max(2, size)) * 0.5);
	}

	const percent = Math.max(
		0,
		Math.min(100, Math.round((bits / FULL_STRENGTH_BITS) * 100)),
	);
	const level = LEVELS.find((item) => percent <= item.max) ?? LEVELS.at(-1);
	return {
		bits: Math.round(bits),
		percent,
		poolSize: size,
		key: level.key,
		label: t(level.labelKey),
		tone: level.tone,
	};
}

/**
 * Rough time to exhaust the keyspace at 100 billion guesses a second — an
 * offline attack on a fast GPU against a weak hash. Deliberately pessimistic:
 * the number is there to make "add four more characters" concrete.
 */
export function crackTime(bits) {
	if (bits <= 0) return t("tools.password.crack.instant");
	const seconds = 2 ** (bits - 1) / 1e11;
	if (seconds < 1) return t("tools.password.crack.subSecond");
	if (seconds < 60)
		return t("tools.password.crack.seconds", { count: Math.round(seconds) });
	const minutes = seconds / 60;
	if (minutes < 60)
		return t("tools.password.crack.minutes", { count: Math.round(minutes) });
	const hours = minutes / 60;
	if (hours < 24)
		return t("tools.password.crack.hours", { count: Math.round(hours) });
	const days = hours / 24;
	if (days < 365)
		return t("tools.password.crack.days", { count: Math.round(days) });
	const years = days / 365;
	if (years < 1000)
		return t("tools.password.crack.years", { count: Math.round(years) });
	if (years < 1e6)
		return t("tools.password.crack.thousandYears", {
			count: Math.round(years / 1000),
		});
	if (years < 1e9)
		return t("tools.password.crack.millionYears", {
			count: Math.round(years / 1e6),
		});
	if (years < 1e12)
		return t("tools.password.crack.billionYears", {
			count: Math.round(years / 1e9),
		});
	return t("tools.password.crack.forever");
}
