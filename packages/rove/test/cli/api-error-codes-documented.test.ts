import { readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { ConnectionLostError } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import { describe, expect, it } from "vitest"
import { documentedCodes, sourceCodes } from "../../scripts/error-contract.ts"
import { API_SRC } from "../core-package.ts"

const CLI_DIR = resolve(import.meta.dirname, "../../src/cli")
const API_DOC = resolve(import.meta.dirname, "../../../../docs/API-CONTRACT.md")

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return tsFiles(p)
    return e.isFile() && e.name.endsWith(".ts") ? [p] : []
  })
}

function raisedCodes(): Set<string> {
  const codes = new Set<string>()
  for (const file of [...tsFiles(CLI_DIR), ...tsFiles(join(API_SRC, "cli"))]) {
    const src = readFileSync(file, "utf8")
    for (const code of sourceCodes(src)) codes.add(code)
  }
  return codes
}

describe("docs/API-CONTRACT.md — codes the CLI itself raises", () => {
  const doc = readFileSync(API_DOC, "utf8")
  const documented = documentedCodes(doc)

  it("finds the codes to check (the scanner itself is not silently empty)", () => {
    const found = raisedCodes()
    expect(found.size).toBeGreaterThan(15)
    expect(found).toContain("MISSING_TARGET")
    expect(documented.size).toBeGreaterThan(15)
  })

  it("lists every code the CLI raises", () => {
    const codes = [...raisedCodes(), new ConnectionLostError("").code]
    expect(codes.filter((c) => !documented.has(c)).sort()).toEqual([])
  })
})
