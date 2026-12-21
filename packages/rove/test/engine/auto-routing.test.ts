import {
  DEFAULT_AUTO_ROUTING,
  autoRoutingKey,
  describeTierBlock,
  readAutoRoutingTable,
  tierBlock,
} from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import { describe, expect, it } from "vitest"

const from = (state: Record<string, unknown>) => (key: string) => state[key]

describe("readAutoRoutingTable", () => {
  it("is the shipped table when nothing is persisted", () => {
    expect(readAutoRoutingTable(from({}))).toEqual(DEFAULT_AUTO_ROUTING)
  })

  it("overlays persisted fields per tier, and an empty model/effort means none", () => {
    const table = readAutoRoutingTable(
      from({
        [autoRoutingKey("deep", "engine")]: "codex",
        [autoRoutingKey("deep", "effort")]: "xhigh",
        [autoRoutingKey("deep", "model")]: "",
      }),
    )
    expect(table?.deep).toEqual({ engine: "codex", effort: "xhigh" })
    expect(table?.swift).toEqual(DEFAULT_AUTO_ROUTING.swift)
  })

  it("is unconfigured (null) when any tier's engine is blanked — never guessed", () => {
    expect(readAutoRoutingTable(from({ [autoRoutingKey("standard", "engine")]: "" }))).toBeNull()
  })
})

describe("tierBlock", () => {
  const deps = (over: Partial<Parameters<typeof tierBlock>[1]> = {}) => ({
    engineIds: new Set(["claude", "codex", "copilot"]),
    accountKind: () => null,
    ...over,
  })

  it("passes a target whose engine is listed, login unknown, and fields its engine carries", () => {
    expect(tierBlock({ engine: "claude", model: "opus" }, deps())).toBeNull()
    expect(tierBlock({ engine: "codex", effort: "high" }, deps())).toBeNull()
  })

  it("blocks an engine engine-list does not name", () => {
    expect(tierBlock({ engine: "aider" }, deps())).toEqual({ kind: "engine", engine: "aider" })
  })

  it("blocks an uninstalled built-in engine", () => {
    const block = tierBlock({ engine: "copilot" }, deps({ binaryFound: () => false }))
    expect(block).toEqual({ kind: "installed", engine: "copilot" })
    expect(describeTierBlock(block!)).toContain("not installed")
  })

  it("blocks a detected logged-out engine, but lets an undetectable one through", () => {
    expect(tierBlock({ engine: "claude" }, deps({ accountKind: () => "none" }))).toEqual({
      kind: "account",
      engine: "claude",
    })
    expect(tierBlock({ engine: "claude" }, deps({ accountKind: () => null }))).toBeNull()
  })

  it("blocks a model on an engine with no model flag, and an effort its engine never declared", () => {
    expect(tierBlock({ engine: "copilot", model: "gpt-5" }, deps())).toMatchObject({ kind: "model" })
    expect(tierBlock({ engine: "copilot", effort: "high" }, deps())).toMatchObject({ kind: "effort", levels: [] })
    expect(describeTierBlock(tierBlock({ engine: "codex", effort: "none" }, deps())!)).toMatch(
      /declares low, medium, high, xhigh, max, ultra, persistent$/,
    )
  })
})
