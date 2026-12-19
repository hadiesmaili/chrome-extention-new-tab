/**
 * Framework-free i18n core.
 *
 * Messages live in `locales/<lang>/<namespace>.json` and are addressed as
 * `namespace.path.to.key`. This module has no React or Vite dependency, so the
 * pure helpers in src/lib (and the node test-runner) can translate too; React
 * components should use `useT()` from ./react.jsx, which re-renders on change.
 *
 *   t("settings.appearance.title")
 *   t("tasks.count", { count: 3 })          → picks `count_one` / `count_other`
 *   t("common.greeting", { name: "Sara" })  → "Hello, {name}" interpolation
 *
 * Lookup order: active locale → English → the key itself, so a missing
 * translation degrades to English rather than to a blank.
 */
import en from "./locales/en/index.js";
import fa from "./locales/fa/index.js";

export const LOCALES = {
	en: { label: "English", nativeLabel: "English", dir: "ltr", intl: "en-US" },
	fa: { label: "Persian", nativeLabel: "فارسی", dir: "rtl", intl: "fa-IR" },
};

export const DEFAULT_LOCALE = "en";

const MESSAGES = { en, fa };

export const isLocale = (value) =>
	typeof value === "string" && Object.hasOwn(LOCALES, value);

let current = DEFAULT_LOCALE;
const listeners = new Set();

export const getLocale = () => current;
export const getDir = (locale = current) => LOCALES[locale]?.dir ?? "ltr";
export const getIntlLocale = (locale = current) =>
	LOCALES[locale]?.intl ?? "en-US";
export const isRtl = (locale = current) => getDir(locale) === "rtl";

export function setLocale(locale) {
	const next = isLocale(locale) ? locale : DEFAULT_LOCALE;
	if (next === current) return;
	current = next;
	for (const fn of listeners) fn(next);
}

export function subscribeLocale(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

/** Sets `lang` and `dir` on <html>; a no-op outside a browser. */
export function applyDocumentLocale(locale = current) {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.lang = isLocale(locale) ? locale : DEFAULT_LOCALE;
	root.dir = getDir(locale);
}

function lookup(table, key) {
	let node = table;
	for (const part of key.split(".")) {
		if (node == null || typeof node !== "object") return undefined;
		node = node[part];
	}
	return node;
}

const pluralRules = {};
const pluralOf = (locale, count) => {
	pluralRules[locale] ??= new Intl.PluralRules(getIntlLocale(locale));
	return pluralRules[locale].select(count);
};

function resolve(locale, key, params) {
	const table = MESSAGES[locale];
	if (params && typeof params.count === "number") {
		const form = lookup(table, `${key}_${pluralOf(locale, params.count)}`);
		if (typeof form === "string") return form;
		const other = lookup(table, `${key}_other`);
		if (typeof other === "string") return other;
	}
	const value = lookup(table, key);
	return typeof value === "string" || Array.isArray(value) ? value : undefined;
}

const interpolate = (text, params) =>
	params
		? text.replace(/\{(\w+)\}/g, (match, name) =>
				name in params ? String(params[name]) : match,
			)
		: text;

/**
 * Translates `key`. `params` fills `{name}` placeholders; a numeric `count`
 * also selects the plural form. Array values (e.g. month names) are returned
 * as-is.
 */
export function t(key, params, locale = current) {
	const value =
		resolve(locale, key, params) ??
		(locale === DEFAULT_LOCALE
			? undefined
			: resolve(DEFAULT_LOCALE, key, params));
	if (value === undefined) return key;
	if (Array.isArray(value)) return value;
	return interpolate(value, params);
}

/** True when `key` has a message in the active locale or in English. */
export const hasKey = (key, locale = current) =>
	resolve(locale, key) !== undefined ||
	resolve(DEFAULT_LOCALE, key) !== undefined;

const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

/** Swaps Latin digits for Persian ones; leaves the value alone in English. */
export const localizeDigits = (value, locale = current) =>
	locale === "fa"
		? String(value).replace(/\d/g, (d) => FA_DIGITS[+d])
		: String(value);
