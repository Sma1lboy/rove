#!/usr/bin/env node

import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readdirSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { SUBMODULES } from "./ensure-submodules.mjs"

export const ROVE_CODE_PREFIXES = [
  "packages/rove/",
  "packages/rove-core/",
  "packages/rove-daemon/",
  "packages/rove-client/",
  "packages/rove-api/",
  "packages/rove-mod-sdk/",
  "packages/rove-bridge/src/",
]

export const ROVE_EXACT_CODE_INPUTS = new Set(["packages/rove-web/src/transcript/transcript-data.ts"])

export const ROVE_FULL_TRIGGER_FILES = new Set([
  "packages/rove/vitest.config.ts",
  "packages/rove/test/setup-env.ts",
  "scripts/throwaway-test-home.mjs",
  "packages/rove/package.json",
  "packages/rove-daemon/package.json",
  "bun.lock",
  "vendor/opentui",
  "vendor/relay-kit",
])

const CLOUD_GATE_FILES = new Set([
  ".github/workflows/unit-gate.yml",
  "scripts/pre-pr-rove-tests.mjs",
  "scripts/unit-shard.mjs",
])

const EXCLUDED_TEST_PREFIXES = ["packages/rove/test/render/", "packages/rove/test/behavior/"]
const ARCH_TEST_PREFIX = "packages/rove/test/architecture/"
const CODE_EXT = /\.(?:m?[jt]sx?)$/
const TEST_FILE = /\.test\.[jt]sx?$/

const SKILL_TESTS = ["test/lib/skill-install.test.ts", "test/lib/skill-refresh.test.ts"]
const API_DOC_TEST = "test/cli/api-error-codes-documented.test.ts"

const toPosix = (p) => p.split("\\").join("/")

function isExcludedTest(rel) {
  return EXCLUDED_TEST_PREFIXES.some((p) => rel.startsWith(p))
}

function isFullTrigger(rel) {
  return ROVE_FULL_TRIGGER_FILES.has(rel) || SUBMODULES.some(({ path }) => rel.startsWith(`${path}/`))
}

function isDaemonRelevant(rel) {
  return (
    rel.startsWith("packages/rove-daemon/") ||
    rel.startsWith("packages/rove/test/daemon/") ||
    rel.startsWith("packages/rove-bridge/src/terminal")
  )
}

function isRoveCodeInput(rel) {
  if (isExcludedTest(rel)) return false
  if (ROVE_EXACT_CODE_INPUTS.has(rel)) return true
  return ROVE_CODE_PREFIXES.some((p) => rel.startsWith(p))
}

function siblingTestFiles(root, rel, exists, listDir) {
  const roveDir = join(root, "packages", "rove")
  let dirRel = toPosix(dirname(rel))
  while (dirRel.startsWith("packages/rove/test/")) {
    const absDir = join(root, dirRel)
    if (exists(absDir)) {
      try {
        const found = listDir(absDir)
          .filter((name) => TEST_FILE.test(name))
          .map((name) => toPosix(relative(roveDir, join(absDir, name))))
          .sort()
        if (found.length > 0) return found
      } catch {}
    }
    const parent = toPosix(dirname(dirRel))
    if (parent === dirRel) break
    dirRel = parent
  }
  return []
}

export function cloudUnitGateDecision(touched) {
  const hits = []
  for (const raw of touched) {
    const rel = toPosix(raw)
    if (
      CLOUD_GATE_FILES.has(rel) ||
      isFullTrigger(rel) ||
      ROVE_EXACT_CODE_INPUTS.has(rel) ||
      ROVE_CODE_PREFIXES.some((p) => rel.startsWith(p)) ||
      rel.startsWith("packages/rove-harness/") ||
      rel === "docs/API-CONTRACT.md" ||
      rel.startsWith(".agents/skills/rove/")
    ) {
      hits.push(rel)
    }
  }
  if (hits.length === 0) return { runTests: false, reason: "no matching paths" }
  const sample = hits.slice(0, 3).join(", ")
  const more = hits.length > 3 ? ` (+${hits.length - 3} more)` : ""
  return { runTests: true, reason: `${sample}${more}` }
}

export function planRoveFastTests(touched, root, { exists = existsSync, listDir = readdirSync } = {}) {
  const normalized = touched.map(toPosix)
  const includeSocket = normalized.some(isDaemonRelevant)

  if (normalized.some(isFullTrigger)) {
    return { mode: "full", includeSocket, files: [] }
  }

  const roveDir = join(root, "packages", "rove")
  const targets = new Set()

  for (const rel of normalized) {
    if (isExcludedTest(rel) || rel.startsWith(ARCH_TEST_PREFIX)) continue

    if (rel === "docs/API-CONTRACT.md" || /^packages\/rove(?:-api)?\/src\/cli\/.*\.ts$/.test(rel)) {
      if (exists(join(roveDir, API_DOC_TEST))) targets.add(API_DOC_TEST)
    }
    if (rel.startsWith(".agents/skills/rove/")) {
      for (const testRel of SKILL_TESTS) {
        if (exists(join(roveDir, testRel))) targets.add(testRel)
      }
      continue
    }
    if (!isRoveCodeInput(rel)) continue

    if (CODE_EXT.test(rel)) {
      if (exists(join(root, rel))) targets.add(toPosix(relative(roveDir, join(root, rel))))
      continue
    }
    if (rel.startsWith("packages/rove/test/")) {
      for (const testRel of siblingTestFiles(root, rel, exists, listDir)) targets.add(testRel)
    }
  }

  const files = [...targets].sort()
  if (files.length === 0) return { mode: "none", includeSocket: false, files: [] }
  return { mode: "related", includeSocket, files }
}

export function buildRoveFastTestJob({ root, roveDir, touched, bun, cache, cachedJob, workers }) {
  const plan = planRoveFastTests(touched, root)
  if (plan.mode === "none") return null

  if (plan.mode === "full") {
    const cmds = [
      bun(["x", "vitest", "run", "--passWithNoTests", "--minWorkers=1", `--maxWorkers=${workers}`], roveDir),
    ]
    if (plan.includeSocket) {
      cmds.push(
        bun(
          [
            "x",
            "vitest",
            "run",
            "test/daemon",
            "--pool",
            "forks",
            "--minWorkers=1",
            `--maxWorkers=${workers}`,
            "--passWithNoTests",
          ],
          roveDir,
          { ROVE_INCLUDE_SOCKET: "1" },
        ),
      )
    }
    const label = plan.includeSocket ? "rove unit+socket tests" : "rove unit tests"
    return cachedJob(cache, label, "pkg-test", "@sma1lboy/rove", cmds)
  }

  const args = plan.includeSocket
    ? [
        "x",
        "vitest",
        "related",
        "--run",
        "--pool",
        "forks",
        "--minWorkers=1",
        `--maxWorkers=${workers}`,
        "--passWithNoTests",
        ...plan.files,
      ]
    : [
        "x",
        "vitest",
        "related",
        "--run",
        "--minWorkers=1",
        `--maxWorkers=${workers}`,
        "--passWithNoTests",
        ...plan.files,
      ]
  const env = plan.includeSocket ? { ROVE_INCLUDE_SOCKET: "1" } : undefined
  const label = plan.includeSocket ? "rove affected unit+socket tests" : "rove affected unit tests"
  return cachedJob(cache, label, "pkg-test", "@sma1lboy/rove", [bun(args, roveDir, env)])
}

function main() {
  const [flag, range] = process.argv.slice(2)
  if (flag !== "--github-output" || !range) {
    console.error("usage: node scripts/pre-pr-rove-tests.mjs --github-output <git-diff-range>")
    process.exit(2)
  }
  const root = fileURLToPath(new URL("..", import.meta.url))
  const out = execFileSync("git", ["diff", "--name-only", range], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 })
  const touched = out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  const decision = cloudUnitGateDecision(touched)
  const lines = [`run_tests=${decision.runTests}`, `reason=${decision.reason}`]
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`)
  console.log(lines.join("\n"))
}

const norm = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p))
if (process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url))) main()
