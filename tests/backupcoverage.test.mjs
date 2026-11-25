import assert from "node:assert/strict";
import { test } from "node:test";
import { readBackup, serializeBackup } from "../src/lib/backupenvelope.js";
import { normalizeDashboard } from "../src/lib/dashboard.js";
import { normalizeHero } from "../src/lib/hero.js";

/**
 * A backup has to carry every part of a profile the user can configure, not
 * only the parts that existed when the envelope was written. Each feature
 * that stores something in the app state — the dashboard layout, the hero
 * card, the lock screen and its widget grid, the note wall — and the two
 * IndexedDB databases behind «تمرکز» and «سررسید» are pinned here, through
 * both the normal and the sealed shape, so a new field that a refactor
 * forgets to carry fails a test instead of a restore.
 */

const state = {
	version: 1,
	settings: {
		theme: "obsidian",
		appFont: "Vazirmatn",
		displayName: "HE",
		backupSecure: true,
		pomodoro: { focus: 50, short: 10, long: 20 },
		tasksView: "board",
		currency: "rial",
		schedulesView: "table",
		dueAlertDefault: { days: 1, hour: 9, minute: 30 },
		dashboard: {
			cards: [
				{ id: "due", side: "start" },
				{ id: "today", side: "end" },
			],
		},
		dashboardHero: {
			showDate: false,
			showClock: true,
			showGreeting: false,
			showQuote: true,
			showWeather: false,
			showForecast: true,
			animate: false,
			speed: 30,
			blur: 12,
			intensity: 40,
			colors: ["#123456", "#abcdef"],
		},
		lockScreen: {
			lockOnOpen: false,
			wallpaper: "custom",
			showWeather: false,
			weatherCity: "Tabriz",
			weatherCoords: { lat: 38.08, lon: 46.29 },
			wallpaperOpacity: 70,
			wallpaperBlur: 4,
			glassOpacity: 30,
			glassBlur: 10,
			gridCols: 24,
			gridRows: 24,
			clockMigrated: true,
			widgets: [
				{ id: "w1", type: "clock", x: 2, y: 3, w: 8, h: 4, props: {} },
				{
					id: "w2",
					type: "links",
					x: 0,
					y: 10,
					w: 6,
					h: 4,
					props: { links: [{ id: "l1", label: "Git", url: "https://x.dev" }] },
				},
			],
		},
	},
	noteBoard: {
		notes: [{ id: "n1", html: "<p>سلام</p>", color: "default", labels: [] }],
		labels: [{ id: "lb1", name: "کار" }],
		order: ["n1"],
	},
	ports: [{ id: "p1", label: "API", url: "http://localhost:8000" }],
	scratch: { json: "{}", notes: "scratch" },
	stats: { pomodoroSessions: 4, focusMinutes: 100, lastSessionAt: 1 },
	timer: { mode: "focus", endsAt: 99, left: null },
};

const tasks = {
	tasks: [{ id: "t1", title: "چای", labels: ["l1"], projectId: "pr1" }],
	labels: [{ id: "l1", name: "خانه" }],
	priorities: [{ id: "p1", name: "فوری", rank: 0 }],
	projects: [{ id: "pr1", name: "DevTab" }],
};

const schedules = {
	plans: [{ id: "pl1", title: "وام", categoryId: "c1" }],
	instalments: [{ id: "i1", planId: "pl1", amount: 1000 }],
	categories: [{ id: "c1", name: "بانک" }],
};

const extras = {
	version: 1,
	clipboard: { clips: [{ id: "c1", kind: "text", text: "hi" }], skipped: 0 },
	wallpaper: { mime: "image/png", data: "AAAA" },
};

for (const password of ["", "correct horse"]) {
	const shape = password ? "sealed" : "normal";

	test(`a ${shape} backup carries every configurable part of a profile`, async () => {
		const text = await serializeBackup(
			{ state, tasks, schedules, extras },
			password,
		);
		const restored = await readBackup(text, password);
		const s = restored.payload.state;

		assert.deepEqual(s.settings, state.settings);
		assert.deepEqual(s.noteBoard, state.noteBoard);
		assert.deepEqual(s.ports, state.ports);
		assert.deepEqual(s.scratch, state.scratch);
		assert.deepEqual(s.stats, state.stats);
		assert.deepEqual(restored.payload.tasks, tasks);
		assert.deepEqual(restored.payload.schedules, schedules);
		assert.deepEqual(restored.extras, extras);
		// A countdown belongs to the machine that started it.
		assert.equal(s.timer, undefined);
	});
}

test("the restored dashboard and hero survive the repair a restore runs", async () => {
	const text = await serializeBackup({ state, tasks, schedules });
	const { payload } = await readBackup(text);
	const { dashboard, dashboardHero } = payload.state.settings;
	assert.deepEqual(normalizeDashboard(dashboard), state.settings.dashboard);
	assert.deepEqual(normalizeHero(dashboardHero), state.settings.dashboardHero);
});
