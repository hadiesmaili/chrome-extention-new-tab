/**
 * Turns the Chrome build in dist/ into a Firefox MV3 build in dist-firefox/.
 *
 * This runs *after* `vite build` and never writes inside dist/, so the Chrome
 * artefact and `pack-crx.mjs` are untouched: the two builds differ only in the
 * manifest and in one shim file, and keeping the difference in a copy means a
 * Firefox build can never leave Chrome loading something it did not ask for.
 *
 * Three things differ between the two browsers:
 *
 *   1. The namespace. Firefox's promise-based API is `browser.*`; its `chrome.*`
 *      alias is callback-style, so `await chrome.storage.local.get()` resolves
 *      to `undefined` there instead of the data. src/lib/browser.js and the
 *      worker both await, so `shim.js` aliases `chrome` to `browser` before any
 *      other code runs.
 *   2. The worker. Firefox MV3 has no `service_worker` key — background code
 *      runs as an event page declared with `scripts`.
 *   3. The Chrome-only keys: the CRX signing `key`, `oauth2` (Firefox has no
 *      `identity.getAuthToken`, so the Drive card has to stay switched off —
 *      dropping the `identity` permission is what switches it off, see
 *      `canDriveBackup` in src/lib/drivebackup.js) and the `favicon` permission.
 */
import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { resolve, sep } from "node:path";
import { createZip } from "../src/lib/zipstore.js";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const out = resolve(root, "dist-firefox");

if (!existsSync(dist)) {
	console.error("missing dist/ — run `vite build` first");
	process.exit(1);
}

rmSync(out, { recursive: true, force: true });
cpSync(dist, out, { recursive: true });

/* ------------------------------------------------------------- manifest -- */

const manifest = JSON.parse(
	readFileSync(resolve(out, "manifest.json"), "utf8"),
);

delete manifest.key;
delete manifest.oauth2;

manifest.background = { scripts: ["background.js"], type: "module" };

// A fixed id is what lets a signed build update an installed one, the same job
// the CRX key does on Chrome.
manifest.browser_specific_settings = {
	gecko: {
		id: "devtab@localhost",
		// `optional_host_permissions` is the floor here: Firefox only honours it
		// from 127 on, and the GitHub and Ollama cards ask for hosts at runtime.
		strict_min_version: "127.0",
	},
};

// `favicon` is Chrome's own permission for chrome://favicon2; Firefox has no
// equivalent, and src/lib/browser.js already falls back when the proxy fails.
// `identity` goes with the `oauth2` block above.
const DROP_PERMISSIONS = new Set(["favicon", "identity"]);
manifest.permissions = manifest.permissions.filter(
	(p) => !DROP_PERMISSIONS.has(p),
);

writeFileSync(
	resolve(out, "manifest.json"),
	`${JSON.stringify(manifest, null, "\t")}\n`,
);

/* ----------------------------------------------------------------- shim -- */

writeFileSync(
	resolve(out, "shim.js"),
	`// Firefox: alias the promise-based namespace onto the name the code uses.
// Chrome never loads this file.
if (typeof browser !== "undefined") globalThis.chrome = browser;
`,
);

// A classic script in <head> runs before the deferred module bundle, so the
// alias is in place by the time any component reads storage.
const html = readFileSync(resolve(out, "index.html"), "utf8");
if (!html.includes("shim.js")) {
	writeFileSync(
		resolve(out, "index.html"),
		html.replace(
			/<head([^>]*)>/i,
			'<head$1>\n\t<script src="shim.js"></script>',
		),
	);
}

// The worker is an ES module: a bare `import` at the top executes before the
// module's own imports, which is the only place the alias can land in time.
const background = readFileSync(resolve(out, "background.js"), "utf8");
if (!background.includes("./shim.js")) {
	writeFileSync(
		resolve(out, "background.js"),
		`import "./shim.js";\n${background}`,
	);
}

/* ------------------------------------------------------------------ xpi -- */

/**
 * Firefox's package is a plain ZIP named .xpi — there is no signing step on
 * this side, which is the one real difference from the CRX: Chrome signs with
 * the local key in pack-crx.mjs, while an .xpi is signed by addons.mozilla.org
 * (or loaded unsigned through about:debugging).
 *
 * `zip` is used when it is installed, for deflate; the in-repo writer is the
 * fallback and stores entries uncompressed, so the same archive is produced
 * either way, just larger. The manifest must sit at the archive root, never
 * inside a folder, or Firefox rejects the file.
 */
const releases = resolve(root, "release");
mkdirSync(releases, { recursive: true });
const xpi = resolve(releases, `devtab-${manifest.version}-firefox.xpi`);
rmSync(xpi, { force: true });

const zipBin = ["/usr/bin/zip", "/bin/zip"].find((p) => existsSync(p));

if (zipBin) {
	// `-X` drops the platform's extra attributes, so two builds of the same
	// tree produce the same archive.
	execFileSync(zipBin, ["-r", "-q", "-X", xpi, "."], { cwd: out });
} else {
	const entries = [];
	for (const file of readdirSync(out, { recursive: true })) {
		const full = resolve(out, file);
		if (!statSync(full).isFile()) continue;
		entries.push({
			// ZIP paths are always "/"-separated, whatever the platform uses.
			name: file.split(sep).join("/"),
			data: new Uint8Array(readFileSync(full)),
		});
	}
	const blob = createZip(entries);
	writeFileSync(xpi, Buffer.from(await blob.arrayBuffer()));
}

console.log(`firefox build ready: ${out}`);
console.log(`packed ${xpi}`);
console.log(
	"load it with about:debugging ← This Firefox ← Load Temporary Add-on",
);
