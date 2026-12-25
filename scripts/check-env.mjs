// T0 environment check for Avatar Studio.
// Prints versions of git / node / npm / gh and whether Node meets the
// project's floor (Node 24 LTS, 24.11+). REA is checked separately via
// `npx rea-agents --help` (see STATUS.md) because it is fetched on demand.
// Usage: node scripts/check-env.mjs [--strict]
// Default: exit 0 when git + Node 24 pass; gh missing is a warning.
// --strict: exit 1 if gh is also missing (use on the Windows dev PC).

import { spawnSync } from "node:child_process";

const strict = process.argv.includes("--strict");
let failed = false;

function toolVersion(name, args) {
  const r = spawnSync(name, args, { encoding: "utf8", shell: process.platform === "win32" });
  if (r.error || r.status !== 0) return null;
  return (r.stdout || r.stderr || "").trim().split("\n")[0].trim();
}

function report(label, value, ok, required) {
  const mark = value && ok ? "PASS" : value ? "FAIL" : "MISSING";
  if (mark === "FAIL" || (required && mark === "MISSING")) failed = true;
  console.log(`${mark.padEnd(7)} ${label.padEnd(6)} ${value ?? "(not found)"}${required ? "" : " (optional in sandbox, required on Windows PC)"}`);
}

const nodeRaw = process.versions.node;
const [maj, min] = nodeRaw.split(".").map(Number);
const nodeOk = maj > 24 || (maj === 24 && min >= 11);
report("node", `v${nodeRaw}`, nodeOk, true);

const npm = toolVersion("npm", ["--version"]);
report("npm", npm, Boolean(npm), true);

const git = toolVersion("git", ["--version"]);
report("git", git, Boolean(git), true);

const gh = toolVersion("gh", ["--version"]);
if (strict && !gh) failed = true;
report("gh", gh, Boolean(gh), false);

console.log(failed ? "RESULT: FAIL (see above)" : "RESULT: PASS (required tools present)");
process.exit(failed ? 1 : 0);
