import { readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { API_SRC } from "../core-package.ts"

const CLI_DIR = resolve(import.meta.dirname, "../../src/cli")
const API_DOC = resolve(import.meta.dirname, "../../../../docs/API-CONTRACT.md")

const NOT_IN_TABLE = new Set(["RPC_ERROR"])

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
    for (const m of src.matchAll(/(?:new ApiError|\bfail)\((?:[^()]|\([^()]*\))*?,\s*"([A-Z][A-Z_]*)"/g)) {
      if (!NOT_IN_TABLE.has(m[1]!)) codes.add(m[1]!)
    }
  }
  return codes
}

describe("docs/API-CONTRACT.md — codes the CLI itself raises", () => {
  const doc = readFileSync(API_DOC, "utf8")
  const table = doc.slice(doc.indexOf("## Codes the CLI itself raises"))
  const documented = new Set(Array.from(table.matchAll(/^\| `([A-Z][A-Z_]*)` \|/gm), (m) => m[1]!))

  it("finds the codes to check (the scanner itself is not silently empty)", () => {
    const found = raisedCodes()
    expect(found.size).toBeGreaterThan(15)
    expect(found).toContain("MISSING_TARGET")
    expect(documented.size).toBeGreaterThan(15)
  })

  it("lists every code the CLI raises", () => {
    expect([...raisedCodes()].filter((c) => !documented.has(c)).sort()).toEqual([])
  })
})
