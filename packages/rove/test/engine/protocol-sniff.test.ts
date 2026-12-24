import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  protocolUpgradeFromLiveSession,
  protocolWriteBackFromLiveSession,
  sniffProtocolFromSessions,
  sniffProtocolFromTitle,
} from "@sma1lboy/rove-core/engine/core/protocol-sniff.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { BUILTIN_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("sniffProtocolFromTitle", () => {
  it("names the vendor whose status glyph is UNIQUE to it", () => {
    expect(sniffProtocolFromTitle("✳ refactoring the parser")).toBe("claude")
  })

  it("keeps the built-in vocabularies disjoint — the property the sniff rests on", () => {
    const glyphs = BUILTIN_VENDORS.flatMap((vendor) => engineEntry(vendor).terminalTitle?.statusPrefixes ?? [])
    expect(glyphs.filter((glyph, i) => glyphs.indexOf(glyph) !== i)).toEqual([])
  })

  it("stays silent on an undecorated title", () => {
    expect(sniffProtocolFromTitle("bash")).toBeNull()
    expect(sniffProtocolFromTitle("")).toBeNull()
    expect(sniffProtocolFromTitle(null)).toBeNull()
    expect(sniffProtocolFromTitle(undefined)).toBeNull()
  })

  it("treats a title that is ONLY the glyph as a name, not a status", () => {
    expect(sniffProtocolFromTitle("✳")).toBeNull()
  })
})

describe("sniffProtocolFromSessions", () => {
  it("stays silent for a directory no engine has ever written a session for", async () => {
    expect(await sniffProtocolFromSessions("/nonexistent/worktree-that-no-engine-touched")).toBeNull()
  })
})

describe("protocolUpgradeFromLiveSession", () => {
  let home: string
  let originalHome: string | undefined

  function writeState(state: Record<string, unknown>): void {
    const dir = join(home, ".config", "rove")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "state.json"), JSON.stringify(state), "utf8")
  }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-protocol-sniff-"))
    originalHome = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = home
    writeState({})
  })

  afterEach(() => {
    if (originalHome === undefined) {
      // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
      delete process.env.ROVE_HOME_DIR
    } else process.env.ROVE_HOME_DIR = originalHome
    rmSync(home, { recursive: true, force: true })
  })

  it("refuses when the record already names a built-in protocol", () => {
    expect(
      protocolUpgradeFromLiveSession(
        { vendor: "codex", command: "my-wrapper.sh" },
        { walkVendor: "claude", title: "✳ x" },
      ),
    ).toBeNull()
  })

  it("refuses a record with no pinned command — those LAUNCH from `vendor`", () => {
    expect(protocolUpgradeFromLiveSession({ vendor: "my-preset" }, { walkVendor: "claude", title: "✳ x" })).toBeNull()
  })

  it("refuses when tier (a) can already name the command", () => {
    expect(
      protocolUpgradeFromLiveSession({ vendor: "claude", command: "claude" }, { walkVendor: "codex", title: "⠹ x" }),
    ).toBeNull()
  })

  it("refuses when the command is a preset with a DECLARED protocol", () => {
    writeState({ customEngineIds: ["aider"], "engineCommand.aider": "aider", "engineProtocol.aider": "claude" })
    expect(
      protocolUpgradeFromLiveSession({ vendor: "claude", command: "aider" }, { walkVendor: "codex", title: "⠹ x" }),
    ).toBeNull()
  })
})

describe("protocolWriteBackFromLiveSession", () => {
  let home: string
  let originalHome: string | undefined

  function writeState(state: Record<string, unknown>): void {
    const dir = join(home, ".config", "rove")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "state.json"), JSON.stringify(state), "utf8")
  }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-protocol-writeback-"))
    originalHome = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = home
    writeState({})
  })

  afterEach(() => {
    if (originalHome === undefined) {
      // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
      delete process.env.ROVE_HOME_DIR
    } else process.env.ROVE_HOME_DIR = originalHome
    rmSync(home, { recursive: true, force: true })
  })

  const registered = ["wrap"]

  it("names a registered wrapper preset from the built-in the walk found", () => {
    expect(
      protocolWriteBackFromLiveSession({ vendor: "wrap" }, { walkVendor: "claude", title: "zsh" }, registered),
    ).toEqual({ id: "wrap", protocol: "claude" })
  })

  it("refuses a preset that already declares its protocol", () => {
    writeState({ customEngineIds: registered, "engineProtocol.wrap": "codex" })
    expect(
      protocolWriteBackFromLiveSession({ vendor: "wrap" }, { walkVendor: "claude", title: "✳ x" }, registered),
    ).toBeNull()
  })

  it("refuses a built-in, which IS its own protocol", () => {
    expect(
      protocolWriteBackFromLiveSession({ vendor: "claude" }, { walkVendor: "codex", title: "⠹ x" }, registered),
    ).toBeNull()
  })

  it("refuses an id that is not a registered preset — the durability bar", () => {
    expect(
      protocolWriteBackFromLiveSession({ vendor: "one-off" }, { walkVendor: "claude", title: "✳ x" }, registered),
    ).toBeNull()
  })

  it("refuses a title glyph — this key outlives the session, so only the walk counts", () => {
    expect(
      protocolWriteBackFromLiveSession({ vendor: "wrap" }, { walkVendor: null, title: "✳ refactoring" }, registered),
    ).toBeNull()
  })
})
