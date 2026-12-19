/**
 * Fails when package.json, public/manifest.json and (optionally) a git tag
 * disagree on the version. CI runs it with the pushed tag so a release can
 * never ship files whose manifest says something else.
 *
 *   node scripts/check-version.mjs            files must match each other
 *   node scripts/check-version.mjs v2.10.0    …and the tag
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (f) => JSON.parse(readFileSync(resolve(root, f), "utf8")).version;

const pkg = read("package.json");
const manifest = read("public/manifest.json");
const tag = process.argv[2]?.replace(/^refs\/tags\//, "");

const problems = [];
if (pkg !== manifest)
	problems.push(`package.json ${pkg} ≠ manifest.json ${manifest}`);
if (tag && tag !== `v${manifest}`)
	problems.push(`tag ${tag} ≠ manifest version v${manifest}`);

if (problems.length) {
	for (const p of problems) console.error(`error: ${p}`);
	console.error("bump versions with `pnpm release <patch|minor|major>`");
	process.exit(1);
}
console.log(`version ${manifest} ok${tag ? ` (tag ${tag})` : ""}`);
