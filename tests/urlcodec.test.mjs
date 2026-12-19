import assert from "node:assert/strict";
import test from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	buildQuery,
	convertUrl,
	decodePlusAsSpace,
	parseQuery,
	splitUrl,
	withQuery,
} from "../src/lib/urlcodec.js";

setLocale("fa");

test("the component codec escapes the reserved characters, the URL one does not", () => {
	const url = "https://a.test/p?q=1&r=2";
	assert.equal(
		convertUrl("encode-component", url).output,
		"https%3A%2F%2Fa.test%2Fp%3Fq%3D1%26r%3D2",
	);
	// encodeURI leaves the structure alone — that is the distinction the two
	// modes exist to make visible.
	assert.equal(convertUrl("encode-url", url).output, url);
	assert.equal(convertUrl("encode-url", "a b/ج").output, "a%20b/%D8%AC");
});

test("round-trips survive both directions", () => {
	const value = "سلام دنیا & co/x?y=1";
	const encoded = convertUrl("encode-component", value).output;
	assert.equal(convertUrl("decode-component", encoded).output, value);
	const full = "https://a.test/راه?q=سلام";
	assert.equal(
		convertUrl("decode-url", convertUrl("encode-url", full).output).output,
		full,
	);
});

test("a broken escape fails with a message, not a URIError", () => {
	const bad = convertUrl("decode-component", "%zz");
	assert.equal(bad.ok, false);
	assert.match(bad.error, /٪/);
	assert.equal(convertUrl("decode-component", "100%").ok, false);
	// An unknown mode is a programming error, reported the same way.
	assert.equal(convertUrl("nope", "x").ok, false);
	// Empty input is never an error.
	assert.deepEqual(convertUrl("decode-component", ""), {
		ok: true,
		output: "",
	});
});

test("form values treat + as a space only when asked", () => {
	assert.equal(decodePlusAsSpace("a+b").output, "a b");
	assert.equal(convertUrl("decode-component", "a+b").output, "a+b");
});

test("splitting a URL names its parts and masks the password", () => {
	const parts = splitUrl("https://user:hunter2@a.test:8443/p/q?x=1#frag");
	assert.equal(parts.protocol, "https");
	assert.equal(parts.host, "a.test");
	assert.equal(parts.port, "8443");
	assert.equal(parts.path, "/p/q");
	assert.equal(parts.query, "x=1");
	assert.equal(parts.hash, "frag");
	assert.equal(parts.username, "user");
	assert.doesNotMatch(parts.password, /hunter2/);
	// Not a URL yet — the normal state of a box being typed into.
	assert.equal(splitUrl("example.com"), null);
	assert.equal(splitUrl(""), null);
});

test("query parsing keeps order, keeps repeats and decodes values", () => {
	const pairs = parseQuery(
		"https://a.test/p?q=%D8%B3%D9%84%D8%A7%D9%85&tag=a&tag=b&flag",
	);
	assert.deepEqual(
		pairs.map((pair) => [pair.key, pair.value]),
		[
			["q", "سلام"],
			["tag", "a"],
			["tag", "b"],
			["flag", ""],
		],
	);
	// A bare query string, with and without the leading "?".
	assert.equal(parseQuery("?a=1&b=2").length, 2);
	assert.equal(parseQuery("a=1&b=2").length, 2);
	assert.deepEqual(parseQuery(""), []);
	assert.deepEqual(parseQuery("https://a.test/p"), []);
	// "+" is a space in a query value.
	assert.equal(parseQuery("?q=a+b")[0].value, "a b");
});

test("building a query encodes each part and drops nameless pairs", () => {
	assert.equal(
		buildQuery([
			{ key: "q", value: "سلام دنیا" },
			{ key: "r", value: "a&b" },
			{ key: "", value: "x" },
		]),
		"q=%D8%B3%D9%84%D8%A7%D9%85%20%D8%AF%D9%86%DB%8C%D8%A7&r=a%26b",
	);
	assert.equal(buildQuery([]), "");
});

test("rewriting a query leaves the rest of the URL alone", () => {
	const out = withQuery("https://a.test/p?x=1#frag", [
		{ key: "y", value: "2" },
	]);
	assert.equal(out, "https://a.test/p?y=2#frag");
	// Emptying the pairs drops the "?" too.
	assert.equal(withQuery("https://a.test/p?x=1", []), "https://a.test/p");
	// Not a URL: handed back untouched rather than mangled.
	assert.equal(withQuery("not a url", [{ key: "a", value: "1" }]), "not a url");
});
