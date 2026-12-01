import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pluginLogPath } from "@sma1lboy/rove-daemon/plugins/plugin-paths"
import { savePluginRegistry } from "@sma1lboy/rove-daemon/plugins/registry"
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

async function waitFor(predicate: () => boolean, ms = 5_000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > ms) throw new Error("timed out")
    await new Promise((r) => setTimeout(r, 25))
  }
}

const MANIFEST = `
id = "example.probe"
name = "Probe"
version = "0.1.0"
min_rove_version = "0.1.0"

[[startup]]
command = ["sh", "-c", "printf %s \\"$ROVE_PLUGIN_EVENT\\" > started.txt"]

[[events]]
on = "task.created"
command = ["sh", "-c", "printf %s \\"$ROVE_PLUGIN_EVENT:$ROVE_PLUGIN_ID:$ROVE_BIN_PATH\\" > event.txt"]
`

function snapshotEvent(ids: string[]) {
  const tasks = ids.map((id) => ({
    id,
    title: id,
    repo: "/r",
    branch: "b",
    worktreePath: "/w",
    kind: "task",
    status: "active",
    pinned: false,
    createdAt: "x",
    updatedAt: "x",
  }))
  return { channel: "task.snapshot", payload: { tasks } } as never
}

describe("PluginHost", () => {
  it("runs startup hooks and fires event hooks with the env contract", async () => {
    const home = tmp("rove-plugin-home-")
    const root = tmp("rove-plugin-root-")
    writeFileSync(join(root, "rove-plugin.toml"), MANIFEST)
    mkdirSync(join(home, ".rove"), { recursive: true })
    savePluginRegistry(
      {
        plugins: [
          { id: "example.probe", source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 1 },
        ],
      },
      home,
    )

    const host = new PluginHost({ homeDir: home, socketPath: "/tmp/fake.sock", binPath: "rove-test-bin" })
    const read = (name: string): string => {
      try {
        return readFileSync(join(root, name), "utf8")
      } catch {
        return ""
      }
    }
    host.start()
    try {
      await waitFor(() => read("started.txt") === "startup")

      host.handleChannel(snapshotEvent(["a"]))
      host.handleChannel(snapshotEvent(["a", "b"]))
      await waitFor(() => read("event.txt") === "task.created:example.probe:rove-test-bin")

      const logLines = () => {
        try {
          return readFileSync(pluginLogPath("example.probe", home), "utf8").trimEnd().split("\n")
        } catch {
          return []
        }
      }
      await waitFor(() => logLines().length >= 2)
      expect(JSON.parse(logLines()[0] as string)).toMatchObject({ exitCode: 0 })
    } finally {
      await host.stop()
    }
  })

  it("runs [[shutdown]] hooks on stop and fires plugin.enabled on a registry reload", async () => {
    const home = tmp("rove-plugin-home-")
    const root = tmp("rove-plugin-root-")
    writeFileSync(
      join(root, "rove-plugin.toml"),
      `
id = "example.life"
name = "Life"
version = "0.1.0"
min_rove_version = "0.1.0"

[[shutdown]]
command = ["sh", "-c", "printf %s \\"$ROVE_PLUGIN_EVENT\\" > stopped.txt"]

[[events]]
on = "plugin.enabled"
command = ["sh", "-c", "printf %s \\"$ROVE_PLUGIN_EVENT\\" > enabled.txt"]
`,
    )
    mkdirSync(join(home, ".rove"), { recursive: true })
    savePluginRegistry({ plugins: [] }, home)
    const host = new PluginHost({ homeDir: home, socketPath: "/tmp/fake.sock", binPath: "rove" })
    const read = (name: string): string => {
      try {
        return readFileSync(join(root, name), "utf8")
      } catch {
        return ""
      }
    }
    host.start()
    try {
      savePluginRegistry(
        {
          plugins: [
            { id: "example.life", source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 1 },
          ],
        },
        home,
      )
      await waitFor(() => read("enabled.txt") === "plugin.enabled")
    } finally {
      await host.stop()
    }
    expect(read("stopped.txt")).toBe("shutdown")
  })

  it("skips disabled plugins and unreadable manifests without crashing", async () => {
    const home = tmp("rove-plugin-home-")
    mkdirSync(join(home, ".rove"), { recursive: true })
    savePluginRegistry(
      {
        plugins: [
          { id: "off", source: { kind: "link" }, root: "/nope", enabled: false, version: "0", installedAt: 1 },
          { id: "broken", source: { kind: "link" }, root: "/missing", enabled: true, version: "0", installedAt: 1 },
        ],
      },
      home,
    )
    const lines: string[] = []
    const host = new PluginHost({
      homeDir: home,
      socketPath: "/tmp/fake.sock",
      binPath: "rove",
      log: (l) => lines.push(l),
    })
    host.start()
    host.handleChannel(snapshotEvent(["a"]))
    await host.stop()
    expect(lines.some((l) => l.includes("broken"))).toBe(true)
  })
})
