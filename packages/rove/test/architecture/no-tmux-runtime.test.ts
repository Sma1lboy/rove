import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { CLIENT_SRC, CORE_SRC } from "../core-package.ts"

const SRC_ROOT = fileURLToPath(new URL("../../src", import.meta.url))
const RETIRED_ROOT = join(SRC_ROOT, "tmux")
const LEGACY_COMPAT = join(SRC_ROOT, "cli", "doctor", "legacy-tmux.ts")
const LEGACY_IMPORTERS = new Set([
  join(SRC_ROOT, "cli", "doctor", "doctor-cmd.ts"),
  join(SRC_ROOT, "cli", "commands", "reset-cmd.ts"),
])
const DIAGNOSTIC_NAMERS = new Set([
  join(SRC_ROOT, "cli", "doctor", "doctor-terminal.ts"),
  join(CORE_SRC, "engine", "core", "tmux-shim-env.ts"),
])

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) sourceFiles(path, files)
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path)
  }
  return files
}

function referencesTmux(file: string, raw: string): boolean {
  if (raw.trimStart().startsWith("//")) return false
  const line = raw.replaceAll("tmux-shim", "")
  const importsLegacyCompat = /["'][^"']*legacy-tmux(?:\.ts)?["']/.test(line)
  const importsTmux =
    /^\s*(?:import|export)\b.*\bfrom\s*["'][^"']*tmux/i.test(line) || /\bimport\(\s*["'][^"']*tmux/i.test(line)
  const namesTmuxBinary = /["']tmux["']/.test(line)
  if (importsLegacyCompat) return !LEGACY_IMPORTERS.has(file)
  if (importsTmux) return true
  return namesTmuxBinary && file !== LEGACY_COMPAT && !DIAGNOSTIC_NAMERS.has(file)
}

function retiredRuntimeOffenders(): string[] {
  return [...sourceFiles(SRC_ROOT), ...sourceFiles(CORE_SRC), ...sourceFiles(CLIENT_SRC)]
    .filter((file) => {
      const source = readFileSync(file, "utf8")
      return /ROVE_TMUX(?!_SHIM)/.test(source) || source.split("\n").some((line) => referencesTmux(file, line))
    })
    .map((file) => relative(SRC_ROOT, file))
}

describe("Hosted PTY-only runtime boundary", () => {
  test("the retired runtime directory is absent", () => {
    expect(existsSync(RETIRED_ROOT)).toBe(false)
  })

  test("only the reset/doctor compatibility seam can reference tmux", () => {
    const offenders = retiredRuntimeOffenders()

    expect(offenders, `retired runtime references: ${offenders.join(", ")}`).toEqual([])
    expect(existsSync(LEGACY_COMPAT)).toBe(true)
    expect(readFileSync(LEGACY_COMPAT, "utf8")).not.toContain("ROVE_TMUX")
  })
})
