import assert from "node:assert/strict";
import test from "node:test";
import { setLocale } from "../src/i18n/index.js";
import {
	errorMessage,
	HttpOllamaTransport,
	normalizeEndpoint,
	OllamaError,
	parseNdjson,
} from "../src/lib/ollama.js";

function streamFrom(chunks) {
	let index = 0;
	return new ReadableStream({
		pull(controller) {
			if (index === chunks.length) controller.close();
			else controller.enqueue(new TextEncoder().encode(chunks[index++]));
		},
	});
}

setLocale("fa");

test("normalizes scheme and trailing slash while rejecting unsafe protocols", () => {
	assert.equal(
		normalizeEndpoint("192.168.1.5:11434"),
		"http://192.168.1.5:11434",
	);
	assert.equal(
		normalizeEndpoint("http://192.168.1.5:11434/"),
		"http://192.168.1.5:11434",
	);
	assert.equal(
		normalizeEndpoint("https://ollama.example/api/"),
		"https://ollama.example/api",
	);
	assert.throws(() => normalizeEndpoint("file:///etc/passwd"), OllamaError);
	assert.throws(
		() => normalizeEndpoint("http://user:pass@localhost:11434"),
		OllamaError,
	);
});

test("parses multiple lines in one network chunk and JSON split across chunks", async () => {
	const all = [];
	for await (const item of parseNdjson(
		streamFrom([
			'{"message":{"thinking":"الف"}}\n{"message":',
			'{"content":"Hello"},"done":false}\n{"done":true}',
		]),
	))
		all.push(item);
	assert.deepEqual(all, [
		{ message: { thinking: "الف" } },
		{ message: { content: "Hello" }, done: false },
		{ done: true },
	]);
});

test("flushes a final JSON object without a trailing newline", async () => {
	const all = [];
	for await (const item of parseNdjson(
		streamFrom(['{"message":{"content":"ok"}}']),
	))
		all.push(item);
	assert.deepEqual(all, [{ message: { content: "ok" } }]);
});

test("reports malformed JSON as a readable Ollama streaming error", async () => {
	await assert.rejects(
		async () => {
			for await (const _ of parseNdjson(streamFrom(['{"message":\n']))) {
				/* consume */
			}
		},
		(error) => error instanceof OllamaError && error.code === "INVALID_STREAM",
	);
});

test("loads models from /api/tags and streams thinking separately from answer content", async () => {
	const originalFetch = globalThis.fetch;
	const calls = [];
	globalThis.fetch = async (url, init) => {
		calls.push({ url: String(url), init });
		if (String(url).endsWith("/api/tags"))
			return new Response(
				JSON.stringify({ models: [{ name: "gemma4:12b" }] }),
				{ status: 200 },
			);
		return new Response(
			streamFrom([
				'{"message":{"thinking":"مرحلهٔ فکر"}}\n',
				'{"message":{"content":"حاصل ۴ است."},"done":false}\n{"done":true}\n',
			]),
			{ status: 200 },
		);
	};
	try {
		const transport = new HttpOllamaTransport(() => "http://localhost:11434");
		assert.deepEqual(await transport.models(), [{ name: "gemma4:12b" }]);
		const events = [];
		for await (const event of transport.chat("gemma4:12b", [
			{ role: "user", content: "حاصل؟" },
		]))
			events.push(event);
		assert.deepEqual(events, [
			{ type: "thinking", text: "مرحلهٔ فکر" },
			{ type: "content", text: "حاصل ۴ است." },
			{ type: "complete" },
		]);
		const body = JSON.parse(calls[1].init.body);
		assert.equal(body.stream, true);
		assert.equal(body.messages[0].content, "حاصل؟");
		assert.equal(calls[0].url, "http://localhost:11434/api/tags");
	} finally {
		globalThis.fetch = originalFetch;
	}
});

test("maps 403 and 404 to useful Ollama errors", async () => {
	const originalFetch = globalThis.fetch;
	try {
		const transport = new HttpOllamaTransport(() => "http://192.168.1.5:11434");
		globalThis.fetch = async () => new Response("", { status: 403 });
		await assert.rejects(
			transport.models(),
			(error) =>
				error instanceof OllamaError &&
				error.code === "HTTP_403" &&
				error.message.includes("OLLAMA_ORIGINS"),
		);
		globalThis.fetch = async () => new Response("", { status: 404 });
		await assert.rejects(
			transport.models(),
			(error) =>
				error instanceof OllamaError &&
				error.code === "HTTP_404" &&
				error.message.includes("پیدا نشد"),
		);
	} finally {
		globalThis.fetch = originalFetch;
	}
});

test("maps failed fetch to an endpoint-specific connection message", async () => {
	const originalFetch = globalThis.fetch;
	try {
		globalThis.fetch = async () => {
			throw new TypeError("Failed to fetch");
		};
		const transport = new HttpOllamaTransport(() => "http://localhost:11434");
		await assert.rejects(
			transport.models(),
			(error) =>
				error instanceof OllamaError &&
				error.code === "CONNECTION" &&
				errorMessage(error).includes("localhost:11434"),
		);
	} finally {
		globalThis.fetch = originalFetch;
	}
});
