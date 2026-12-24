import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, expect, it, vi } from "vitest"
import { updateMods } from "../../src/cli/mod/mod-update.ts"

const root = mkdtempSync(join(tmpdir(), "rove-mod-offline-"))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it.skipIf(process.platform === "win32")(
  "mod update --all does not call mods up to date when GitHub is unreachable",
  async () => {
    vi.stubEnv("ROVE_HOME_DIR", root)
    vi.stubEnv("PATH", `${root}:/usr/bin:/bin`)
    writeFileSync(join(root, "git"), "#!/bin/sh\nexit 128\n")
    chmodSync(join(root, "git"), 0o755)
    const source = { kind: "github", spec: "acme/demo" } as const
    saveModRegistry(
      { mods: [{ id: "acme.demo", source, root, enabled: true, version: "1.0.0", installedAt: 1 }] },
      root,
    )
    const said = vi.spyOn(console, "log").mockImplementation(() => {})
    await expect(updateMods([], { all: true, yes: true })).rejects.toThrow(/could not reach GitHub to check acme\.demo/)
    expect(said.mock.calls.flat().join("\n")).not.toContain("up to date")
  },
)
