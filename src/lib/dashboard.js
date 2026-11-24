/*
 * The dashboard's side cards: which ones show, on which side of the hero, and
 * in what order. Pure data so the settings panel, the dashboard and the tests
 * share one model.
 *
 * The layout is stored as one ordered list of `{ id, side }`. A card that is
 * in the list is shown; a card that is not is hidden. `side` is logical —
 * `start` is the right edge in this RTL layout and `end` the left — and the
 * order of the list is the top-to-bottom order inside each column.
 */

export const DASHBOARD_SIDES = ["start", "end"];

/** Every card the dashboard can show, in the order the settings list them. */
export const DASHBOARD_CARDS = [
	{
		id: "today",
		label: "نمای امروز",
		hint: "آمار تمرکز، تسک‌های باز و پیشرفت",
	},
	{
		id: "due",
		label: "سررسیدها",
		hint: "عقب‌افتاده‌ها، این ماه و سه قسط بعدی",
	},
	{
		id: "tasks",
		label: "تسک‌ها",
		hint: "کارهای باز به ترتیب اولویت و سررسید",
	},
	{
		id: "notes",
		label: "یادداشت‌ها",
		hint: "یادداشت‌های سنجاق‌شده و تازه‌ترین‌ها",
	},
];

const CARD_IDS = new Set(DASHBOARD_CARDS.map((card) => card.id));

export const isDashboardCard = (id) => CARD_IDS.has(id);

export const cardInfo = (id) => DASHBOARD_CARDS.find((card) => card.id === id);

/** What every install had before the layout became configurable. */
export const defaultDashboard = () => ({
	cards: [
		{ id: "today", side: "start" },
		{ id: "due", side: "end" },
	],
});

/**
 * Repairs a stored layout: unknown ids and duplicates are dropped, a bad side
 * falls back to `start`. A missing or malformed value — a backup from before
 * the setting existed — gets the default layout, not an empty dashboard. An
 * explicitly empty list is kept: that is a user who hid every card.
 */
export function normalizeDashboard(raw) {
	if (!raw || typeof raw !== "object" || !Array.isArray(raw.cards))
		return defaultDashboard();
	const seen = new Set();
	const cards = [];
	for (const card of raw.cards) {
		if (!card || !isDashboardCard(card.id) || seen.has(card.id)) continue;
		seen.add(card.id);
		cards.push({
			id: card.id,
			side: DASHBOARD_SIDES.includes(card.side) ? card.side : "start",
		});
	}
	return { cards };
}

/** The cards of one column, top to bottom. */
export const cardsOn = (layout, side) =>
	layout.cards.filter((card) => card.side === side);

/** Catalogue entries that are not on the dashboard. */
export const hiddenCards = (layout) =>
	DASHBOARD_CARDS.filter(
		(card) => !layout.cards.some((shown) => shown.id === card.id),
	);

/** Shows `id` at the bottom of `side`. Already shown, it moves there. */
export function showCard(layout, id, side) {
	if (!isDashboardCard(id) || !DASHBOARD_SIDES.includes(side)) return layout;
	return {
		cards: [...layout.cards.filter((card) => card.id !== id), { id, side }],
	};
}

export const hideCard = (layout, id) => ({
	cards: layout.cards.filter((card) => card.id !== id),
});

/**
 * Swaps `id` with its neighbour in the same column; `dir` is -1 for up and 1
 * for down. A card already at that end of its column stays put.
 */
export function moveCard(layout, id, dir) {
	const at = layout.cards.findIndex((card) => card.id === id);
	if (at === -1) return layout;
	const { side } = layout.cards[at];
	let to = at + dir;
	while (to >= 0 && to < layout.cards.length && layout.cards[to].side !== side)
		to += dir;
	if (to < 0 || to >= layout.cards.length) return layout;
	const cards = [...layout.cards];
	[cards[at], cards[to]] = [cards[to], cards[at]];
	return { cards };
}
