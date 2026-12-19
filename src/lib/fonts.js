/* The app-wide typeface.
 *
 * A font is identified by its family name, which is also the stored setting —
 * so `appFontCss` and `isAppFont` stay synchronous and keep working for a
 * family that detection has not run for yet, or that the user has since
 * uninstalled (the stack's generic tail then takes over).
 *
 * Which families are installed is answered two ways. `queryInstalledFonts()`
 * asks the system through the Local Font Access API and gets the real list,
 * but needs a permission and a user gesture, and exists only in Chromium.
 * `detectFonts()` is the fallback: it measures a fixed candidate list, needs
 * no permission, and finds only the names it already knows to ask about. */

import { getIntlLocale, t } from "../i18n/index.js";

/** The bundled variable font; always available, so always the fallback. */
export const DEFAULT_APP_FONT = "Vazirmatn";

/* Families to probe for in the no-permission fallback path, grouped only to
   keep the list readable — whether each one renders Persian is measured, not
   taken from this list. `always: true` marks the two fonts the app bundles,
   which are present by definition. */
const CANDIDATES = [
	// Bundled with the app.
	{ family: "Vazirmatn", labelKey: "welcome.fonts.vazirmatn", always: true },
	{
		family: "JetBrains Mono",
		label: "JetBrains Mono",
		always: true,
	},
	// Persian faces people commonly have installed.
	{ family: "IRANSans", labelKey: "welcome.fonts.iransans" },
	{ family: "IRANSansX", labelKey: "welcome.fonts.iransansX" },
	{ family: "IRANYekan", labelKey: "welcome.fonts.iranyekan" },
	{ family: "Sahel", labelKey: "welcome.fonts.sahel" },
	{ family: "Samim", labelKey: "welcome.fonts.samim" },
	{ family: "Shabnam", labelKey: "welcome.fonts.shabnam" },
	{ family: "Estedad", labelKey: "welcome.fonts.estedad" },
	{ family: "Dana", labelKey: "welcome.fonts.dana" },
	{ family: "Yekan Bakh", labelKey: "welcome.fonts.yekanBakh" },
	{ family: "B Nazanin", labelKey: "welcome.fonts.bNazanin" },
	{ family: "B Titr", labelKey: "welcome.fonts.bTitr" },
	{ family: "Mitra", labelKey: "welcome.fonts.mitra" },
	{ family: "Nazanin", labelKey: "welcome.fonts.nazanin" },
	// Shipped with the OS and Arabic-script capable.
	{ family: "Tahoma", label: "Tahoma" },
	{ family: "Segoe UI", label: "Segoe UI" },
	{ family: "Arial", label: "Arial" },
	{ family: "Times New Roman", label: "Times New Roman" },
	{ family: "Noto Naskh Arabic", label: "Noto Naskh Arabic" },
	{ family: "Noto Sans Arabic", label: "Noto Sans Arabic" },
	{ family: "Geeza Pro", label: "Geeza Pro" },
	{ family: "Nassim", label: "Nassim" },
	// Latin-only, offered when the filter is off.
	{ family: "Calibri", label: "Calibri" },
	{ family: "Verdana", label: "Verdana" },
	{ family: "Georgia", label: "Georgia" },
	{ family: "Helvetica Neue", label: "Helvetica Neue" },
	{ family: "SF Pro Text", label: "SF Pro Text" },
	{ family: "Roboto", label: "Roboto" },
	{ family: "Ubuntu", label: "Ubuntu" },
	{ family: "Cantarell", label: "Cantarell" },
	{ family: "Consolas", label: "Consolas" },
	{ family: "Courier New", label: "Courier New" },
	{ family: "Menlo", label: "Menlo" },
	{ family: "Fira Code", label: "Fira Code" },
	{ family: "Cascadia Code", label: "Cascadia Code" },
];

/* A candidate's display name: translated when it has a `labelKey` (Persian
   faces have a native-script name), otherwise the family itself. Read lazily
   so the label follows the active language. */
const candidateLabel = (font) =>
	font.labelKey ? t(font.labelKey) : (font.label ?? font.family);

/** The generic tail every stack ends with, so an uninstalled family still
    resolves to something readable rather than to the browser default. */
const FALLBACK_TAIL = '"Vazirmatn", system-ui, sans-serif';

/** The CSS stack for a stored family name. */
export const appFontCss = (family) => {
	const name = String(family || DEFAULT_APP_FONT).trim();
	if (name === DEFAULT_APP_FONT) return FALLBACK_TAIL;
	return `"${name.replace(/"/g, "")}", ${FALLBACK_TAIL}`;
};

/* The setting is a family name, so anything non-empty is structurally valid;
   whether it is installed is a separate, best-effort question. Rejecting an
   unknown name here would wipe the choice of anyone whose font this build's
   CANDIDATES list happens not to mention. */
export const isAppFont = (family) =>
	typeof family === "string" && family.trim().length > 0;

/** Applies the font to the document; called once on load and on every change. */
export function applyAppFont(family) {
	document.documentElement.style.setProperty("--app-font", appFontCss(family));
}

/* ------------------------------------------------------------ detection -- */

/* Whether a family can actually render Persian. Measured rather than taken
   from a name list, because the enumerated families are whatever the machine
   happens to have.

   Only the Persian sample is measured, against each of the three generics in
   turn: a family with no Arabic-script glyphs hands that text to the generic
   behind it and so measures identically, while one that draws the text itself
   almost always differs.

   Deliberately *not* gated on a Latin control first. Several Persian faces
   (B Nazanin, Mitra, Noto Naskh Arabic …) measure the same as monospace for
   Latin, so a Latin gate rejects them before the Persian test is ever
   reached — which hid every installed Persian font. */
const PERSIAN_SAMPLE = "آزمایشطرحپچژگ"; // Persian glyph probe, not UI text
const GENERICS = ["monospace", "sans-serif", "serif"];

function buildPersianTest() {
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	// No canvas: claim nothing rather than mislabel everything, so the filter
	// is simply empty instead of wrong.
	if (!context) return () => false;

	const width = (stack) => {
		context.font = `64px ${stack}`;
		return context.measureText(PERSIAN_SAMPLE).width;
	};
	const baselines = GENERICS.map(width);

	return (family) => {
		const name = `"${family.replace(/"/g, "")}"`;
		return GENERICS.some(
			(generic, index) => width(`${name}, ${generic}`) !== baselines[index],
		);
	};
}

/** True when the browser can enumerate the real installed font list. */
export const canQueryLocalFonts = () =>
	typeof window !== "undefined" && typeof window.queryLocalFonts === "function";

/**
 * Every installed family, via the Local Font Access API.
 *
 * Triggers the browser's one-time `local-fonts` permission prompt, so call it
 * only from a user gesture. Resolves to `[{ family, label, persian }]` with
 * Persian faces first, or throws when the permission is refused.
 */
export async function queryInstalledFonts() {
	const faces = await window.queryLocalFonts();
	const families = [...new Set(faces.map((face) => face.family))];
	const isPersian = buildPersianTest();

	return families
		.map((family) => ({
			family,
			label: family,
			persian: isPersian(family),
		}))
		.sort((a, b) =>
			a.persian === b.persian
				? a.label.localeCompare(b.label, getIntlLocale())
				: a.persian
					? -1
					: 1,
		);
}

/* Width comparison against the three generic families. A family that is not
   installed falls back to the generic, so its text measures identically; one
   that is installed almost always differs on at least one of the three.

   The sample mixes Latin and Persian so a font present for only one script
   still registers. */
const PROBE_TEXT = "mmmwwwiiilll۱۲۳آزمایشطرح"; // mixed-script probe, not UI text
const PROBE_SIZE = "72px";

const measure = (context, family, generic) => {
	context.font = `${PROBE_SIZE} ${family}, ${generic}`;
	return context.measureText(PROBE_TEXT).width;
};

/**
 * The candidate families that appear to be installed.
 *
 * Best-effort: a font metrically identical to the generic it falls back to is
 * missed, and this is the reason the picker never *hides* the stored choice.
 * Returns `[{ family, label, persian }]`, Persian faces first.
 */
export function detectFonts() {
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	if (!context) return CANDIDATES.filter((font) => font.always);

	const baselines = GENERICS.map((generic) =>
		measure(context, generic, generic),
	);

	const found = CANDIDATES.filter((font) => {
		if (font.always) return true;
		return GENERICS.some(
			(generic, index) =>
				measure(context, `"${font.family}"`, generic) !== baselines[index],
		);
	});

	// The measured answer beats the hardcoded `persian` flag: the flag is a
	// claim about a name, while this asks the installed face itself.
	const isPersian = buildPersianTest();

	// Persian first, then by label, so the common case is at the top of the grid.
	return found
		.map((font) => ({
			family: font.family,
			get label() {
				return candidateLabel(font);
			},
			persian: isPersian(font.family),
		}))
		.sort((a, b) =>
			a.persian === b.persian
				? a.label.localeCompare(b.label, getIntlLocale())
				: a.persian
					? -1
					: 1,
		);
}
