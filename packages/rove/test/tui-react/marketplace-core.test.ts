import type { MarketEntry } from "@sma1lboy/rove-client/lib/mod-market.ts"
import type { ModRowView } from "@sma1lboy/rove-client/lib/mods-core.ts"
import { describe, expect, it } from "vitest"
import {
  installedSpecIds,
  marketplaceRowViews,
} from "../../src/tui-react/component/settings-dialog/marketplace-core.ts"

function mod(overrides: Partial<ModRowView>): ModRowView {
  return {
    id: "example.mod",
    name: "Example",
    description: "",
    icon: "",
    version: "1.0.0",
    enabled: true,
    linked: false,
    source: "you/rove-thing",
    declares: null,
    platformOk: true,
    hooksDeclared: false,
    lastRun: null,
    settings: [],
    updateAvailable: false,
    pageErrors: [],
    builtIn: false,
    ...overrides,
  }
}

const LISTING: readonly MarketEntry[] = [
  { ref: "you/rove-thing", desc: "a thing", stars: 12 },
  { ref: "Sma1lboy/rove-mods/notify", desc: "notifications", firstParty: true },
]

describe("marketplace row views", () => {
  it("marks a listed ref that the registry already has, by its registry id", () => {
    const rows = marketplaceRowViews(LISTING, [mod({ id: "acme.thing", source: "you/rove-thing" })])

    expect(rows.map((r) => [r.ref, r.installedId])).toEqual([
      ["you/rove-thing", "acme.thing"],
      ["Sma1lboy/rove-mods/notify", null],
    ])
  })

  it("matches regardless of the case GitHub reports the owner in", () => {
    const rows = marketplaceRowViews([{ ref: "You/Rove-Thing", desc: "" }], [mod({ source: "you/rove-thing" })])

    expect(rows[0]?.installedId).toBe("example.mod")
  })

  it("ignores linked mods, whose source is a directory and never a ref", () => {
    const linked = mod({ id: "local.dev", linked: true, source: "/home/me/mods/rove-thing" })

    expect(installedSpecIds([linked]).size).toBe(0)
    expect(marketplaceRowViews(LISTING, [linked]).every((r) => r.installedId === null)).toBe(true)
  })

  it("carries stars and the first-party flag through for the row's tag", () => {
    const rows = marketplaceRowViews(LISTING, [])

    expect(rows[0]).toMatchObject({ stars: 12, firstParty: false })
    expect(rows[1]).toMatchObject({ stars: null, firstParty: true })
  })
})
