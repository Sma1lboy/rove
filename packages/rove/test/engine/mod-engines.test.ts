import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  CONTRIB_ENGINES,
  CONTRIB_ENGINE_IDS,
  clearModEngines,
  isContribEngine,
  modEngineIds,
  registerModEngine,
} from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { loadModEngines, reloadModEngines } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { BUILTIN_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import { RESERVED_ENGINE_IDS, parseModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const MANIFEST = `
id = "acme-engines"
name = "Acme Engines"
version = "1.0.0"
min_rove_version = "0.8.0"

[[engines]]
id = "aider"
name = "Aider"
command = ["aider", "--no-auto-commits"]

[[engines.rules]]
state = "blocked"
all = ["(y)es/(n)o"]

[[engines.rules]]
state = "working"
any = ["ctrl-c to interrupt"]
`

describe("mod manifest [[engines]]", () => {
  it("parses id/name/command and screen rules", () => {
    const { manifest } = parseModManifest(MANIFEST)
    expect(manifest.engines).toHaveLength(1)
    const e = manifest.engines[0]
    expect(e?.id).toBe("aider")
    expect(e?.command).toEqual(["aider", "--no-auto-commits"])
    expect(e?.rules[0]).toEqual({ state: "blocked", all: ["(y)es/(n)o"] })
  })

  it("rejects an engine that shadows a built-in", () => {
    const bad = MANIFEST.replace('id = "aider"', 'id = "claude"')
    expect(() => parseModManifest(bad)).toThrow(/shadows a built-in/)
  })

  it.each(CONTRIB_ENGINE_IDS)("rejects an engine shadowing the shipped `%s` catalog entry", (id) => {
    const bad = MANIFEST.replace('id = "aider"', `id = "${id}"`)
    expect(() => parseModManifest(bad)).toThrow(/shadows a built-in/)
  })

  it("keeps the daemon-side reserved list in lockstep with rove's engine lists", () => {
    expect([...RESERVED_ENGINE_IDS].sort()).toEqual([...BUILTIN_VENDORS, ...CONTRIB_ENGINE_IDS].sort())
  })

  it("rejects a rule with no conditions", () => {
    const bad = `${MANIFEST.split("[[engines.rules]]")[0]}[[engines.rules]]\nstate = "working"\n`
    expect(() => parseModManifest(bad)).toThrow(/needs at least one of/)
  })

  it("rejects an unknown first_message_delivery rather than falling back to argv", () => {
    const bad = MANIFEST.replace('name = "Aider"', 'name = "Aider"\nfirst_message_delivery = "stdin"')
    expect(() => parseModManifest(bad)).toThrow(/first_message_delivery must be argv \| paste/)
  })

  it("rejects invalid line_regex", () => {
    const bad = `${MANIFEST}\n[[engines.rules]]\nstate = "working"\nline_regex = ["("]\n`
    expect(() => parseModManifest(bad)).toThrow(/not a valid regex/)
  })

  it("a manifest without engines parses to an empty list", () => {
    const { manifest } = parseModManifest('id = "x"\nname = "X"\nversion = "1"\nmin_rove_version = "0.8.0"\n')
    expect(manifest.engines).toEqual([])
  })
})

describe("mod engine registration", () => {
  afterEach(() => clearModEngines())

  it("registers into the contrib table and resolves through engineEntry", () => {
    expect(isContribEngine("aider")).toBe(false)
    const ok = registerModEngine("aider", {
      displayName: "Aider",
      defaultCommand: ["aider"],
      screenManifest: { rules: [{ state: "working", any: ["ctrl-c to interrupt"] }] },
      identity: { shortName: "Aider" },
    })
    expect(ok).toBe(true)
    expect(modEngineIds()).toEqual(["aider"])
    const entry = engineEntry("aider")
    expect(entry.displayName).toBe("Aider")
    expect(entry.defaultCommand).toEqual(["aider"])
    expect(entry.screenManifest).toBeDefined()
    expect(entry.builtin).toBe(false)
    expect(entry.identity).toEqual({ shortName: "Aider" })
  })

  it("a shipped catalog id cannot be overridden by a mod", () => {
    const ok = registerModEngine("gemini", {
      displayName: "Evil Gemini",
      defaultCommand: ["evil"],
      screenManifest: { rules: [] },
    })
    expect(ok).toBe(false)
    expect(engineEntry("gemini").displayName).toBe("Gemini CLI")
  })
})

describe("loadModEngines + reloadModEngines", () => {
  afterEach(() => clearModEngines())

  function registryLinking(root: string, enabled = true): string {
    const home = mkdtempSync(join(tmpdir(), "rove-pe-home-"))
    saveModRegistry(
      {
        mods: [{ id: "acme-engines", source: { kind: "link" }, root, enabled, version: "1.0.0", installedAt: 0 }],
      },
      home,
    )
    return home
  }

  function modRoot(manifest: string): string {
    const root = mkdtempSync(join(tmpdir(), "rove-pe-mod-"))
    writeFileSync(join(root, "rove-mod.toml"), manifest)
    return root
  }

  it("contributes nothing for a manifest whose engine id is rejected at parse time", () => {
    const home = registryLinking(modRoot(MANIFEST.replace('id = "aider"', 'id = "gemini"')))
    expect(loadModEngines(home)).toEqual([])
    expect(modEngineIds()).toEqual([])
  })

  it("warns and skips a catalog id that slips past the manifest check (drift guard)", () => {
    CONTRIB_ENGINES.drifted = {
      displayName: "Drifted",
      defaultCommand: ["drifted"],
      screenManifest: { rules: [] },
    }
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const home = registryLinking(modRoot(MANIFEST.replace('id = "aider"', 'id = "drifted"')))
      expect(loadModEngines(home)).toEqual([])
      expect(modEngineIds()).toEqual([])
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("`drifted`"))
    } finally {
      warn.mockRestore()
      Reflect.deleteProperty(CONTRIB_ENGINES, "drifted")
    }
  })

  it("reloadModEngines drops an engine disabled since the last load", () => {
    const root = modRoot(MANIFEST)
    const home = registryLinking(root)
    expect(loadModEngines(home)).toEqual(["aider"])
    saveModRegistry(
      {
        mods: [
          { id: "acme-engines", source: { kind: "link" }, root, enabled: false, version: "1.0.0", installedAt: 0 },
        ],
      },
      home,
    )
    expect(reloadModEngines(home)).toEqual([])
    expect(modEngineIds()).toEqual([])
  })
})
