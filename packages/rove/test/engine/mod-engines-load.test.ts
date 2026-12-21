import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { clearModEngines } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { loadModEngines } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, describe, expect, it } from "vitest"

const dirs: string[] = []
function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const savedHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  clearModEngines()
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function homeWith(mods: { id: string; root: string; enabled?: boolean }[]): string {
  const home = tmp("rove-engines-home-")
  mkdirSync(join(home, ".rove"), { recursive: true })
  saveModRegistry(
    {
      mods: mods.map((p) => ({
        id: p.id,
        source: { kind: "link" as const },
        root: p.root,
        enabled: p.enabled ?? true,
        version: "1.0.0",
        installedAt: 1,
      })),
    },
    home,
  )
  process.env.ROVE_HOME_DIR = home
  return home
}

function modRoot(manifest: string): string {
  const root = tmp("rove-engines-mod-")
  writeFileSync(join(root, "rove-mod.toml"), manifest)
  return root
}

const MANIFEST = `
id = "acme.engines"
name = "Acme"
version = "1.0.0"
min_rove_version = "0.8.0"

[[engines]]
id = "aider"
name = "Aider"
command = ["aider"]

[engines.identity]
short_name = "Aid"
input_placeholder = "Ask Aider anything…"

[[engines.rules]]
state = "working"
any = ["ctrl-c to interrupt"]
`

describe("loadModEngines", () => {
  it("registers enabled mods' engines, ignoring retired identity keys", () => {
    homeWith([{ id: "acme.engines", root: modRoot(MANIFEST) }])
    expect(loadModEngines()).toEqual(["aider"])
    const entry = engineEntry("aider")
    expect(entry.displayName).toBe("Aider")
    expect(entry.identity).toEqual({ shortName: "Aid" })
  })

  it("shortName falls back to the engine name when identity is absent", () => {
    const bare = MANIFEST.replace(/\[engines\.identity\][^\[]*/, "")
    homeWith([{ id: "acme.engines", root: modRoot(bare) }])
    expect(loadModEngines()).toEqual(["aider"])
    expect(engineEntry("aider").identity).toEqual({ shortName: "Aider" })
  })

  it("skips disabled mods and unreadable manifests without throwing", () => {
    const broken = tmp("rove-engines-broken-")
    homeWith([
      { id: "off.mod", root: modRoot(MANIFEST), enabled: false },
      { id: "broken.mod", root: broken },
    ])
    expect(loadModEngines()).toEqual([])
  })

  it("carries first_message_delivery from the manifest to the registry entry", () => {
    const paste = MANIFEST.replace('command = ["aider"]', 'command = ["aider"]\nfirst_message_delivery = "paste"')
    homeWith([{ id: "acme.engines", root: modRoot(paste) }])
    expect(loadModEngines()).toEqual(["aider"])
    expect(engineEntry("aider").firstMessageDelivery).toBe("paste")
  })

  it("turns model_flag and models_command into the registry's model methods", async () => {
    const bin = tmp("rove-engines-bin-")
    writeFileSync(join(bin, "aider-models"), "#!/bin/sh\nprintf 'gpt-x\\tGPT X\\n'\n", { mode: 0o755 })
    const withModels = MANIFEST.replace(
      'command = ["aider"]',
      `command = ["aider"]\nmodel_flag = "--model"\nmodels_command = ["${join(bin, "aider-models")}"]`,
    )
    homeWith([{ id: "acme.engines", root: modRoot(withModels) }])
    expect(loadModEngines()).toEqual(["aider"])
    const entry = engineEntry("aider")
    expect(entry.modelArgv?.(["aider"], "gpt-x")).toEqual(["aider", "--model", "gpt-x"])
    expect(await entry.listModels?.()).toEqual([{ id: "gpt-x", label: "GPT X" }])
  })
})
