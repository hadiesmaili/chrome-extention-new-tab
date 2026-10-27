import assert from "node:assert/strict";
import test from "node:test";
import {
	allFormats,
	COLOR_FORMATS,
	CVD_TYPES,
	cmykToRgb,
	contrastRatio,
	formatColor,
	HARMONIES,
	harmony,
	hslToRgb,
	hsvToRgb,
	labToRgb,
	luminance,
	mixColors,
	NAMED_COLORS,
	parseColor,
	randomColor,
	readableText,
	rgba,
	rgbToCmyk,
	rgbToHsl,
	rgbToHsv,
	rgbToLab,
	rotateHue,
	round,
	sameColor,
	shadeScale,
	simulateCvd,
	toCss,
	toGrayscale,
	wcagGrades,
} from "../src/lib/color.js";

/* ------------------------------------------------------------- fixtures -- */

const RED = rgba(255, 0, 0);
const WHITE = rgba(255, 255, 255);
const BLACK = rgba(0, 0, 0);
const TEAL = rgba(23, 162, 184);

/** Asserts two colours match, allowing `tolerance` per channel for the
    round-trips that go through a float space. */
const assertClose = (actual, expected, tolerance = 1, message = "") => {
	for (const key of ["r", "g", "b"]) {
		assert.ok(
			Math.abs(actual[key] - expected[key]) <= tolerance,
			`${message} ${key}: got ${actual[key]}, expected ~${expected[key]}`,
		);
	}
};

/* --------------------------------------------------------------- parsing -- */

test("parses every hex length, with and without the hash", () => {
	assert.deepEqual(parseColor("#ff0000"), RED);
	assert.deepEqual(parseColor("ff0000"), RED, "a bare hex is common on paste");
	assert.deepEqual(parseColor("#f00"), RED, "3-digit shorthand");
	assert.deepEqual(parseColor("#FF0000"), RED, "case must not matter");
	// 4- and 8-digit carry alpha.
	assert.deepEqual(parseColor("#ff000080"), rgba(255, 0, 0, 128 / 255));
	assert.deepEqual(parseColor("#f008"), rgba(255, 0, 0, 136 / 255));
	// 4 digits is shorthand RGBA, so #ff00 is red at zero alpha, not a reject.
	assert.deepEqual(parseColor("#ff00"), rgba(255, 255, 0, 0));
	// A length that is not 3/4/6/8 is not a hex colour at all.
	assert.equal(parseColor("#12345"), null);
	assert.equal(parseColor("#1234567"), null);
	assert.equal(parseColor("#1"), null);
	assert.equal(parseColor("#12"), null);
});

test("Android ARGB puts alpha first, unlike CSS hex", () => {
	// The two differ only in channel order, which is exactly why they are
	// separate formats — and why Android output is not fed back to the parser.
	const color = rgba(255, 0, 0, 0.5);
	assert.equal(formatColor(color, "android"), "#80FF0000");
	assert.equal(formatColor(color, "hexa"), "#FF000080");
	// Reading the Android string as CSS gives a different colour; that is the
	// documented asymmetry, asserted so a future change cannot mask it.
	assert.deepEqual(parseColor("#80FF0000"), rgba(128, 255, 0, 0));
});

test("parses rgb and rgba in both legacy and modern syntax", () => {
	assert.deepEqual(parseColor("rgb(255, 0, 0)"), RED);
	assert.deepEqual(parseColor("rgb(255 0 0)"), RED, "space-separated");
	assert.deepEqual(parseColor("RGB(255,0,0)"), RED, "case-insensitive");
	assert.deepEqual(parseColor("rgba(255, 0, 0, 0.5)"), rgba(255, 0, 0, 0.5));
	assert.deepEqual(
		parseColor("rgb(255 0 0 / 50%)"),
		rgba(255, 0, 0, 0.5),
		"modern slash-alpha with a percentage",
	);
	assert.deepEqual(parseColor("rgb(100%, 0%, 0%)"), RED, "percentage channels");
	// Out-of-range values clamp rather than producing a broken colour.
	assert.deepEqual(parseColor("rgb(300, -20, 0)"), RED);
	assert.equal(parseColor("rgb(255, 0)"), null, "too few channels");
	assert.equal(parseColor("rgb(a, b, c)"), null);
});

test("parses hsl, hsv and hsb", () => {
	assert.deepEqual(parseColor("hsl(0, 100%, 50%)"), RED);
	assert.deepEqual(parseColor("hsl(120 100% 50%)"), rgba(0, 255, 0));
	assert.deepEqual(
		parseColor("hsla(240, 100%, 50%, 0.25)"),
		rgba(0, 0, 255, 0.25),
	);
	assert.deepEqual(
		parseColor("hsl(0deg, 100%, 50%)"),
		RED,
		"a deg suffix is valid",
	);
	// Hue wraps rather than failing.
	assert.deepEqual(parseColor("hsl(360, 100%, 50%)"), RED);
	assert.deepEqual(parseColor("hsl(-120, 100%, 50%)"), rgba(0, 0, 255));
	// HSV and its HSB alias must agree.
	assert.deepEqual(parseColor("hsv(0, 100%, 100%)"), RED);
	assert.deepEqual(parseColor("hsb(0, 100%, 100%)"), RED);
});

test("parses cmyk and lab", () => {
	assert.deepEqual(parseColor("cmyk(0%, 100%, 100%, 0%)"), RED);
	assert.deepEqual(parseColor("cmyk(0, 0, 0, 100)"), BLACK);
	// LAB for pure red, from the standard conversion.
	assertClose(parseColor("lab(53.24 80.09 67.2)"), RED, 2, "lab red");
	assertClose(parseColor("lab(100 0 0)"), WHITE, 1, "lab white");
	assertClose(parseColor("lab(0 0 0)"), BLACK, 1, "lab black");
});

test("parses the named colours it claims to support", () => {
	assert.deepEqual(parseColor("red"), RED);
	assert.deepEqual(parseColor("WHITE"), WHITE, "case-insensitive");
	assert.deepEqual(
		parseColor("  black  "),
		BLACK,
		"surrounding space is trimmed",
	);
	assert.deepEqual(parseColor("rebeccapurple"), rgba(102, 51, 153));
	assert.deepEqual(parseColor("transparent"), rgba(0, 0, 0, 0));
	// Both spellings of grey resolve to the same colour.
	assert.deepEqual(parseColor("gray"), parseColor("grey"));
	// Every table entry must actually parse — a malformed row would otherwise
	// only surface when a user typed that one name.
	for (const name of Object.keys(NAMED_COLORS)) {
		const parsed = parseColor(name);
		assert.ok(parsed, `${name} must parse`);
		assert.ok(
			Number.isFinite(parsed.r) && Number.isFinite(parsed.a),
			`${name} produced a broken colour`,
		);
	}
});

test("rejects junk instead of silently returning black", () => {
	for (const junk of [
		"",
		"   ",
		"notacolor",
		"#",
		"#xyz",
		"rgb(",
		"rgb()",
		"hsl(a,b,c)",
		"oklch(0.7 0.1 200)", // a real format, but not one this tool handles
		null,
		undefined,
		42,
		{},
	]) {
		assert.equal(
			parseColor(junk),
			null,
			`${JSON.stringify(junk)} must not parse`,
		);
	}
});

/* ----------------------------------------------------------- round trips -- */

test("HSL round-trips exactly for the primaries and a mid colour", () => {
	for (const color of [
		RED,
		rgba(0, 255, 0),
		rgba(0, 0, 255),
		TEAL,
		WHITE,
		BLACK,
	]) {
		const back = hslToRgb(rgbToHsl(color), color.a);
		assert.deepEqual(back, color, `${toCss(color)} did not survive HSL`);
	}
});

test("HSV round-trips exactly, and agrees with HSL on greys", () => {
	for (const color of [RED, TEAL, WHITE, BLACK, rgba(128, 128, 128)]) {
		assert.deepEqual(hsvToRgb(rgbToHsv(color), color.a), color);
	}
	// A grey has no hue in either space; saturation is what must be zero.
	assert.equal(rgbToHsv(rgba(128, 128, 128)).s, 0);
	assert.equal(rgbToHsl(rgba(128, 128, 128)).s, 0);
});

test("CMYK round-trips, and pure black stays pure black", () => {
	for (const color of [RED, TEAL, WHITE]) {
		assertClose(cmykToRgb(rgbToCmyk(color), color.a), color, 1, toCss(color));
	}
	// The k === 1 branch: no divide-by-zero, and the result is black.
	assert.deepEqual(rgbToCmyk(BLACK), { c: 0, m: 0, y: 0, k: 100 });
	assert.deepEqual(cmykToRgb({ c: 0, m: 0, y: 0, k: 100 }), BLACK);
});

test("LAB round-trips within a channel of the original", () => {
	for (const color of [RED, TEAL, WHITE, BLACK, rgba(200, 180, 40)]) {
		assertClose(labToRgb(rgbToLab(color), color.a), color, 1, toCss(color));
	}
	// Known anchors: white is L=100, black is L=0, both neutral.
	const white = rgbToLab(WHITE);
	assert.ok(Math.abs(white.l - 100) < 0.1);
	assert.ok(Math.abs(white.a) < 0.1 && Math.abs(white.b) < 0.1);
	assert.ok(Math.abs(rgbToLab(BLACK).l) < 0.1);
});

test("alpha survives every conversion that is handed it", () => {
	const translucent = rgba(23, 162, 184, 0.4);
	assert.equal(hslToRgb(rgbToHsl(translucent), translucent.a).a, 0.4);
	assert.equal(hsvToRgb(rgbToHsv(translucent), translucent.a).a, 0.4);
	assert.equal(labToRgb(rgbToLab(translucent), translucent.a).a, 0.4);
	assert.equal(cmykToRgb(rgbToCmyk(translucent), translucent.a).a, 0.4);
});

test("channels are clamped, and a broken alpha falls back to opaque", () => {
	assert.deepEqual(rgba(300, -5, 1.6), { r: 255, g: 0, b: 2, a: 1 });
	assert.equal(rgba(0, 0, 0, Number.NaN).a, 1, "NaN alpha must not propagate");
	assert.equal(rgba(0, 0, 0, 5).a, 1);
	assert.equal(rgba(0, 0, 0, -1).a, 0);
});

/* ------------------------------------------------------------ formatting -- */

test("each format produces the string it advertises", () => {
	assert.equal(formatColor(RED, "hex"), "#FF0000");
	assert.equal(formatColor(RED, "rgb"), "rgb(255, 0, 0)");
	assert.equal(formatColor(RED, "hsl"), "hsl(0, 100%, 50%)");
	assert.equal(formatColor(RED, "hsv"), "hsv(0, 100%, 100%)");
	assert.equal(formatColor(RED, "cmyk"), "cmyk(0%, 100%, 100%, 0%)");
	assert.equal(formatColor(RED, "tailwind"), "bg-[#ff0000]");
	assert.equal(formatColor(RED, "css-var"), "--color: 255 0 0;");

	const half = rgba(255, 0, 0, 0.5);
	assert.equal(formatColor(half, "rgba"), "rgba(255, 0, 0, 0.5)");
	assert.equal(formatColor(half, "hexa"), "#FF000080");
	// Android puts alpha first — the whole reason it is a separate format.
	assert.equal(formatColor(half, "android"), "#80FF0000");
	assert.match(formatColor(half, "swift"), /alpha: 0\.5/);
	// An unknown key falls back rather than returning undefined mid-render.
	assert.equal(formatColor(RED, "nope"), formatColor(RED, "hex"));
});

test("every format round-trips back through the parser", () => {
	// This is the contract that makes the tool useful: anything it emits, it
	// must be able to read back.
	//
	// Four formats are excluded by design, not by oversight:
	//   css-var, tailwind, swift — code snippets, not colour literals.
	//   android — ARGB puts alpha first, so "#80FF0000" is a valid Android
	//     colour and a *different* CSS one. It is covered separately below.
	const skip = new Set(["css-var", "tailwind", "swift", "android"]);
	const color = rgba(23, 162, 184, 0.6);
	for (const { key, label, alpha, value } of allFormats(color)) {
		if (skip.has(key)) continue;
		const back = parseColor(value);
		assert.ok(back, `${label} produced an unparseable "${value}"`);
		assertClose(back, color, 2, `${label} ("${value}")`);
		if (alpha)
			assert.ok(
				Math.abs(back.a - color.a) < 0.01,
				`${label} lost alpha: ${back.a}`,
			);
		else assert.equal(back.a, 1, `${label} must come back opaque`);
	}
});

test("formats declare their alpha support honestly", () => {
	// The UI warns off this flag, so a wrong value would mislead rather than
	// merely look odd.
	const byKey = Object.fromEntries(COLOR_FORMATS.map((f) => [f.key, f]));
	for (const key of ["hexa", "rgba", "hsla", "swift", "android"])
		assert.equal(byKey[key].alpha, true, `${key} does carry alpha`);
	for (const key of ["hex", "rgb", "hsl", "hsv", "cmyk", "lab"])
		assert.equal(byKey[key].alpha, false, `${key} does not carry alpha`);

	// A format claiming no alpha must genuinely produce the same string
	// whatever the opacity.
	for (const f of COLOR_FORMATS.filter((f) => !f.alpha)) {
		assert.equal(
			f.format(rgba(10, 20, 30, 1)),
			f.format(rgba(10, 20, 30, 0.3)),
			`${f.label} leaks alpha`,
		);
	}
});

test("the format list is well formed", () => {
	const keys = COLOR_FORMATS.map((f) => f.key);
	assert.equal(new Set(keys).size, keys.length, "keys must be unique");
	for (const f of COLOR_FORMATS) {
		assert.equal(typeof f.label, "string");
		assert.ok(f.label.length > 0);
		assert.equal(typeof f.format(TEAL), "string");
	}
});

test("rounding trims noise without losing precision that matters", () => {
	assert.equal(round(1.005, 2), 1.0);
	assert.equal(round(0.1 + 0.2, 3), 0.3, "float noise is what this is for");
	assert.equal(round(188.4999, 0), 188);
	assert.equal(round(5, 2), 5);
});

/* -------------------------------------------------- contrast and harmony -- */

test("contrast ratio matches the WCAG anchors", () => {
	// The two values the spec pins down.
	assert.equal(round(contrastRatio(WHITE, BLACK), 2), 21);
	assert.equal(contrastRatio(RED, RED), 1, "a colour against itself is 1:1");
	// Symmetric: the order of the pair cannot change the ratio.
	assert.equal(contrastRatio(TEAL, WHITE), contrastRatio(WHITE, TEAL));
	// And always inside the defined range.
	for (const a of [RED, TEAL, WHITE, BLACK, rgba(128, 128, 128)]) {
		for (const b of [RED, TEAL, WHITE, BLACK]) {
			const ratio = contrastRatio(a, b);
			assert.ok(ratio >= 1 && ratio <= 21, `${ratio} is out of range`);
		}
	}
});

test("luminance is ordered and bounded", () => {
	assert.equal(round(luminance(WHITE), 4), 1);
	assert.equal(luminance(BLACK), 0);
	// Green contributes most to perceived brightness, blue least.
	assert.ok(luminance(rgba(0, 255, 0)) > luminance(RED));
	assert.ok(luminance(RED) > luminance(rgba(0, 0, 255)));
});

test("WCAG grades flip at exactly the published thresholds", () => {
	assert.deepEqual(wcagGrades(21), {
		aaNormal: true,
		aaLarge: true,
		aaaNormal: true,
		aaaLarge: true,
	});
	assert.deepEqual(wcagGrades(1), {
		aaNormal: false,
		aaLarge: false,
		aaaNormal: false,
		aaaLarge: false,
	});
	// Boundaries are inclusive, as the spec states them.
	assert.equal(wcagGrades(4.5).aaNormal, true);
	assert.equal(wcagGrades(4.49).aaNormal, false);
	assert.equal(wcagGrades(3).aaLarge, true);
	assert.equal(wcagGrades(2.99).aaLarge, false);
	assert.equal(wcagGrades(7).aaaNormal, true);
	assert.equal(wcagGrades(6.99).aaaNormal, false);
});

test("readable text picks the higher-contrast of black and white", () => {
	assert.equal(readableText(WHITE), "#000000");
	assert.equal(readableText(BLACK), "#ffffff");
	assert.equal(readableText(rgba(255, 255, 0)), "#000000", "yellow is light");
	assert.equal(readableText(rgba(0, 0, 128)), "#ffffff", "navy is dark");
	// Whatever it returns must genuinely be the better of the two.
	for (const color of [RED, TEAL, rgba(128, 128, 128), rgba(200, 120, 60)]) {
		const chosen = parseColor(readableText(color));
		const other = sameColor(chosen, BLACK) ? WHITE : BLACK;
		assert.ok(
			contrastRatio(color, chosen) >= contrastRatio(color, other),
			`${toCss(color)} got the worse text colour`,
		);
	}
});

test("hue rotation preserves saturation, lightness and alpha", () => {
	const start = rgba(23, 162, 184, 0.7);
	const before = rgbToHsl(start);
	const after = rgbToHsl(rotateHue(start, 180));
	assert.ok(Math.abs(after.s - before.s) < 1, "saturation moved");
	assert.ok(Math.abs(after.l - before.l) < 1, "lightness moved");
	assert.equal(rotateHue(start, 180).a, 0.7, "alpha was dropped");
	// A full turn comes back to where it started.
	assertClose(rotateHue(start, 360), start, 1, "360° rotation");
});

test("each harmony returns the right number of colours, including the input", () => {
	for (const { key, offsets } of HARMONIES) {
		const set = harmony(RED, key);
		assert.equal(set.length, offsets.length, `${key} returned the wrong count`);
		// A 0° offset means the original must be in the set.
		if (offsets.includes(0))
			assert.ok(
				set.some((c) => sameColor(c, RED)),
				`${key} dropped the input colour`,
			);
	}
	// Complementary is 180° away: red's complement is cyan.
	assertClose(
		harmony(RED, "complementary")[1],
		rgba(0, 255, 255),
		1,
		"complement",
	);
	// Triadic on red gives the other two primaries.
	const triad = harmony(RED, "triadic");
	assertClose(triad[1], rgba(0, 255, 0), 1, "triad 2");
	assertClose(triad[2], rgba(0, 0, 255), 1, "triad 3");
	// An unknown key falls back instead of returning undefined.
	assert.equal(harmony(RED, "nope").length, HARMONIES[0].offsets.length);
});

test("the shade scale runs light to dark at a steady hue", () => {
	const scale = shadeScale(TEAL, 11);
	assert.equal(scale.length, 11);
	const hue = rgbToHsl(TEAL).h;
	let previous = Number.POSITIVE_INFINITY;
	for (const step of scale) {
		const { h, l } = rgbToHsl(step);
		assert.ok(l <= previous + 0.01, "the ramp must descend in lightness");
		previous = l;
		// Hue is undefined at the clamped ends, so only check it where there is
		// still colour left.
		if (l > 2 && l < 98)
			assert.ok(Math.abs(h - hue) < 2, `hue drifted to ${h}`);
	}
	// A degenerate request still yields a usable ramp.
	assert.equal(shadeScale(TEAL, 1).length, 2, "two is the minimum");
	assert.equal(shadeScale(TEAL, 0).length, 2);
});

test("grayscale keeps luminance and alpha, and drops all colour", () => {
	const grey = toGrayscale(rgba(255, 0, 0, 0.5));
	assert.equal(grey.r, grey.g, "a grey has equal channels");
	assert.equal(grey.g, grey.b);
	assert.equal(grey.a, 0.5, "alpha must survive");
	// Luminance is what is preserved — that is the point of doing it this way
	// rather than zeroing HSL saturation.
	assert.ok(Math.abs(luminance(grey) - luminance(RED)) < 0.01);
	// Something already grey comes back unchanged.
	assertClose(toGrayscale(rgba(128, 128, 128)), rgba(128, 128, 128), 1);
});

test("mixing is symmetric at the midpoint and exact at the ends", () => {
	const blue = rgba(0, 0, 255);
	// The ends return the endpoints.
	assertClose(mixColors(RED, blue, 0), RED, 1, "amount 0");
	assertClose(mixColors(RED, blue, 1), blue, 1, "amount 1");
	// Midpoint does not depend on the argument order.
	assertClose(
		mixColors(RED, blue, 0.5),
		mixColors(blue, RED, 0.5),
		1,
		"midpoint",
	);
	// Out-of-range amounts clamp instead of extrapolating.
	assertClose(mixColors(RED, blue, -1), RED, 1);
	assertClose(mixColors(RED, blue, 2), blue, 1);
	// Alpha is interpolated too.
	assert.equal(mixColors(rgba(0, 0, 0, 0), rgba(0, 0, 0, 1), 0.5).a, 0.5);
});

/* ------------------------------------------------------------- blindness -- */

test("each dichromacy simulation returns a valid colour and keeps alpha", () => {
	for (const { key, label } of CVD_TYPES) {
		const seen = simulateCvd(rgba(255, 0, 0, 0.6), key);
		for (const channel of ["r", "g", "b"]) {
			assert.ok(
				Number.isInteger(seen[channel]) &&
					seen[channel] >= 0 &&
					seen[channel] <= 255,
				`${label} produced an invalid ${channel}: ${seen[channel]}`,
			);
		}
		assert.equal(seen.a, 0.6, `${label} dropped alpha`);
	}
	// An unknown type is a no-op rather than a crash mid-render.
	assert.deepEqual(simulateCvd(RED, "nope"), RED);
	// Greys are unaffected by any of them: there is no hue to confuse.
	for (const { key } of CVD_TYPES)
		assertClose(simulateCvd(WHITE, key), WHITE, 2, key);
});

test("red-green deficiencies collapse red and green to one hue", () => {
	// The property that matters is hue convergence, not contrast: protanopia
	// maps red to a dark yellow and green to a light yellow, so the two differ
	// in brightness but no longer in colour. Asserting the contrast ratio
	// instead would be wrong — protanopia darkens red, which can push the
	// ratio up.
	const GREEN = rgba(0, 255, 0);
	const hueGap = (a, b) => {
		const diff = Math.abs(rgbToHsl(a).h - rgbToHsl(b).h) % 360;
		return Math.min(diff, 360 - diff);
	};

	assert.ok(hueGap(RED, GREEN) > 100, "they start far apart");
	for (const key of ["protanopia", "deuteranopia"]) {
		const gap = hueGap(simulateCvd(RED, key), simulateCvd(GREEN, key));
		assert.ok(gap < 10, `${key} left a ${round(gap, 1)}° hue gap`);
	}
	// Blue is the channel these two deficiencies leave alone.
	for (const key of ["protanopia", "deuteranopia"])
		assertClose(simulateCvd(rgba(0, 0, 255), key), rgba(0, 0, 255), 3, key);

	// Tritanopia is the blue-yellow axis instead: it must leave red largely
	// alone and pull blue toward cyan.
	assertClose(simulateCvd(RED, "tritanopia"), RED, 3, "tritanopia red");
	assert.ok(
		hueGap(simulateCvd(rgba(0, 0, 255), "tritanopia"), rgba(0, 255, 255)) < 15,
		"tritanopia should shift blue toward cyan",
	);
});

/* ------------------------------------------------------------------ misc -- */

test("toCss always emits an alpha-carrying string", () => {
	assert.equal(toCss(RED), "rgba(255, 0, 0, 1)");
	assert.equal(toCss(rgba(1, 2, 3, 0.456)), "rgba(1, 2, 3, 0.456)");
});

test("sameColor compares all four channels", () => {
	assert.ok(sameColor(RED, rgba(255, 0, 0)));
	assert.ok(!sameColor(RED, rgba(255, 0, 1)));
	assert.ok(!sameColor(RED, rgba(255, 0, 0, 0.5)), "alpha counts");
	assert.ok(!sameColor(RED, null));
	assert.ok(!sameColor(null, null));
});

test("random colours are valid and land in the usable band", () => {
	for (let i = 0; i < 50; i++) {
		const color = randomColor();
		for (const channel of ["r", "g", "b"])
			assert.ok(
				Number.isInteger(color[channel]) &&
					color[channel] >= 0 &&
					color[channel] <= 255,
				`invalid ${channel}: ${color[channel]}`,
			);
		assert.equal(color.a, 1);
		// Biased away from the muddy extremes, which is the whole point of not
		// using uniform RGB noise.
		const { s, l } = rgbToHsl(color);
		assert.ok(s >= 44 && s <= 91, `saturation ${s} outside the intended band`);
		assert.ok(l >= 34 && l <= 71, `lightness ${l} outside the intended band`);
	}
});
