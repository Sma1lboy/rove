import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { modConfigDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { findFileHandler, readModSettings, writeModSettings } from "@sma1lboy/rove-daemon/mods/settings-env.ts"
import { afterEach, describe, expect, it } from "vitest"

const dirs: string[] = []
function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("mod settings env store", () => {
  it("round-trips values, preserves unrelated lines, removes on empty", () => {
    const home = tmp("rove-senv-")
    mkdirSync(modConfigDir("p", home), { recursive: true })
    writeFileSync(join(modConfigDir("p", home), ".env"), "# keep me\nOTHER=x\nK_MODE=old\n")
    writeModSettings("p", { K_MODE: "ascii", K_FPS: "24" }, home)
    expect(readModSettings("p", home)).toEqual({ OTHER: "x", K_MODE: "ascii", K_FPS: "24" })
    expect(readFileSync(join(modConfigDir("p", home), ".env"), "utf8")).toContain("# keep me")
    writeModSettings("p", { K_FPS: "" }, home)
    expect(readModSettings("p", home)).toEqual({ OTHER: "x", K_MODE: "ascii" })
  })
})

describe("findFileHandler", () => {
  it("routes matching files to the first enabled mod's action", () => {
    const home = tmp("rove-fh-home-")
    const root = tmp("rove-fh-root-")
    writeFileSync(
      join(root, "rove-mod.toml"),
      'id = "v"\nname = "V"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\n[[actions]]\nid = "open"\ntitle = "O"\ncommand = ["true"]\n[[file_handlers]]\npattern = "\\\\.(mp4|mov)$"\naction = "open"',
    )
    mkdirSync(join(home, ".rove"), { recursive: true })
    saveModRegistry(
      { mods: [{ id: "v", source: { kind: "link" }, root, enabled: true, version: "1", installedAt: 1 }] },
      home,
    )
    expect(findFileHandler("clip.MP4", home)).toEqual({ qualifiedAction: "v.open" })
    expect(findFileHandler("notes.md", home)).toBeNull()
  })
})
