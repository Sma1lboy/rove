import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { modConfigDir, modLogPath, modRegistryPath, modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { ModRuntime } from "@sma1lboy/rove-daemon/mods/runtime.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { linkMod } from "../../src/cli/mod/mod-install.ts"

const dirs: string[] = []
function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mode(path: string): number {
  return statSync(path).mode & 0o777
}

async function waitFor(predicate: () => boolean, ms = 5_000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > ms) throw new Error("timed out")
    await new Promise((r) => setTimeout(r, 25))
  }
}

const LEAKY = `
id = "example.leaky"
name = "Leaky"
version = "0.1.0"
min_rove_version = "0.1.0"

[[startup]]
command = ["sh", "-c", "echo sk-live-abc123 >&2; exit 1"]
`

function installMod(home: string, root: string, manifest: string, id: string): void {
  writeFileSync(join(root, "rove-mod.toml"), manifest)
  mkdirSync(join(home, ".rove"), { recursive: true })
  saveModRegistry(
    { mods: [{ id, source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 1 }] },
    home,
  )
}

describe("mod subsystem files are owner-only", () => {
  it("writes mods.json as 0600", () => {
    const home = tmp("rove-pmode-reg-")
    mkdirSync(join(home, ".rove"), { recursive: true })
    saveModRegistry({ mods: [] }, home)
    expect(mode(modRegistryPath(home))).toBe(0o600)
  })

  it("creates config/state 0700 when the CLI registers the mod first", () => {
    const home = tmp("rove-pmode-link-")
    const root = tmp("rove-pmode-link-root-")
    writeFileSync(join(root, "rove-mod.toml"), LEAKY)
    vi.stubEnv("ROVE_HOME_DIR", home)
    linkMod(root)
    expect(mode(modConfigDir("example.leaky", home))).toBe(0o700)
    expect(mode(modStateDir("example.leaky", home))).toBe(0o700)
  })

  it("writes the captured-output log as 0600 in 0700 config/state dirs", async () => {
    const home = tmp("rove-pmode-log-")
    const root = tmp("rove-pmode-root-")
    installMod(home, root, LEAKY, "example.leaky")
    const host = new ModRuntime({ homeDir: home, socketPath: "/tmp/fake.sock", binPath: "rove-test-bin" })
    const logPath = modLogPath("example.leaky", home)
    host.start()
    try {
      await waitFor(() => {
        try {
          return readFileSync(logPath, "utf8").includes("sk-live-abc123")
        } catch {
          return false
        }
      })
      expect(readFileSync(logPath, "utf8")).toContain("sk-live-abc123")
      expect(mode(logPath)).toBe(0o600)
      expect(mode(modConfigDir("example.leaky", home))).toBe(0o700)
      expect(mode(modStateDir("example.leaky", home))).toBe(0o700)
    } finally {
      await host.stop()
    }
  })
})

describe("the mod log is size-capped", () => {
  it("rotates an oversized log to .old instead of growing forever", async () => {
    const home = tmp("rove-pmode-rot-")
    const root = tmp("rove-pmode-rot-root-")
    installMod(home, root, LEAKY, "example.leaky")
    const logPath = modLogPath("example.leaky", home)
    mkdirSync(modConfigDir("example.leaky", home), { recursive: true })
    appendFileSync(logPath, `${"x".repeat(5 * 1024 * 1024)}\n`)

    const host = new ModRuntime({ homeDir: home, socketPath: "/tmp/fake.sock", binPath: "rove-test-bin" })
    host.start()
    try {
      await waitFor(() => {
        try {
          return statSync(logPath).size < 1024 * 1024
        } catch {
          return false
        }
      })
      expect(statSync(logPath).size).toBeLessThan(1024 * 1024)
      expect(readFileSync(logPath, "utf8")).toContain('"kind":"startup"')
      expect(statSync(`${logPath}.old`).size).toBeGreaterThan(4 * 1024 * 1024)
    } finally {
      await host.stop()
    }
  })
})
