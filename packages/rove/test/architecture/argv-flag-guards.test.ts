import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { CLIENT_SRC, CORE_SRC } from "../core-package.ts"

const SRC_ROOT = fileURLToPath(new URL("../../src", import.meta.url))

const BARE_TOKEN_ALLOWED = new Set([join(SRC_ROOT, "cli", "commands", "reset-cmd.ts")])

const BOOLEAN_FLAG_ALLOWED = new Set([
  "--help",
  "-h",
  "--yes",
  "--all",
  "--routes-only",
  "--bridge-only",
  "--no-takeover",
])

const BARE_FLAG_LITERAL = /\.(includes|indexOf)\(\s*(["'`])(-[-\w][^"'`]*)\2/

const ARGV_INDEXOF = /\b(?:[\w$]*[Aa]rgv|args|rest)\.indexOf\(/

function isOffender(line: string): boolean {
  if (ARGV_INDEXOF.test(line)) return true
  const m = BARE_FLAG_LITERAL.exec(line)
  if (!m) return false
  return !(m[1] === "includes" && BOOLEAN_FLAG_ALLOWED.has(m[3]))
}

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) sourceFiles(path, files)
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path)
  }
  return files
}

describe("argv flag guards recognize the attached --flag=value form", () => {
  test("no exact-token argv flag checks outside the allowlist", () => {
    const offenders = [...sourceFiles(SRC_ROOT), ...sourceFiles(CORE_SRC), ...sourceFiles(CLIENT_SRC)]
      .filter((file) => !BARE_TOKEN_ALLOWED.has(file))
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .map((line, i) => ({ line, i }))
          .filter(({ line }) => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"))
          .filter(({ line }) => isOffender(line))
          .map(({ i }) => `${relative(SRC_ROOT, file)}:${i + 1}`),
      )

    expect(
      offenders,
      `exact-token argv flag check misses the attached --flag=value form; use argvHasFlag / flagValue (rove-core/src/lib/argv.ts) or allowlist with a reason: ${offenders.join(", ")}`,
    ).toEqual([])
  })

  test("the guard catches the shapes that escaped its first version", () => {
    expect(isOffender('const portIdx = args.indexOf("--port")')).toBe(true)
    expect(isOffender("const i = rest.indexOf(flag)")).toBe(true)
    expect(isOffender('yes: args.includes("--yes")')).toBe(false)
    expect(isOffender('const dash = version.indexOf("-")')).toBe(false)
  })

  test.each([...BARE_TOKEN_ALLOWED])("allowlisted %s still contains the pattern it excuses", (file) => {
    const source = readFileSync(file, "utf8")
    expect(
      source.split("\n").some((line) => isOffender(line)),
      `${relative(SRC_ROOT, file)} no longer needs its allowlist entry`,
    ).toBe(true)
  })
})
