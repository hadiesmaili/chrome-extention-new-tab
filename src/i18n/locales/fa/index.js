// One JSON file per feature area; keys are addressed as `namespace.key`.

import ai from "./ai.json" with { type: "json" };
import app from "./app.json" with { type: "json" };
import bookmarks from "./bookmarks.json" with { type: "json" };
import clipboard from "./clipboard.json" with { type: "json" };
import color from "./color.json" with { type: "json" };
import common from "./common.json" with { type: "json" };
import dashboard from "./dashboard.json" with { type: "json" };
import datetime from "./datetime.json" with { type: "json" };
import focus from "./focus.json" with { type: "json" };
import imaging from "./imaging.json" with { type: "json" };
import lock from "./lock.json" with { type: "json" };
import notes from "./notes.json" with { type: "json" };
import quotes from "./quotes.json" with { type: "json" };
import schedules from "./schedules.json" with { type: "json" };
import settings from "./settings.json" with { type: "json" };
import sync from "./sync.json" with { type: "json" };
import tasks from "./tasks.json" with { type: "json" };
import tools from "./tools.json" with { type: "json" };
import transformer from "./transformer.json" with { type: "json" };
import weather from "./weather.json" with { type: "json" };
import welcome from "./welcome.json" with { type: "json" };

export default {
	common,
	app,
	settings,
	tasks,
	focus,
	schedules,
	tools,
	transformer,
	imaging,
	color,
	notes,
	clipboard,
	bookmarks,
	dashboard,
	lock,
	welcome,
	ai,
	sync,
	weather,
	datetime,
	quotes,
};
