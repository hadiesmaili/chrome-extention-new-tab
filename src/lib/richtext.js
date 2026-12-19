// Sanitizer and font policy for the rich-text note.
//
// Why sanitize at all, when the author is the user themself: a note is pasted
// into (often from a web page) and is restored from backup files, so the HTML
// that reaches `innerHTML` is not always something the user typed. Under the
// extension's MV3 CSP an inline handler would not fire, but `npm run dev`
// serves an ordinary page where it would — and a sanitizer that only works in
// production is not a sanitizer.
//
// The parsing is left to the browser (`createHTMLDocument` — an inert document
// with no browsing context, so nothing loads or executes while it is parsed)
// and only the *decisions* live here as pure functions, which is what
// tests/richtext.test.mjs exercises.

/** Kept, with their formatting meaning. */
export const ALLOWED_TAGS = new Set([
	"p",
	"div",
	"br",
	"span",
	"hr",
	"b",
	"strong",
	"i",
	"em",
	"u",
	"s",
	"strike",
	"del",
	"ins",
	"mark",
	"sub",
	"sup",
	"ul",
	"ol",
	"li",
	"blockquote",
	"pre",
	"code",
	"h1",
	"h2",
	"h3",
	"h4",
	"a",
	// execCommand still emits <font> in some paths even with styleWithCSS on.
	"font",
]);

/** Dropped along with everything inside them. */
export const DROPPED_TAGS = new Set([
	"script",
	"style",
	"iframe",
	"object",
	"embed",
	"link",
	"meta",
	"base",
	"title",
	"form",
	"input",
	"button",
	"select",
	"textarea",
	"option",
	"svg",
	"math",
	"video",
	"audio",
	"source",
	"track",
	"canvas",
	// Images are dropped rather than kept: a remote <img> would be the one
	// network request this extension makes, and an inlined data: URI would put
	// megabytes of base64 into chrome.storage.
	"img",
	"picture",
	"figure",
]);

const GLOBAL_ATTRS = new Set(["dir", "style"]);
const TAG_ATTRS = {
	a: new Set(["href", "target", "rel", "title"]),
	font: new Set(["face", "size", "color"]),
	ol: new Set(["start", "type"]),
};

/** CSS properties a note may carry. Everything else is stripped. */
export const ALLOWED_STYLES = new Set([
	"font-weight",
	"font-style",
	"font-family",
	"font-size",
	"text-decoration",
	"text-decoration-line",
	"text-align",
	"color",
	"background-color",
	"direction",
	"unicode-bidi",
	"margin-inline-start",
	"padding-inline-start",
]);

const UNSAFE_VALUE = /url\s*\(|expression\s*\(|javascript:|@import|[\\]/i;

export function isAllowedAttr(tag, name) {
	const attr = name.toLowerCase();
	// Every `on*` handler, and anything exotic, fails the whitelist below.
	if (GLOBAL_ATTRS.has(attr)) return true;
	return Boolean(TAG_ATTRS[tag]?.has(attr));
}

/**
 * Filters a `style` attribute down to the allowed properties, dropping any
 * value that could fetch or evaluate something (`url()`, `expression()`).
 */
export function sanitizeStyle(cssText) {
	if (typeof cssText !== "string") return "";
	const kept = [];
	for (const part of cssText.split(";")) {
		const at = part.indexOf(":");
		if (at === -1) continue;
		const prop = part.slice(0, at).trim().toLowerCase();
		const value = part.slice(at + 1).trim();
		if (!prop || !value) continue;
		if (!ALLOWED_STYLES.has(prop)) continue;
		if (UNSAFE_VALUE.test(value)) continue;
		// `!important` would let note content outrank the app's own styles.
		kept.push(`${prop}: ${value.replace(/!\s*important/gi, "").trim()}`);
	}
	return kept.join("; ");
}

/** Only links that cannot execute or phone home on their own. */
export function isSafeUrl(url) {
	if (typeof url !== "string") return false;
	const trimmed = url.trim();
	if (!trimmed) return false;
	// Strip the control characters browsers tolerate inside schemes
	// ("java\tscript:") before testing.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point -- stripping them is what defeats a tab-smuggled scheme
	const bare = trimmed.replace(/[\u0000-\u0020]/g, "").toLowerCase();
	if (/^(javascript|vbscript|file|blob|about):/.test(bare)) return false;
	if (bare.startsWith("data:")) return false;
	return (
		/^(https?:|mailto:|#|\/)/.test(bare) || !/^[a-z][a-z0-9+.-]*:/.test(bare)
	);
}

/* ------------------------------------------------------------------ dom -- */

function cleanElement(el) {
	const tag = el.tagName.toLowerCase();

	if (DROPPED_TAGS.has(tag)) {
		el.remove();
		return;
	}

	// An unknown-but-harmless wrapper loses the tag and keeps its text.
	if (!ALLOWED_TAGS.has(tag)) {
		const parent = el.parentNode;
		while (el.firstChild) parent.insertBefore(el.firstChild, el);
		el.remove();
		return;
	}

	for (const attr of [...el.attributes]) {
		const name = attr.name.toLowerCase();
		if (!isAllowedAttr(tag, name)) {
			el.removeAttribute(attr.name);
			continue;
		}
		if (name === "style") {
			const safe = sanitizeStyle(attr.value);
			if (safe) el.setAttribute("style", safe);
			else el.removeAttribute("style");
		}
	}

	if (tag === "a") {
		const href = el.getAttribute("href");
		if (!href || !isSafeUrl(href)) el.removeAttribute("href");
		else {
			el.setAttribute("target", "_blank");
			el.setAttribute("rel", "noopener noreferrer");
		}
	}

	for (const child of [...el.children]) cleanElement(child);
}

/** Returns HTML that is safe to hand to `innerHTML`. */
export function sanitizeHtml(html) {
	if (typeof html !== "string" || !html.trim()) return "";
	if (typeof document === "undefined") return "";
	const doc = document.implementation.createHTMLDocument("note");
	doc.body.innerHTML = html;
	for (const child of [...doc.body.children]) cleanElement(child);
	return doc.body.innerHTML;
}

/* ----------------------------------------------------------------- fonts -- */

// Only the two bundled families plus generic stacks — a web font would need a
// network request the extension does not make.
export const NOTE_FONTS = [
	{
		key: "sans",
		labelKey: "notes.fonts.sans",
		css: '"Vazirmatn", system-ui, sans-serif',
	},
	{
		key: "mono",
		labelKey: "notes.fonts.mono",
		css: '"JetBrains Mono", ui-monospace, monospace',
	},
	{
		key: "system",
		labelKey: "notes.fonts.system",
		css: 'system-ui, -apple-system, "Segoe UI", sans-serif',
	},
	{
		key: "serif",
		labelKey: "notes.fonts.serif",
		css: 'Georgia, "Times New Roman", serif',
	},
];

export const NOTE_SIZES = [
	{ key: "sm", labelKey: "notes.sizes.sm", css: "0.75rem" },
	{ key: "md", labelKey: "notes.sizes.md", css: "0.8125rem" },
	{ key: "lg", labelKey: "notes.sizes.lg", css: "0.9375rem" },
	{ key: "xl", labelKey: "notes.sizes.xl", css: "1.0625rem" },
];

export const fontCss = (key) =>
	(NOTE_FONTS.find((f) => f.key === key) ?? NOTE_FONTS[0]).css;

export const sizeCss = (key) =>
	(NOTE_SIZES.find((s) => s.key === key) ?? NOTE_SIZES[1]).css;

export const noteDir = (dir) => (dir === "ltr" ? "ltr" : "rtl");

/** True when the editor holds nothing but empty markup. */
export function isBlankHtml(html) {
	if (typeof html !== "string") return true;
	return (
		html.replace(/<[^>]*>/g, "").replace(/&nbsp;|\u200c|\s/g, "").length === 0
	);
}
