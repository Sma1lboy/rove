import {
  isDaemonVersionStale,
  isForeignDaemonHome,
  isProtocolCompatible,
  normalizeChannelFilter,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { describe, expect, it } from "vitest"

describe("isProtocolCompatible", () => {
  it("accepts two peers on the same version + min", () => {
    expect(isProtocolCompatible({ localVersion: 2, localMin: 2, remoteVersion: 2, remoteMin: 2 })).toBe(true)
  })

  it("lets an older client talk to a newer daemon when the min stayed put (rolling upgrade)", () => {
    expect(isProtocolCompatible({ localVersion: 2, localMin: 2, remoteVersion: 3, remoteMin: 2 })).toBe(true)
    expect(isProtocolCompatible({ localVersion: 3, localMin: 2, remoteVersion: 2, remoteMin: 2 })).toBe(true)
  })

  it("rejects a peer older than our minimum", () => {
    expect(isProtocolCompatible({ localVersion: 2, localMin: 2, remoteVersion: 1, remoteMin: 1 })).toBe(false)
  })

  it("rejects when we are older than the remote's minimum", () => {
    expect(isProtocolCompatible({ localVersion: 2, localMin: 2, remoteVersion: 3, remoteMin: 3 })).toBe(false)
  })
})

describe("isForeignDaemonHome", () => {
  it("rejects a sandbox daemon squatting on the production socket", () => {
    expect(isForeignDaemonHome("/repo/packages/rove/.dev-sandbox/home", "/home/dev")).toBe(true)
  })

  it("ignores trailing separators on either side", () => {
    expect(isForeignDaemonHome("/home/dev/", "/home/dev")).toBe(false)
    expect(isForeignDaemonHome("/home/dev", "/home/dev/")).toBe(false)
  })

  it("accepts a daemon that reports no home (predates the field)", () => {
    expect(isForeignDaemonHome(undefined, "/home/dev")).toBe(false)
  })
})

describe("isDaemonVersionStale", () => {
  it("is stale when the daemon is OLDER than the client (the common upgrade case)", () => {
    expect(isDaemonVersionStale("0.7.3", "0.7.4")).toBe(true)
  })

  it("is NOT stale when the daemon version is unknown (older daemon omits the field)", () => {
    expect(isDaemonVersionStale(undefined, "0.7.4")).toBe(false)
  })
})

describe("normalizeChannelFilter", () => {
  it("returns null (deliver-everything) for an omitted / non-array request", () => {
    expect(normalizeChannelFilter(undefined)).toBeNull()
    expect(normalizeChannelFilter("ui-prefs")).toBeNull()
    expect(normalizeChannelFilter({})).toBeNull()
  })

  it("drops unknown names (forward-compat) but keeps the valid ones", () => {
    const set = normalizeChannelFilter(["ui-prefs", "future-channel", 7])
    expect([...(set ?? [])]).toEqual(["ui-prefs"])
  })

  it("returns null when the filter has zero valid channels (deliver-everything)", () => {
    expect(normalizeChannelFilter([])).toBeNull()
    expect(normalizeChannelFilter(["bogus", 1])).toBeNull()
  })
})
