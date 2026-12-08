#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const SUBMODULE = "vendor/opentui"
const SUBMODULE_DIR = join(ROOT, SUBMODULE)
const REQUIRED = [
  "vendor/opentui/packages/core/package.json",
  "vendor/opentui/packages/react/package.json",
]

function isPopulated() {
  return REQUIRED.every((rel) => existsSync(join(ROOT, rel)))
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

function committedGitlinkSha() {
  const line = gitOut(["ls-tree", "HEAD", SUBMODULE])
  if (!line) return null
  return line.split(/\s+/)[2] ?? null
}

function isCommitOnOrigin(sha) {
  const localHit = gitOut(["branch", "-r", "--contains", sha], SUBMODULE_DIR)
  if (localHit) return true
  gitOut(["fetch", "--quiet", "origin"], SUBMODULE_DIR)
  const refreshedHit = gitOut(["branch", "-r", "--contains", sha], SUBMODULE_DIR)
  return Boolean(refreshedHit)
}

function siblingReference(commonDir) {
  const worktrees = join(commonDir, "worktrees")
  if (!existsSync(worktrees)) return null
  const own = gitOut(["rev-parse", "--path-format=absolute", "--git-dir"])
  const sha = committedGitlinkSha()
  const candidates = readdirSync(worktrees)
    .map((name) => join(worktrees, name))
    .filter((dir) => !own || resolve(dir) !== resolve(own))
    .map((dir) => join(dir, "modules", SUBMODULE))
    .filter((dir) => existsSync(join(dir, "objects")))
  const holdsCommit = (dir) => sha && gitOut(["cat-file", "-e", `${sha}^{commit}`], dir) !== null
  return candidates.find(holdsCommit) ?? candidates[0] ?? null
}

function initSubmodule() {
  if (isPopulated()) return true
  const commonDir = gitOut(["rev-parse", "--path-format=absolute", "--git-common-dir"])
  const refDir = commonDir ? join(commonDir, "modules", SUBMODULE) : null
  let ok = false
  if (refDir && existsSync(refDir)) {
    ok = gitInherit(["submodule", "update", "--init", "--reference", refDir, SUBMODULE])
  } else {
    const sibling = commonDir ? siblingReference(commonDir) : null
    if (sibling) {
      ok = gitInherit(["submodule", "update", "--init", "--reference", sibling, "--dissociate", SUBMODULE])
    }
  }
  if (!ok) {
    ok = gitInherit(["submodule", "update", "--init", SUBMODULE])
  }
  if (!ok || !isPopulated()) {
    console.error(`Failed to initialize ${SUBMODULE}. Run: git submodule update --init ${SUBMODULE}`)
    return false
  }
  return true
}

function checkSubmodule(baseRef) {
  if (!isPopulated()) {
    console.error(`${SUBMODULE} is not initialized. Run: node scripts/ensure-opentui-submodule.mjs`)
    return false
  }
  const dirty = gitOut(["status", "--porcelain"], SUBMODULE_DIR)
  if (dirty) {
    console.error(`${SUBMODULE} has uncommitted changes:\n${dirty}`)
    return false
  }
  const expected = committedGitlinkSha()
  const actual = gitOut(["rev-parse", "HEAD"], SUBMODULE_DIR)
  if (expected && actual && expected !== actual) {
    console.error(
      `${SUBMODULE} is at ${actual.slice(0, 10)} but HEAD expects ${expected.slice(0, 10)}. Commit the submodule pointer or run: git submodule update ${SUBMODULE}`,
    )
    return false
  }
  if (baseRef && expected) {
    const diff = gitOut(["diff", "--name-only", `origin/${baseRef}...HEAD`, "--", SUBMODULE])
    if (diff && !isCommitOnOrigin(expected)) {
      console.error(
        `${SUBMODULE} commit ${expected} is not pushed to origin (Sma1lboy/opentui-rove). Run: git -C ${SUBMODULE} push origin rove`,
      )
      return false
    }
  }
  return true
}

const args = process.argv.slice(2)
const checkMode = args.includes("--check")
const baseIdx = args.indexOf("--base")
const baseRef = baseIdx >= 0 ? args[baseIdx + 1] : null

const ok = checkMode ? checkSubmodule(baseRef) : initSubmodule()
process.exit(ok ? 0 : 1)
