import assert from "node:assert/strict";
import test from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	base64UrlToText,
	bytesToBase64Url,
	decodeToken,
	hashFor,
	humanSpan,
	signingInput,
	signToken,
	textToBase64Url,
	tokenTiming,
	verifyToken,
} from "../src/lib/jwt.js";

setLocale("fa");

// `atob`/`btoa` are globals in the browser and in modern node alike; the
// module uses them directly, so nothing has to be stubbed here.

test("base64url round-trips and carries no padding", () => {
	const encoded = textToBase64Url("سلام dev?+/");
	assert.doesNotMatch(encoded, /[+/=]/);
	assert.equal(base64UrlToText(encoded), "سلام dev?+/");
	// Bytes whose base64 contains both + and / land on - and _ instead.
	assert.equal(bytesToBase64Url(new Uint8Array([251, 255, 190])), "-_--");
});

test("decoding reports what it could read and what it could not", () => {
	const token = `${textToBase64Url('{"alg":"HS256","typ":"JWT"}')}.${textToBase64Url(
		'{"sub":"42"}',
	)}.sig`;
	const decoded = decodeToken(token);
	assert.deepEqual(decoded.header, { alg: "HS256", typ: "JWT" });
	assert.deepEqual(decoded.payload, { sub: "42" });
	assert.equal(decoded.signature, "sig");
	assert.equal(decoded.valid, true);
	assert.deepEqual(decoded.errors, []);

	// Two segments: the structure error is reported, the header still decodes.
	const short = decodeToken(`${textToBase64Url('{"alg":"HS256"}')}.x`);
	assert.deepEqual(short.header, { alg: "HS256" });
	assert.equal(short.valid, false);
	assert.equal(short.errors.length, 2);

	// Empty input is not an error, it is an empty box.
	assert.deepEqual(decodeToken("").errors, []);
	assert.equal(decodeToken("   ").valid, false);
});

test("timing reads exp, nbf and iat against a pinned clock", () => {
	const now = 1_700_000_000_000; // ms
	const seconds = now / 1000;
	const live = tokenTiming(
		{ exp: seconds + 600, iat: seconds - 60, nbf: seconds - 10 },
		now,
	);
	assert.equal(live.expired, false);
	assert.equal(live.premature, false);
	assert.equal(live.expiresIn, 600);
	assert.equal(live.age, 60);

	const dead = tokenTiming({ exp: seconds - 1 }, now);
	assert.equal(dead.expired, true);

	const early = tokenTiming({ nbf: seconds + 30 }, now);
	assert.equal(early.premature, true);

	// A token with no time claims has not expired — it never expires.
	assert.deepEqual(tokenTiming({ sub: "x" }, now), {
		expired: false,
		premature: false,
	});
	assert.deepEqual(tokenTiming(null, now), {
		expired: false,
		premature: false,
	});
});

test("spans read as text, in both directions", () => {
	assert.equal(humanSpan(30), "30 ثانیه");
	assert.equal(humanSpan(-30), "30 ثانیه");
	assert.equal(humanSpan(3600), "1 ساعت");
	assert.equal(humanSpan(86400 * 40), "1 ماه");
});

test("signing produces a token that verifies, and only with its own key", async () => {
	const token = await signToken({
		payload: { sub: "42", name: "DevTab" },
		secret: "secret",
		alg: "HS256",
	});
	const decoded = decodeToken(token);
	assert.equal(decoded.valid, true);
	assert.deepEqual(decoded.header, { alg: "HS256", typ: "JWT" });
	assert.equal(decoded.payload.sub, "42");

	const good = await verifyToken(token, "secret");
	assert.equal(good.ok, true);
	assert.equal(good.checked, true);

	const bad = await verifyToken(token, "other");
	assert.equal(bad.ok, false);
	assert.equal(bad.checked, true);

	// A tampered payload invalidates the signature, which is the whole point.
	const parts = token.split(".");
	parts[1] = textToBase64Url('{"sub":"admin"}');
	assert.equal((await verifyToken(parts.join("."), "secret")).ok, false);
});

test("the header always states the algorithm that actually signed", async () => {
	for (const alg of ["HS256", "HS384", "HS512"]) {
		const token = await signToken({ payload: {}, secret: "k", alg });
		assert.equal(decodeToken(token).header.alg, alg);
		assert.equal((await verifyToken(token, "k")).ok, true);
	}
	await assert.rejects(
		signToken({ payload: {}, secret: "k", alg: "RS256" }),
		/RS256/,
	);
	await assert.rejects(signToken({ payload: {}, secret: "" }), /کلید مخفی/);
	assert.equal(hashFor("HS384"), "SHA-384");
	assert.equal(hashFor("ES256"), null);
});

test("what cannot be checked is reported as unchecked, not as invalid", async () => {
	const unsigned = `${textToBase64Url('{"alg":"none"}')}.${textToBase64Url("{}")}.`;
	const none = await verifyToken(unsigned, "secret");
	assert.equal(none.ok, false);
	assert.equal(none.checked, true);

	const rs = `${textToBase64Url('{"alg":"RS256"}')}.${textToBase64Url("{}")}.sig`;
	const verdict = await verifyToken(rs, "secret");
	assert.equal(verdict.ok, false);
	assert.equal(verdict.checked, false);

	// Missing pieces are structural, not cryptographic.
	assert.equal((await verifyToken("a.b", "s")).checked, false);
	const token = await signToken({ payload: {}, secret: "k" });
	assert.equal((await verifyToken(token, "")).checked, false);
});

test("the signing input is the first two segments, joined", () => {
	const input = signingInput({ alg: "HS256" }, { sub: "1" });
	assert.equal(input.split(".").length, 2);
	assert.deepEqual(JSON.parse(base64UrlToText(input.split(".")[1])), {
		sub: "1",
	});
});
