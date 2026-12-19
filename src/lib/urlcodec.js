// URL encoding, decoding and query-string surgery for the URL tool.
//
// Pure and offline: `encodeURIComponent` and friends plus a little parsing on
// top, so all of it is unit testable under node.

import { t } from "../i18n/index.js";

/* ---------------------------------------------------------------- codec -- */

/**
 * The four codecs, and the distinction the tool exists to make visible.
 *
 * `component` escapes the reserved characters too (`/ ? : @ & = + $ #`), which
 * is what a value inside a query string needs. `full` leaves them alone, which
 * is what a whole URL needs — running a URL through the component encoder
 * mangles its own slashes and colons.
 */
export const URL_MODES = [
	{
		key: "encode-component",
		labelKey: "transformer.url.modes.encodeComponent.label",
		hintKey: "transformer.url.modes.encodeComponent.hint",
	},
	{
		key: "decode-component",
		labelKey: "transformer.url.modes.decodeComponent.label",
		hintKey: "transformer.url.modes.decodeComponent.hint",
	},
	{
		key: "encode-url",
		labelKey: "transformer.url.modes.encodeUrl.label",
		hintKey: "transformer.url.modes.encodeUrl.hint",
	},
	{
		key: "decode-url",
		labelKey: "transformer.url.modes.decodeUrl.label",
		hintKey: "transformer.url.modes.decodeUrl.hint",
	},
];

export const URL_MODE_KEYS = URL_MODES.map((mode) => mode.key);

/**
 * Runs one of the four codecs.
 *
 * Decoding is the only direction that can fail — `%zz` and a lone `%` are not
 * valid escapes — and it fails with a `URIError` whose message says nothing
 * useful in any language, so it is replaced here.
 */
export function convertUrl(mode, input) {
	const text = String(input ?? "");
	if (!text) return { ok: true, output: "" };
	try {
		switch (mode) {
			case "encode-component":
				return { ok: true, output: encodeURIComponent(text) };
			case "decode-component":
				return { ok: true, output: decodeURIComponent(text) };
			case "encode-url":
				return { ok: true, output: encodeURI(text) };
			case "decode-url":
				return { ok: true, output: decodeURI(text) };
			default:
				return { ok: false, error: t("transformer.url.err.unknownMode") };
		}
	} catch {
		return {
			ok: false,
			error: t("transformer.url.err.invalid"),
		};
	}
}

/** `+` means a space in `application/x-www-form-urlencoded` but not in a path,
    which is why a form value decoded with the plain decoder keeps its pluses.
    Offered as an explicit extra rather than folded into the decoder. */
export const decodePlusAsSpace = (text) =>
	convertUrl("decode-component", String(text ?? "").replace(/\+/g, " "));

/* ---------------------------------------------------------------- parts -- */

/**
 * Splits a URL into its parts, falling back to a `null` when the string is
 * not a URL at all — which is the normal state of the box while it is being
 * typed into, not an error worth shouting about.
 */
export function splitUrl(input) {
	const text = String(input ?? "").trim();
	if (!text) return null;
	try {
		const url = new URL(text);
		return {
			protocol: url.protocol.replace(/:$/, ""),
			username: url.username,
			password: url.password ? "•".repeat(url.password.length) : "",
			host: url.hostname,
			port: url.port,
			path: url.pathname,
			query: url.search.replace(/^\?/, ""),
			hash: url.hash.replace(/^#/, ""),
		};
	} catch {
		return null;
	}
}

/* ---------------------------------------------------------------- query -- */

/**
 * Reads a query string into ordered pairs.
 *
 * Takes a whole URL, a `?a=1&b=2` fragment or a bare `a=1&b=2`, and keeps
 * repeats — `?tag=a&tag=b` is two pairs, and collapsing it into one would
 * change what the URL means. A key with no `=` comes back with an empty
 * value, which is how a server sees it too.
 */
export function parseQuery(input) {
	let text = String(input ?? "").trim();
	if (!text) return [];
	const fromUrl = splitUrl(text);
	if (fromUrl) text = fromUrl.query;
	else text = text.replace(/^[^?]*\?/, "");
	if (!text) return [];

	return text
		.split("&")
		.filter(Boolean)
		.map((pair) => {
			const at = pair.indexOf("=");
			const rawKey = at < 0 ? pair : pair.slice(0, at);
			const rawValue = at < 0 ? "" : pair.slice(at + 1);
			const safe = (value) => {
				const decoded = decodePlusAsSpace(value);
				return decoded.ok ? decoded.output : value;
			};
			return { key: safe(rawKey), value: safe(rawValue), raw: pair };
		});
}

/** Pairs back into a query string, each part encoded as a component. Pairs
    with an empty key are dropped — they would serialise to `&=value`, which
    no server reads back as anything. */
export function buildQuery(pairs) {
	return (pairs ?? [])
		.filter((pair) => String(pair.key ?? "").length > 0)
		.map(
			(pair) =>
				`${encodeURIComponent(pair.key)}=${encodeURIComponent(pair.value ?? "")}`,
		)
		.join("&");
}

/** Swaps a URL's query for one built from `pairs`, leaving everything else
    exactly as it was. Returns the input unchanged when it is not a URL. */
export function withQuery(input, pairs) {
	const text = String(input ?? "").trim();
	try {
		const url = new URL(text);
		const query = buildQuery(pairs);
		url.search = query ? `?${query}` : "";
		return url.toString();
	} catch {
		return text;
	}
}
