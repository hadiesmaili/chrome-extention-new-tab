import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const key = resolve(root, "devtab-key.pem");
const outDir = resolve(root, "release");

// The signing key fixes the extension ID. Keep it out of git (see .gitignore)
// and back it up: a new key means a new ID and a lost update path.
if (!existsSync(key)) {
	console.error(`missing signing key: ${key}`);
	process.exit(1);
}
if (!existsSync(dist)) {
	console.error("missing dist/ — run `vite build` first");
	process.exit(1);
}

const chrome = [
	process.env.CHROME_BIN,
	"/usr/bin/google-chrome",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));

if (!chrome) {
	console.error("no Chrome/Chromium binary found — set CHROME_BIN");
	process.exit(1);
}

const { version } = JSON.parse(
	readFileSync(resolve(dist, "manifest.json"), "utf8"),
);

execFileSync(
	chrome,
	[
		`--pack-extension=${dist}`,
		`--pack-extension-key=${key}`,
		"--user-data-dir=/tmp/devtab-crx-pack",
	],
	{ stdio: "inherit" },
);

mkdirSync(outDir, { recursive: true });
const out = resolve(outDir, `devtab-${version}.crx`);
renameSync(resolve(root, "dist.crx"), out);
console.log(`packed ${out}`);
