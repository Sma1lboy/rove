#!/usr/bin/env bun

import { execSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

const MIN = Number(process.env.ROVE_COVERAGE_MIN ?? "50")
const baseRef = process.env.BASE_REF
const prBody = process.env.PR_BODY ?? ""
const renderCoverage = process.env.ROVE_RENDER_COVERAGE === "1"
const RENDER_COVERAGE_DIRS = ["coverage-render", "coverage-render-pty"]

if (!baseRef) {
  console.error("coverage-gate: BASE_REF is required")
  process.exit(2)
}
const exemptPaths = new Set([...prBody.matchAll(/coverage-exemption:\s*(\S+)/gi)].map((m) => m[1]))

const SUBPROCESS_ONLY_EXCLUSIONS = new Set([
  "packages/rove/src/cli/rove.ts",
  "packages/rove/src/cli/rove.ts",
  "packages/rove/src/cli/launcher.ts",
  "packages/rove/src/cli/pty-host-cmd.ts",
])

const RENDER_VALUE_IMPORT = /^\s*import\s+(?!type\b)[^;]*?\bfrom\s+["'](?:react|@opentui\/react)["']/m
function isRenderTrackOnly(file) {
  if (!file.startsWith("packages/rove/src/tui-react/")) return false
  try {
    return RENDER_VALUE_IMPORT.test(readFileSync(file, "utf8"))
  } catch {
    return false
  }
}

function renderRecords(paths) {
  const byRelative = new Map()
  for (const path of paths) {
    let relative = null
    let lines = null
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (line.startsWith("SF:")) {
        const normal = line.slice(3).replace(/\\/g, "/")
        const index = normal.indexOf("packages/rove/src/")
        relative = index >= 0 ? normal.slice(index) : normal.startsWith("src/") ? `packages/rove/${normal}` : null
        lines = relative === null ? null : new Map()
      } else if (line.startsWith("DA:") && lines) {
        const [number, hits] = line.slice(3).split(",")
        lines.set(number, Number(hits))
      } else if (line === "end_of_record" && lines) {
        const records = byRelative.get(relative) ?? []
        records.push(lines)
        byRelative.set(relative, records)
        relative = null
        lines = null
      }
    }
  }
  return byRelative
}

function renderCoverageSummary(paths) {
  const byRelative = new Map()
  for (const [relative, records] of renderRecords(paths)) {
    const byLineSet = new Map()
    for (const lines of records) {
      const key = [...lines.keys()].sort().join(",")
      const merged = byLineSet.get(key)
      if (!merged) byLineSet.set(key, new Map(lines))
      else for (const [number, hits] of lines) merged.set(number, Math.max(merged.get(number) ?? 0, hits))
    }
    let pct = 0
    for (const lines of byLineSet.values()) {
      const found = [...lines.values()].filter((hits) => hits > 0).length
      pct = Math.max(pct, lines.size === 0 ? 100 : (found / lines.size) * 100)
    }
    byRelative.set(relative, { lines: { pct } })
  }
  return byRelative
}

let byRelative
if (renderCoverage) {
  byRelative = renderCoverageSummary(
    RENDER_COVERAGE_DIRS.map((dir) => resolve(`packages/rove/${dir}/lcov.info`)).filter((path) => existsSync(path)),
  )
} else {
  const summaryPath = resolve("packages/rove/coverage/coverage-summary.json")
  const summary = JSON.parse(readFileSync(summaryPath, "utf8"))
  byRelative = new Map()
  for (const key of Object.keys(summary)) {
    if (key === "total") continue
    const index = key.replace(/\\/g, "/").search(/packages\/rove(-core|-client|-api)?\/src\//)
    if (index >= 0) byRelative.set(key.replace(/\\/g, "/").slice(index), summary[key])
  }
}

const diff = execSync(`git diff --name-only --diff-filter=ACMR origin/${baseRef}...HEAD`, { encoding: "utf8" })
const touched = diff
  .split("\n")
  .map((l) => l.trim())
  .filter((file) => {
    if (renderCoverage) return /^packages\/rove\/src\/.*\.tsx$/.test(file) || isRenderTrackOnly(file)
    return /^packages\/rove(-core|-client|-api)?\/src\/.*\.ts$/.test(file) && !isRenderTrackOnly(file)
  })
  .filter((f) => !f.endsWith(".d.ts"))

if (touched.length === 0) {
  console.log(`No touched ${renderCoverage ? "render-track" : "vitest-track"} source files — coverage gate is a no-op.`)
  process.exit(0)
}

let fail = 0
for (const file of touched) {
  if (SUBPROCESS_ONLY_EXCLUSIONS.has(file)) {
    console.log(
      `::notice file=${file}::${file} is subprocess-only (behavior suite spawns the dist CLI) — excluded from the coverage gate.`,
    )
    continue
  }
  const entry = byRelative.get(file)
  const pct = entry ? entry.lines.pct : 0
  if (pct < MIN) {
    if (exemptPaths.has(file)) {
      console.log(`::notice file=${file}::${file} is ${pct}% but exempted by the PR body.`)
      continue
    }
    console.log(
      `::error file=${file}::${file} line coverage is ${pct}% (floor ${MIN}% on touched files). ` +
        `Add ${renderCoverage ? "a bun-test render test" : "a vitest test"} for the changed behavior, or add a 'coverage-exemption: ${file} — <reason>' line to the PR body. See docs/HARNESS.md 'Coverage gate'.`,
    )
    fail = 1
  } else {
    console.log(`ok ${file} — ${pct}%`)
  }
}
process.exit(fail)
