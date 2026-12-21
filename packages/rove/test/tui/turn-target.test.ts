import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { foregroundEngineIn, parsePsSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { describe, expect, it } from "vitest"
import { targetFor } from "../../src/tui/workspace/turn-target"

const engineTab = (over: Partial<TerminalTab> = {}): TerminalTab =>
  ({ kind: "engine", id: "tab-1", title: null, ordinal: 1, ...over }) as TerminalTab
const shellTab = (over: Partial<TerminalTab> = {}): TerminalTab =>
  ({ kind: "command", id: "tab-2", title: null, ordinal: 2, ...over }) as TerminalTab

describe("targetFor", () => {
  it("live engine wins — even over an engine tab's different pin", () => {
    const tab = engineTab({ vendor: "codex" })
    expect(targetFor("t", tab, "claude", () => "claude")).toEqual({ vendor: "claude", key: "t::tab-1" })
  })

  it("pin covers the spawn window (probe can't look yet)", () => {
    const tab = engineTab({ vendor: "codex" })
    expect(targetFor("t", tab, "claude", () => undefined)).toEqual({ vendor: "codex", key: "t::tab-1" })
    expect(targetFor("t", engineTab(), "claude", () => undefined)).toEqual({ vendor: "claude", key: "t::tab-1" })
  })

  it("a confirmed bare shell detaches the detector — engine-born or not", () => {
    expect(targetFor("t", engineTab({ vendor: "codex" }), "claude", () => null)).toBeNull()
    expect(targetFor("t", shellTab(), "claude", () => null)).toBeNull()
  })

  it("a shell tab attaches only on a live engine", () => {
    expect(targetFor("t", shellTab(), "claude", () => "claude")).toEqual({ vendor: "claude", key: "t::tab-2" })
    expect(targetFor("t", shellTab(), "claude", () => undefined)).toBeNull()
  })
})

describe("targetFor over the real foreground walk", () => {
  const rows = parsePsSnapshot(`
100 1 /bin/zsh -l
101 100 /usr/local/bin/opencode
200 1 /bin/zsh -l
`)
  const pids: Record<string, number> = { "t-oc::tab-1": 100, "t-oc::tab-2": 200 }
  const vendorOf = (key: string) => foregroundEngineIn(rows, pids[key] ?? 0)?.vendor ?? null

  it("attaches a detector to a live contrib engine, and reaches its screen manifest", () => {
    const target = targetFor("t-oc", engineTab({ vendor: "opencode" }), "opencode", vendorOf)
    expect(target).toEqual({ vendor: "opencode", key: "t-oc::tab-1" })
    expect(engineEntry(target?.vendor ?? "").screenManifest?.rules.length).toBeGreaterThan(0)
  })

  it("still detaches for a contrib tab whose engine really did quit", () => {
    const tab = engineTab({ id: "tab-2", vendor: "opencode" })
    expect(targetFor("t-oc", tab, "opencode", vendorOf)).toBeNull()
  })
})
