/* Outline condition glyphs for the weather chips. Shared by the lock screen
   and the dashboard hero, which are the only callers; they are kept out of the
   shared Icons set because nothing else draws weather. */

const CLOUD = (
	<path d="M7 18h10a3.5 3.5 0 000-7 5 5 0 00-9.6 1.4A3 3 0 007 18z" />
);

const GLYPHS = {
	sun: (
		<>
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
		</>
	),
	cloudSun: (
		<>
			<path d="M15 6a3 3 0 100 6" />
			<path d="M15 2v1.5M20.5 6H19M18.9 2.1l-1 1" />
			{CLOUD}
		</>
	),
	cloud: CLOUD,
	fog: (
		<>
			{CLOUD}
			<path d="M5 21h14" />
		</>
	),
	drizzle: (
		<>
			{CLOUD}
			<path d="M9 21v1m6-1v1" />
		</>
	),
	rain: (
		<>
			{CLOUD}
			<path d="M8 20l-1 2m5-2l-1 2m5-2l-1 2" />
		</>
	),
	snow: (
		<>
			{CLOUD}
			<path d="M8 21h.01M12 22h.01M16 21h.01" />
		</>
	),
	storm: (
		<>
			{CLOUD}
			<path d="M12 19l-2 3h3l-2 3" />
		</>
	),
};

export default function WeatherGlyph({ icon, className = "w-5 h-5" }) {
	return (
		<svg
			className={className}
			fill="none"
			stroke="currentColor"
			strokeWidth={1.8}
			strokeLinecap="round"
			strokeLinejoin="round"
			viewBox="0 0 24 24"
			aria-hidden="true"
		>
			{GLYPHS[icon] ?? CLOUD}
		</svg>
	);
}
