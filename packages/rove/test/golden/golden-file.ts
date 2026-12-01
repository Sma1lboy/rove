import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"

export const UPDATE_GOLDEN = process.env.ROVE_UPDATE_GOLDEN === "1"

export function goldenPath(importMetaUrl: string, name: string): string {
  return fileURLToPath(new URL(name, importMetaUrl))
}

const MAX_REPORTED_DIFFS = 12

export function matchGolden(absPath: string, actual: string): string | null {
  const normalized = actual.endsWith("\n") ? actual : `${actual}\n`
  if (UPDATE_GOLDEN) {
    mkdirSync(dirname(absPath), { recursive: true })
    writeFileSync(absPath, normalized, "utf8")
    return null
  }
  if (!existsSync(absPath)) {
    return `missing golden ${absPath}\n  regenerate with ROVE_UPDATE_GOLDEN=1, then review the diff before committing`
  }
  const expected = readFileSync(absPath, "utf8")
  if (expected === normalized) return null

  const expectedLines = expected.split("\n")
  const actualLines = normalized.split("\n")
  const report: string[] = [
    `golden mismatch: ${absPath}`,
    `  expected ${expectedLines.length} lines, got ${actualLines.length}`,
  ]
  let shown = 0
  for (let i = 0; i < Math.max(expectedLines.length, actualLines.length); i++) {
    if (expectedLines[i] === actualLines[i]) continue
    if (shown++ >= MAX_REPORTED_DIFFS) {
      report.push("  …")
      break
    }
    report.push(
      `  line ${i + 1}:`,
      `    - ${expectedLines[i] ?? "<missing>"}`,
      `    + ${actualLines[i] ?? "<missing>"}`,
    )
  }
  report.push("  if this change is intended: ROVE_UPDATE_GOLDEN=1 <the same test command>, then review the diff")
  return report.join("\n")
}

export function goldenDocument(
  header: string,
  blocks: ReadonlyArray<{ title: string; lines: readonly string[] }>,
): string {
  const out: string[] = [
    `# ${header}`,
    "# GENERATED — do not hand-edit. Regenerate: ROVE_UPDATE_GOLDEN=1 <test command>",
  ]
  for (const block of blocks) {
    out.push("", `## ${block.title}`, ...block.lines)
  }
  return `${out.join("\n")}\n`
}

export function pad(value: string, width: number): string {
  return value.padEnd(width)
}
