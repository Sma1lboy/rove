import { readFileSync, readdirSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../src/bundled-plugins", import.meta.url))
const SHARED = new Set(["react", "@opentui/core", "@opentui/react"])
const IMPORT = /^\s*import\s+(type\s+)?(\{[^}]*\}|[\w*\s,{}]+?)\s+from\s+["']([^"']+)["']/gm

function pluginDirs(): string[] {
  return readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(ROOT, entry.name))
}

function pluginImportOffenders(): string[] {
  return pluginDirs().flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((file) => {
        const path = join(dir, file)
        return runtimeImports(readFileSync(path, "utf8"))
          .filter((spec) => !SHARED.has(spec) && !(spec.startsWith(".") && resolve(dir, spec).startsWith(`${dir}/`)))
          .map((spec) => `${relative(ROOT, path)} → ${spec}`)
      }),
  )
}

function runtimeImports(source: string): string[] {
  const specs: string[] = []
  for (const match of source.matchAll(IMPORT)) {
    const [, allTypes, clause = "", spec = ""] = match
    if (allTypes) continue
    const names = clause
      .replace(/[{}]/g, "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean)
    if (clause.startsWith("{") && names.every((name) => name.startsWith("type "))) continue
    specs.push(spec)
  }
  return specs
}

describe("built-in plugins import Rove only through the page host", () => {
  test("every plugin directory exists and holds a plugin", () => {
    expect(
      pluginDirs()
        .map((dir) => relative(ROOT, dir))
        .sort(),
    ).toEqual(["issues", "kanban"])
  })

  test("runtime imports are the shared runtime or the plugin's own files", () => {
    expect(pluginImportOffenders()).toEqual([])
  })
})
