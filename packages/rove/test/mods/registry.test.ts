import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { modRegistryPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import {
  type ModRegistryEntry,
  loadModRegistry,
  removeModEntry,
  saveModRegistry,
  upsertModEntry,
} from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, describe, expect, it } from "vitest"

const homes: string[] = []
function home(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-mod-registry-"))
  homes.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const entry: ModRegistryEntry = {
  id: "example.a",
  source: { kind: "github", spec: "o/r" },
  root: "/x",
  enabled: true,
  version: "1.0.0",
  installedAt: 1,
}

describe("mod registry", () => {
  it("round-trips entries through mods.json", () => {
    const dir = home()
    saveModRegistry(upsertModEntry(loadModRegistry(dir), entry), dir)
    expect(loadModRegistry(dir).mods).toEqual([entry])
    expect(readFileSync(modRegistryPath(dir), "utf8")).toContain('"example.a"')
  })

  it("upsert replaces an entry with the same id; remove drops it", () => {
    let registry = upsertModEntry({ mods: [] }, entry)
    registry = upsertModEntry(registry, { ...entry, version: "2.0.0" })
    expect(registry.mods).toHaveLength(1)
    expect(registry.mods[0]?.version).toBe("2.0.0")
    expect(removeModEntry(registry, "example.a").mods).toEqual([])
  })

  it("returns an empty registry for a missing, corrupt, or malformed file", () => {
    const dir = home()
    expect(loadModRegistry(dir).mods).toEqual([])
    mkdirSync(dirname(modRegistryPath(dir)), { recursive: true })
    writeFileSync(modRegistryPath(dir), "{not json")
    expect(loadModRegistry(dir).mods).toEqual([])
    writeFileSync(modRegistryPath(dir), JSON.stringify({ mods: [{ id: 1 }] }))
    expect(loadModRegistry(dir).mods).toEqual([])
  })

  it("leaves a file it cannot read as it is instead of writing a list with one mod over it", () => {
    const dir = home()
    mkdirSync(dirname(modRegistryPath(dir)), { recursive: true })
    writeFileSync(modRegistryPath(dir), '{"mods":[{"id":"example.b"')
    expect(() => updateModRegistry((registry) => upsertModEntry(registry, entry), dir)).toThrow("nothing was changed")
    expect(readFileSync(modRegistryPath(dir), "utf8")).toBe('{"mods":[{"id":"example.b"')
  })
})
