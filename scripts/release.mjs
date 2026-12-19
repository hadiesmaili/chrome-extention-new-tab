/**
 * Cuts a release: bumps the version in package.json and public/manifest.json,
 * commits, and creates the matching `vX.Y.Z` tag. Pushing the tag is what
 * triggers .github/workflows/release.yml, which builds and publishes the
 * Chrome, Firefox and unpacked downloads.
 *
 *   pnpm release patch          2.9.3 → 2.9.4
 *   pnpm release minor          2.9.3 → 2.10.0
 *   pnpm release major          2.9.3 → 3.0.0
 *   pnpm release 2.10.0         explicit version
 *   pnpm release patch --push   also push the commit and the tag
 *
 * Chrome only accepts 1–4 dot-separated integers as a version, so pre-release
 * suffixes like "-beta" are rejected here rather than failing in the store.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const files = ["package.json", "public/manifest.json"].map((f) =>
	resolve(root, f),
);
const git = (...args) =>
	execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const fail = (message) => {
	console.error(`error: ${message}`);
	process.exit(1);
};

const [bump, ...flags] = process.argv.slice(2);
if (!bump) fail("usage: pnpm release <patch|minor|major|X.Y.Z> [--push]");

const current = JSON.parse(readFileSync(files[0], "utf8")).version;
const parts = current.split(".").map(Number);

let next;
if (bump === "patch") next = [parts[0], parts[1], parts[2] + 1];
else if (bump === "minor") next = [parts[0], parts[1] + 1, 0];
else if (bump === "major") next = [parts[0] + 1, 0, 0];
else if (/^\d+(\.\d+){2,3}$/.test(bump)) next = bump.split(".").map(Number);
else fail(`"${bump}" is not patch, minor, major or a X.Y.Z version`);
next = next.join(".");

if (git("status", "--porcelain"))
	fail("working tree is not clean — commit or stash first");
const tag = `v${next}`;
if (git("tag", "--list", tag)) fail(`tag ${tag} already exists`);

// Replace only the version field, so the files keep their own formatting.
for (const file of files) {
	const text = readFileSync(file, "utf8");
	const updated = text.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`);
	if (updated === text) fail(`no "version" field found in ${file}`);
	writeFileSync(file, updated);
}

git("add", ...files);
git("commit", "-m", `chore(release): ${tag}`);
git("tag", "-a", tag, "-m", `DevTab ${tag}`);
console.log(`${current} → ${next}, tagged ${tag}`);

if (flags.includes("--push")) {
	git("push", "origin", "HEAD");
	git("push", "origin", tag);
	console.log(`pushed ${tag} — the Release workflow will publish it`);
} else {
	console.log(`push it with:  git push origin HEAD ${tag}`);
}
