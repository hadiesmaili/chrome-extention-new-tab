/* The hero's rotating line. `data/quotes.json` holds the pool — short Persian
   sentences and classical couplets, each with an optional `by` attribution and
   `\n` between the two halves of a couplet. */

import QUOTES from "../data/quotes.json";

export { QUOTES };

/** One entry at random, or `null` if the pool is empty. */
export function randomQuote() {
	if (QUOTES.length === 0) return null;
	return QUOTES[Math.floor(Math.random() * QUOTES.length)];
}

let current;

/**
 * The quote for this page load. Picked once and cached at module scope: the
 * hero re-renders every second with the clock, and switching tabs remounts the
 * dashboard — both would otherwise re-roll the line while it is being read. A
 * fresh new tab is a fresh module, so each open still gets its own quote.
 */
export function sessionQuote() {
	if (current === undefined) current = randomQuote();
	return current;
}
