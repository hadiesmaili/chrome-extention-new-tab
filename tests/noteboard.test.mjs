import assert from "node:assert/strict";
import test from "node:test";
import {
	addLabel,
	addNote,
	archiveNotes,
	boardCounts,
	CHECKED,
	checklistItems,
	colorNotes,
	DEFAULT_COLOR,
	duplicateNote,
	emptyBoard,
	escapeHtml,
	isNoteColor,
	LEGACY_NOTE_ID,
	labelCounts,
	labelNotes,
	MAX_NOTE_LABELS,
	makeNote,
	migrateLegacyNote,
	moveNote,
	normalizeBoard,
	normalizeNote,
	notePreview,
	noteText,
	noteTitle,
	pinNotes,
	removeLabel,
	removeNote,
	removeNotes,
	restoreNote,
	selectNotes,
	textToHtml,
	toggleChecklistItem,
	toggleNoteLabel,
	UNCHECKED,
} from "../src/lib/noteboard.js";

// These tests run under bare node, with no DOM. `sanitizeHtml` needs
// `document.implementation` and returns "" without it, so a board's stored HTML
// cannot be asserted here — that path is covered by tests/richtext.test.mjs.
// Everything below therefore exercises the shape, ordering and selection logic,
// and reads HTML only through the pure text helpers.

test("normalizeNote repairs junk and keeps every field in range", () => {
	const note = normalizeNote({
		id: "",
		color: "chartreuse",
		labels: ["a", "a", "", 7, "b", "c", "d", "e", "f", "g", "h"],
		pinned: "yes",
		dir: "sideways",
		createdAt: "nope",
		updatedAt: null,
	});

	assert.ok(note.id, "a blank id is replaced rather than kept");
	assert.equal(note.color, DEFAULT_COLOR, "an unknown colour falls back");
	// Deduplicated, non-strings dropped, and capped.
	assert.deepEqual(note.labels, ["a", "b", "c", "d", "e", "f"]);
	assert.equal(note.labels.length, MAX_NOTE_LABELS);
	assert.equal(note.pinned, false, "only a real boolean pins a note");
	assert.equal(note.dir, "rtl");
	assert.equal(typeof note.createdAt, "number");
	assert.equal(
		note.updatedAt,
		note.createdAt,
		"a never-edited note still sorts by a real timestamp",
	);
});

test("the colour palette is closed", () => {
	assert.equal(isNoteColor("yellow"), true);
	assert.equal(isNoteColor("default"), true);
	assert.equal(isNoteColor("hotpink"), false);
	assert.equal(isNoteColor(undefined), false);
});

test("title and preview split the first line, and an explicit title wins", () => {
	const auto = { html: "<div>خرید</div><div>نان</div><div>شیر</div>" };
	assert.equal(noteTitle(auto), "خرید");
	assert.equal(notePreview(auto), "نان\nشیر");

	const titled = { title: "لیست", html: "<div>خرید</div><div>نان</div>" };
	assert.equal(noteTitle(titled), "لیست");
	assert.equal(
		notePreview(titled),
		"خرید\nنان",
		"an explicit title leaves the whole body as the preview",
	);

	assert.equal(noteTitle({ html: "" }), "");
	assert.equal(notePreview({ html: "<div>تنها</div>" }), "");
});

test("noteText unwraps entities and block boundaries without collapsing lines", () => {
	assert.equal(noteText("<p>یک</p><p>دو</p>"), "یک\nدو");
	assert.equal(noteText("a<br>b"), "a\nb");
	assert.equal(
		noteText("<div>&lt;b&gt; &amp; &quot;x&quot;</div>"),
		'<b> & "x"',
	);
	assert.equal(
		noteText("<div>یک</div><div></div><div></div><div>دو</div>"),
		"یک\n\nدو",
	);
	assert.equal(noteText(null), "");
});

test("normalizeBoard repairs order, drops duplicate ids and prunes dead labels", () => {
	const board = normalizeBoard({
		notes: [
			{ id: "a", labels: ["L1", "ghost"] },
			{ id: "b" },
			// A duplicate id would make one edit write over two cards.
			{ id: "a" },
			{ id: "c" },
		],
		labels: [
			{ id: "L1", name: "کار" },
			{ id: "L2", name: "" },
			{ id: "L1", name: "تکراری" },
		],
		order: ["b", "b", "nobody", "a"],
	});

	assert.deepEqual(
		board.notes.map((n) => n.id),
		["a", "b", "c"],
	);
	assert.deepEqual(
		board.labels.map((l) => l.id),
		["L1"],
	);
	assert.deepEqual(
		board.notes.find((n) => n.id === "a").labels,
		["L1"],
		"a label that does not exist is taken off the note",
	);
	assert.deepEqual(
		board.order,
		["c", "b", "a"],
		"every live note appears once; a note missing from order goes to the front",
	);
	assert.deepEqual(normalizeBoard(null), emptyBoard());
});

test("the legacy focus-tab note migrates once and never twice", () => {
	const legacy = { html: "<div>متن قدیمی</div>", updatedAt: 1000 };
	// Without a DOM the sanitizer empties the HTML, so this asserts the guard
	// rather than the carried text: a blank note must not be migrated at all.
	const blank = migrateLegacyNote(emptyBoard(), { html: "   " });
	assert.equal(blank.notes.length, 0, "an empty scratchpad migrates nothing");

	const already = migrateLegacyNote(
		{
			notes: [normalizeNote({ id: LEGACY_NOTE_ID, html: "<div>x</div>" })],
			labels: [],
			order: [LEGACY_NOTE_ID],
		},
		legacy,
	);
	assert.equal(
		already.notes.length,
		1,
		"the stable id keeps a second load from duplicating the note",
	);
});

test("adding, patching, removing and restoring keep notes and order in step", () => {
	let board = emptyBoard();
	const { board: one, note: first } = addNote(board, {});
	const { board: two, note: second } = addNote(one, {});
	board = two;

	assert.deepEqual(
		board.order,
		[second.id, first.id],
		"a new note goes to the front of the manual order",
	);

	const at = board.order.indexOf(first.id);
	const gone = removeNote(board, first.id);
	assert.equal(gone.notes.length, 1);
	assert.equal(gone.order.includes(first.id), false);

	const back = restoreNote(gone, first, at);
	assert.deepEqual(back.order, board.order, "undo puts the note back in place");
	assert.equal(
		restoreNote(back, first, at).notes.length,
		2,
		"restoring twice does not duplicate",
	);
});

test("duplicating inserts after the original and never carries the pin", () => {
	const { board: one, note: a } = addNote(emptyBoard(), { pinned: true });
	const { board: two, note: b } = addNote(one, {});
	const { board, note: copy } = duplicateNote(two, a.id);

	assert.ok(copy && copy.id !== a.id);
	assert.equal(copy.pinned, false);
	assert.equal(copy.archived, false);
	assert.equal(
		board.order.indexOf(copy.id),
		board.order.indexOf(a.id) + 1,
		"the copy sits next to its original",
	);
	assert.equal(board.order.includes(b.id), true);
	assert.equal(duplicateNote(board, "ghost").note, null);
});

test("moveNote reorders without losing an id", () => {
	let board = emptyBoard();
	const ids = [];
	for (let i = 0; i < 3; i += 1) {
		const { board: next, note } = addNote(board, {});
		board = next;
		ids.push(note.id);
	}
	// Newest-first, so the manual order is [third, second, first].
	const [first, second, third] = ids;
	assert.deepEqual(board.order, [third, second, first]);

	// Dropping `third` onto `first` takes it out and splices it in at the slot
	// `first` then occupies, which puts it immediately before `first`.
	const moved = moveNote(board, third, first);
	assert.deepEqual(moved.order, [second, third, first]);

	assert.deepEqual(moveNote(board, first, second).order, [
		third,
		first,
		second,
	]);
	assert.deepEqual(moveNote(board, first, first).order, board.order);
	assert.deepEqual(moveNote(board, first, "ghost").order, board.order);
});

test("labels dedupe case-insensitively and removal detaches them everywhere", () => {
	const { board: withLabel, label } = addLabel(emptyBoard(), " کار ", "blue");
	assert.equal(label.name, "کار", "the name is trimmed");

	// Same name, different padding and case — one chip, not two.
	const { board: same, label: again } = addLabel(withLabel, "کار  ");
	assert.equal(again.id, label.id, "the same name returns the existing label");
	assert.equal(same.labels.length, 1);

	const { board: cased, label: upper } = addLabel(withLabel, "Work");
	const { board: twice, label: lower } = addLabel(cased, "work");
	assert.equal(lower.id, upper.id, "the match ignores case");
	assert.equal(twice.labels.length, 2);

	const { board: withNote, note } = addNote(same, {});
	const tagged = toggleNoteLabel(withNote, note.id, label.id);
	assert.deepEqual(tagged.notes[0].labels, [label.id]);

	const untagged = toggleNoteLabel(tagged, note.id, label.id);
	assert.deepEqual(untagged.notes[0].labels, [], "toggling is symmetric");

	const dropped = removeLabel(tagged, label.id);
	assert.deepEqual(dropped.labels, []);
	assert.deepEqual(
		dropped.notes[0].labels,
		[],
		"the label leaves the notes that carried it",
	);
	assert.equal(addLabel(emptyBoard(), "   ").label, null);
});

test("selectNotes filters by shelf, label and query, and splits the pinned", () => {
	let board = emptyBoard();
	const { board: l1, label: work } = addLabel(board, "کار");
	board = l1;

	const made = [];
	for (const patch of [
		{ title: "گزارش" },
		{ title: "خرید", pinned: true },
		{ title: "بایگانی‌شده", archived: true },
	]) {
		const { board: next, note } = addNote(board, patch);
		board = next;
		made.push(note);
	}
	board = labelNotes(board, [made[0].id], work.id);

	const all = selectNotes(board);
	assert.deepEqual(
		all.pinned.map((n) => n.title),
		["خرید"],
	);
	assert.deepEqual(
		all.rest.map((n) => n.title),
		["گزارش"],
	);

	const shelf = selectNotes(board, { archived: true });
	assert.deepEqual(
		shelf.rest.map((n) => n.title),
		["بایگانی‌شده"],
	);
	assert.deepEqual(shelf.pinned, [], "the archive has no pinned section");

	const byLabel = selectNotes(board, { labelId: work.id });
	assert.deepEqual(
		byLabel.rest.map((n) => n.title),
		["گزارش"],
	);

	// Search reaches the title, the body text and the label name.
	assert.equal(selectNotes(board, { query: "خر" }).pinned.length, 1);
	assert.equal(selectNotes(board, { query: "کار" }).rest.length, 1);
	assert.equal(selectNotes(board, { query: "نیست" }).rest.length, 0);
});

test("sorting by created and updated beats the manual order", () => {
	const notes = [
		normalizeNote({ id: "old", title: "old", createdAt: 1, updatedAt: 9 }),
		normalizeNote({ id: "new", title: "new", createdAt: 5, updatedAt: 2 }),
	];
	const board = { notes, labels: [], order: ["old", "new"] };

	assert.deepEqual(
		selectNotes(board, { sort: "manual" }).rest.map((n) => n.id),
		["old", "new"],
	);
	assert.deepEqual(
		selectNotes(board, { sort: "created" }).rest.map((n) => n.id),
		["new", "old"],
		"newest created first",
	);
	assert.deepEqual(
		selectNotes(board, { sort: "updated" }).rest.map((n) => n.id),
		["old", "new"],
		"most recently edited first",
	);
});

test("sorting by colour groups the wall and breaks ties on the manual order", () => {
	const board = {
		notes: [
			normalizeNote({ id: "a", color: "emerald" }),
			normalizeNote({ id: "b", color: "yellow" }),
			normalizeNote({ id: "c", color: "yellow" }),
		],
		labels: [],
		// b sits after c manually, so the yellow group must keep that order.
		order: ["a", "c", "b"],
	};
	assert.deepEqual(
		selectNotes(board, { sort: "color" }).rest.map((n) => n.id),
		["c", "b", "a"],
	);
});

test("bulk actions touch only the selection, and archiving unpins", () => {
	let board = emptyBoard();
	const ids = [];
	for (let i = 0; i < 3; i += 1) {
		const { board: next, note } = addNote(board, { pinned: true });
		board = next;
		ids.push(note.id);
	}
	const picked = [ids[0], ids[1]];

	const coloured = colorNotes(board, picked, "rose");
	assert.deepEqual(
		coloured.notes.map((n) => n.color),
		["rose", "rose", DEFAULT_COLOR],
	);
	assert.equal(colorNotes(board, picked, "nope").notes[0].color, DEFAULT_COLOR);

	const archived = archiveNotes(board, picked, true);
	assert.deepEqual(
		archived.notes.map((n) => n.archived),
		[true, true, false],
	);
	assert.deepEqual(
		archived.notes.map((n) => n.pinned),
		[false, false, true],
		"a pinned note in the archive would never be seen, so archiving unpins",
	);

	const unpinned = pinNotes(board, picked, false);
	assert.deepEqual(
		unpinned.notes.map((n) => n.pinned),
		[false, false, true],
	);

	const deleted = removeNotes(board, picked);
	assert.deepEqual(
		deleted.notes.map((n) => n.id),
		[ids[2]],
	);
	assert.deepEqual(deleted.order, [ids[2]]);
});

test("bulk labelling is idempotent and respects the per-note cap", () => {
	const { board: one, note } = addNote(emptyBoard(), {});
	let board = one;
	const labels = [];
	for (let i = 0; i < MAX_NOTE_LABELS + 1; i += 1) {
		const { board: next, label } = addLabel(board, `L${i}`);
		board = next;
		labels.push(label);
	}
	for (const label of labels) board = labelNotes(board, [note.id], label.id);

	assert.equal(board.notes[0].labels.length, MAX_NOTE_LABELS);
	const again = labelNotes(board, [note.id], labels[0].id);
	assert.equal(again.notes[0].labels.length, MAX_NOTE_LABELS);
	assert.equal(
		toggleNoteLabel(board, note.id, labels.at(-1).id).notes[0].labels.length,
		MAX_NOTE_LABELS,
		"the cap also blocks the toggle",
	);
});

test("counts drive the shelf buttons and the label chips", () => {
	let board = emptyBoard();
	const { board: withLabel, label } = addLabel(board, "کار");
	board = withLabel;
	const { board: a, note: first } = addNote(board, {});
	const { board: b, note: second } = addNote(a, { archived: true });
	board = labelNotes(b, [first.id, second.id], label.id);

	assert.deepEqual(boardCounts(board), { active: 1, archived: 1, labels: 1 });
	assert.equal(
		labelCounts(board).get(label.id),
		1,
		"an archived note is not counted on the filter chip",
	);
});

test("checklist items read their state off the line marker", () => {
	const note = {
		html: textToHtml(`${CHECKED} انجام شد\n${UNCHECKED} نشده\nبدون علامت`),
	};
	const items = checklistItems(note);

	assert.deepEqual(
		items.map((i) => [i.at, i.done, i.text]),
		[
			[0, true, "انجام شد"],
			[1, false, "نشده"],
			[2, false, "بدون علامت"],
		],
	);

	// Toggling rewrites the HTML, so the assertion goes back through the text
	// helpers rather than comparing markup.
	const toggled = { html: toggleChecklistItem(note, 1) };
	assert.deepEqual(
		checklistItems(toggled).map((i) => i.done),
		[true, true, false],
	);

	const unticked = { html: toggleChecklistItem(toggled, 0) };
	assert.deepEqual(
		checklistItems(unticked).map((i) => [i.done, i.text]),
		[
			[false, "انجام شد"],
			[true, "نشده"],
			[false, "بدون علامت"],
		],
		"un-ticking keeps the text and does not stack markers",
	);
});

test("textToHtml escapes its input, so a quick-add cannot inject markup", () => {
	const html = textToHtml("<img src=x onerror=alert(1)>");
	assert.equal(html.includes("<img"), false);
	assert.equal(html.includes("&lt;img"), true);
	assert.equal(noteText(html), "<img src=x onerror=alert(1)>");
	assert.equal(textToHtml("   "), "");
	assert.equal(textToHtml("a\n\nb"), "<div>a</div><div><br></div><div>b</div>");
	assert.equal(escapeHtml(`<&>"'`), "&lt;&amp;&gt;&quot;&#39;");
});

test("makeNote produces a note the board accepts unchanged", () => {
	const note = makeNote({ color: "cyan", title: "عنوان" });
	assert.deepEqual(normalizeNote(note), note);
});
