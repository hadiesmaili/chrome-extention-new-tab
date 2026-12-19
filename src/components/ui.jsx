import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
	Children,
	createContext,
	Fragment,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/react";
import { toFa } from "../lib/datetime";
import {
	fromJalali,
	JALALI_WEEKDAYS,
	jalaliInputValue,
	jalaliMonthGrid,
	jalaliMonthLabel,
	latinDigits,
	parseJalaliInput,
	todayJalali,
	toJalali,
} from "../lib/jalali";

/* ---------------------------------------------------------------- icons -- */

const I = ({ children, className = "w-4 h-4", strokeWidth = 1.8 }) => (
	<svg
		className={className}
		fill="none"
		stroke="currentColor"
		strokeWidth={strokeWidth}
		strokeLinecap="round"
		strokeLinejoin="round"
		viewBox="0 0 24 24"
		aria-hidden="true"
	>
		{children}
	</svg>
);

export const Icons = {
	bolt: (p) => (
		<I {...p}>
			<path d="M13 10V3L4 14h7v7l9-11h-7z" />
		</I>
	),
	logo: ({ className = "w-4 h-4" }) => (
		<svg
			className={className}
			viewBox="0 0 256 256"
			fill="none"
			aria-hidden="true"
		>
			<path
				d="M128 53 143 103 153 113 203 128 153 143 143 153 128 203 113 153 103 143 53 128 103 113 113 103Z"
				fill="currentColor"
			/>
			<circle
				cx="128"
				cy="128"
				r="15"
				fill="none"
				stroke="currentColor"
				strokeWidth="14"
			/>
		</svg>
	),
	grid: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
		</I>
	),
	bookmark: (p) => (
		<I {...p}>
			<path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
		</I>
	),
	gear: (p) => (
		<I {...p}>
			<path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
			<path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
		</I>
	),
	refresh: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
		</I>
	),
	plus: (p) => (
		<I strokeWidth={2.5} {...p}>
			<path d="M12 4v16m8-8H4" />
		</I>
	),
	grip: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01" />
		</I>
	),
	trash: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
		</I>
	),
	check: (p) => (
		<I strokeWidth={2.5} {...p}>
			<path d="M5 13l4 4L19 7" />
		</I>
	),
	close: (p) => (
		<I strokeWidth={2.2} {...p}>
			<path d="M6 6l12 12M18 6L6 18" />
		</I>
	),
	bell: (p) => (
		<I {...p}>
			<path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
		</I>
	),
	arrow: (p) => (
		<I strokeWidth={2.5} {...p}>
			<path d="M15 19l-7-7 7-7" />
		</I>
	),
	mergePanes: (p) => (
		<I strokeWidth={2} {...p}>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<path d="M12 4v16M6 9l2.5 3L6 15M18 9l-2.5 3L18 15" />
		</I>
	),
	zip: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M20 9l-4 3 4 3M4 9l4 3-4 3M14 4l-4 16" />
		</I>
	),
	braces: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M9 4H8a2 2 0 00-2 2v4a2 2 0 01-2 2 2 2 0 012 2v4a2 2 0 002 2h1M15 4h1a2 2 0 012 2v4a2 2 0 002 2 2 2 0 00-2 2v4a2 2 0 01-2 2h-1" />
		</I>
	),
	expand: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 9V5a1 1 0 011-1h4M20 9V5a1 1 0 00-1-1h-4M4 15v4a1 1 0 001 1h4M20 15v4a1 1 0 01-1 1h-4" />
		</I>
	),
	collapse: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M9 4v4a1 1 0 01-1 1H4M15 4v4a1 1 0 001 1h4M9 20v-4a1 1 0 00-1-1H4M15 20v-4a1 1 0 011-1h4" />
		</I>
	),
	splitVertical: (p) => (
		<I strokeWidth={2} {...p}>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<path d="M12 4v16" />
		</I>
	),
	splitHorizontal: (p) => (
		<I strokeWidth={2} {...p}>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<path d="M3 12h18" />
		</I>
	),
	copy: (p) => (
		<I strokeWidth={1.9} {...p}>
			<path d="M8 7V5a2 2 0 012-2h9a2 2 0 012 2v9a2 2 0 01-2 2h-2" />
			<rect x="3" y="7" width="14" height="14" rx="2" />
		</I>
	),
	download: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
		</I>
	),
	upload: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M12 21V9m0 0L8 13m4-4l4 4M4 7V5a2 2 0 012-2h12a2 2 0 012 2v2" />
		</I>
	),
	lock: (p) => (
		<I strokeWidth={1.9} {...p}>
			<rect x="4" y="10" width="16" height="11" rx="2" />
			<path d="M8 10V7a4 4 0 118 0v3" />
		</I>
	),
	unlock: (p) => (
		<I strokeWidth={1.9} {...p}>
			<rect x="4" y="10" width="16" height="11" rx="2" />
			<path d="M8 10V7a4 4 0 017.8-1" />
		</I>
	),
	play: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M7 4.5v15l12-7.5-12-7.5z" />
		</I>
	),
	pause: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M9 5v14M15 5v14" />
		</I>
	),
	external: (p) => (
		<I strokeWidth={1.9} {...p}>
			<path d="M14 4h6v6M20 4l-9 9" />
			<path d="M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5" />
		</I>
	),
	tab: (p) => (
		<I strokeWidth={1.8} {...p}>
			<rect x="3" y="5" width="18" height="15" rx="2" />
			<path d="M3 9h18" />
		</I>
	),
	shield: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M12 3l8 3v6c0 4.5-3.2 7.9-8 9-4.8-1.1-8-4.5-8-9V6l8-3z" />
		</I>
	),
	spark: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
			<path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z" />
		</I>
	),
	alignRight: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 6h16M8 12h12M10 18h10" />
		</I>
	),
	alignCenter: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 6h16M6 12h12M8 18h8" />
		</I>
	),
	alignLeft: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 6h16M4 12h12M4 18h10" />
		</I>
	),
	listBullet: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
		</I>
	),
	listNumber: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M10 6h10M10 12h10M10 18h10M4 5h1v4M4 13h2l-2 3h2" />
		</I>
	),
	eraser: (p) => (
		<I strokeWidth={1.9} {...p}>
			<path d="M8 20H5l-2-2a1.4 1.4 0 010-2l9-9a1.4 1.4 0 012 0l5 5a1.4 1.4 0 010 2l-6 6H8z" />
			<path d="M8.5 11.5l5 5" />
		</I>
	),
	note: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M5 4h9l5 5v11a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z" />
			<path d="M14 4v5h5M8 13h8M8 17h5" />
		</I>
	),
	pencil: (p) => (
		<I strokeWidth={1.9} {...p}>
			<path d="M4 20h4l10-10-4-4L4 16v4z" />
			<path d="M14.5 5.5l4 4" />
		</I>
	),
	search: (p) => (
		<I strokeWidth={2} {...p}>
			<circle cx="11" cy="11" r="7" />
			<path d="M20 20l-3.5-3.5" />
		</I>
	),
	chevron: (p) => (
		<I strokeWidth={2.2} {...p}>
			<path d="M6 9l6 6 6-6" />
		</I>
	),
	filter: (p) => (
		<I strokeWidth={1.9} {...p}>
			<path d="M4 5h16l-6 7v6l-4 2v-8L4 5z" />
		</I>
	),
	tag: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M12.5 3H20a1 1 0 011 1v7.5a2 2 0 01-.6 1.4l-7 7a2 2 0 01-2.8 0l-6.5-6.5a2 2 0 010-2.8l7-7A2 2 0 0112.5 3z" />
			<path d="M16.5 7.5h.01" />
		</I>
	),
	timer: (p) => (
		<I strokeWidth={1.9} {...p}>
			<circle cx="12" cy="13.5" r="8" />
			<path d="M12 9.5v4l2.5 2M9 2h6" />
		</I>
	),
	calendar: (p) => (
		<I strokeWidth={1.8} {...p}>
			<rect x="3" y="5" width="18" height="16" rx="2" />
			<path d="M3 10h18M8 3v4M16 3v4" />
		</I>
	),
	wallet: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M3 8a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
			<path d="M16 12h2M3 10h18" />
		</I>
	),
	receipt: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M6 3h12a1 1 0 011 1v17l-3-2-2 2-2-2-2 2-3-2V4a1 1 0 011-1z" />
			<path d="M9 8h6M9 12h6" />
		</I>
	),
	repeat: (p) => (
		<I strokeWidth={1.9} {...p}>
			<path d="M4 9a4 4 0 014-4h9l-2.5-2.5M20 15a4 4 0 01-4 4H7l2.5 2.5" />
		</I>
	),
	home: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M4 11l8-7 8 7v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8z" />
			<path d="M10 21v-6h4v6" />
		</I>
	),
	chart: (p) => (
		<I strokeWidth={2} {...p}>
			<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
		</I>
	),
	archive: (p) => (
		<I strokeWidth={1.8} {...p}>
			<rect x="3" y="4" width="18" height="4" rx="1" />
			<path d="M5 8v11a1 1 0 001 1h12a1 1 0 001-1V8M10 12h4" />
		</I>
	),
	cloud: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M7 18a4 4 0 01-.4-7.98A5.5 5.5 0 0117.4 9.2A3.9 3.9 0 0117 18H7z" />
		</I>
	),
	// A stack of platters rather than a floppy: the local backup is a file on
	// this machine's disk, and a disk reads as storage at 16px where a floppy
	// reads as "save".
	disk: (p) => (
		<I strokeWidth={1.8} {...p}>
			<ellipse cx="12" cy="6" rx="7" ry="3" />
			<path d="M5 6v5c0 1.66 3.13 3 7 3s7-1.34 7-3V6" />
			<path d="M5 11v5c0 1.66 3.13 3 7 3s7-1.34 7-3v-5" />
		</I>
	),
	key: (p) => (
		<I strokeWidth={1.8} {...p}>
			<circle cx="8" cy="8" r="4" />
			<path d="M10.9 10.9L20 20M17 17l-2 2M20 14l-2 2" />
		</I>
	),
	image: (p) => (
		<I strokeWidth={1.8} {...p}>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<circle cx="8.5" cy="9.5" r="1.5" />
			<path d="M4 17l4.5-4.5 3 3L15 12l5 5" />
		</I>
	),
	clipboard: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M9 4h6v3H9z" />
			<path d="M9 5.5H7a1 1 0 00-1 1V20a1 1 0 001 1h10a1 1 0 001-1V6.5a1 1 0 00-1-1h-2" />
			<path d="M9 12h6M9 16h4" />
		</I>
	),
	pin: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z" />
			<path d="M12 14v7" />
		</I>
	),
	pdf: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M6 3h7l5 5v13a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1z" />
			<path d="M13 3v5h5" />
			<path d="M8.5 17.5v-4h1.2a1.2 1.2 0 010 2.4H8.5M13.5 17.5v-4h.8a1.3 1.3 0 011.3 1.3v1.4a1.3 1.3 0 01-1.3 1.3h-.8" />
		</I>
	),
	crop: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M6 2v14a2 2 0 002 2h14M2 6h14a2 2 0 012 2v14" />
		</I>
	),
	resize: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M3 9V4h5M21 15v5h-5M20 4l-6 6M4 20l6-6" />
		</I>
	),
	swap: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M4 8h13l-3-3m3 3l-3 3M20 16H7l3-3m-3 3l3 3" />
		</I>
	),
	trim: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M3 3l18 18M8 3v2M3 8h2M16 3v2M19 8h2M8 19v2M3 16h2M16 19v2M19 16h2" />
			<rect x="8" y="8" width="8" height="8" rx="1" />
		</I>
	),
	palette: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M12 3a9 9 0 000 18c1 0 1.5-.6 1.5-1.4 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.8.7-1.5 1.5-1.5H16a5 5 0 005-5c0-4.1-4-7.7-9-7.7z" />
			<circle cx="7.5" cy="11.5" r="1.1" />
			<circle cx="11" cy="7.5" r="1.1" />
			<circle cx="15.5" cy="9.5" r="1.1" />
		</I>
	),
	droplet: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M12 3s6 6.3 6 10.2A6 6 0 016 13.2C6 9.3 12 3 12 3z" />
		</I>
	),
	contrast: (p) => (
		<I strokeWidth={1.8} {...p}>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 3a9 9 0 000 18V3z" fill="currentColor" stroke="none" />
		</I>
	),
	eye: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
			<circle cx="12" cy="12" r="2.5" />
		</I>
	),
	mail: (p) => (
		<I strokeWidth={1.8} {...p}>
			<rect x="3" y="5" width="18" height="14" rx="2" />
			<path d="M3.5 7l8.5 6 8.5-6" />
		</I>
	),
	phone: (p) => (
		<I strokeWidth={1.8} {...p}>
			<path d="M7 3h3l1.5 4-2 1.5a12 12 0 006 6L17 12.5 21 14v3a2 2 0 01-2.2 2A16.5 16.5 0 015 5.2 2 2 0 017 3z" />
		</I>
	),
	// Telegram's paper plane, drawn as an outline so it matches the rest of the set.
	telegram: (p) => (
		<I strokeWidth={1.7} {...p}>
			<path d="M21 4L3 11l5 2 2 6 3-4 5 4 3-15z" />
			<path d="M8 13l10-7-6 9" />
		</I>
	),
	info: (p) => (
		<I strokeWidth={1.8} {...p}>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 11v5M12 8h.01" />
		</I>
	),
};

/* --------------------------------------------------------- brand glyphs -- */

/**
 * Google's four-colour G.
 *
 * Deliberately not an `Icons` entry: those are single-stroke shapes that take
 * their colour from `currentColor`, and this one carries its own palette —
 * drawn flat so it stays legible at the 18px the storage card badges it at.
 */
export const GoogleGlyph = ({ className = "w-4 h-4" }) => (
	<svg className={className} viewBox="0 0 48 48" aria-hidden="true">
		<path
			fill="#4285F4"
			d="M45.1 24.5c0-1.6-.14-3.14-.41-4.63H24v8.76h11.84a10.13 10.13 0 01-4.4 6.65v5.52h7.1c4.16-3.83 6.56-9.47 6.56-16.3z"
		/>
		<path
			fill="#34A853"
			d="M24 46c5.94 0 10.92-1.97 14.55-5.33l-7.1-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.3-9.07H4.4v5.72A22 22 0 0024 46z"
		/>
		<path
			fill="#FBBC05"
			d="M11.7 28.18A13.2 13.2 0 0111 24c0-1.45.25-2.86.7-4.18V14.1H4.4A22 22 0 002 24c0 3.55.85 6.91 2.4 9.9l7.3-5.72z"
		/>
		<path
			fill="#EA4335"
			d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.3-6.3C34.91 4.18 29.93 2 24 2A22 22 0 004.4 14.1l7.3 5.72C13.42 14.62 18.27 10.75 24 10.75z"
		/>
	</svg>
);

/**
 * GitHub's Octocat mark.
 *
 * One filled path rather than a stroke, which is how the mark is drawn, and
 * `currentColor` rather than GitHub's black — the storage card badges sit on a
 * near-white surface under the light themes, where a fixed black reads as a
 * hole and a fixed white disappears entirely.
 */
export const GitHubGlyph = ({ className = "w-4 h-4" }) => (
	<svg className={className} viewBox="0 0 16 16" aria-hidden="true">
		<path
			fill="currentColor"
			d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.07-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.42 7.42 0 012-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A7.995 7.995 0 0016 8c0-4.42-3.58-8-8-8z"
		/>
	</svg>
);

/* ---------------------------------------------------------------- toast -- */

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
	const [toast, setToast] = useState(null);
	const timer = useRef(null);

	/**
	 * `show(message)`, `show(message, "error")`, or — for an undo — an options
	 * object: `show(message, { tone, action: { label, onClick } })`. The second
	 * argument stays a tone string at every existing call site.
	 *
	 * A toast carrying an action lingers longer: 2.6s is not enough time to
	 * notice an undo offer, read it and reach it.
	 */
	const show = useCallback((message, options = "ok") => {
		const { tone = "ok", action = null } =
			typeof options === "string" ? { tone: options } : options;
		setToast({ message, tone, action, key: Date.now() });
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setToast(null), action ? 6000 : 2600);
	}, []);

	const dismiss = useCallback(() => {
		clearTimeout(timer.current);
		setToast(null);
	}, []);

	useEffect(() => () => clearTimeout(timer.current), []);

	const tones = {
		ok: "border-emerald-500/40 text-brandSoft",
		error: "border-rose-500/40 text-dangerSoft",
		info: "border-cyan-500/40 text-infoSoft",
	};

	return (
		<ToastContext.Provider value={show}>
			{children}
			<div
				role="status"
				aria-live="polite"
				className={`fixed top-16 left-1/2 -translate-x-1/2 z-[60] bg-surfaceCard border px-4 py-2 rounded-xl text-xs shadow-2xl flex items-center gap-2 transition-all duration-300 ${
					toast ? "opacity-100" : "opacity-0 pointer-events-none -translate-y-2"
				} ${tones[toast?.tone ?? "ok"]}`}
			>
				{toast?.tone === "error" ? (
					<Icons.close className="w-4 h-4 shrink-0" />
				) : (
					<Icons.check className="w-4 h-4 shrink-0" />
				)}
				<span>{toast?.message ?? ""}</span>
				{toast?.action && (
					<button
						type="button"
						onClick={() => {
							toast.action.onClick();
							dismiss();
						}}
						className="shrink-0 font-bold underline underline-offset-2 hover:opacity-80 transition"
					>
						{toast.action.label}
					</button>
				)}
			</div>
		</ToastContext.Provider>
	);
}

/* ----------------------------------------------------------- primitives -- */

export const Card = ({ className = "", children, ...rest }) => (
	<section className={`glass-card rounded-3xl  ${className}`} {...rest}>
		{children}
	</section>
);

export const CardHead = ({ icon, title, subtitle, aside, className = "" }) => (
	<div
		className={`flex items-center justify-between gap-3 pb-3 border-b border-borderDark/60 ${className}`}
	>
		<div className="flex items-center gap-2.5 min-w-0">
			{icon && (
				<div className="w-8 h-8 shrink-0 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-brand text-xs font-bold">
					{icon}
				</div>
			)}
			<div className="min-w-0">
				<h2 className="text-sm sm:text-base font-bold text-fg truncate">
					{title}
				</h2>
				{subtitle && (
					<p className="text-[11px] text-fgMuted truncate">{subtitle}</p>
				)}
			</div>
		</div>
		{aside}
	</div>
);

const VARIANTS = {
	primary:
		"bg-primary hover:bg-primaryHover text-onPrimary font-bold shadow-sm",
	amber:
		"bg-accentAmber hover:bg-amber-600 text-slate-950 font-bold shadow-amber-glow",
	// The quiet button: Material 3's filled-tonal, a soft wash of the theme's own
	// hue rather than a neutral grey. The hover is an explicit token, not the
	// `brightness-125` this used to carry — a filter brightens a light theme
	// *toward white*, so on the pale themes the button used to fade on hover
	// instead of deepening.
	ghost:
		"bg-secondary hover:bg-secondaryHover text-onSecondary border border-borderDark",
	subtle: "bg-canvas hover:bg-elevated text-fgBody border border-borderDark",
	danger:
		"bg-rose-500/10 hover:bg-rose-500/20 text-dangerSoft border border-rose-500/30",
};

export const Button = ({
	variant = "ghost",
	className = "",
	children,
	...rest
}) => (
	<button
		type="button"
		className={`px-3.5 py-2 rounded-xl text-xs transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 ${VARIANTS[variant]} ${className}`}
		{...rest}
	>
		{children}
	</button>
);

export const Input = ({ className = "", ...rest }) => (
	<input
		className={`w-full bg-canvas border border-borderDark text-xs text-fg rounded-xl px-3 py-2.5 focus:outline-none focus:border-primary placeholder:text-fgSubtle transition ${className}`}
		{...rest}
	/>
);

export const Textarea = ({ className = "", ...rest }) => (
	<textarea
		className={`w-full bg-canvas border border-borderDark text-xs text-fg rounded-xl px-3 py-2.5 leading-relaxed focus:outline-none focus:border-primary placeholder:text-fgSubtle transition resize-y ${className}`}
		{...rest}
	/>
);

/**
 * A themed dropdown.
 *
 * A native `<select>` renders its option list through the OS, which ignores the
 * page's theme entirely — on a dark theme the popup still came up white, with
 * the browser's own font and spacing. Browsers give no way to style that list,
 * so the list is drawn here instead.
 *
 * The native API is kept: options are still passed as `<option>` children, and
 * `onChange` still receives something shaped like an event, so every existing
 * call site works unchanged. Option values are read back off the children, and
 * a numeric `value` prop keeps comparing correctly because the comparison is
 * done with `String()` on both sides.
 *
 * Accessibility: the trigger is a real button carrying the listbox ARIA roles,
 * the list is navigable with the arrow keys, Home/End, Enter and Escape, and
 * typing a letter jumps to the next option starting with it — the behaviours a
 * native select provides and that are otherwise lost.
 */
export function Select({
	className = "",
	children,
	value,
	onChange,
	disabled,
	id,
	name,
	"aria-label": ariaLabel,
	...rest
}) {
	const t = useT();
	const [open, setOpen] = useState(false);
	const [activeIndex, setActiveIndex] = useState(-1);
	const [rect, setRect] = useState(null);
	const boxRef = useRef(null);
	const listRef = useRef(null);
	const typeahead = useRef({ text: "", at: 0 });

	// Flatten the `<option>` children into plain data. Fragments and falsy
	// branches (`cond && <option/>`) are common at the call sites, so the walk
	// has to descend rather than assume a flat array.
	const options = [];
	const walk = (node) => {
		for (const child of Children.toArray(node)) {
			if (!child || typeof child !== "object") continue;
			if (child.type === Fragment) {
				walk(child.props.children);
				continue;
			}
			if (child.type === "option") {
				options.push({
					value: String(child.props.value ?? ""),
					label: Children.toArray(child.props.children).join(""),
					disabled: Boolean(child.props.disabled),
				});
			}
		}
	};
	walk(children);

	const selectedIndex = options.findIndex(
		(option) => option.value === String(value ?? ""),
	);
	const selected = options[selectedIndex];

	const commit = (index) => {
		const option = options[index];
		if (!option || option.disabled) return;
		// Mimics the native event shape the call sites destructure.
		onChange?.({ target: { value: option.value, name } });
		setOpen(false);
	};

	useEffect(() => {
		if (!open) return;
		const onDown = (event) => {
			if (
				!boxRef.current?.contains(event.target) &&
				!listRef.current?.contains(event.target)
			)
				setOpen(false);
		};
		window.addEventListener("mousedown", onDown);
		return () => window.removeEventListener("mousedown", onDown);
	}, [open]);

	// The list is portalled to the body so an ancestor's `overflow-hidden` can't
	// clip it and no sibling card can paint over it, whatever its z-index. That
	// costs the automatic placement a positioned parent gave, so the trigger box
	// is measured and the list is placed in viewport coordinates instead —
	// flipped above the trigger when there isn't room below it.
	useEffect(() => {
		if (!open) return;
		const place = () => {
			const box = boxRef.current?.getBoundingClientRect();
			if (!box) return;
			const below = window.innerHeight - box.bottom - 8;
			const height = Math.min(224, Math.max(below, box.top - 8));
			const flip = below < Math.min(224, box.top - 8);
			setRect({
				left: box.left,
				width: box.width,
				top: flip ? undefined : box.bottom + 4,
				bottom: flip ? window.innerHeight - box.top + 4 : undefined,
				maxHeight: height,
			});
		};
		place();
		window.addEventListener("resize", place);
		// `true` to catch scrolling in any ancestor, not only the window.
		window.addEventListener("scroll", place, true);
		return () => {
			window.removeEventListener("resize", place);
			window.removeEventListener("scroll", place, true);
			setRect(null);
		};
	}, [open]);

	// Keeps the highlighted row in view when navigating with the keyboard.
	useEffect(() => {
		if (!open || activeIndex < 0) return;
		listRef.current
			?.querySelectorAll("[role=option]")
			[activeIndex]?.scrollIntoView({ block: "nearest" });
	}, [open, activeIndex]);

	const openWith = (index) => {
		setActiveIndex(index);
		setOpen(true);
	};

	const move = (delta) => {
		const count = options.length;
		if (!count) return;
		let next = activeIndex < 0 ? selectedIndex : activeIndex;
		for (let step = 0; step < count; step += 1) {
			next = (next + delta + count) % count;
			if (!options[next].disabled) break;
		}
		setActiveIndex(next);
	};

	const onKeyDown = (event) => {
		if (disabled) return;
		switch (event.key) {
			case "ArrowDown":
			case "ArrowUp":
				event.preventDefault();
				if (!open) openWith(selectedIndex < 0 ? 0 : selectedIndex);
				else move(event.key === "ArrowDown" ? 1 : -1);
				return;
			case "Home":
			case "End":
				if (!open) return;
				event.preventDefault();
				setActiveIndex(event.key === "Home" ? 0 : options.length - 1);
				return;
			case "Enter":
			case " ":
				event.preventDefault();
				if (!open) openWith(selectedIndex < 0 ? 0 : selectedIndex);
				else commit(activeIndex);
				return;
			case "Escape":
				if (open) {
					event.preventDefault();
					setOpen(false);
				}
				return;
			case "Tab":
				setOpen(false);
				return;
			default:
				break;
		}
		// Type-to-select: letters typed in quick succession search together.
		if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
			const now = Date.now();
			const text =
				now - typeahead.current.at < 800
					? typeahead.current.text + event.key
					: event.key;
			typeahead.current = { text, at: now };
			const lower = text.toLowerCase();
			const hit = options.findIndex(
				(option) =>
					!option.disabled && option.label.toLowerCase().startsWith(lower),
			);
			if (hit >= 0) {
				if (open) setActiveIndex(hit);
				else commit(hit);
			}
		}
	};

	return (
		<div ref={boxRef} className="relative">
			<button
				type="button"
				id={id}
				disabled={disabled}
				onClick={() => (open ? setOpen(false) : openWith(selectedIndex))}
				onKeyDown={onKeyDown}
				// `combobox` rather than a bare button: focus stays here while the
				// list is open, so this is the element that has to own
				// `aria-activedescendant` for the active option to be announced.
				role="combobox"
				aria-haspopup="listbox"
				aria-controls={`${id ?? name ?? "sel"}-list`}
				aria-expanded={open}
				aria-label={ariaLabel}
				aria-activedescendant={
					open && activeIndex >= 0
						? `${id ?? name ?? "sel"}-opt-${activeIndex}`
						: undefined
				}
				className={`w-full bg-canvas border rounded-xl text-xs text-fgBody px-3 py-2.5 flex items-center justify-between gap-2 transition disabled:opacity-40 disabled:cursor-not-allowed ${
					open
						? "border-emerald-500"
						: "border-borderDark hover:border-slate-500"
				} ${className}`}
				{...rest}
			>
				<span className="truncate text-start flex-1">
					{selected?.label ?? ""}
				</span>
				<Icons.chevron
					className={`w-3.5 h-3.5 shrink-0 text-fgMuted transition-transform ${open ? "rotate-180" : ""}`}
				/>
			</button>

			{open &&
				rect &&
				createPortal(
					<div
						ref={listRef}
						id={`${id ?? name ?? "sel"}-list`}
						role="listbox"
						onKeyDown={onKeyDown}
						style={{
							left: rect.left,
							width: rect.width,
							top: rect.top,
							bottom: rect.bottom,
							maxHeight: rect.maxHeight,
						}}
						className="fixed z-[200] overflow-y-auto glass-card rounded-xl shadow-bento p-1 fade-in"
					>
						{options.map((option, index) => {
							const isSelected = index === selectedIndex;
							const isActive = index === activeIndex;
							return (
								<button
									key={option.value}
									id={`${id ?? name ?? "sel"}-opt-${index}`}
									type="button"
									role="option"
									aria-selected={isSelected}
									disabled={option.disabled}
									onClick={() => commit(index)}
									onMouseEnter={() => setActiveIndex(index)}
									className={`w-full text-start text-xs px-2.5 py-2 rounded-lg transition truncate disabled:opacity-40 ${
										isSelected
											? "bg-primary text-onPrimary font-bold"
											: isActive
												? "bg-elevated text-fg"
												: "text-fgBody hover:bg-elevated"
									}`}
								>
									{option.label}
								</button>
							);
						})}
						{!options.length && (
							<p className="text-[11px] text-fgSubtle text-center py-2">
								{t("common.noOptions")}
							</p>
						)}
					</div>,
					document.body,
				)}
		</div>
	);
}

// Tailwind scans source statically, so accent classes are spelled out in full
// rather than interpolated.
export const ACCENTS = {
	emerald: {
		dot: "bg-emerald-400",
		text: "text-brand",
		pill: "bg-emerald-500/15 text-brandSoft border-emerald-500/30",
		chip: "bg-emerald-500/10 text-brand",
		hover: "hover:border-emerald-500/50",
	},
	cyan: {
		dot: "bg-cyan-400",
		text: "text-info",
		pill: "bg-cyan-500/15 text-infoSoft border-cyan-500/30",
		chip: "bg-cyan-500/10 text-info",
		hover: "hover:border-cyan-500/50",
	},
	amber: {
		dot: "bg-amber-400",
		text: "text-warn",
		pill: "bg-amber-500/15 text-warnSoft border-amber-500/30",
		chip: "bg-amber-500/10 text-warn",
		hover: "hover:border-amber-500/50",
	},
	blue: {
		dot: "bg-blue-400",
		text: "text-accentBlue",
		pill: "bg-blue-500/15 text-accentBlueSoft border-blue-500/30",
		chip: "bg-blue-500/10 text-accentBlue",
		hover: "hover:border-blue-500/50",
	},
	purple: {
		dot: "bg-purple-400",
		text: "text-insight",
		pill: "bg-purple-500/15 text-insightSoft border-purple-500/30",
		chip: "bg-purple-500/10 text-insight",
		hover: "hover:border-purple-500/50",
	},
	rose: {
		dot: "bg-rose-400",
		text: "text-danger",
		pill: "bg-rose-500/15 text-dangerSoft border-rose-500/30",
		chip: "bg-rose-500/10 text-danger",
		hover: "hover:border-rose-500/50",
	},
};

export const accent = (name) => ACCENTS[name] ?? ACCENTS.emerald;

export const Pill = ({ tone = "emerald", children, className = "" }) => (
	<span
		className={`text-[10px]  px-2 py-0.5 rounded-full border ${accent(tone).pill} ${className}`}
	>
		{children}
	</span>
);

export const Switch = ({ checked, onChange, label, hint }) => (
	<label className="flex items-center justify-between gap-3 cursor-pointer group">
		<span className="min-w-0">
			<span className="block text-fgBody font-semibold text-xs">{label}</span>
			{hint && (
				<span className="block text-[11px] text-fgMuted mt-0.5">{hint}</span>
			)}
		</span>
		<span
			className={`relative w-10 h-5 shrink-0 rounded-full transition ${
				checked ? "bg-primary" : "bg-elevated border border-borderDark"
			}`}
		>
			<input
				type="checkbox"
				className="sr-only"
				checked={checked}
				onChange={(e) => onChange(e.target.checked)}
			/>
			<span
				className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
					checked ? "start-[1.375rem]" : "start-0.5"
				}`}
			/>
		</span>
	</label>
);

/* ---------------------------------------------------------------- modal -- */

/* A small piece of UI state that should outlive a tab switch and a refresh —
   which rail item a page was last on, say. It is read synchronously on the
   first render, so the rail never shows the first item and then jumps; and it
   is kept out of the app state, which is saved asynchronously and synced, so
   this never travels between devices or shows up in an export.

   `allowed` guards the restored value: a stored id whose section has since been
   renamed or removed falls back to the default instead of selecting nothing. */
const STICKY_PREFIX = "devtab:ui:";
const STICKY_EVENT = "devtab:sticky";

/* Writes one of these values from outside the component that owns it — the
   lock screen's "Add link" tile selecting the Widgets section of settings,
   say. The event is what makes a mounted `useStickyState` on the same key pick
   the change up: `storage` only fires in *other* tabs, so this one needs its
   own notification. */
export function writeStickyState(key, value) {
	try {
		localStorage.setItem(`${STICKY_PREFIX}${key}`, value);
	} catch {
		/* private mode or quota — the selection just stops persisting */
	}
	window.dispatchEvent(
		new CustomEvent(STICKY_EVENT, { detail: { key, value } }),
	);
}

export function useStickyState(key, fallback, allowed) {
	const storageKey = `${STICKY_PREFIX}${key}`;
	const [value, setValue] = useState(() => {
		try {
			const stored = localStorage.getItem(storageKey);
			if (stored === null) return fallback;
			if (allowed && !allowed.includes(stored)) return fallback;
			return stored;
		} catch {
			return fallback;
		}
	});

	const store = useCallback(
		(next) => {
			setValue(next);
			try {
				localStorage.setItem(storageKey, next);
			} catch {
				/* private mode or quota — the selection just stops persisting */
			}
		},
		[storageKey],
	);

	// `allowed` is a fresh array on every render, so it is read through a ref
	// rather than depended on — otherwise the listener below would be rebound on
	// every render.
	const allowedRef = useRef(allowed);
	allowedRef.current = allowed;

	// A `writeStickyState` for this key, from anywhere in the page. `allowed` is
	// checked here too, so a written value this hook has no item for is ignored
	// rather than selecting nothing.
	useEffect(() => {
		const onWrite = (event) => {
			const next = event.detail;
			if (next?.key !== key) return;
			if (allowedRef.current && !allowedRef.current.includes(next.value))
				return;
			setValue(next.value);
		};
		window.addEventListener(STICKY_EVENT, onWrite);
		return () => window.removeEventListener(STICKY_EVENT, onWrite);
	}, [key]);

	return [value, store];
}

const MODAL_WIDTHS = { md: "max-w-md", lg: "max-w-2xl", xl: "max-w-4xl" };

/* The spring from Motion's family-dialog example: the panel settles with a
   little weight instead of easing linearly, which is what reads as "native". */
const MODAL_SPRING = { type: "spring", visualDuration: 0.3, bounce: 0.2 };

export function Modal({ open, title, onClose, children, footer, size = "md" }) {
	const t = useT();
	useEffect(() => {
		if (!open) return;
		const onKey = (e) => e.key === "Escape" && onClose();
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, onClose]);

	// Portalled to <body> so no ancestor can affect it — the task card that
	// opens this dialog is itself dimmed and click-blocked by focus mode.
	// AnimatePresence stays mounted across open/close so the exit animation
	// gets to run; the conditional lives inside it, not around the portal.
	return createPortal(
		<MotionConfig reducedMotion="user">
			<AnimatePresence>
				{open && (
					/* The backdrop closes on click as a convenience only; keyboard users
					   get the Escape handler above, so it needs no key handler here. */
					<motion.div
						className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
						onMouseDown={(e) => e.target === e.currentTarget && onClose()}
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.2 }}
					>
						<motion.div
							className={`glass-card rounded-3xl shadow-bento w-full flex flex-col max-h-[90vh] ${
								MODAL_WIDTHS[size] ?? MODAL_WIDTHS.md
							}`}
							initial={{ opacity: 0, scale: 0.96, y: 12 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							exit={{ opacity: 0, scale: 0.96, y: 12 }}
							transition={MODAL_SPRING}
						>
							<div className="flex items-center justify-between px-5 py-4 border-b border-borderDark/60 shrink-0">
								<h3 className="text-sm font-bold text-fg">{title}</h3>
								<button
									type="button"
									onClick={onClose}
									className="text-fgMuted hover:text-fg transition p-1 rounded-lg"
									aria-label={t("common.close")}
								>
									<Icons.close />
								</button>
							</div>
							{/* A tall body scrolls inside the dialog so the footer stays reachable. */}
							<div className="px-5 py-4 space-y-3 overflow-y-auto">
								{children}
							</div>
							{footer && (
								<div className="px-5 py-4 border-t border-borderDark/60 flex items-center gap-2 justify-end shrink-0">
									{footer}
								</div>
							)}
						</motion.div>
					</motion.div>
				)}
			</AnimatePresence>
		</MotionConfig>,
		document.body,
	);
}

export const Field = ({ label, children, hint }) => (
	// The control arrives as `children`, so the rule cannot see it from here;
	// every call site passes a real input.
	// biome-ignore lint/a11y/noLabelWithoutControl: see above
	<label className="block space-y-1.5">
		<span className="block text-xs text-fgMuted">{label}</span>
		{children}
		{hint && <span className="block text-[11px] text-fgSubtle">{hint}</span>}
	</label>
);

/* ------------------------------------------------------ jalali date picker -- */

// Saturday-first columns, keyed by weekday name because the initials repeat.
// `label` is a getter so it follows the active language.
// Exported so the Schedules month grid draws the same header in the same order.
export const WEEKDAY_COLUMNS = [
	{
		id: "sat",
		get label() {
			return JALALI_WEEKDAYS[0];
		},
	},
	{
		id: "sun",
		get label() {
			return JALALI_WEEKDAYS[1];
		},
	},
	{
		id: "mon",
		get label() {
			return JALALI_WEEKDAYS[2];
		},
	},
	{
		id: "tue",
		get label() {
			return JALALI_WEEKDAYS[3];
		},
	},
	{
		id: "wed",
		get label() {
			return JALALI_WEEKDAYS[4];
		},
	},
	{
		id: "thu",
		get label() {
			return JALALI_WEEKDAYS[5];
		},
	},
	{
		id: "fri",
		get label() {
			return JALALI_WEEKDAYS[6];
		},
	},
];

/**
 * A Jalali day picker.
 *
 * Built rather than borrowed because `<input type="date">` only speaks
 * Gregorian: an Iranian user planning instalments thinks in Jalali dates (1404/07/26), and
 * asking them to convert every due date by hand is the one thing this tab
 * cannot do. The text box accepts a typed date (Persian or Latin digits) and
 * the grid is there for picking; both go through `lib/jalali.js`, so neither
 * can produce a date the model will not accept.
 *
 * `value` is a timestamp or null; `onChange` is called with the same.
 */
export function JalaliDatePicker({
	value,
	onChange,
	fa = true,
	placeholder,
	clearable = true,
	id,
}) {
	const t = useT();
	const [open, setOpen] = useState(false);
	const [text, setText] = useState(() => jalaliInputValue(value));
	// Which month the grid is showing — independent of the selection, so paging
	// to a different month does not change the value until a day is clicked.
	const [cursor, setCursor] = useState(() => {
		const parts = value ? toJalali(new Date(value)) : todayJalali();
		return parts
			? { year: parts.year, month: parts.month }
			: { year: 1404, month: 1 };
	});
	const boxRef = useRef(null);

	// The text box mirrors the value while the picker is closed. While it is
	// open the user may be mid-typing, so their keystrokes win.
	useEffect(() => {
		if (!open) setText(jalaliInputValue(value));
	}, [value, open]);

	useEffect(() => {
		if (!open) return;
		const onDown = (event) => {
			if (!boxRef.current?.contains(event.target)) setOpen(false);
		};
		const onKey = (event) => event.key === "Escape" && setOpen(false);
		window.addEventListener("mousedown", onDown);
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("mousedown", onDown);
			window.removeEventListener("keydown", onKey);
		};
	}, [open]);

	const commitText = (raw) => {
		const trimmed = raw.trim();
		if (!trimmed) {
			onChange(null);
			return;
		}
		const parsed = parseJalaliInput(trimmed);
		if (parsed === null) {
			// Unreadable input snaps back rather than silently clearing the date.
			setText(jalaliInputValue(value));
			return;
		}
		onChange(parsed);
		const parts = toJalali(new Date(parsed));
		if (parts) setCursor({ year: parts.year, month: parts.month });
	};

	const step = (months) => {
		const total = cursor.year * 12 + (cursor.month - 1) + months;
		setCursor({ year: Math.floor(total / 12), month: (total % 12) + 1 });
	};

	const selected = value ? jalaliInputValue(value) : "";
	const today = jalaliInputValue(Date.now());
	const cells = open ? jalaliMonthGrid(cursor.year, cursor.month) : [];
	const digits = (v) => (fa ? toFa(v) : String(v));

	return (
		<div ref={boxRef} className="relative">
			<div className="flex items-center gap-1.5">
				<input
					id={id}
					value={fa ? toFa(text) : text}
					onChange={(e) => setText(latinDigits(e.target.value))}
					onFocus={() => setOpen(true)}
					onBlur={(e) => commitText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							commitText(e.currentTarget.value);
							setOpen(false);
						}
					}}
					placeholder={placeholder ?? toFa("1404/07/26")}
					inputMode="numeric"
					dir="ltr"
					className="w-full bg-canvas border border-borderDark text-xs text-fg rounded-xl px-3 py-2.5 text-center focus:outline-none focus:border-primary placeholder:text-fgSubtle transition"
				/>
				<button
					type="button"
					onClick={() => setOpen((v) => !v)}
					className="shrink-0 w-10 h-10 rounded-xl bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
					aria-label={t("common.datePicker.choose")}
					aria-expanded={open}
				>
					<Icons.calendar className="w-4 h-4" />
				</button>
			</div>

			{open && (
				<div className="absolute z-50 mt-1.5 w-72 glass-card rounded-2xl shadow-bento p-3 fade-in">
					<div className="flex items-center justify-between gap-2 pb-2">
						{/* `chevron` points down, so each arrow is rotated into place. */}
						<button
							type="button"
							onClick={() => step(-1)}
							className="w-8 h-8 rounded-lg bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
							aria-label={t("common.datePicker.prevMonth")}
						>
							<Icons.chevron className="w-4 h-4 rotate-90" />
						</button>
						<div className="text-xs font-bold text-fg">
							{jalaliMonthLabel(cursor.year, cursor.month, fa)}
						</div>
						<button
							type="button"
							onClick={() => step(1)}
							className="w-8 h-8 rounded-lg bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
							aria-label={t("common.datePicker.nextMonth")}
						>
							<Icons.chevron className="w-4 h-4 -rotate-90" />
						</button>
					</div>

					{/* Weekday initials are not unique (two columns can share a letter), so the
					    column name — not the letter — is the key. */}
					<div className="grid grid-cols-7 gap-1 pb-1">
						{WEEKDAY_COLUMNS.map((column) => (
							<div
								key={column.id}
								className="text-[10px] text-fgSubtle text-center py-1"
							>
								{column.label}
							</div>
						))}
					</div>

					<div className="grid grid-cols-7 gap-1">
						{cells.map((cell) => {
							const key = `${cell.year}/${String(cell.month).padStart(2, "0")}/${String(cell.day).padStart(2, "0")}`;
							const isSelected = selected === key;
							const isToday = today === key;
							return (
								<button
									key={key}
									type="button"
									onClick={() => {
										onChange(cell.ts);
										setText(jalaliInputValue(cell.ts));
										setOpen(false);
									}}
									className={`h-8 rounded-lg text-[11px] transition ${
										isSelected
											? "bg-primary text-onPrimary font-bold"
											: cell.inMonth
												? "text-fgBody hover:bg-elevated"
												: "text-fgSubtle/60 hover:bg-elevated/60"
									} ${isToday && !isSelected ? "border border-emerald-500/50" : ""}`}
								>
									{digits(cell.day)}
								</button>
							);
						})}
					</div>

					<div className="flex items-center gap-2 pt-2 mt-2 border-t border-borderDark/60">
						<Button
							variant="subtle"
							className="flex-1"
							onClick={() => {
								const now = Date.now();
								const parts = todayJalali();
								const ts = parts
									? fromJalali(parts.year, parts.month, parts.day)
									: now;
								onChange(ts);
								setText(jalaliInputValue(ts));
								if (parts) setCursor({ year: parts.year, month: parts.month });
								setOpen(false);
							}}
						>
							{t("common.datePicker.today")}
						</Button>
						{clearable && (
							<Button
								variant="subtle"
								className="flex-1"
								onClick={() => {
									onChange(null);
									setText("");
									setOpen(false);
								}}
							>
								{t("common.datePicker.clear")}
							</Button>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
