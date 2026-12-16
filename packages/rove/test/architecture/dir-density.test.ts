import { existsSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../..", import.meta.url))
const PACKAGES = join(ROOT, "packages")
const SKIP_DIRS = new Set(["node_modules", "dist", "generated", ".source"])
const SOURCE_FILE = /\.(ts|tsx|js|mjs)$/
const MAX_FILES_PER_DIR = 25

const LAYERED_ROOT_CAPS: Record<string, number> = {
  "packages/rove-api/src/cli/api": 0,
  "packages/rove-bridge/src": 13,
  "packages/rove-bridge/src/ops": 6,
  "packages/rove-daemon/src/daemon": 0,
  "packages/rove-web/src": 8,
  "packages/rove/src/cli": 11,
  "packages/rove/src/tui-react/workspace": 7,
}

const KNOWN_DENSE: Record<string, number> = {
  "packages/rove-api/src/cli/api/handlers": 39,
  "packages/rove-api/src/cli/api/verbs": 28,
  "packages/rove-client/src/keys": 31,
  "packages/rove-core/src/engine": 85,
  "packages/rove-core/src/i18n/messages": 30,
  "packages/rove-core/src/lib": 58,
  "packages/rove-core/src/orchestrator": 26,
  "packages/rove-core/src/state": 41,
  "packages/rove-daemon/src/daemon/handlers": 36,
  "packages/rove-daemon/src/daemon/pty": 26,
  "packages/rove-daemon/src/daemon/stores": 30,
  "packages/rove-desktop/src": 39,
  "packages/rove-ui/src": 62,
  "packages/rove-web/src/bots": 42,
  "packages/rove-web/src/i18n": 31,
  "packages/rove-web/src/new-session": 30,
  "packages/rove-web/src/rail": 41,
  "packages/rove-web/src/settings": 41,
  "packages/rove-web/src/terminal": 57,
  "packages/rove-web/src/transcript": 44,
  "packages/rove-web/src/ui": 99,
  "packages/rove/src/tui-react/component": 44,
  "packages/rove/src/tui-react/component/settings-dialog": 30,
  "packages/rove/src/tui/lib": 28,
  "packages/rove/src/tui/panes/terminal": 26,
}

function scanSourceDirs(): Map<string, number> {
  const counts = new Map<string, number>()

  const walk = (dir: string) => {
    let direct = 0
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full)
      } else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        direct++
      }
    }
    counts.set(relative(ROOT, dir).replaceAll("\\", "/"), direct)
  }

  for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const src = join(PACKAGES, entry.name, "src")
    if (existsSync(src)) walk(src)
  }

  return counts
}

test("layered root directories stay within their shrink-only direct-file caps", () => {
  const counts = scanSourceDirs()
  const violations: string[] = []

  for (const [dir, cap] of Object.entries(LAYERED_ROOT_CAPS)) {
    const actual = counts.get(dir)
    if (actual === undefined) violations.push(`${dir}: directory missing`)
    else if (actual > cap) violations.push(`${dir}: ${actual} direct source files (cap ${cap})`)
  }

  expect(
    violations,
    [
      "Layered root directory grew past its shrink-only cap.",
      "Why: we cap layered roots so agents keep code cleanly categorized and new sessions find the right file fast by directory tree and search.",
      "Fix: place new code—or files split out of a near-500-line module—inside its domain subdirectory (or a focused new subfolder), never flat in a layered root.",
    ].join("\n"),
  ).toEqual([])
})

test("source directories stay within the 25-file cap or their shrink-only KNOWN_DENSE cap", () => {
  const counts = scanSourceDirs()
  const violations: string[] = []

  for (const [dir, actual] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (Object.hasOwn(LAYERED_ROOT_CAPS, dir)) continue
    const cap = KNOWN_DENSE[dir] ?? MAX_FILES_PER_DIR
    if (actual > cap) violations.push(`${dir}: ${actual} direct source files (cap ${cap})`)
  }

  expect(
    violations,
    [
      `Source directory exceeded its direct-file cap (default ${MAX_FILES_PER_DIR}).`,
      "Why: capping directory density keeps code cleanly categorized by domain so new sessions locate files fast via directory tree and search.",
      "Fix: when adding code or splitting a near-500-line file, place it in its domain subdirectory or create a focused subfolder instead of sprawling flat.",
    ].join("\n"),
  ).toEqual([])
})

test("shrink-only density tables stay current so caps only shrink", () => {
  const counts = scanSourceDirs()
  const stale: string[] = []

  for (const dir of Object.keys(LAYERED_ROOT_CAPS)) {
    if (!counts.has(dir)) stale.push(`LAYERED_ROOT_CAPS: ${dir} no longer exists`)
    if (Object.hasOwn(KNOWN_DENSE, dir)) stale.push(`duplicate entry in LAYERED_ROOT_CAPS and KNOWN_DENSE: ${dir}`)
  }

  for (const [dir, cap] of Object.entries(KNOWN_DENSE)) {
    const actual = counts.get(dir)
    if (actual === undefined) stale.push(`KNOWN_DENSE: ${dir} no longer exists`)
    else if (cap <= MAX_FILES_PER_DIR) stale.push(`KNOWN_DENSE: ${dir} cap ${cap} is <= ${MAX_FILES_PER_DIR}`)
    else if (actual <= MAX_FILES_PER_DIR)
      stale.push(`KNOWN_DENSE: ${dir} shrank to ${actual} (<= ${MAX_FILES_PER_DIR}) — remove it from KNOWN_DENSE`)
  }

  expect(stale, "Prune stale or cleaned-up entries from dir-density.test.ts so caps only shrink.").toEqual([])
})
