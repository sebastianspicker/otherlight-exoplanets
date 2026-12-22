/** Lists tracked and visible untracked repository files for the hygiene checks. */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Returns repository-relative paths from `git ls-files`, keeping only entries
 * that exist on disk so deleted-but-unstaged files never fail a scan.
 */
export function repositoryFiles(repoRoot) {
  return listFiles(repoRoot, ["--cached", "--others"]).filter((path) => existsSync(resolve(repoRoot, path)));
}

/**
 * Returns the tracked paths that an ignore rule names, as after `git add --force`. The rules include
 * this clone's `.git/info/exclude` and the user's own ignore file, because private files are listed there.
 */
export function trackedIgnoredFiles(repoRoot) {
  return listFiles(repoRoot, ["--cached", "--ignored"]);
}

function listFiles(repoRoot, selection) {
  return execFileSync("git", ["ls-files", ...selection, "--exclude-standard", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
}
