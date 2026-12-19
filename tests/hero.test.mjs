import assert from "node:assert/strict";
import test from "node:test";
import {
	addHeroBlob,
	defaultHero,
	HERO_BLOBS,
	normalizeHero,
	removeHeroBlob,
	setHeroBlob,
} from "../src/lib/hero.js";

test("normalizeHero: missing value gets the defaults", () => {
	assert.deepEqual(normalizeHero(undefined), defaultHero());
	assert.deepEqual(normalizeHero("x"), defaultHero());
});

test("normalizeHero: clamps numbers, drops bad colours, keeps booleans", () => {
	const hero = normalizeHero({
		speed: 999,
		blur: -5,
		intensity: "abc",
		showQuote: false,
		showClock: "no",
		colors: ["#FF0000", "red", 3, "#00ff00"],
	});
	assert.equal(hero.speed, 60);
	assert.equal(hero.blur, 0);
	assert.equal(hero.intensity, defaultHero().intensity);
	assert.equal(hero.showQuote, false);
	assert.equal(hero.showClock, true);
	assert.deepEqual(hero.colors, ["#ff0000", "#00ff00"]);
});

test("normalizeHero: keeps an empty colour list and caps a long one", () => {
	assert.deepEqual(normalizeHero({ colors: [] }).colors, []);
	const many = Array.from({ length: 10 }, () => "#123456");
	assert.equal(normalizeHero({ colors: many }).colors.length, HERO_BLOBS.max);
});

test("blob add / set / remove", () => {
	let hero = normalizeHero({ colors: [] });
	for (let i = 0; i < HERO_BLOBS.max + 2; i++) hero = addHeroBlob(hero);
	assert.equal(hero.colors.length, HERO_BLOBS.max);
	hero = setHeroBlob(hero, 0, "#ABCDEF");
	assert.equal(hero.colors[0], "#abcdef");
	assert.equal(setHeroBlob(hero, 0, "nope"), hero);
	hero = removeHeroBlob(hero, 0);
	assert.equal(hero.colors.length, HERO_BLOBS.max - 1);
});
