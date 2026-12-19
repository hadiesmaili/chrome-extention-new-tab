// Pure, offline developer utilities used by the Quick Tools tab.

import { t } from "../i18n/index.js";
import { generatePassword } from "./password.js";

export const uuidV4 = () =>
	crypto.randomUUID
		? crypto.randomUUID()
		: "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
				const r =
					((crypto.getRandomValues(new Uint8Array(1))[0] / 255) * 16) | 0;
				return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
			});

export function nanoId(size = 10) {
	const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
	const bytes = crypto.getRandomValues(new Uint8Array(size));
	return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/* The password generator proper lives in `password.js`, with the character
   sets, the unbiased draw and the strength scoring the generator panel needs.
   This stays as the one-argument shorthand the other call sites use. */
export const randomPassword = (len = 20) => generatePassword({ length: len });

const randomInt = (max) => crypto.getRandomValues(new Uint32Array(1))[0] % max;

const pickDigit = (allowed) => allowed[randomInt(allowed.length)];

// Iranian national ID: 9 random digits + a checksum digit (mod-11 rule).
export function generateNationalId() {
	let digits;
	do {
		digits = Array.from({ length: 9 }, () => randomInt(10));
		// All-identical digits pass the checksum but are rejected as invalid.
	} while (digits.every((d) => d === digits[0]));

	const sum = digits.reduce((acc, d, i) => acc + d * (10 - i), 0);
	const rem = sum % 11;
	const check = rem < 2 ? rem : 11 - rem;
	return digits.join("") + check;
}

// Iranian postal code: 10 digits matching /^(?!(\d)\1{3})[13-9]{4}[1346-9][013-9]{5}$/
export function generatePostalCode() {
	const first = "13456789";
	const fifth = "1346789";
	const rest = "013456789";
	let head;
	do {
		head = Array.from({ length: 4 }, () => pickDigit(first)).join("");
		// The regex forbids the first four digits being identical.
	} while (head[0] === head[1] && head[1] === head[2] && head[2] === head[3]);

	const tail = Array.from({ length: 5 }, () => pickDigit(rest)).join("");
	return head + pickDigit(fifth) + tail;
}

export const encodeBase64 = (str) =>
	btoa(String.fromCharCode(...new TextEncoder().encode(str)));

export const decodeBase64 = (b64) => {
	const bin = atob(b64.trim());
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

export async function sha256(text) {
	const buf = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return Array.from(new Uint8Array(buf), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}

/** JWT payload/header decode — no signature verification, just inspection. */
export function decodeJwt(token) {
	const parts = token.trim().split(".");
	if (parts.length < 2) throw new Error(t("tools.jwtError"));
	const seg = (s) =>
		JSON.parse(decodeBase64(s.replace(/-/g, "+").replace(/_/g, "/")));
	return {
		header: seg(parts[0]),
		payload: seg(parts[1]),
		signature: parts[2] ?? "",
	};
}

export function formatJson(text, indent = 2) {
	return JSON.stringify(JSON.parse(text), null, indent);
}

export function minifyJson(text) {
	return JSON.stringify(JSON.parse(text));
}

/**
 * Splits JSON source into `{ at, text, type }` tokens for the editor's
 * highlight layer, where `at` is the token's start offset in the input. Returns
 * tokens rather than an HTML string on purpose: the input is whatever the user
 * pasted, so letting React render and escape each piece keeps it from becoming
 * an injection vector.
 *
 * Scanning is lexical, not `JSON.parse`-based, so a half-typed document still
 * colours instead of going blank. Every character lands in exactly one token —
 * the concatenation of `text` always reproduces the input byte for byte, which
 * the highlight layer depends on to stay aligned with the textarea.
 */
export function tokenizeJson(text) {
	const tokens = [];
	let i = 0;
	// Trailing whitespace is part of the preceding run, so `push` merges a
	// plain/punctuation token into the previous one of the same type.
	const push = (type, value, at) => {
		if (!value) return;
		const last = tokens[tokens.length - 1];
		if (last && last.type === type) last.text += value;
		else tokens.push({ at, type, text: value });
	};

	while (i < text.length) {
		const ch = text[i];

		if (ch === '"') {
			// Walk to the closing quote, honouring backslash escapes. An unterminated
			// string (still being typed) runs to end of input and is a string anyway.
			let j = i + 1;
			while (j < text.length) {
				if (text[j] === "\\") j += 2;
				else if (text[j] === '"') {
					j++;
					break;
				} else j++;
			}
			const raw = text.slice(i, Math.min(j, text.length));
			// A string is a key only when the next non-space character is a colon.
			let k = j;
			while (k < text.length && /\s/.test(text[k])) k++;
			push(text[k] === ":" ? "key" : "string", raw, i);
			i = j;
			continue;
		}

		if (/[-\d]/.test(ch)) {
			const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
			if (m) {
				push("number", m[0], i);
				i += m[0].length;
				continue;
			}
		}

		const word = /^(true|false|null)/.exec(text.slice(i));
		if (word) {
			push(word[0] === "null" ? "null" : "boolean", word[0], i);
			i += word[0].length;
			continue;
		}

		push(/[{}[\],:]/.test(ch) ? "punct" : "plain", ch, i);
		i++;
	}

	return tokens;
}

/**
 * Finds the foldable objects/arrays in a (possibly half-typed) JSON document:
 * every `{`/`[` whose matching closer sits on a later line. Returns a Map keyed
 * by the opener's 0-based line → `{ end, openCol, closeCol }`. When several
 * openers share a line (`[{`), the one spanning the most lines wins, so the
 * gutter toggle on that line folds the outermost block.
 *
 * Lexical like `tokenizeJson`, so brackets inside strings are ignored and an
 * unbalanced document still yields the blocks that do close.
 */
export function jsonFoldRanges(text) {
	const ranges = new Map();
	const stack = [];
	let line = 0;
	let col = 0;
	for (let i = 0; i < text.length; i++, col++) {
		const ch = text[i];
		if (ch === "\n") {
			line++;
			col = -1;
		} else if (ch === '"') {
			// Skip the string, honouring escapes. Strings cannot span lines in
			// valid JSON, but a half-typed one might — keep the line count honest.
			for (i++, col++; i < text.length; i++, col++) {
				if (text[i] === "\\") {
					i++;
					col++;
				} else if (text[i] === '"') break;
				else if (text[i] === "\n") {
					line++;
					col = -1;
				}
			}
		} else if (ch === "{" || ch === "[") {
			stack.push({ ch, line, col });
		} else if (ch === "}" || ch === "]") {
			const open = stack.pop();
			if (!open || open.ch !== (ch === "}" ? "{" : "[")) continue;
			if (line > open.line) {
				const prev = ranges.get(open.line);
				if (!prev || line > prev.end)
					ranges.set(open.line, {
						end: line,
						openCol: open.col,
						closeCol: col,
					});
			}
		}
	}
	return ranges;
}

/** Counts keys/arrays so the formatter can report something more useful than "ok". */
export function jsonStats(value) {
	let keys = 0;
	let nodes = 0;
	let depth = 0;
	const walk = (v, d) => {
		nodes++;
		depth = Math.max(depth, d);
		if (Array.isArray(v))
			v.forEach((x) => {
				walk(x, d + 1);
			});
		else if (v && typeof v === "object")
			Object.values(v).forEach((x) => {
				keys++;
				walk(x, d + 1);
			});
	};
	walk(value, 1);
	return { keys, nodes, depth };
}

const FA_WORDS =
	`لورم ایپسوم متن ساختگی با تولید سادگی نامفهوم از صنعت چاپ و استفاده از طراحان گرافیک
چاپگرها متون بلکه روزنامه مجله ستون سطر آنچنان لازم برای شرایط فعلی تکنولوژی مورد نیاز کاربردهای
متنوع هدف بهبود ابزارهای کاربردی بسیاری در زبان فارسی ایجاد کرده است تا با نرم‌افزارها شناخت بیشتری
را طراحی اساسا مورد استفاده قرار گیرد`
		.split(/\s+/)
		.filter(Boolean);

const EN_WORDS =
	`lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor
incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco
laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse
cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident`
		.split(/\s+/)
		.filter(Boolean);

const LENGTHS = { short: [18, 28], medium: [34, 52], long: [60, 90] };

export function generateLorem({
	lang = "fa",
	paragraphs = 2,
	length = "medium",
} = {}) {
	const words = lang === "fa" ? FA_WORDS : EN_WORDS;
	const [min, max] = LENGTHS[length] ?? LENGTHS.medium;
	const out = [];
	for (let p = 0; p < paragraphs; p++) {
		const n = min + Math.floor(Math.random() * (max - min + 1));
		const picked = [];
		for (let i = 0; i < n; i++)
			picked.push(words[Math.floor(Math.random() * words.length)]);
		let text = picked.join(" ");
		text = text.charAt(0).toUpperCase() + text.slice(1);
		out.push(text + (lang === "fa" ? "." : "."));
	}
	return out.join("\n\n");
}

export const countWords = (text) =>
	text.trim().split(/\s+/).filter(Boolean).length;

export async function copyToClipboard(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		// Clipboard API can be blocked when the page is not focused.
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		document.body.appendChild(ta);
		ta.select();
		const ok = document.execCommand("copy");
		ta.remove();
		return ok;
	}
}
