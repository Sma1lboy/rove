import { describe, expect, test } from "bun:test"
import type { WidgetRow } from "rove-bridge/protocol"
import { visibleSectionGroups } from "../src/settings/settings-sections.ts"
import { daysLeft } from "../src/ui/widgets/widget-face.tsx"
import { keptOnPhone } from "../src/widgets/widget-feed.ts"

const home = { layouts: { small: { type: "metric", value: "left" } }, values: { left: 3 } } as const
const lock = { layouts: { lock: { type: "metric", value: "left" } }, values: { left: 3 } } as const

const row = (over: Partial<WidgetRow>): WidgetRow => ({
  widget: "a.today",
  mod: "A",
  title: "Today",
  scope: "s",
  state: "on",
  id: "g1",
  ask: [],
  allowed: [],
  lockOn: false,
  at: 10,
  expiresAt: 20,
  home,
  lock,
  ...over,
})

describe("what the iPhone is handed", () => {
  test("a widget nobody kept is not handed over, and the Lock Screen face only once it was allowed", () => {
    expect(keptOnPhone([row({ state: "off", id: undefined })])).toEqual([])
    expect(keptOnPhone([row({})])[0]).toEqual({
      id: "g1",
      title: "Today",
      paused: false,
      at: 10,
      expiresAt: 20,
      home,
      lockOn: false,
    })
    expect(keptOnPhone([row({ lockOn: true })])[0]?.lock).toEqual(lock)
  })

  test("a widget waiting for a new yes keeps its place and carries nothing to draw", () => {
    const [kept] = keptOnPhone([row({ state: "paused", lockOn: true })])
    expect(kept?.paused).toBe(true)
    expect(kept?.home).toBeUndefined()
    expect(kept?.lock).toBeUndefined()
  })
})

describe("the Widgets page", () => {
  test("is listed only where the app can draw widgets", () => {
    const ids = (ios: boolean) => visibleSectionGroups(false, ios).flatMap((group) => group.sections)
    expect(ids(false)).not.toContain("widgets")
    expect(ids(true)).toContain("widgets")
  })

  test("days left counts calendar days, not 24-hour spans", () => {
    const at = (text: string) => new Date(text).getTime()
    expect(daysLeft(at("2027-05-01T00:00:00"), at("2027-04-30T23:59:00"))).toBe(1)
    expect(daysLeft(at("2027-05-01T00:00:00"), at("2027-05-01T18:00:00"))).toBe(0)
  })
})
