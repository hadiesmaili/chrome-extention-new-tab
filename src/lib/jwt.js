// JWT decoding, signing and verification for the «JWT» tool.
//
// Everything runs in the page: the HMAC comes from WebCrypto, which both the
// browser and node expose as `crypto.subtle`, so the signing path is testable
// outside a browser. No network — a token pasted here never leaves the tab,
// which is the only reason it is safe to paste one at all.
//
// Only the HMAC family is offered. RS/ES/PS signing needs a private key, and
// a tool that asks for one is a tool that invites pasting it somewhere; those
// tokens still decode here, they just cannot be re-signed.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const HMAC_ALGORITHMS = [
	{ alg: "HS256", hash: "SHA-256" },
	{ alg: "HS384", hash: "SHA-384" },
	{ alg: "HS512", hash: "SHA-512" },
];

export const hashFor = (alg) =>
	HMAC_ALGORITHMS.find((item) => item.alg === alg)?.hash ?? null;

/* ---------------------------------------------------------- base64url -- */

/** Base64url of raw bytes: the standard alphabet with `+/` swapped for `-_`
    and the padding dropped, which is what every segment of a JWT is in. */
export function bytesToBase64Url(bytes) {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

export function base64UrlToBytes(segment) {
	const normal = String(segment).replace(/-/g, "+").replace(/_/g, "/");
	// `atob` wants the padding back; a segment's length mod 4 is never 1.
	const padded = normal.padEnd(Math.ceil(normal.length / 4) * 4, "=");
	const binary = atob(padded);
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export const textToBase64Url = (text) =>
	bytesToBase64Url(encoder.encode(String(text)));

export const base64UrlToText = (segment) =>
	decoder.decode(base64UrlToBytes(segment));

/* ------------------------------------------------------------- decode -- */

/**
 * Takes a token apart.
 *
 * Never throws: a half-pasted or mistyped token is the normal state of the
 * input box while someone is typing into it. Whatever could be read comes
 * back, and `errors` says what could not — so the header can still be shown
 * when only the payload is corrupt.
 */
export function decodeToken(token) {
	const raw = String(token ?? "").trim();
	const parts = raw.split(".");
	const result = {
		header: null,
		payload: null,
		signature: parts[2] ?? "",
		parts,
		errors: [],
		valid: false,
	};
	if (!raw) return result;
	if (parts.length !== 3) {
		result.errors.push("یک JWT باید دقیقاً سه بخش جداشده با نقطه داشته باشد.");
		if (parts.length < 2) return result;
	}

	const read = (segment, name) => {
		try {
			return JSON.parse(base64UrlToText(segment));
		} catch {
			result.errors.push(
				`${name} قابل رمزگشایی نیست — Base64URL یا JSON خراب.`,
			);
			return null;
		}
	};

	result.header = read(parts[0], "هدر");
	result.payload = read(parts[1], "محتوا");
	result.valid =
		parts.length === 3 && Boolean(result.header) && Boolean(result.payload);
	return result;
}

/* -------------------------------------------------------------- claims -- */

/** The registered claims, with what each one means. Anything not listed is a
    private claim and is shown without a description. */
export const CLAIM_LABELS = {
	iss: "صادرکننده (issuer)",
	sub: "موضوع / شناسه کاربر (subject)",
	aud: "مخاطب (audience)",
	exp: "زمان انقضا (expiration)",
	nbf: "معتبر از (not before)",
	iat: "زمان صدور (issued at)",
	jti: "شناسه یکتای توکن",
	typ: "نوع توکن",
	alg: "الگوریتم امضا",
	kid: "شناسه کلید",
};

/** Claims whose value is a seconds-since-epoch timestamp. */
export const TIME_CLAIMS = ["exp", "nbf", "iat", "auth_time", "updated_at"];

/**
 * What the time claims say about the token right now.
 *
 * `now` is taken in milliseconds so a test can pin it. Claims that are absent
 * simply do not appear in the verdict — a token with no `exp` has not expired,
 * it just never expires, and saying "valid" about it would be a different
 * statement than the one the token makes.
 */
export function tokenTiming(payload, now = Date.now()) {
	const seconds = Math.floor(now / 1000);
	const timing = { expired: false, premature: false };
	if (!payload || typeof payload !== "object") return timing;

	if (typeof payload.exp === "number") {
		timing.exp = payload.exp;
		timing.expired = payload.exp <= seconds;
		timing.expiresIn = payload.exp - seconds;
	}
	if (typeof payload.nbf === "number") {
		timing.nbf = payload.nbf;
		timing.premature = payload.nbf > seconds;
	}
	if (typeof payload.iat === "number") {
		timing.iat = payload.iat;
		timing.age = seconds - payload.iat;
	}
	return timing;
}

/** A span of seconds as Persian text, used for "منقضی تا…" and "صادرشده…". */
export function humanSpan(seconds) {
	const value = Math.abs(Math.round(seconds));
	if (value < 60) return `${value} ثانیه`;
	if (value < 3600) return `${Math.round(value / 60)} دقیقه`;
	if (value < 86400) return `${Math.round(value / 3600)} ساعت`;
	if (value < 2592000) return `${Math.round(value / 86400)} روز`;
	if (value < 31536000) return `${Math.round(value / 2592000)} ماه`;
	return `${Math.round(value / 31536000)} سال`;
}

/* ------------------------------------------------------- sign / verify -- */

async function hmacKey(secret, hash, usages) {
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(String(secret)),
		{ name: "HMAC", hash },
		false,
		usages,
	);
}

/** The `header.payload` part of a token — what the signature is computed over
    and what a verifier re-computes. */
export function signingInput(header, payload) {
	return `${textToBase64Url(JSON.stringify(header))}.${textToBase64Url(
		JSON.stringify(payload),
	)}`;
}

/**
 * Builds and signs a token.
 *
 * `alg` is written into the header rather than read from it: a header saying
 * `HS512` next to an HS256 signature is exactly the kind of mismatch this
 * tool exists to avoid producing.
 */
export async function signToken({
	header = {},
	payload = {},
	secret,
	alg = "HS256",
}) {
	const hash = hashFor(alg);
	if (!hash) throw new Error(`الگوریتم ${alg} پشتیبانی نمی‌شود.`);
	if (!secret) throw new Error("برای امضا یک کلید مخفی لازم است.");

	const fullHeader = { ...header, alg, typ: header.typ ?? "JWT" };
	const input = signingInput(fullHeader, payload);
	const key = await hmacKey(secret, hash, ["sign"]);
	const signature = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, encoder.encode(input)),
	);
	return `${input}.${bytesToBase64Url(signature)}`;
}

/**
 * Checks a token's signature against a secret.
 *
 * Returns a verdict object rather than a bare boolean because "the signature
 * does not match" and "this token is signed with RS256 and cannot be checked
 * here" are different answers, and showing the second as a red cross would be
 * a lie about the token.
 */
export async function verifyToken(token, secret) {
	const parts = String(token ?? "")
		.trim()
		.split(".");
	if (parts.length !== 3)
		return { ok: false, checked: false, reason: "ساختار توکن کامل نیست." };

	const { header } = decodeToken(token);
	const alg = header?.alg;
	if (!alg)
		return { ok: false, checked: false, reason: "هدر الگوریتمی ندارد." };
	if (alg === "none")
		return {
			ok: false,
			checked: true,
			reason: "الگوریتم none یعنی توکن اصلاً امضا ندارد.",
		};

	const hash = hashFor(alg);
	if (!hash)
		return {
			ok: false,
			checked: false,
			reason: `بررسی ${alg} در این ابزار ممکن نیست — فقط خانواده HMAC.`,
		};
	if (!secret)
		return { ok: false, checked: false, reason: "کلید مخفی را وارد کنید." };

	try {
		const key = await hmacKey(secret, hash, ["verify"]);
		const ok = await crypto.subtle.verify(
			"HMAC",
			key,
			base64UrlToBytes(parts[2]),
			encoder.encode(`${parts[0]}.${parts[1]}`),
		);
		return {
			ok,
			checked: true,
			reason: ok ? "امضا با این کلید معتبر است." : "امضا با این کلید نمی‌خواند.",
		};
	} catch {
		return { ok: false, checked: false, reason: "بررسی امضا شکست خورد." };
	}
}
