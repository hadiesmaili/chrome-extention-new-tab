/* The hero's rotating line. `data/quotes.fa.json` holds the Persian pool —
   short sentences and classical couplets — and `data/quotes.en.json` the
   English one. Each entry has an optional `by` attribution and, in Persian,
   `\n` between the two halves of a couplet. The pool follows the interface
   language. */

import QUOTES_EN from "../data/quotes.en.json";
import QUOTES_FA from "../data/quotes.fa.json";
import { getLocale } from "../i18n/index.js";

export { QUOTES_EN, QUOTES_FA };

/** The pool for the active language. */
export const quotePool = () => (getLocale() === "fa" ? QUOTES_FA : QUOTES_EN);

/** One entry at random, or `null` if the pool is empty. */
export function randomQuote() {
	const pool = quotePool();
	if (pool.length === 0) return null;
	return pool[Math.floor(Math.random() * pool.length)];
}

/* The pick is cached per language: the hero re-renders every second with the
   clock, and switching tabs remounts the dashboard — both would otherwise
   re-roll the line while it is being read. A fresh new tab is a fresh module,
   so each open still gets its own quote; switching language gets one from the
   other pool. */
const current = {};

/** The quote for this page load in the active language. */
export function sessionQuote() {
	const locale = getLocale();
	if (current[locale] === undefined) current[locale] = randomQuote();
	return current[locale];
}
