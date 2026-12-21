import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
let originalHome: string | undefined

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-wrapped-preset-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, "state.json"),
    JSON.stringify({
      customEngineIds: ["claudecpa"],
      "engineCommand.claudecpa": "claude",
      "engineProtocol.claudecpa": "claude",
    }),
    "utf8",
  )
})

afterEach(() => {
  if (originalHome === undefined) {
    // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
    delete process.env.ROVE_HOME_DIR
  } else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
})

describe("a wrapped preset resolves the protocol's adapter, not the empty custom entry", () => {
  it("has an empty entry under its own id — the trap every read below fell into", () => {
    const raw = engineEntry("claudecpa")
    expect(raw.builtin).toBe(false)
    expect(raw.history.readUsageSnapshot).toBeUndefined()
    expect(raw.screenManifest).toBeUndefined()
    expect(raw.terminalTitle).toBeUndefined()
    expect(raw.readTurns).toBeUndefined()
  })

  it("reads context/token usage through claude's history reader", () => {
    expect(protocolEntry("claudecpa").history.readUsageSnapshot).toBe(engineEntry("claude").history.readUsageSnapshot)
  })

  it("resolves claude's turn detector and session identity", () => {
    expect(sessionProtocol("claudecpa")).toBe("claude")
    expect(protocolEntry("claudecpa").sessionIdentity).toBe(engineEntry("claude").sessionIdentity)
  })

  it("leaves an unregistered id generic rather than guessing claude", () => {
    expect(sessionProtocol("mystery-engine")).toBe("mystery-engine")
  })
})

describe("daemonRuntime keys its engine reads on the protocol", () => {
  it("reads the OSC title turn hint claude's glyphs imply", async () => {
    const { daemonRuntime } = await import("../../src/core/daemon-runtime.ts")
    const working = "⠹ Claude"
    expect(daemonRuntime.titleTurnHint("claudecpa", working)).toBe(daemonRuntime.titleTurnHint("claude", working))
    expect(daemonRuntime.titleTurnHint("claudecpa", working)).not.toBeNull()
  })

  it("builds claude's turn detector for a wrapped preset", async () => {
    const { daemonRuntime } = await import("../../src/core/daemon-runtime.ts")
    expect(daemonRuntime.createEngineTurnDetector("claudecpa").constructor).toBe(
      daemonRuntime.createEngineTurnDetector("claude").constructor,
    )
  })
})
