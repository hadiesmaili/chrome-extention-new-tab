import assert from "node:assert/strict";
import test from "node:test";
import {
	cardsOn,
	defaultDashboard,
	hiddenCards,
	hideCard,
	moveCard,
	normalizeDashboard,
	showCard,
} from "../src/lib/dashboard.js";

test("normalizeDashboard: missing value gets the default layout", () => {
	assert.deepEqual(normalizeDashboard(undefined), defaultDashboard());
	assert.deepEqual(normalizeDashboard({}), defaultDashboard());
});

test("normalizeDashboard: keeps an explicitly empty layout", () => {
	assert.deepEqual(normalizeDashboard({ cards: [] }), { cards: [] });
});

test("normalizeDashboard: drops unknown ids and duplicates, repairs sides", () => {
	const layout = normalizeDashboard({
		cards: [
			{ id: "tasks", side: "end" },
			{ id: "bogus", side: "start" },
			{ id: "tasks", side: "start" },
			{ id: "notes", side: "middle" },
			null,
		],
	});
	assert.deepEqual(layout, {
		cards: [
			{ id: "tasks", side: "end" },
			{ id: "notes", side: "start" },
		],
	});
});

test("showCard / hideCard / hiddenCards", () => {
	let layout = defaultDashboard();
	assert.deepEqual(
		hiddenCards(layout).map((c) => c.id),
		["tasks", "notes"],
	);
	layout = showCard(layout, "tasks", "start");
	assert.deepEqual(
		cardsOn(layout, "start").map((c) => c.id),
		["today", "tasks"],
	);
	// Showing an already shown card moves it to the other column's end.
	layout = showCard(layout, "today", "end");
	assert.deepEqual(
		cardsOn(layout, "end").map((c) => c.id),
		["due", "today"],
	);
	layout = hideCard(layout, "due");
	assert.deepEqual(
		hiddenCards(layout).map((c) => c.id),
		["due", "notes"],
	);
});

test("moveCard swaps only within the same column", () => {
	const layout = {
		cards: [
			{ id: "today", side: "start" },
			{ id: "due", side: "end" },
			{ id: "tasks", side: "start" },
		],
	};
	const down = moveCard(layout, "today", 1);
	assert.deepEqual(
		cardsOn(down, "start").map((c) => c.id),
		["tasks", "today"],
	);
	assert.deepEqual(cardsOn(down, "end"), [{ id: "due", side: "end" }]);
	// Already at the edge: unchanged.
	assert.equal(moveCard(layout, "today", -1), layout);
	assert.equal(moveCard(layout, "due", 1), layout);
});
