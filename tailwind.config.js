/** @type {import('tailwindcss').Config} */
export default {
	content: ["./index.html", "./src/**/*.{js,jsx}"],
	theme: {
		extend: {
			fontFamily: {
				sans: ["Vazirmatn", "system-ui", "sans-serif"],
				mono: ["JetBrains Mono", "ui-monospace", "monospace"],
			},
			colors: {
				canvas: "rgb(var(--c-canvas) / <alpha-value>)",
				surface: "rgb(var(--c-surface) / <alpha-value>)",
				surfaceCard: "rgb(var(--c-card) / <alpha-value>)",
				elevated: "rgb(var(--c-elevated) / <alpha-value>)",
				borderDark: "rgb(var(--c-border) / <alpha-value>)",

				// Text ramp, strongest first.
				fg: "rgb(var(--c-fg) / <alpha-value>)",
				fgBody: "rgb(var(--c-fg-body) / <alpha-value>)",
				fgMuted: "rgb(var(--c-fg-muted) / <alpha-value>)",
				fgSubtle: "rgb(var(--c-fg-subtle) / <alpha-value>)",

				// Accent text; `-soft` sits on that accent's own tinted chip.
				brand: "rgb(var(--a-brand) / <alpha-value>)",
				brandSoft: "rgb(var(--a-brand-soft) / <alpha-value>)",
				warn: "rgb(var(--a-warn) / <alpha-value>)",
				warnSoft: "rgb(var(--a-warn-soft) / <alpha-value>)",
				danger: "rgb(var(--a-danger) / <alpha-value>)",
				dangerSoft: "rgb(var(--a-danger-soft) / <alpha-value>)",
				info: "rgb(var(--a-info) / <alpha-value>)",
				infoSoft: "rgb(var(--a-info-soft) / <alpha-value>)",
				accentBlue: "rgb(var(--a-blue) / <alpha-value>)",
				accentBlueSoft: "rgb(var(--a-blue-soft) / <alpha-value>)",
				insight: "rgb(var(--a-insight) / <alpha-value>)",
				insightSoft: "rgb(var(--a-insight-soft) / <alpha-value>)",

				// The two button roles. `primary` also paints every selected pill,
				// checkbox and toggle, so a theme switch moves all of them at once.
				primary: "rgb(var(--a-primary) / <alpha-value>)",
				primaryHover: "rgb(var(--a-primary-hover) / <alpha-value>)",
				onPrimary: "rgb(var(--a-on-primary) / <alpha-value>)",
				secondary: "rgb(var(--a-secondary) / <alpha-value>)",
				secondaryHover: "rgb(var(--a-secondary-hover) / <alpha-value>)",
				onSecondary: "rgb(var(--a-on-secondary) / <alpha-value>)",

				accentAmber: "#f59e0b",
			},
			borderRadius: {
				"3xl": "1.5rem",
				"4xl": "2rem",
			},
			boxShadow: {
				// Per-theme: a heavy black drop shadow reads as grime on a light canvas.
				bento: "var(--shadow-bento)",
				"bento-glow": "0 0 50px -10px rgba(16, 185, 129, 0.1)",
				"amber-glow": "0 10px 25px -5px rgba(245, 158, 11, 0.3)",
			},
		},
	},
	plugins: [],
};
