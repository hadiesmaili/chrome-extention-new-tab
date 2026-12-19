// Colour conversion and parsing for the Colour Studio tool.
//
// Everything is a pure function over plain numbers, so the whole module is
// testable under node with no DOM. The canonical form throughout is
// `{ r, g, b, a }` with r/g/b in 0–255 and a in 0–1; every parser produces it
// and every formatter consumes it.
//
// No dependency: the maths below is the whole of it, and a colour library would
// weigh more than the tool.

/* --------------------------------------------------------------- helpers -- */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const clamp255 = (v) => clamp(Math.round(v), 0, 255);
const clamp01 = (v) => clamp(v, 0, 1);

/** Rounds to at most `places` decimals and drops a trailing `.0`. */
export const round = (v, places = 2) => {
	const factor = 10 ** places;
	return Math.round(v * factor) / factor;
};

const hex2 = (v) => clamp255(v).toString(16).padStart(2, "0");

/** The canonical shape, with every field clamped into range. */
export const rgba = (r, g, b, a = 1) => ({
	r: clamp255(r),
	g: clamp255(g),
	b: clamp255(b),
	a: clamp01(Number.isFinite(a) ? a : 1),
});

/* --------------------------------------------------------------- RGB/HSL -- */

/**
 * RGB to HSL. `h` is 0–360, `s` and `l` are 0–100.
 *
 * Hue is undefined for a grey (max === min); 0 is returned so the value is
 * stable rather than NaN, which would propagate through every formatter.
 */
export function rgbToHsl({ r, g, b }) {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const delta = max - min;
	const l = (max + min) / 2;

	let h = 0;
	let s = 0;
	if (delta !== 0) {
		s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
		if (max === rn) h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
		else if (max === gn) h = ((bn - rn) / delta + 2) * 60;
		else h = ((rn - gn) / delta + 4) * 60;
	}
	return { h, s: s * 100, l: l * 100 };
}

/** HSL to RGB. `h` wraps, `s` and `l` are clamped to 0–100. */
export function hslToRgb({ h, s, l }, a = 1) {
	const hn = (((h % 360) + 360) % 360) / 360;
	const sn = clamp(s, 0, 100) / 100;
	const ln = clamp(l, 0, 100) / 100;

	if (sn === 0) {
		const grey = ln * 255;
		return rgba(grey, grey, grey, a);
	}

	const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
	const p = 2 * ln - q;
	const channel = (t) => {
		let tn = t;
		if (tn < 0) tn += 1;
		if (tn > 1) tn -= 1;
		if (tn < 1 / 6) return p + (q - p) * 6 * tn;
		if (tn < 1 / 2) return q;
		if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
		return p;
	};
	return rgba(
		channel(hn + 1 / 3) * 255,
		channel(hn) * 255,
		channel(hn - 1 / 3) * 255,
		a,
	);
}

/* --------------------------------------------------------------- RGB/HSV -- */

/** RGB to HSV (also called HSB). `h` is 0–360, `s` and `v` are 0–100. */
export function rgbToHsv({ r, g, b }) {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const delta = max - min;

	let h = 0;
	if (delta !== 0) {
		if (max === rn) h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
		else if (max === gn) h = ((bn - rn) / delta + 2) * 60;
		else h = ((rn - gn) / delta + 4) * 60;
	}
	return { h, s: max === 0 ? 0 : (delta / max) * 100, v: max * 100 };
}

/** HSV to RGB. */
export function hsvToRgb({ h, s, v }, a = 1) {
	const hn = (((h % 360) + 360) % 360) / 60;
	const sn = clamp(s, 0, 100) / 100;
	const vn = clamp(v, 0, 100) / 100;

	const i = Math.floor(hn);
	const f = hn - i;
	const p = vn * (1 - sn);
	const q = vn * (1 - sn * f);
	const t = vn * (1 - sn * (1 - f));

	const table = [
		[vn, t, p],
		[q, vn, p],
		[p, vn, t],
		[p, q, vn],
		[t, p, vn],
		[vn, p, q],
	];
	const [r, g, b] = table[i % 6];
	return rgba(r * 255, g * 255, b * 255, a);
}

/* --------------------------------------------------------------- CMYK -- */

/** RGB to CMYK, all channels 0–100. The naive conversion — no colour profile,
    which is the honest answer for a browser tool with no ICC data. */
export function rgbToCmyk({ r, g, b }) {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const k = 1 - Math.max(rn, gn, bn);
	if (k === 1) return { c: 0, m: 0, y: 0, k: 100 };
	return {
		c: ((1 - rn - k) / (1 - k)) * 100,
		m: ((1 - gn - k) / (1 - k)) * 100,
		y: ((1 - bn - k) / (1 - k)) * 100,
		k: k * 100,
	};
}

export function cmykToRgb({ c, m, y, k }, a = 1) {
	const cn = clamp(c, 0, 100) / 100;
	const mn = clamp(m, 0, 100) / 100;
	const yn = clamp(y, 0, 100) / 100;
	const kn = clamp(k, 0, 100) / 100;
	return rgba(
		255 * (1 - cn) * (1 - kn),
		255 * (1 - mn) * (1 - kn),
		255 * (1 - yn) * (1 - kn),
		a,
	);
}

/* ------------------------------------------------------------------ LAB -- */

/* sRGB → linear → XYZ (D65) → LAB. The D65 white point and the sRGB matrix
   below are the standard constants; LAB is included because it is the space
   designers reach for when they want perceptually even steps. */

const D65 = { x: 95.047, y: 100.0, z: 108.883 };

const linearize = (channel) => {
	const c = channel / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const delinearize = (c) =>
	(c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255;

export function rgbToXyz({ r, g, b }) {
	const rl = linearize(r) * 100;
	const gl = linearize(g) * 100;
	const bl = linearize(b) * 100;
	return {
		x: rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375,
		y: rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175,
		z: rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041,
	};
}

export function xyzToRgb({ x, y, z }, a = 1) {
	const r = (x * 3.2404542 + y * -1.5371385 + z * -0.4985314) / 100;
	const g = (x * -0.969266 + y * 1.8760108 + z * 0.041556) / 100;
	const b = (x * 0.0556434 + y * -0.2040259 + z * 1.0572252) / 100;
	return rgba(delinearize(r), delinearize(g), delinearize(b), a);
}

const labF = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const labFInv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);

/** RGB to CIE LAB. `l` is 0–100; `a` and `b` are roughly −128…127. */
export function rgbToLab(color) {
	const { x, y, z } = rgbToXyz(color);
	const fx = labF(x / D65.x);
	const fy = labF(y / D65.y);
	const fz = labF(z / D65.z);
	return {
		l: 116 * fy - 16,
		a: 500 * (fx - fy),
		b: 200 * (fy - fz),
	};
}

export function labToRgb({ l, a: la, b: lb }, alpha = 1) {
	const fy = (l + 16) / 116;
	const fx = fy + la / 500;
	const fz = fy - lb / 200;
	return xyzToRgb(
		{ x: labFInv(fx) * D65.x, y: labFInv(fy) * D65.y, z: labFInv(fz) * D65.z },
		alpha,
	);
}

/* --------------------------------------------------------------- parsing -- */

/** The 148 CSS named colours would be ~3KB of table for little gain, so this
    is the subset people actually type, plus `transparent`. */
export const NAMED_COLORS = {
	transparent: [0, 0, 0, 0],
	black: [0, 0, 0, 1],
	white: [255, 255, 255, 1],
	red: [255, 0, 0, 1],
	lime: [0, 255, 0, 1],
	green: [0, 128, 0, 1],
	blue: [0, 0, 255, 1],
	yellow: [255, 255, 0, 1],
	cyan: [0, 255, 255, 1],
	aqua: [0, 255, 255, 1],
	magenta: [255, 0, 255, 1],
	fuchsia: [255, 0, 255, 1],
	silver: [192, 192, 192, 1],
	gray: [128, 128, 128, 1],
	grey: [128, 128, 128, 1],
	maroon: [128, 0, 0, 1],
	olive: [128, 128, 0, 1],
	purple: [128, 0, 128, 1],
	teal: [0, 128, 128, 1],
	navy: [0, 0, 128, 1],
	orange: [255, 165, 0, 1],
	pink: [255, 192, 203, 1],
	gold: [255, 215, 0, 1],
	indigo: [75, 0, 130, 1],
	violet: [238, 130, 238, 1],
	brown: [165, 42, 42, 1],
	beige: [245, 245, 220, 1],
	ivory: [255, 255, 240, 1],
	khaki: [240, 230, 140, 1],
	salmon: [250, 128, 114], // alpha defaults to 1
	crimson: [220, 20, 60, 1],
	coral: [255, 127, 80, 1],
	turquoise: [64, 224, 208, 1],
	tomato: [255, 99, 71, 1],
	orchid: [218, 112, 214, 1],
	plum: [221, 160, 221, 1],
	tan: [210, 180, 140, 1],
	slategray: [112, 128, 144, 1],
	slategrey: [112, 128, 144, 1],
	midnightblue: [25, 25, 112, 1],
	rebeccapurple: [102, 51, 153, 1],
};

/** Pulls the comma- or space-separated numbers out of a `fn(...)` body. Handles
    both legacy `rgb(1, 2, 3)` and modern `rgb(1 2 3 / 50%)` syntax. */
const parseArgs = (body) => {
	const [main, alphaPart] = body.split("/");
	const parts = main
		.trim()
		.split(/[\s,]+/)
		.filter(Boolean);
	if (alphaPart !== undefined) parts.push(alphaPart.trim());
	return parts;
};

/** A number that may carry a `%` or `deg` suffix. `scale` is what 100% means. */
const parseNumber = (token, scale = 1) => {
	if (typeof token !== "string") return Number.NaN;
	const text = token.trim();
	if (text.endsWith("%")) {
		const value = Number.parseFloat(text.slice(0, -1));
		return Number.isFinite(value) ? (value / 100) * scale : Number.NaN;
	}
	return Number.parseFloat(text.replace(/deg|turn|rad|grad/gi, ""));
};

/** Alpha accepts `0.5`, `50%`, or (in an 8-digit hex) a byte. */
const parseAlpha = (token) => {
	if (token === undefined) return 1;
	const value = parseNumber(token, 1);
	return Number.isFinite(value) ? clamp01(value) : 1;
};

/**
 * Parses any of the formats this tool emits, plus the common things a user
 * pastes in. Returns `null` for anything unrecognised — callers must handle
 * that rather than receiving a silent black.
 *
 * Accepted: #rgb, #rgba, #rrggbb, #rrggbbaa (with or without the #),
 * rgb()/rgba(), hsl()/hsla(), hsv()/hsb(), cmyk(), lab(), and a named colour.
 */
export function parseColor(input) {
	if (typeof input !== "string") return null;
	const text = input.trim().toLowerCase();
	if (!text) return null;

	// Named colours first: they cannot be confused with anything else.
	const named = NAMED_COLORS[text];
	if (named) return rgba(named[0], named[1], named[2], named[3] ?? 1);

	// Functional notation.
	const fn = text.match(/^([a-z]+)\s*\(([^)]*)\)$/);
	if (fn) {
		const name = fn[1];
		const args = parseArgs(fn[2]);
		const n = (i, scale = 1) => parseNumber(args[i], scale);

		if (name === "rgb" || name === "rgba") {
			// Percentages are relative to 255 here.
			const vals = [0, 1, 2].map((i) =>
				args[i]?.trim().endsWith("%") ? n(i, 255) : n(i),
			);
			if (vals.some((v) => !Number.isFinite(v))) return null;
			return rgba(vals[0], vals[1], vals[2], parseAlpha(args[3]));
		}
		if (name === "hsl" || name === "hsla") {
			const h = n(0);
			const s = args[1]?.trim().endsWith("%") ? n(1, 100) : n(1);
			const l = args[2]?.trim().endsWith("%") ? n(2, 100) : n(2);
			if (![h, s, l].every(Number.isFinite)) return null;
			return hslToRgb({ h, s, l }, parseAlpha(args[3]));
		}
		if (name === "hsv" || name === "hsb") {
			const h = n(0);
			const s = args[1]?.trim().endsWith("%") ? n(1, 100) : n(1);
			const v = args[2]?.trim().endsWith("%") ? n(2, 100) : n(2);
			if (![h, s, v].every(Number.isFinite)) return null;
			return hsvToRgb({ h, s, v }, parseAlpha(args[3]));
		}
		if (name === "cmyk") {
			const vals = [0, 1, 2, 3].map((i) =>
				args[i]?.trim().endsWith("%") ? n(i, 100) : n(i),
			);
			if (vals.some((v) => !Number.isFinite(v))) return null;
			return cmykToRgb(
				{ c: vals[0], m: vals[1], y: vals[2], k: vals[3] },
				parseAlpha(args[4]),
			);
		}
		if (name === "lab") {
			const vals = [0, 1, 2].map((i) => n(i));
			if (vals.some((v) => !Number.isFinite(v))) return null;
			return labToRgb(
				{ l: vals[0], a: vals[1], b: vals[2] },
				parseAlpha(args[3]),
			);
		}
		return null;
	}

	// Hex, with the # optional so a pasted "ff0000" still works.
	const hex = text.replace(/^#/, "");
	if (/^[0-9a-f]+$/.test(hex)) {
		if (hex.length === 3 || hex.length === 4) {
			const [r, g, b, a] = hex.split("").map((c) => Number.parseInt(c + c, 16));
			return rgba(r, g, b, hex.length === 4 ? a / 255 : 1);
		}
		if (hex.length === 6 || hex.length === 8) {
			const byte = (i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
			return rgba(
				byte(0),
				byte(1),
				byte(2),
				hex.length === 8 ? byte(3) / 255 : 1,
			);
		}
	}
	return null;
}

/* ------------------------------------------------------------ formatting -- */

/** Every output format the studio offers. `format` takes the canonical rgba
    and returns the string; `alpha` says whether the format carries opacity, so
    the UI can warn when switching to one that drops it. */
export const COLOR_FORMATS = [
	{
		key: "hex",
		label: "HEX",
		alpha: false,
		format: ({ r, g, b }) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase(),
	},
	{
		key: "hexa",
		label: "HEXA",
		alpha: true,
		format: ({ r, g, b, a }) =>
			`#${hex2(r)}${hex2(g)}${hex2(b)}${hex2(a * 255)}`.toUpperCase(),
	},
	{
		key: "rgb",
		label: "RGB",
		alpha: false,
		format: ({ r, g, b }) => `rgb(${r}, ${g}, ${b})`,
	},
	{
		key: "rgba",
		label: "RGBA",
		alpha: true,
		format: ({ r, g, b, a }) => `rgba(${r}, ${g}, ${b}, ${round(a, 3)})`,
	},
	{
		key: "hsl",
		label: "HSL",
		alpha: false,
		format: (color) => {
			const { h, s, l } = rgbToHsl(color);
			return `hsl(${round(h, 0)}, ${round(s, 1)}%, ${round(l, 1)}%)`;
		},
	},
	{
		key: "hsla",
		label: "HSLA",
		alpha: true,
		format: (color) => {
			const { h, s, l } = rgbToHsl(color);
			return `hsla(${round(h, 0)}, ${round(s, 1)}%, ${round(l, 1)}%, ${round(color.a, 3)})`;
		},
	},
	{
		key: "hsv",
		label: "HSV / HSB",
		alpha: false,
		format: (color) => {
			const { h, s, v } = rgbToHsv(color);
			return `hsv(${round(h, 0)}, ${round(s, 1)}%, ${round(v, 1)}%)`;
		},
	},
	{
		key: "cmyk",
		label: "CMYK",
		alpha: false,
		format: (color) => {
			const { c, m, y, k } = rgbToCmyk(color);
			return `cmyk(${round(c, 1)}%, ${round(m, 1)}%, ${round(y, 1)}%, ${round(k, 1)}%)`;
		},
	},
	{
		key: "lab",
		label: "LAB",
		alpha: false,
		format: (color) => {
			const { l, a, b } = rgbToLab(color);
			return `lab(${round(l, 2)} ${round(a, 2)} ${round(b, 2)})`;
		},
	},
	{
		key: "css-var",
		label: "CSS Variable",
		alpha: false,
		format: ({ r, g, b }) => `--color: ${r} ${g} ${b};`,
	},
	{
		key: "tailwind",
		label: "Tailwind / arbitrary",
		alpha: false,
		// Lowercase: Tailwind class names are conventionally lowercase, unlike the
		// bare HEX field above.
		format: ({ r, g, b }) => `bg-[#${hex2(r)}${hex2(g)}${hex2(b)}]`,
	},
	{
		key: "swift",
		label: "Swift UIColor",
		alpha: true,
		format: ({ r, g, b, a }) =>
			`UIColor(red: ${round(r / 255, 3)}, green: ${round(g / 255, 3)}, blue: ${round(b / 255, 3)}, alpha: ${round(a, 3)})`,
	},
	{
		key: "android",
		label: "Android ARGB",
		alpha: true,
		format: ({ r, g, b, a }) =>
			`#${hex2(a * 255)}${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase(),
	},
];

export const formatColor = (color, key) => {
	const entry = COLOR_FORMATS.find((f) => f.key === key);
	return entry ? entry.format(color) : COLOR_FORMATS[0].format(color);
};

/** Every format at once, for the copy-all list. */
export const allFormats = (color) =>
	COLOR_FORMATS.map(({ key, label, alpha, format }) => ({
		key,
		label,
		alpha,
		value: format(color),
	}));

/** The CSS string used to actually paint a swatch — always alpha-carrying, so
    a transparent colour renders over the checkerboard instead of opaque. */
export const toCss = ({ r, g, b, a }) =>
	`rgba(${r}, ${g}, ${b}, ${round(a, 3)})`;

/* ------------------------------------------------- contrast and harmony -- */

/** Relative luminance per WCAG 2.1. Alpha is ignored: contrast is only defined
    for a composited colour, and the caller decides what to composite onto. */
export function luminance({ r, g, b }) {
	return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** WCAG contrast ratio, 1–21. */
export function contrastRatio(a, b) {
	const la = luminance(a);
	const lb = luminance(b);
	const lighter = Math.max(la, lb);
	const darker = Math.min(la, lb);
	return (lighter + 0.05) / (darker + 0.05);
}

/** The WCAG grades a ratio passes, for normal and large text. */
export function wcagGrades(ratio) {
	return {
		aaNormal: ratio >= 4.5,
		aaLarge: ratio >= 3,
		aaaNormal: ratio >= 7,
		aaaLarge: ratio >= 4.5,
	};
}

/** Black or white, whichever reads better on the given colour. */
export const readableText = (color) =>
	contrastRatio(color, { r: 0, g: 0, b: 0 }) >=
	contrastRatio(color, { r: 255, g: 255, b: 255 })
		? "#000000"
		: "#ffffff";

/** Rotates the hue, keeping saturation, lightness and alpha. */
export const rotateHue = (color, degrees) => {
	const { h, s, l } = rgbToHsl(color);
	return hslToRgb({ h: h + degrees, s, l }, color.a);
};

/* The classic colour-wheel relationships. Each returns a list of colours
   including the input, so a strip can be rendered straight from it. */
export const HARMONIES = [
	{
		key: "complementary",
		labelKey: "color.harmony.complementary",
		offsets: [0, 180],
	},
	{
		key: "analogous",
		labelKey: "color.harmony.analogous",
		offsets: [-30, 0, 30],
	},
	{ key: "triadic", labelKey: "color.harmony.triadic", offsets: [0, 120, 240] },
	{
		key: "tetradic",
		labelKey: "color.harmony.tetradic",
		offsets: [0, 90, 180, 270],
	},
	{ key: "split", labelKey: "color.harmony.split", offsets: [0, 150, 210] },
];

export const harmony = (color, key) => {
	const entry = HARMONIES.find((h) => h.key === key) ?? HARMONIES[0];
	return entry.offsets.map((offset) => rotateHue(color, offset));
};

/**
 * A tint/shade ramp through the colour, light to dark.
 *
 * Lightness is walked in even steps rather than mixing toward white and black,
 * so the hue stays put and the ramp reads as one colour at many levels — which
 * is what a design-system scale wants.
 */
export function shadeScale(color, steps = 11) {
	const { h, s } = rgbToHsl(color);
	const count = Math.max(2, Math.round(steps));
	return Array.from({ length: count }, (_, i) => {
		const l = 95 - (90 / (count - 1)) * i;
		return hslToRgb({ h, s, l }, color.a);
	});
}

/** Grey-scale version, by luminance — the honest desaturation, as opposed to
    simply zeroing HSL saturation, which shifts perceived brightness. */
export function toGrayscale(color) {
	const grey = delinearize(luminance(color));
	return rgba(grey, grey, grey, color.a);
}

/* ------------------------------------------------------------- blindness -- */

/* Dichromacy simulation, Brettel/Viénot-style linear projections applied in
   linear-light space. These are approximations for design review, not a
   clinical model. */
const CVD_MATRICES = {
	protanopia: [0.1706, 0.8294, 0, 0.1706, 0.8294, 0, -0.0046, 0.0046, 1],
	deuteranopia: [0.6102, 0.3898, 0, 0.6102, 0.3898, 0, -0.0048, 0.0048, 1],
	tritanopia: [1, 0.1273, -0.1273, 0, 0.8739, 0.1261, 0, 0.8739, 0.1261],
};

export const CVD_TYPES = [
	{ key: "protanopia", labelKey: "color.cvd.protanopia" },
	{ key: "deuteranopia", labelKey: "color.cvd.deuteranopia" },
	{ key: "tritanopia", labelKey: "color.cvd.tritanopia" },
];

/** Simulates how a colour appears with the given dichromacy. */
export function simulateCvd(color, type) {
	const m = CVD_MATRICES[type];
	if (!m) return color;
	const r = linearize(color.r);
	const g = linearize(color.g);
	const b = linearize(color.b);
	return rgba(
		delinearize(clamp01(m[0] * r + m[1] * g + m[2] * b)),
		delinearize(clamp01(m[3] * r + m[4] * g + m[5] * b)),
		delinearize(clamp01(m[6] * r + m[7] * g + m[8] * b)),
		color.a,
	);
}

/* ------------------------------------------------------------------ misc -- */

/** Mixes two colours in linear-light space, `amount` 0–1 toward `b`. Mixing in
    gamma space is what produces the muddy midpoint people complain about. */
export function mixColors(a, b, amount = 0.5) {
	const t = clamp01(amount);
	const channel = (ca, cb) =>
		delinearize(linearize(ca) * (1 - t) + linearize(cb) * t);
	return rgba(
		channel(a.r, b.r),
		channel(a.g, b.g),
		channel(a.b, b.b),
		a.a * (1 - t) + b.a * t,
	);
}

/** A random colour, biased toward ones that are actually usable: mid
    saturation and lightness rather than uniform RGB noise, which is mostly
    muddy browns. */
export function randomColor() {
	const bytes = crypto.getRandomValues(new Uint8Array(3));
	return hslToRgb({
		h: (bytes[0] / 255) * 360,
		s: 45 + (bytes[1] / 255) * 45,
		l: 35 + (bytes[2] / 255) * 35,
	});
}

export const sameColor = (a, b) =>
	!!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
