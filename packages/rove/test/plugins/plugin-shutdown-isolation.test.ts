import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pluginConfigDir, pluginLogPath } from "@sma1lboy/rove-daemon/plugins/plugin-paths"
import { type PluginRegistryEntry, savePluginRegistry } from "@sma1lboy/rove-daemon/plugins/registry"
import { PluginHost } from "@sma1lboy/rove-daemon/plugins/runtime"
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

const NUL_ESCAPE = "\\u0000"

function manifest(id: string, section: string, hook: string): string {
  return [`id = "${id}"`, `name = "${id}"`, 'version = "0.1.0"', 'min_rove_version = "0.1.0"', "", section, hook].join(
    "\n",
  )
}

function healthyShutdown(markerPath: string): string {
  return manifest("example.healthy", "[[shutdown]]", `command = ["sh", "-c", "echo done > '${markerPath}'"]`)
}

function install(home: string, plugins: readonly (readonly [string, string])[]): void {
  mkdirSync(join(home, ".rove"), { recursive: true })
  const entries: PluginRegistryEntry[] = []
  for (const [id, text] of plugins) {
    const root = tmp(`rove-shutdown-root-${id.replace(/\W/g, "-")}-`)
    writeFileSync(join(root, "rove-plugin.toml"), text)
    entries.push({ id, source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 1 })
  }
  savePluginRegistry({ plugins: entries }, home)
}

function host(home: string, log?: (line: string) => void): PluginHost {
  return new PluginHost({
    homeDir: home,
    socketPath: join(home, "fake.sock"),
    binPath: "rove-test-bin",
    ...(log ? { log } : {}),
  })
}

function records(home: string, id: string): Record<string, unknown>[] {
  try {
    return readFileSync(pluginLogPath(id, home), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  } catch {
    return []
  }
}

async function waitFor(predicate: () => boolean, ms = 5_000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > ms) throw new Error("timed out")
    await new Promise((r) => setTimeout(r, 25))
  }
}

describe("one plugin's failure does not abandon another plugin's shutdown hook", () => {
  it("records a spawnError when the hook's config dir is occupied by a file", async () => {
    const home = tmp("rove-shutdown-dir-")
    const marker = join(tmp("rove-shutdown-marker-"), "healthy")
    install(home, [
      ["example.broken", manifest("example.broken", "[[shutdown]]", 'command = ["sh", "-c", "true"]')],
      ["example.healthy", healthyShutdown(marker)],
    ])
    mkdirSync(join(home, ".rove", "plugins", "example.broken"), { recursive: true })
    writeFileSync(pluginConfigDir("example.broken", home), "not a directory")

    const h = host(home)
    h.start()
    await h.stop()

    const broken = records(home, "example.broken")
    expect(broken.filter((r) => typeof r.spawnError === "string")).toHaveLength(1)
    expect(String(broken[0]?.spawnError)).toMatch(/EEXIST|ENOTDIR|EACCES|ENOSPC/)
    expect(readFileSync(marker, "utf8").trim()).toBe("done")
    expect(records(home, "example.healthy").some((r) => r.exitCode === 0)).toBe(true)
  })

  it("survives a manifest whose argv cannot be spawned at all", async () => {
    const home = tmp("rove-shutdown-nul-")
    const marker = join(tmp("rove-shutdown-marker2-"), "healthy")
    install(home, [
      ["example.broken", manifest("example.broken", "[[shutdown]]", `command = ["ec${NUL_ESCAPE}ho", "bye"]`)],
      ["example.healthy", healthyShutdown(marker)],
    ])

    const h = host(home)
    h.start()
    await expect(h.stop()).resolves.toBeUndefined()

    expect(readFileSync(marker, "utf8").trim()).toBe("done")
    expect(records(home, "example.healthy").some((r) => r.exitCode === 0)).toBe(true)
  })

  it("logs an unspawnable event hook instead of leaving an unhandled rejection", async () => {
    const home = tmp("rove-event-nul-")
    install(home, [
      [
        "example.broken",
        manifest("example.broken", "[[events]]", `on = "task.opened"\ncommand = ["ec${NUL_ESCAPE}ho"]`),
      ],
    ])
    const lines: string[] = []
    const h = host(home, (line) => lines.push(line))
    h.start()
    try {
      h.handleUiReport({ kind: "task.opened", taskId: "t1" })
      await waitFor(() => lines.some((l) => l.startsWith("plugin example.broken task.opened:")))
    } finally {
      await h.stop()
    }
    expect(lines.some((l) => l.includes("ERR_INVALID_ARG_VALUE"))).toBe(true)
  })
})
