import { isLightSwatch } from "../lib/themes";

/**
 * A miniature of the dashboard painted in one theme's colours: the top bar,
 * the hero card with its accent glow, and the two side cards under it.
 *
 * Drawn from the theme's three-colour swatch rather than by rendering the
 * theme for real, so a grid of them costs a few divs each and never touches
 * the page's own CSS variables. The settings grid and the first-run wizard
 * both use it, which is what keeps the two pickers looking alike.
 */
export default function ThemeThumb({ swatch, className = "" }) {
	const [bg, card, accent] = swatch;
	const light = isLightSwatch(swatch);
	const line = light ? "rgba(15,23,42,.16)" : "rgba(255,255,255,.14)";
	const edge = light ? "rgba(15,23,42,.08)" : "rgba(255,255,255,.06)";
	const box = { background: card, border: `1px solid ${edge}` };

	return (
		<span
			aria-hidden="true"
			className={`block aspect-[16/10] p-[7%] ${className}`}
			style={{ background: bg }}
		>
			<span className="flex h-full flex-col gap-[6%]">
				<span className="flex items-center gap-[4%] h-[9%]">
					<span
						className="h-full aspect-square rounded-full"
						style={{ background: accent }}
					/>
					<span
						className="h-[60%] w-[28%] rounded-full"
						style={{ background: line }}
					/>
					<span
						className="ms-auto h-full w-[14%] rounded-full"
						style={{ background: line }}
					/>
				</span>
				<span
					className="relative flex-[1.3] overflow-hidden rounded-[10%/16%] flex flex-col justify-center gap-[10%] px-[6%]"
					style={box}
				>
					<span
						className="absolute -top-1/3 -end-[10%] w-1/2 aspect-square rounded-full blur-md"
						style={{ background: accent, opacity: 0.35 }}
					/>
					<span
						className="relative h-[22%] w-[38%] rounded-full"
						style={{ background: accent }}
					/>
					<span
						className="relative h-[12%] w-[60%] rounded-full"
						style={{ background: line }}
					/>
				</span>
				<span className="flex flex-1 gap-[5%]">
					{[0, 1].map((i) => (
						<span
							key={i}
							className="flex-1 rounded-[12%/22%] flex flex-col justify-center gap-[14%] px-[8%]"
							style={box}
						>
							<span
								className="h-[14%] w-[70%] rounded-full"
								style={{ background: line }}
							/>
							<span
								className="h-[14%] w-[45%] rounded-full"
								style={{ background: i ? accent : line }}
							/>
						</span>
					))}
				</span>
			</span>
		</span>
	);
}
