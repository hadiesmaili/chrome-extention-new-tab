import assert from "node:assert/strict";
import test from "node:test";
import { formatJson, tokenizeJson } from "../src/lib/tools.js";

/** The highlight layer is painted behind the textarea, so the tokens must
    reproduce the source exactly — a single dropped or added character shifts
    every following glyph out of alignment with the text the user is editing. */
const assertLossless = (src) => {
	const tokens = tokenizeJson(src);
	assert.equal(
		tokens.map((t) => t.text).join(""),
		src,
		"tokens must concatenate back to the exact input",
	);
	// `at` must point at where the token really starts, since it is the React key.
	for (const token of tokens) {
		assert.equal(
			src.slice(token.at, token.at + token.text.length),
			token.text,
			`token at ${token.at} must match its slice of the source`,
		);
	}
	return tokens;
};

const typesOf = (src, type) =>
	tokenizeJson(src)
		.filter((t) => t.type === type)
		.map((t) => t.text);

test("distinguishes keys from string values", () => {
	const src = '{"name": "hadi"}';
	assert.deepEqual(typesOf(src, "key"), ['"name"']);
	assert.deepEqual(typesOf(src, "string"), ['"hadi"']);
});

test("a key is still a key across whitespace and newlines before the colon", () => {
	assert.deepEqual(typesOf('{"a"\n  : 1}', "key"), ['"a"']);
});

test("an array of strings has no keys", () => {
	const src = '["a", "b"]';
	assert.deepEqual(typesOf(src, "key"), []);
	assert.deepEqual(typesOf(src, "string"), ['"a"', '"b"']);
});

test("classifies numbers, booleans and null apart", () => {
	const src =
		'{"a": 1, "b": -2.5, "c": 3e10, "d": true, "e": false, "f": null}';
	assert.deepEqual(typesOf(src, "number"), ["1", "-2.5", "3e10"]);
	assert.deepEqual(typesOf(src, "boolean"), ["true", "false"]);
	assert.deepEqual(typesOf(src, "null"), ["null"]);
});

test("a colon inside a string value does not make the next string a key", () => {
	const src = '{"url": "https://x.dev", "k": 1}';
	assert.deepEqual(typesOf(src, "key"), ['"url"', '"k"']);
	assert.deepEqual(typesOf(src, "string"), ['"https://x.dev"']);
});

test("an escaped quote does not end the string early", () => {
	const src = '{"a": "he said \\"hi\\" loudly"}';
	assert.deepEqual(typesOf(src, "string"), ['"he said \\"hi\\" loudly"']);
	assertLossless(src);
});

test("a trailing backslash at end of input does not overrun", () => {
	// `\\` consumes two characters, which could step past the end of the string.
	assertLossless('{"a": "x\\');
});

test("is lossless over a formatted document", () => {
	const src = formatJson(
		'{"a":[1,2,{"b":null}],"c":"d","e":true,"f":{"g":-0.5}}',
		2,
	);
	assertLossless(src);
});

test("is lossless over half-typed input", () => {
	// The editor colours while the user types, so no input may be rejected.
	for (const src of [
		"",
		"{",
		'{"',
		'{"a',
		'{"a"',
		'{"a":',
		'{"a": ',
		'{"a": tr',
		'{"a": -',
		"[1,",
		"nul",
		"  \n\t ",
	]) {
		assertLossless(src);
	}
});

test("unterminated string runs to end of input as a string, not a key", () => {
	assert.deepEqual(typesOf('{"a": "unclosed', "string"), ['"unclosed']);
});

test("merges runs of the same type but keeps distinct types apart", () => {
	const tokens = assertLossless('{"a": 1}');
	// No two neighbours share a type, or the merge in `push` failed.
	for (let i = 1; i < tokens.length; i++) {
		assert.notEqual(
			tokens[i].type,
			tokens[i - 1].type,
			"adjacent tokens of the same type must be merged",
		);
	}
});

test("every token carries a type the editor has a colour for", () => {
	const known = new Set([
		"key",
		"string",
		"number",
		"boolean",
		"null",
		"punct",
		"plain",
	]);
	const src = formatJson('{"a":[1,true,null,"s"],"b":{"c":-1.5e-3}}', 2);
	for (const token of tokenizeJson(src)) {
		assert.ok(known.has(token.type), `unexpected token type ${token.type}`);
	}
});
