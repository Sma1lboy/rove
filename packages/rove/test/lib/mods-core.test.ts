import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ModRegistryEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, describe, expect, it } from "vitest"

const NONE: ReadonlySet<string> = new Set()
import { modRowView, parseLastRun, setModEnabled } from "@sma1lboy/rove-client/lib/mods-core.ts"
import { clearModEngines, modEngineIds } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"

const NOW = Date.parse("2026-07-27T12:00:00.000Z")

const githubEntry: ModRegistryEntry = {
  id: "example.notify",
  source: { kind: "github", spec: "acme/rove-notify" },
  root: "/home/u/.rove/mods/example.notify/checkout",
  enabled: true,
  version: "0.1.0",
  installedAt: NOW,
}

const MANIFEST = `
id = "example.notify"
name = "Notify"
version = "0.1.0"
min_rove_version = "0.8.23"

[[actions]]
id = "test"
title = "Send a test notification"
command = ["sh", "notify.sh", "test"]

[[events]]
on = "agent.turn-complete"
command = ["sh", "notify.sh"]

[[events]]
on = "task.created"
command = ["sh", "notify.sh"]

[[settings]]
key = "ROVE_NOTIFY_SOUND"
label = "Sound"
type = "enum"
options = ["ping", "glass"]
default = "ping"
`

const runLine = (record: Record<string, unknown>) => `${JSON.stringify(record)}\n`

const ENGINE_ONLY_MANIFEST = `
id = "example.engine"
name = "Engine"
version = "0.1.0"
min_rove_version = "0.8.23"

[[engines]]
id = "aider"
name = "Aider"
command = ["aider"]
`

const PANE_ONLY_MANIFEST = `
id = "example.pane"
name = "Pane"
version = "0.1.0"
min_rove_version = "0.8.23"

[[panes]]
id = "board"
title = "Board"
command = ["sh", "board.sh"]
`

describe("parseLastRun", () => {
  it("returns the newest record, with ok only for a clean exit", () => {
    const text =
      runLine({ at: NOW - 1000, kind: "startup", label: "startup", exitCode: 0, durationMs: 5 }) +
      runLine({ at: NOW - 100, kind: "event", label: "agent.turn-complete", exitCode: 2, durationMs: 7 })
    expect(parseLastRun(text)).toEqual({
      at: NOW - 100,
      label: "agent.turn-complete",
      exitCode: 2,
      ok: false,
      running: false,
    })
  })

  it("reports a still-running hook as running, not as a failed exit", () => {
    const text =
      runLine({ at: NOW - 1000, kind: "event", label: "tool.post", exitCode: 0, durationMs: 5 }) +
      runLine({ at: NOW - 100, kind: "event", label: "tool.post", phase: "running", timeoutMs: 30_000 })
    expect(parseLastRun(text)).toMatchObject({ label: "tool.post", running: true, ok: false, exitCode: null })
  })

  it("marks a spawn failure as not-ok and keeps the message", () => {
    const run = parseLastRun(runLine({ at: NOW, kind: "event", label: "task.created", spawnError: "ENOENT sh" }))
    expect(run).toMatchObject({ ok: false, exitCode: null, spawnError: "ENOENT sh" })
  })

  it("skips a half-written trailing line and falls back to the last valid one", () => {
    const text = `${runLine({ at: NOW - 500, kind: "startup", label: "startup", exitCode: 0 })}{"at":17`
    expect(parseLastRun(text)?.label).toBe("startup")
  })

  it("is null for a missing or empty log", () => {
    expect(parseLastRun(null)).toBeNull()
    expect(parseLastRun("\n\n")).toBeNull()
  })
})

describe("modRowView", () => {
  it("counts what the manifest declares and labels a GitHub source", () => {
    const row = modRowView(NONE, githubEntry, MANIFEST, null)
    expect(row.updateAvailable).toBe(false)
    expect(modRowView(new Set(["example.notify"]), githubEntry, MANIFEST, null).updateAvailable).toBe(true)
    expect(row).toMatchObject({
      id: "example.notify",
      version: "0.1.0",
      enabled: true,
      linked: false,
      source: "acme/rove-notify",
      declares: { actions: 1, events: 2, panes: 0, pages: 0 },
      lastRun: null,
    })
  })

  it("reports null declares when the manifest is missing or unparsable", () => {
    expect(modRowView(NONE, githubEntry, null, null).declares).toBeNull()
    expect(modRowView(NONE, githubEntry, "id = 42", null).declares).toBeNull()
  })

  it("joins declared settings with their stored values, and has none without a manifest", () => {
    const stored = modRowView(NONE, githubEntry, MANIFEST, null, { ROVE_NOTIFY_SOUND: "glass" })
    expect(stored.settings).toEqual([
      {
        key: "ROVE_NOTIFY_SOUND",
        label: "Sound",
        type: "enum",
        options: ["ping", "glass"],
        defaultValue: "ping",
        value: "glass",
        defaulted: false,
      },
    ])
    expect(modRowView(NONE, githubEntry, MANIFEST, null).settings[0]).toMatchObject({
      value: "ping",
      defaulted: true,
    })
    expect(modRowView(NONE, githubEntry, null, null).settings).toEqual([])
  })

  it("shows a linked mod's working directory as its source", () => {
    const linked: ModRegistryEntry = {
      ...githubEntry,
      source: { kind: "link" },
      root: "/work/my-mod",
      enabled: false,
    }
    const row = modRowView(NONE, linked, MANIFEST, null)
    expect(row.linked).toBe(true)
    expect(row.source).toBe("/work/my-mod")
    expect(row.enabled).toBe(false)
  })

  it("counts declared engines in the declares summary", () => {
    expect(modRowView(NONE, githubEntry, MANIFEST, null).declares).toMatchObject({ engines: 0 })
    expect(modRowView(NONE, githubEntry, ENGINE_ONLY_MANIFEST, null).declares).toMatchObject({
      actions: 0,
      events: 0,
      panes: 0,
      engines: 1,
    })
  })

  it("flags a manifest whose platforms exclude this machine", () => {
    const token = process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux"
    const other = token === "macos" ? "linux" : "macos"
    const currentOnly = MANIFEST.replace('version = "0.1.0"', `version = "0.1.0"\nplatforms = ["${token}"]`)
    const otherOnly = MANIFEST.replace('version = "0.1.0"', `version = "0.1.0"\nplatforms = ["${other}"]`)
    expect(modRowView(NONE, githubEntry, currentOnly, null).platformOk).toBe(true)
    expect(modRowView(NONE, githubEntry, otherOnly, null).platformOk).toBe(false)
    expect(modRowView(NONE, githubEntry, MANIFEST, null).platformOk).toBe(true)
    expect(modRowView(NONE, githubEntry, null, null).platformOk).toBe(true)
  })

  it("distinguishes 'hooks declared, never matched' from 'quiet by design'", () => {
    expect(modRowView(NONE, githubEntry, MANIFEST, null).hooksDeclared).toBe(true)
    expect(modRowView(NONE, githubEntry, ENGINE_ONLY_MANIFEST, null).hooksDeclared).toBe(false)
    expect(modRowView(NONE, githubEntry, PANE_ONLY_MANIFEST, null).hooksDeclared).toBe(false)
    expect(modRowView(NONE, githubEntry, null, null).hooksDeclared).toBe(false)
  })
})

describe("setModEnabled", () => {
  afterEach(() => clearModEngines())

  it("re-reads mod engines so a Settings toggle is live without a restart", () => {
    const root = mkdtempSync(join(tmpdir(), "rove-pc-mod-"))
    writeFileSync(join(root, "rove-mod.toml"), ENGINE_ONLY_MANIFEST)
    const home = mkdtempSync(join(tmpdir(), "rove-pc-home-"))
    saveModRegistry(
      {
        mods: [
          { id: "example.engine", source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 0 },
        ],
      },
      home,
    )
    setModEnabled("example.engine", false, home)
    expect(modEngineIds()).toEqual([])
    setModEnabled("example.engine", true, home)
    expect(modEngineIds()).toEqual(["aider"])
  })
})
