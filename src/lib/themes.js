import { t } from "../i18n/index.js";

// `swatch` previews the theme itself: page background, a card on top of it and
// the accent — so the button looks like the theme it applies.
//
// Dark first, then every light theme, because this is a new-tab page: most of
// the list is dark and a light tile in the middle of it reads as a mistake.
export const THEMES = [
	{
		key: "obsidian",
		label: "Obsidian",
		get mode() {
			return t("welcome.themeModes.dark");
		},
		swatch: ["#12161a", "#1f2630", "#34d399"],
	},
	{
		key: "obsidian-dark",
		label: "Obsidian Dark",
		get mode() {
			return t("welcome.themeModes.dark");
		},
		swatch: ["#111417", "#1f2528", "#31dc7e"],
	},
	{
		key: "nordic",
		label: "Nordic",
		get mode() {
			return t("welcome.themeModes.dark");
		},
		swatch: ["#242933", "#333a47", "#88c0d0"],
	},
	{
		key: "oled",
		label: "OLED",
		get mode() {
			return t("welcome.themeModes.dark");
		},
		swatch: ["#000000", "#0e1114", "#34d399"],
	},
	{
		key: "borderless",
		label: "Borderless",
		get mode() {
			return t("welcome.themeModes.darkBorderless");
		},
		swatch: ["#0f1216", "#212832", "#34d399"],
	},
	{
		key: "soft-edge",
		label: "Soft Edge",
		get mode() {
			return t("welcome.themeModes.darkFaintBorder");
		},
		swatch: ["#111417", "#1f2528", "#31dc7e"],
	},
	/* ------------------------------------------------------ light themes -- */
	{
		key: "obsidian-light",
		label: "Obsidian Light",
		get mode() {
			return t("welcome.themeModes.light");
		},
		swatch: ["#f5f7f7", "#ffffff", "#047857"],
	},
	{
		key: "sandstone",
		label: "Sandstone",
		get mode() {
			return t("welcome.themeModes.lightWarm");
		},
		swatch: ["#faf7f2", "#fffdfa", "#a16207"],
	},
	// The Material 3 Expressive set: pastel light themes whose neutrals are all
	// tinted with one source hue. See the block of the same name in index.css.
	// Each dot is the accent closest to that source hue rather than the brand
	// green every one of them shares, so the four tiles stay apart in the grid.
	{
		key: "m3-clay",
		label: "M3 Clay",
		get mode() {
			return t("welcome.themeModes.lightBrown");
		},
		swatch: ["#f8efe7", "#fffbf7", "#8a5b10"],
	},
	{
		key: "m3-sage",
		label: "M3 Sage",
		get mode() {
			return t("welcome.themeModes.lightGreen");
		},
		swatch: ["#eef5ee", "#fbfdfa", "#246b4c"],
	},
	{
		key: "m3-mist",
		label: "M3 Mist",
		get mode() {
			return t("welcome.themeModes.lightBlue");
		},
		swatch: ["#ecf2fa", "#fafcff", "#245aa5"],
	},
	{
		key: "m3-cream",
		label: "M3 Cream",
		get mode() {
			return t("welcome.themeModes.lightCream");
		},
		swatch: ["#fbf6e9", "#fffdf6", "#86590e"],
	},
];

/** Whether a theme is one of the light ones, read from its page colour. */
export const isLightSwatch = ([bg]) => {
	const n = Number.parseInt(bg.slice(1), 16);
	const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255];
	return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

export const themeInfo = (key) => THEMES.find((t) => t.key === key);
