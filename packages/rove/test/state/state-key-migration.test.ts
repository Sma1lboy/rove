import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { readAutoRoutingTable } from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import { getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { migrateRenamedStateKeys } from "../../src/state/state-key-migration.ts"

let tmpHome: string
let originalHome: string | undefined

function statePath(): string {
  return path.join(tmpHome, ".config", "rove", "state.json")
}

function writeDisk(blob: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(statePath()), { recursive: true })
  fs.writeFileSync(statePath(), JSON.stringify(blob), "utf8")
}

function readDisk(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(statePath(), "utf8")) as Record<string, unknown>
}

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-key-migration-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
})

afterEach(() => {
  // biome-ignore lint/performance/noDelete: env cleanup must fully unset when the var was unset before the test (assigning undefined leaves it as the string "undefined"). Same pattern as test/state/store.test.ts.
  if (originalHome === undefined) delete process.env.ROVE_HOME_DIR
  else process.env.ROVE_HOME_DIR = originalHome
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

describe("migrateRenamedStateKeys", () => {
  it("moves every autoEffort.* key to autoRouting.* and removes the old name", () => {
    writeDisk({
      "autoEffort.deep.engine": "codex",
      "autoEffort.deep.effort": "xhigh",
      "autoEffort.swift.model": "haiku",
    })
    expect(migrateRenamedStateKeys()).toEqual({ moved: 3, superseded: 0 })
    expect(readDisk()).toEqual({
      "autoRouting.deep.engine": "codex",
      "autoRouting.deep.effort": "xhigh",
      "autoRouting.swift.model": "haiku",
    })
  })

  it("leaves every other key exactly as it found it", () => {
    writeDisk({ savedRepos: ["/repo/a"], "autoEffort.deep.engine": "codex", theme: "gruvbox" })
    migrateRenamedStateKeys()
    expect(readDisk()).toEqual({ savedRepos: ["/repo/a"], "autoRouting.deep.engine": "codex", theme: "gruvbox" })
  })

  it("does not write at all when there is nothing to move", () => {
    writeDisk({ "autoRouting.deep.engine": "codex" })
    const before = fs.statSync(statePath()).mtimeMs
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 0 })
    expect(fs.statSync(statePath()).mtimeMs).toBe(before)
  })

  it("survives a missing state file", () => {
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 0 })
    expect(fs.existsSync(statePath())).toBe(false)
  })

  it("leaves a file that is not JSON exactly where it is", () => {
    fs.mkdirSync(path.dirname(statePath()), { recursive: true })
    fs.writeFileSync(statePath(), "legacy prefs", "utf8")
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 0 })
    expect(fs.readFileSync(statePath(), "utf8")).toBe("legacy prefs")
    expect(fs.readdirSync(path.dirname(statePath()))).toEqual(["state.json"])
  })

  it("leaves an unparseable file alone even when it mentions the old prefix", () => {
    fs.mkdirSync(path.dirname(statePath()), { recursive: true })
    const broken = '{"autoEffort.deep.engine": "codex",}'
    fs.writeFileSync(statePath(), broken, "utf8")
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 0 })
    expect(fs.readFileSync(statePath(), "utf8")).toBe(broken)
    expect(fs.readdirSync(path.dirname(statePath()))).toEqual(["state.json"])
  })

  it("takes no action on a value that merely mentions the old prefix", () => {
    writeDisk({ "engineCommand.claude": 'claude --note "autoEffort.deep.engine"' })
    const before = fs.statSync(statePath()).mtimeMs
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 0 })
    expect(fs.statSync(statePath()).mtimeMs).toBe(before)
  })

  it("is idempotent — a second launch finds nothing left to do", () => {
    writeDisk({ "autoEffort.deep.engine": "codex" })
    expect(migrateRenamedStateKeys()).toEqual({ moved: 1, superseded: 0 })
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 0 })
    expect(readDisk()).toEqual({ "autoRouting.deep.engine": "codex" })
  })

  it("keeps the NEW name when both exist, and still drops the stale twin", () => {
    writeDisk({ "autoEffort.deep.engine": "claude", "autoRouting.deep.engine": "codex" })
    expect(migrateRenamedStateKeys()).toEqual({ moved: 0, superseded: 1 })
    expect(readDisk()).toEqual({ "autoRouting.deep.engine": "codex" })
  })

  it("keeps a configured table CONFIGURED across the rename", () => {
    writeDisk({ "autoEffort.deep.engine": "codex", "autoEffort.deep.effort": "xhigh" })
    migrateRenamedStateKeys()
    expect(readAutoRoutingTable(getPersistedString)?.deep).toEqual({
      engine: "codex",
      model: "fable",
      effort: "xhigh",
    })
  })

  it("carries the OFF switch too — a blanked engine still means off", () => {
    writeDisk({ "autoEffort.standard.engine": "" })
    migrateRenamedStateKeys()
    expect(readAutoRoutingTable(getPersistedString)).toBeNull()
  })
})
