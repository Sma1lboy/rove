import { recomputeTabActivity } from "@sma1lboy/rove-daemon/daemon/activity-arbitrate"
import { describe, expect, it } from "vitest"

const T = 1_000_000

describe("recomputeTabActivity", () => {
  it("no slots at all ⇒ unknown (undefined), distinguishable from known-idle", () => {
    expect(recomputeTabActivity({}, T)).toBeUndefined()
  })

  it.each(["running", "idle"] as const)("observed %s alone fills the hole (restart seeding / known-idle)", (state) => {
    const eff = recomputeTabActivity({ observed: { state, at: T } }, T)
    expect(eff).toMatchObject({ state, source: "observed" })
  })

  it.each(["turn_complete", "permission_needed", "error", "rate_limited"] as const)(
    "a hook entry in non-running state %s beats observation outright",
    (state) => {
      const eff = recomputeTabActivity({ hook: { state, at: T - 60_000 }, observed: { state: "idle", at: T } }, T, 0)
      expect(eff).toMatchObject({ state, source: "hook" })
    },
  )

  it("a YOUNG hook running stands against an observed rest (turn-boundary grace)", () => {
    const eff = recomputeTabActivity(
      { hook: { state: "running", at: T - 5_000 }, observed: { state: "idle", at: T } },
      T,
      20_000,
    )
    expect(eff).toMatchObject({ state: "running", source: "hook" })
  })

  it("a STALE hook running is corrected by a fresher observed rest (ESC / dead engine)", () => {
    const eff = recomputeTabActivity(
      {
        hook: { state: "running", at: T - 60_000, vendor: "claude", session: { id: "s1" } },
        observed: { state: "idle", at: T - 1_000 },
      },
      T,
      20_000,
    )
    expect(eff).toMatchObject({ state: "idle", source: "observed", vendor: "claude", session: { id: "s1" } })
  })

  it("freshness guard: an observation OLDER than the hook claim never corrects it", () => {
    const eff = recomputeTabActivity(
      { hook: { state: "running", at: T - 60_000 }, observed: { state: "idle", at: T - 120_000 } },
      T,
      20_000,
    )
    expect(eff).toMatchObject({ state: "running", source: "hook" })
  })

  it("default gate (Infinity) means observation NEVER corrects a hook claim", () => {
    const eff = recomputeTabActivity(
      { hook: { state: "running", at: T - 3_600_000 }, observed: { state: "idle", at: T } },
      T,
    )
    expect(eff).toMatchObject({ state: "running", source: "hook" })
  })

  it("a NEWER observed running unsticks a hook dead (the no-hook-engine escape)", () => {
    const eff = recomputeTabActivity(
      {
        hook: { state: "dead", at: 0, vendor: "copilot", session: { id: "s1" } },
        observed: { state: "running", at: T },
      },
      T,
    )
    expect(eff).toMatchObject({ state: "running", source: "observed" })
    expect(eff).toMatchObject({ vendor: "copilot", session: { id: "s1" } })
  })

  it("an observed IDLE never unsticks a hook dead — a live shell is not a live engine", () => {
    const eff = recomputeTabActivity({ hook: { state: "dead", at: 0 }, observed: { state: "idle", at: T } }, T, 0)
    expect(eff).toMatchObject({ state: "dead", source: "hook" })
  })

  it("an observed running OLDER than the death leaves dead standing", () => {
    const eff = recomputeTabActivity(
      { hook: { state: "dead", at: T }, observed: { state: "running", at: T - 1_000 } },
      T,
    )
    expect(eff).toMatchObject({ state: "dead", source: "hook" })
    expect(
      recomputeTabActivity({ hook: { state: "dead", at: T }, observed: { state: "running", at: T } }, T),
    ).toMatchObject({ state: "dead", source: "hook" })
  })
})
