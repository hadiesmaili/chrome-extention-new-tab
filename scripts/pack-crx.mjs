import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const outDir = resolve(root, "release");

if (!existsSync(dist)) {
	console.error("missing dist/ — run `vite build` first");
	process.exit(1);
}

const { version } = JSON.parse(
	readFileSync(resolve(dist, "manifest.json"), "utf8"),
);
mkdirSync(outDir, { recursive: true });

/* ------------------------------------------------------------------ zip -- */

// Chrome refuses to install off-store .crx files by drag & drop, so the zip of
// dist/ is the main download: unzip it and use "Load unpacked" in
// chrome://extensions. The manifest "key" keeps the extension ID identical to
// the .crx build. It needs no signing key, so it is always produced.
const zip = resolve(outDir, `devtab-${version}-chrome.zip`);
rmSync(zip, { force: true });
execFileSync("zip", ["-qrX", zip, "."], { cwd: dist, stdio: "inherit" });
console.log(`zipped ${zip}`);

/* ------------------------------------------------------------------ crx -- */

// The signing key fixes the extension ID. Keep it out of git (see .gitignore)
// and back it up: a new key means a new ID and a lost update path. In CI the
// PEM arrives through the CRX_PRIVATE_KEY environment variable instead.
let key = resolve(root, "devtab-key.pem");
const tmp = mkdtempSync(join(tmpdir(), "devtab-crx-"));
if (process.env.CRX_PRIVATE_KEY) {
	key = join(tmp, "key.pem");
	writeFileSync(key, process.env.CRX_PRIVATE_KEY, { mode: 0o600 });
}

const requireCrx = process.env.REQUIRE_CRX === "1";
const skip = (reason) => {
	const log = requireCrx ? console.error : console.warn;
	log(`${requireCrx ? "error" : "warning"}: ${reason} — .crx not packed`);
	rmSync(tmp, { recursive: true, force: true });
	process.exit(requireCrx ? 1 : 0);
};

if (!existsSync(key))
	skip(`missing signing key ${key} (or CRX_PRIVATE_KEY env)`);

const chrome = [
	process.env.CHROME_BIN,
	"/usr/bin/google-chrome",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));

if (!chrome) skip("no Chrome/Chromium binary found — set CHROME_BIN");

execFileSync(
	chrome,
	[
		`--pack-extension=${dist}`,
		`--pack-extension-key=${key}`,
		`--user-data-dir=${join(tmp, "profile")}`,
		"--no-sandbox",
	],
	{ stdio: "inherit" },
);
rmSync(tmp, { recursive: true, force: true });

const out = resolve(outDir, `devtab-${version}-chrome.crx`);
renameSync(resolve(root, "dist.crx"), out);
console.log(`packed ${out}`);
