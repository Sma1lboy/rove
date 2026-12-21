/**
 * The catalogs are SINGLE-SOURCED in src/contract.ts; the daemon imports
 * them from the SDK's `./contract` subpath. This test asserts the daemon's
 * re-exports are the very same objects — it fails if anyone re-forks a
 * local copy host-side, which is how silent drift would sneak back in.
 */
// Workspace devDependency on purpose: this test runs only in-repo.
import { CHANNEL_NAMES } from "@sma1lboy/rove-daemon/daemon/contracts/channels.ts"
import { MOD_EVENT_NAMES as HOST_EVENT_NAMES } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { DAEMON_CHANNELS, MOD_EVENT_NAMES } from "@sma1lboy/rove-mod-sdk/contract"
import { describe, expect, it } from "vitest"

describe("SDK ↔ host contract (single source)", () => {
  it("the daemon re-exports the SDK's event catalog object itself", () => {
    expect(HOST_EVENT_NAMES).toBe(MOD_EVENT_NAMES)
  })

  it("the daemon's runtime channel list is the SDK's channel catalog object itself", () => {
    expect(CHANNEL_NAMES).toBe(DAEMON_CHANNELS)
  })
})
