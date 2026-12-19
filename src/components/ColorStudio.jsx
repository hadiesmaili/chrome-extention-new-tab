import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n/react";
import {
	allFormats,
	CVD_TYPES,
	contrastRatio,
	formatColor,
	HARMONIES,
	harmony,
	hslToRgb,
	hsvToRgb,
	labToRgb,
	mixColors,
	parseColor,
	randomColor,
	rgba,
	rgbToHsl,
	rgbToHsv,
	rgbToLab,
	round,
	sameColor,
	shadeScale,
	simulateCvd,
	toCss,
	toGrayscale,
	wcagGrades,
} from "../lib/color";
import { toFa } from "../lib/datetime";
import { copyToClipboard, nanoId } from "../lib/tools";
import { useStore } from "../store";
import {
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	Select,
	useStickyState,
	useToast,
} from "./ui";

const num = (v, fa) => (fa ? toFa(String(v)) : String(v));

/* The studio's panes. Each is one job, so the page shows one at a time rather
   than six cards competing — the same shape the Image Editor uses. */
const PANES = [
	{
		key: "pick",
		labelKey: "color.panes.pick",
		hintKey: "color.panes.pickHint",
		icon: Icons.droplet,
	},
	{
		key: "convert",
		labelKey: "color.panes.convert",
		hintKey: "color.panes.convertHint",
		icon: Icons.swap,
	},
	{
		key: "harmony",
		labelKey: "color.panes.harmony",
		hintKey: "color.panes.harmonyHint",
		icon: Icons.palette,
	},
	{
		key: "contrast",
		labelKey: "color.panes.contrast",
		hintKey: "color.panes.contrastHint",
		icon: Icons.contrast,
	},
	{
		key: "vision",
		labelKey: "color.panes.vision",
		hintKey: "color.panes.visionHint",
		icon: Icons.eye,
	},
];

const PANE_KEYS = PANES.map((p) => p.key);

/** The saturation/value square is drawn at this many CSS pixels tall; the
    gradient itself is pure CSS, so there is no canvas and nothing to decode. */
const AREA_HEIGHT = 170;

/* ----------------------------------------------------------------- bits -- */

/** A swatch over the transparency checkerboard, so alpha is visible. */
const Swatch = ({ color, className = "", style, ...rest }) => (
	<div className={`checker rounded-xl overflow-hidden ${className}`} {...rest}>
		<div
			className="w-full h-full"
			style={{ background: toCss(color), ...style }}
		/>
	</div>
);

/** One row of the format list: label, value, copy. */
function FormatRow({ label, value, onCopy, warn }) {
	const t = useT();
	return (
		<div className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-borderDark">
			<span className="text-[11px] text-fgMuted w-28 shrink-0 truncate">
				{label}
			</span>
			{/* `select-all` so a click selects the whole value, and dir=ltr because
			    every one of these is latin regardless of the page direction. */}
			<code
				dir="ltr"
				className="code-font text-[11px] text-fgBody flex-1 min-w-0 truncate select-all"
				title={value}
			>
				{value}
			</code>
			{warn && (
				<span
					title={t("color.noAlphaFormat")}
					className="text-warn text-[10px] shrink-0"
				>
					!
				</span>
			)}
			<button
				type="button"
				onClick={() => onCopy(value, label)}
				title={t("color.copyLabel", { label })}
				aria-label={t("color.copyLabel", { label })}
				className="p-1.5 rounded-lg bg-elevated text-fgMuted hover:text-brand transition shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
			>
				<Icons.copy className="w-3.5 h-3.5" />
			</button>
		</div>
	);
}

/** A numeric channel with a slider and a box, both driving the same value. */
function Channel({ label, value, min, max, step = 1, onChange, suffix }) {
	const t = useT();
	return (
		<div className="flex items-center gap-2">
			<span className="text-[11px] text-fgMuted w-6 shrink-0">{label}</span>
			<input
				type="range"
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(e) => onChange(Number(e.target.value))}
				aria-label={label}
				className="flex-1 min-w-0 accent-emerald-500 h-1.5 cursor-pointer"
			/>
			<input
				type="number"
				dir="ltr"
				min={min}
				max={max}
				step={step}
				value={round(value, 2)}
				onChange={(e) => onChange(Number(e.target.value))}
				aria-label={t("color.numericAria", { label })}
				className="w-16 shrink-0 bg-canvas border border-borderDark text-[11px] text-fg rounded-lg px-2 py-1 code-font focus:outline-none focus:border-primary"
			/>
			{suffix && (
				<span className="text-[10px] text-fgSubtle w-3 shrink-0">{suffix}</span>
			)}
		</div>
	);
}

/**
 * Saturation/value picker.
 *
 * The square is two stacked CSS gradients over the current hue; the pointer
 * position is read as a fraction of the element's own box, so it scales with
 * the layout and needs no canvas. Hue and alpha are separate sliders below.
 */
function ColorArea({ hsv, onChange }) {
	const t = useT();
	const boxRef = useRef(null);
	const draggingRef = useRef(false);

	// A pointer anywhere in the square sets both channels at once.
	const apply = useCallback(
		(clientX, clientY) => {
			const rect = boxRef.current?.getBoundingClientRect();
			if (!rect?.width || !rect.height) return;
			const x = (clientX - rect.left) / rect.width;
			const y = (clientY - rect.top) / rect.height;
			onChange({
				s: Math.min(100, Math.max(0, x * 100)),
				v: Math.min(100, Math.max(0, (1 - y) * 100)),
			});
		},
		[onChange],
	);

	const down = (e) => {
		draggingRef.current = true;
		e.currentTarget.setPointerCapture?.(e.pointerId);
		apply(e.clientX, e.clientY);
	};

	const move = (e) => {
		if (draggingRef.current) apply(e.clientX, e.clientY);
	};

	const up = () => {
		draggingRef.current = false;
	};

	// Arrow keys nudge, so the picker is usable without a pointer.
	const key = (e) => {
		const step = e.shiftKey ? 10 : 1;
		const moves = {
			ArrowLeft: { s: hsv.s - step, v: hsv.v },
			ArrowRight: { s: hsv.s + step, v: hsv.v },
			ArrowUp: { s: hsv.s, v: hsv.v + step },
			ArrowDown: { s: hsv.s, v: hsv.v - step },
		};
		const next = moves[e.key];
		if (!next) return;
		e.preventDefault();
		onChange({
			s: Math.min(100, Math.max(0, next.s)),
			v: Math.min(100, Math.max(0, next.v)),
		});
	};

	return (
		<div
			ref={boxRef}
			role="slider"
			tabIndex={0}
			aria-label={t("color.areaAria")}
			aria-valuetext={t("color.areaValue", {
				s: Math.round(hsv.s),
				v: Math.round(hsv.v),
			})}
			aria-valuenow={Math.round(hsv.s)}
			aria-valuemin={0}
			aria-valuemax={100}
			onPointerDown={down}
			onPointerMove={move}
			onPointerUp={up}
			onPointerCancel={up}
			onKeyDown={key}
			dir="ltr"
			className="relative w-full rounded-2xl border border-borderDark cursor-crosshair touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
			style={{
				height: AREA_HEIGHT,
				// White→hue horizontally, transparent→black vertically: the standard
				// HSV square, and the two gradients compose to exactly that.
				backgroundImage:
					"linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, hsl(var(--picker-hue) 100% 50%))",
				"--picker-hue": round(hsv.h, 1),
			}}
		>
			<div
				aria-hidden="true"
				className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full border-2 border-white shadow pointer-events-none"
				style={{
					left: `${hsv.s}%`,
					top: `${100 - hsv.v}%`,
					background: toCss(hsvToRgb(hsv)),
				}}
			/>
		</div>
	);
}

/* -------------------------------------------------------------- the page -- */

export default function ColorStudio() {
	const t = useT();
	const { state } = useStore();
	const toast = useToast();
	const fa = state.settings.faDigits;

	const [pane, setPane] = useStickyState(
		"colorstudio:pane",
		PANE_KEYS[0],
		PANE_KEYS,
	);
	// The last picked colour survives a reload — a small string, which is what
	// this kind of preference should be.
	const [stored, setStored] = useStickyState("colorstudio:color", "#17A2B8");
	const [color, setColor] = useState(
		() => parseColor(stored) ?? rgba(23, 162, 184),
	);

	// The typed field is its own state so a half-finished value does not fight
	// the parser on every keystroke.
	const [draft, setDraft] = useState("");
	const [draftError, setDraftError] = useState(false);

	// Hue is kept here rather than derived: at s=0 or v=0 the hue is undefined,
	// so round-tripping through RGB would snap the picker back to red and the
	// square would lose its colour while the user drags along an edge.
	const [hue, setHue] = useState(() => rgbToHsl(color).h);

	const [harmonyKey, setHarmonyKey] = useState(HARMONIES[0].key);
	const [against, setAgainst] = useState(() => rgba(255, 255, 255));
	// Each entry carries its own id. Keying these by index would make React
	// reuse the wrong swatch's DOM after a removal from the middle.
	const [saved, setSaved] = useState([]);

	const current = PANES.find((p) => p.key === pane) ?? PANES[0];

	// Persist as HEXA so alpha is not silently lost between sessions.
	useEffect(() => {
		setStored(formatColor(color, "hexa"));
	}, [color, setStored]);

	const hsl = useMemo(() => rgbToHsl(color), [color]);
	const hsv = useMemo(() => {
		const raw = rgbToHsv(color);
		// Use the remembered hue when the colour itself no longer carries one.
		return { ...raw, h: raw.s === 0 || raw.v === 0 ? hue : raw.h };
	}, [color, hue]);
	const lab = useMemo(() => rgbToLab(color), [color]);
	const formats = useMemo(() => allFormats(color), [color]);

	const copy = async (value, label) => {
		await copyToClipboard(value);
		toast(t("color.copied", { label }));
	};

	/** Every write goes through here so the remembered hue stays in step. */
	const commit = (next, nextHue) => {
		setColor(next);
		if (nextHue !== undefined) setHue(nextHue);
		else {
			const h = rgbToHsl(next);
			if (h.s > 0 && h.l > 0 && h.l < 100) setHue(h.h);
		}
	};

	const applyDraft = () => {
		const parsed = parseColor(draft);
		if (!parsed) {
			setDraftError(true);
			return;
		}
		setDraftError(false);
		setDraft("");
		commit(parsed);
		toast(t("color.applied"));
	};

	/* ------------------------------------------------------------- panes -- */

	const pickPane = (
		<div className="space-y-4">
			<ColorArea
				hsv={hsv}
				onChange={({ s, v }) =>
					commit(hsvToRgb({ h: hsv.h, s, v }, color.a), hsv.h)
				}
			/>

			<div className="space-y-2">
				{/* The hue track is a real gradient of the whole wheel, so the thumb
				    sits on the colour it selects. */}
				<input
					type="range"
					min={0}
					max={360}
					step={1}
					value={round(hsv.h, 0)}
					onChange={(e) => {
						const h = Number(e.target.value);
						commit(hsvToRgb({ h, s: hsv.s, v: hsv.v }, color.a), h);
					}}
					aria-label={t("color.hueAria")}
					dir="ltr"
					className="w-full h-3 rounded-full appearance-none cursor-pointer accent-white"
					style={{
						background:
							"linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)",
					}}
				/>
				<input
					type="range"
					min={0}
					max={1}
					step={0.01}
					value={color.a}
					onChange={(e) => commit({ ...color, a: Number(e.target.value) })}
					aria-label={t("color.alphaAria")}
					dir="ltr"
					className="w-full h-3 rounded-full appearance-none cursor-pointer checker"
					style={{
						backgroundImage: `linear-gradient(to right, rgba(${color.r},${color.g},${color.b},0), rgb(${color.r},${color.g},${color.b}))`,
					}}
				/>
			</div>

			<div className="flex items-center gap-3">
				<Swatch
					color={color}
					className="w-16 h-16 shrink-0 border border-borderDark"
				/>
				<div className="min-w-0 flex-1 space-y-1">
					<code
						dir="ltr"
						className="block code-font text-sm font-bold text-fg select-all"
					>
						{formatColor(color, color.a < 1 ? "hexa" : "hex")}
					</code>
					<span className="block text-[11px] text-fgMuted" dir="ltr">
						{formatColor(color, "rgba")}
					</span>
				</div>
				<div className="flex flex-col gap-1.5 shrink-0">
					<Button
						onClick={() => commit(randomColor())}
						title={t("color.randomTitle")}
					>
						<Icons.refresh className="w-3.5 h-3.5" />
						{t("color.random")}
					</Button>
					<Button
						onClick={() =>
							copy(formatColor(color, color.a < 1 ? "hexa" : "hex"), "HEX")
						}
					>
						<Icons.copy className="w-3.5 h-3.5" />
						{t("color.copy")}
					</Button>
				</div>
			</div>

			<Field label={t("color.input")} hint={t("color.inputHint")}>
				<div className="flex gap-2">
					<Input
						dir="ltr"
						value={draft}
						placeholder="#17A2B8"
						onChange={(e) => {
							setDraft(e.target.value);
							setDraftError(false);
						}}
						onKeyDown={(e) => {
							if (e.key === "Enter") applyDraft();
						}}
						className={`code-font flex-1 ${draftError ? "border-rose-500" : ""}`}
						aria-invalid={draftError}
					/>
					<Button
						variant="primary"
						onClick={applyDraft}
						disabled={!draft.trim()}
					>
						{t("color.apply")}
					</Button>
				</div>
			</Field>
			{draftError && (
				<p className="text-[11px] text-danger bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl">
					{t("color.inputInvalid")}
				</p>
			)}

			{/* A native picker too: it is the OS one, which some people prefer, and
			    it costs one input. */}
			<Field label={t("color.systemPicker")}>
				<input
					type="color"
					value={formatColor(color, "hex")}
					onChange={(e) => commit(parseColor(e.target.value) ?? color)}
					aria-label={t("color.systemPickerAria")}
					className="w-full h-10 rounded-xl bg-canvas border border-borderDark cursor-pointer"
				/>
			</Field>
		</div>
	);

	const convertPane = (
		<div className="space-y-4">
			<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div className="space-y-2">
					<p className="text-[11px] text-fgMuted">RGB</p>
					<Channel
						label="R"
						value={color.r}
						min={0}
						max={255}
						onChange={(r) => commit({ ...color, r })}
					/>
					<Channel
						label="G"
						value={color.g}
						min={0}
						max={255}
						onChange={(g) => commit({ ...color, g })}
					/>
					<Channel
						label="B"
						value={color.b}
						min={0}
						max={255}
						onChange={(b) => commit({ ...color, b })}
					/>
					<Channel
						label="A"
						value={color.a}
						min={0}
						max={1}
						step={0.01}
						onChange={(a) => commit({ ...color, a })}
					/>
				</div>
				<div className="space-y-2">
					<p className="text-[11px] text-fgMuted">HSL</p>
					<Channel
						label="H"
						value={round(hsl.h, 0)}
						min={0}
						max={360}
						suffix="°"
						onChange={(h) => commit(hslToRgb({ ...hsl, h }, color.a), h)}
					/>
					<Channel
						label="S"
						value={round(hsl.s, 1)}
						min={0}
						max={100}
						step={0.1}
						suffix="%"
						onChange={(s) => commit(hslToRgb({ ...hsl, s }, color.a))}
					/>
					<Channel
						label="L"
						value={round(hsl.l, 1)}
						min={0}
						max={100}
						step={0.1}
						suffix="%"
						onChange={(l) => commit(hslToRgb({ ...hsl, l }, color.a))}
					/>
				</div>
				<div className="space-y-2">
					<p className="text-[11px] text-fgMuted">HSV / HSB</p>
					<Channel
						label="H"
						value={round(hsv.h, 0)}
						min={0}
						max={360}
						suffix="°"
						onChange={(h) => commit(hsvToRgb({ ...hsv, h }, color.a), h)}
					/>
					<Channel
						label="S"
						value={round(hsv.s, 1)}
						min={0}
						max={100}
						step={0.1}
						suffix="%"
						onChange={(s) => commit(hsvToRgb({ ...hsv, s }, color.a), hsv.h)}
					/>
					<Channel
						label="V"
						value={round(hsv.v, 1)}
						min={0}
						max={100}
						step={0.1}
						suffix="%"
						onChange={(v) => commit(hsvToRgb({ ...hsv, v }, color.a), hsv.h)}
					/>
				</div>
				<div className="space-y-2">
					<p className="text-[11px] text-fgMuted">LAB</p>
					<Channel
						label="L"
						value={round(lab.l, 1)}
						min={0}
						max={100}
						step={0.1}
						onChange={(l) => commit(labToRgb({ ...lab, l }, color.a))}
					/>
					<Channel
						label="a"
						value={round(lab.a, 1)}
						min={-128}
						max={127}
						step={0.1}
						onChange={(a) => commit(labToRgb({ ...lab, a }, color.a))}
					/>
					<Channel
						label="b"
						value={round(lab.b, 1)}
						min={-128}
						max={127}
						step={0.1}
						onChange={(b) => commit(labToRgb({ ...lab, b }, color.a))}
					/>
				</div>
			</div>

			<div className="flex items-center justify-between gap-2">
				<p className="text-[11px] text-fgMuted">
					CMYK:{" "}
					<span dir="ltr" className="code-font">
						{formatColor(color, "cmyk")}
					</span>
				</p>
				<Button
					onClick={() =>
						copy(
							formats.map((f) => `${f.label}: ${f.value}`).join("\n"),
							t("color.allFormats"),
						)
					}
				>
					<Icons.copy className="w-3.5 h-3.5" />
					{t("color.copyAll")}
				</Button>
			</div>

			<div className="space-y-2">
				{formats.map((f) => (
					<FormatRow
						key={f.key}
						label={f.label}
						value={f.value}
						onCopy={copy}
						// Flagged only when it would actually lose something.
						warn={!f.alpha && color.a < 1}
					/>
				))}
			</div>

			{color.a < 1 && (
				<p className="text-[11px] text-warn bg-amber-500/10 border border-amber-500/20 px-3 py-2 rounded-xl">
					{t("color.alphaWarn", { pct: num(round(color.a * 100, 0), fa) })}
				</p>
			)}
		</div>
	);

	const harmonySet = useMemo(
		() => harmony(color, harmonyKey),
		[color, harmonyKey],
	);
	const scale = useMemo(() => shadeScale(color, 11), [color]);

	const harmonyPane = (
		<div className="space-y-4">
			<Field label={t("color.harmonyType")}>
				<div className="flex flex-wrap gap-1.5">
					{HARMONIES.map((h) => (
						<button
							key={h.key}
							type="button"
							onClick={() => setHarmonyKey(h.key)}
							aria-pressed={harmonyKey === h.key}
							className={`px-3 py-1.5 rounded-xl text-xs transition border ${
								harmonyKey === h.key
									? "bg-primary text-onPrimary font-bold border-primary"
									: "bg-canvas text-fgBody border-borderDark hover:bg-elevated"
							}`}
						>
							{t(h.labelKey)}
						</button>
					))}
				</div>
			</Field>

			<div
				className="grid gap-2"
				style={{
					gridTemplateColumns: `repeat(${harmonySet.length}, minmax(0, 1fr))`,
				}}
			>
				{harmonySet.map((c, i) => (
					<button
						// biome-ignore lint/suspicious/noArrayIndexKey: A harmony is a fixed positional strip that can hold the same colour twice (a 0 degree offset on a grey), so position is the identity.
						key={`${harmonyKey}-${i}`}
						type="button"
						onClick={() => commit(c)}
						title={t("color.pickHex", { hex: formatColor(c, "hex") })}
						className="group rounded-xl overflow-hidden border border-borderDark focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
					>
						<Swatch color={c} className="h-16 rounded-none" />
						<span
							dir="ltr"
							className="block code-font text-[10px] py-1.5 bg-canvas text-fgBody"
						>
							{formatColor(c, "hex")}
						</span>
					</button>
				))}
			</div>

			<Button
				className="w-full"
				onClick={() =>
					copy(
						harmonySet.map((c) => formatColor(c, "hex")).join(", "),
						t("color.harmonyName"),
					)
				}
			>
				<Icons.copy className="w-3.5 h-3.5" />
				{t("color.copyHarmony")}
			</Button>

			<Field label={t("color.scale")} hint={t("color.scaleHint")}>
				<div className="flex rounded-xl overflow-hidden border border-borderDark">
					{scale.map((c, i) => (
						<button
							// biome-ignore lint/suspicious/noArrayIndexKey: A ramp is positional and may repeat a colour at the clamped ends.
							key={`scale-${i}`}
							type="button"
							onClick={() => commit(c)}
							title={formatColor(c, "hex")}
							aria-label={t("color.pickHex", { hex: formatColor(c, "hex") })}
							className="flex-1 h-12 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
							style={{ background: toCss(c) }}
						/>
					))}
				</div>
			</Field>

			<div className="flex items-center gap-2">
				<Swatch
					color={toGrayscale(color)}
					className="w-12 h-12 shrink-0 border border-borderDark"
				/>
				<p className="text-[11px] text-fgMuted flex-1">
					{t("color.grayscale")}{" "}
					<span dir="ltr" className="code-font">
						{formatColor(toGrayscale(color), "hex")}
					</span>
				</p>
				<Button onClick={() => commit(toGrayscale(color))}>
					{t("color.apply")}
				</Button>
			</div>
		</div>
	);

	const ratio = useMemo(() => contrastRatio(color, against), [color, against]);
	const grades = useMemo(() => wcagGrades(ratio), [ratio]);

	const contrastPane = (
		<div className="space-y-4">
			<div className="grid grid-cols-2 gap-3">
				<Field label={t("color.textColor")}>
					<Swatch color={color} className="h-12 border border-borderDark" />
				</Field>
				<Field label={t("color.backgroundColor")}>
					<div className="flex gap-2">
						<Swatch
							color={against}
							className="h-12 flex-1 border border-borderDark"
						/>
						<input
							type="color"
							value={formatColor(against, "hex")}
							onChange={(e) =>
								setAgainst(parseColor(e.target.value) ?? against)
							}
							aria-label={t("color.pickBackground")}
							className="w-12 h-12 rounded-xl bg-canvas border border-borderDark cursor-pointer shrink-0"
						/>
					</div>
				</Field>
			</div>

			<div className="flex gap-2">
				{[
					[t("color.white"), rgba(255, 255, 255)],
					[t("color.black"), rgba(0, 0, 0)],
					[t("color.swap"), null],
				].map(([label, preset]) => (
					<Button
						key={label}
						className="flex-1"
						onClick={() => {
							if (preset) setAgainst(preset);
							else {
								// Swapping is what tells you whether the pair works in both
								// roles — the ratio itself is symmetric.
								const previous = against;
								setAgainst(color);
								commit(previous);
							}
						}}
					>
						{label}
					</Button>
				))}
			</div>

			{/* A real preview: the ratio is a number, but whether it reads is not. */}
			<div
				className="rounded-2xl border border-borderDark p-4 space-y-1.5"
				style={{ background: toCss(against) }}
			>
				<p className="text-base font-bold" style={{ color: toCss(color) }}>
					{t("color.sampleLarge")}
				</p>
				<p className="text-xs" style={{ color: toCss(color) }}>
					{t("color.sampleNormal")}
				</p>
			</div>

			<div className="flex items-center gap-3 p-3 rounded-2xl bg-canvas border border-borderDark">
				<span className="text-2xl font-extrabold text-fg code-font" dir="ltr">
					{num(round(ratio, 2).toFixed(2), fa)}
				</span>
				<span className="text-[11px] text-fgMuted flex-1">
					{t("color.ratioLabel")}
				</span>
			</div>

			<div className="grid grid-cols-2 gap-2">
				{[
					[t("color.aaNormal"), grades.aaNormal, num("4.5:1", fa)],
					[t("color.aaLarge"), grades.aaLarge, num("3:1", fa)],
					[t("color.aaaNormal"), grades.aaaNormal, num("7:1", fa)],
					[t("color.aaaLarge"), grades.aaaLarge, num("4.5:1", fa)],
				].map(([label, pass, need]) => (
					<div
						key={label}
						className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-[11px] ${
							pass
								? "bg-emerald-500/10 border-emerald-500/30 text-brand"
								: "bg-rose-500/10 border-rose-500/30 text-danger"
						}`}
					>
						{pass ? (
							<Icons.check className="w-3.5 h-3.5 shrink-0" />
						) : (
							<Icons.close className="w-3.5 h-3.5 shrink-0" />
						)}
						<span className="flex-1 truncate">{label}</span>
						<span className="text-[10px] opacity-70">{need}</span>
					</div>
				))}
			</div>

			<p className="text-[11px] text-fgMuted bg-canvas border border-borderDark px-3 py-2 rounded-xl leading-relaxed">
				{t("color.opaqueNote")}
			</p>
		</div>
	);

	const visionPane = (
		<div className="space-y-4">
			<div className="flex items-center gap-3">
				<Swatch
					color={color}
					className="w-14 h-14 shrink-0 border border-borderDark"
				/>
				<div className="min-w-0">
					<p className="text-xs font-semibold text-fgBody">
						{t("color.normalVision")}
					</p>
					<code dir="ltr" className="text-[11px] text-fgMuted code-font">
						{formatColor(color, "hex")}
					</code>
				</div>
			</div>

			<div className="space-y-2">
				{CVD_TYPES.map(({ key, labelKey }) => {
					const seen = simulateCvd(color, key);
					return (
						<div
							key={key}
							className="flex items-center gap-3 p-2.5 rounded-xl bg-canvas border border-borderDark"
						>
							<Swatch
								color={seen}
								className="w-10 h-10 shrink-0 border border-borderDark"
							/>
							<div className="min-w-0 flex-1">
								<p className="text-[11px] font-semibold text-fgBody truncate">
									{t(labelKey)}
								</p>
								<code dir="ltr" className="text-[10px] text-fgMuted code-font">
									{formatColor(seen, "hex")}
								</code>
							</div>
							<Button onClick={() => commit(seen)}>{t("color.apply")}</Button>
						</div>
					);
				})}
			</div>

			{/* Harmony seen through each deficiency is the actually useful check:
			    two colours that differ for you may be the same colour here. */}
			<Field label={t("color.harmonyThroughCvd")}>
				<div className="space-y-1.5">
					{[{ key: "normal", labelKey: "color.normal" }, ...CVD_TYPES].map(
						({ key, labelKey }) => (
							<div key={key} className="flex items-center gap-2">
								<span className="text-[10px] text-fgMuted w-24 shrink-0 truncate">
									{t(labelKey)}
								</span>
								<div className="flex flex-1 rounded-lg overflow-hidden border border-borderDark">
									{harmonySet.map((c, i) => (
										<div
											// biome-ignore lint/suspicious/noArrayIndexKey: Same fixed positional strip as the harmony pane.
											key={`${key}-${i}`}
											className="flex-1 h-7"
											style={{
												background: toCss(
													key === "normal" ? c : simulateCvd(c, key),
												),
											}}
										/>
									))}
								</div>
							</div>
						),
					)}
				</div>
			</Field>

			<p className="text-[11px] text-fgMuted bg-canvas border border-borderDark px-3 py-2 rounded-xl leading-relaxed">
				{t("color.cvdNote")}
			</p>
		</div>
	);

	const panes = {
		pick: pickPane,
		convert: convertPane,
		harmony: harmonyPane,
		contrast: contrastPane,
		vision: visionPane,
	};

	/* --------------------------------------------------------- the shell -- */

	return (
		<div className="space-y-6">
			<Card className="p-2">
				<div
					role="tablist"
					aria-label={t("color.toolsAria")}
					className="flex gap-1 overflow-x-auto"
				>
					{PANES.map((item) => {
						const on = item.key === pane;
						const Icon = item.icon;
						return (
							<button
								key={item.key}
								type="button"
								role="tab"
								aria-selected={on}
								onClick={() => setPane(item.key)}
								title={t(item.hintKey)}
								className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs whitespace-nowrap transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
									on
										? "bg-primary text-onPrimary font-bold"
										: "text-fgMuted hover:text-fg hover:bg-elevated"
								}`}
							>
								<Icon className="w-3.5 h-3.5 shrink-0" />
								{t(item.labelKey)}
							</button>
						);
					})}
				</div>
			</Card>

			<div className="grid grid-cols-1 xl:grid-cols-[1fr_280px] gap-6 items-start">
				<Card className="p-5 space-y-4">
					<CardHead
						icon={<current.icon className="w-4 h-4" />}
						title={t(current.labelKey)}
						subtitle={t(current.hintKey)}
					/>
					{panes[pane]}
				</Card>

				{/* The saved strip rides alongside every pane, so a colour found in
				    one is still reachable from another. */}
				<Card className="p-5 space-y-3">
					<CardHead
						icon={<Icons.palette className="w-4 h-4" />}
						title={t("color.savedTitle")}
						subtitle={
							saved.length
								? t("color.savedCount", { n: num(saved.length, fa) })
								: t("color.savedEmpty")
						}
					/>

					<Button
						variant="primary"
						className="w-full"
						disabled={saved.some((entry) => sameColor(entry.color, color))}
						onClick={() =>
							setSaved((prev) => [...prev, { id: nanoId(), color }])
						}
					>
						<Icons.plus className="w-3.5 h-3.5" />
						{t("color.addCurrent")}
					</Button>

					{saved.length === 0 ? (
						<p className="text-[11px] text-fgMuted text-center py-2 leading-relaxed">
							{t("color.savedHint")}
						</p>
					) : (
						<>
							<div className="grid grid-cols-4 gap-2">
								{saved.map((entry) => (
									<div key={entry.id} className="relative group">
										<button
											type="button"
											onClick={() => commit(entry.color)}
											title={formatColor(entry.color, "hex")}
											aria-label={t("color.pickHex", {
												hex: formatColor(entry.color, "hex"),
											})}
											className="block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
										>
											<Swatch
												color={entry.color}
												className="h-10 border border-borderDark"
											/>
										</button>
										<button
											type="button"
											onClick={() =>
												setSaved((prev) =>
													prev.filter((row) => row.id !== entry.id),
												)
											}
											aria-label={t("color.removeHex", {
												hex: formatColor(entry.color, "hex"),
											})}
											title={t("color.remove")}
											className="absolute -top-1 -end-1 w-4 h-4 grid place-items-center rounded-full bg-surface border border-borderDark text-fgMuted hover:text-danger opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
										>
											<Icons.close className="w-2.5 h-2.5" />
										</button>
									</div>
								))}
							</div>
							<div className="flex gap-2">
								<Button
									className="flex-1"
									onClick={() =>
										copy(
											saved
												.map((entry) => formatColor(entry.color, "hex"))
												.join(", "),
											t("color.paletteName"),
										)
									}
								>
									<Icons.copy className="w-3.5 h-3.5" />
									{t("color.copyPalette")}
								</Button>
								<Button variant="danger" onClick={() => setSaved([])}>
									<Icons.eraser className="w-3.5 h-3.5" />
								</Button>
							</div>
						</>
					)}

					<Field label={t("color.mix")} hint={t("color.mixHint")}>
						<Select
							value=""
							onChange={(e) => {
								const match = saved.find(
									(entry) => entry.id === e.target.value,
								);
								if (match) commit(mixColors(color, match.color, 0.5));
							}}
							disabled={saved.length === 0}
						>
							<option value="">{t("color.mixPick")}</option>
							{saved.map((entry) => (
								<option key={entry.id} value={entry.id}>
									{formatColor(entry.color, "hex")}
								</option>
							))}
						</Select>
					</Field>
				</Card>
			</div>
		</div>
	);
}
