#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
export const SUBMODULES = [
  { path: "vendor/opentui", fork: "Sma1lboy/opentui-rove", packages: ["core", "react"] },
  { path: "vendor/relay-kit", fork: "Sma1lboy/relay-kit", packages: ["agent", "client", "core"] },
]

const isPopulated = ({ path, packages }, root = ROOT) =>
  packages.every((name) => existsSync(join(root, path, "packages", name, "package.json")))

export function missingSubmodules(root = ROOT) {
  const missing = SUBMODULES.filter((sub) => !isPopulated(sub, root)).map((sub) => sub.path)
  if (missing.length === 0) return null
  const them = missing.join(" ")
  return `${them} not checked out. Run: git submodule update --init ${them} && bun install`
}

function gitOut(args, cwd = ROOT) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) return null
  return r.stdout.trim()
}

function gitInherit(args, cwd = ROOT) {
  const r = spawnSync("git", args, { cwd, stdio: "inherit" })
  return r.status === 0
}

function committedGitlinkSha(path) {
  const line = gitOut(["ls-tree", "HEAD", path])
  if (!line) return null
  return line.split(/\s+/)[2] ?? null
}

function isCommitOnOrigin(sha, dir) {
  const localHit = gitOut(["branch", "-r", "--contains", sha], dir)
  if (localHit) return true
  gitOut(["fetch", "--quiet", "origin"], dir)
  const refreshedHit = gitOut(["branch", "-r", "--contains", sha], dir)
  return Boolean(refreshedHit)
}

function siblingReference(commonDir, path) {
  const worktrees = join(commonDir, "worktrees")
  if (!existsSync(worktrees)) return null
  const own = gitOut(["rev-parse", "--path-format=absolute", "--git-dir"])
  const sha = committedGitlinkSha(path)
  const candidates = readdirSync(worktrees)
    .map((name) => join(worktrees, name))
    .filter((dir) => !own || resolve(dir) !== resolve(own))
    .map((dir) => join(dir, "modules", path))
    .filter((dir) => existsSync(join(dir, "objects")))
  const holdsCommit = (dir) => sha && gitOut(["cat-file", "-e", `${sha}^{commit}`], dir) !== null
  return candidates.find(holdsCommit) ?? candidates[0] ?? null
}

function initSubmodule(sub) {
  if (isPopulated(sub)) return true
  const { path } = sub
  const commonDir = gitOut(["rev-parse", "--path-format=absolute", "--git-common-dir"])
  const refDir = commonDir ? join(commonDir, "modules", path) : null
  let ok = false
  if (refDir && existsSync(refDir)) {
    ok = gitInherit(["submodule", "update", "--init", "--reference", refDir, path])
  } else {
    const sibling = commonDir ? siblingReference(commonDir, path) : null
    if (sibling) {
      ok = gitInherit(["submodule", "update", "--init", "--reference", sibling, "--dissociate", path])
    }
  }
  if (!ok) {
    ok = gitInherit(["submodule", "update", "--init", path])
  }
  if (!ok || !isPopulated(sub)) {
    console.error(`Failed to initialize ${path}. Run: git submodule update --init ${path}`)
    return false
  }
  return true
}

function checkSubmodule(sub, baseRef) {
  const { path, fork } = sub
  const dir = join(ROOT, path)
  if (!isPopulated(sub)) {
    console.error(`${path} is not initialized. Run: node scripts/ensure-submodules.mjs`)
    return false
  }
  const dirty = gitOut(["status", "--porcelain"], dir)
  if (dirty) {
    console.error(`${path} has uncommitted changes:\n${dirty}`)
    return false
  }
  const expected = committedGitlinkSha(path)
  const actual = gitOut(["rev-parse", "HEAD"], dir)
  if (expected && actual && expected !== actual) {
    console.error(
      `${path} is at ${actual.slice(0, 10)} but HEAD expects ${expected.slice(0, 10)}. Commit the submodule pointer or run: git submodule update ${path}`,
    )
    return false
  }
  if (baseRef && expected) {
    const diff = gitOut(["diff", "--name-only", `origin/${baseRef}...HEAD`, "--", path])
    if (diff && !isCommitOnOrigin(expected, dir)) {
      console.error(`${path} commit ${expected} is not pushed to origin (${fork}). Run: git -C ${path} push origin rove`)
      return false
    }
  }
  return true
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2)
  if (args.includes("--present")) {
    const problem = missingSubmodules()
    if (problem) console.error(problem)
    process.exit(problem ? 1 : 0)
  }
  const baseIdx = args.indexOf("--base")
  const baseRef = baseIdx >= 0 ? args[baseIdx + 1] : null
  const run = args.includes("--check") ? (sub) => checkSubmodule(sub, baseRef) : initSubmodule
  process.exit(SUBMODULES.map(run).every(Boolean) ? 0 : 1)
}
