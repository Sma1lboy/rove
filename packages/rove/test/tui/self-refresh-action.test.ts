import type { SelfRefreshInputs } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import { describe, expect, it, vi } from "vitest"
import { selfRefreshAction } from "../../src/tui-react/workspace/actions/self-refresh-action.ts"

const skewed: SelfRefreshInputs = {
  daemonVersion: "0.9.158",
  clientVersion: "0.9.159",
  staleInstall: null,
  daemonRestarting: false,
}

function deps(overrides: Partial<Parameters<typeof selfRefreshAction>[0]> = {}) {
  const order: string[] = []
  const restartDaemon = vi.fn(async () => {
    order.push("restart-daemon")
    return { version: "0.9.159" }
  })
  const relaunch = vi.fn(() => {
    order.push("relaunch")
  }) as unknown as (opts: { renderer: { destroy(): void } | null | undefined; notice: string }) => never
  const notifyError = vi.fn()
  return {
    order,
    restartDaemon,
    relaunch,
    notifyError,
    deps: {
      orchestrator: { restartDaemon },
      renderer: { destroy: vi.fn() },
      confirm: vi.fn(async () => true),
      notifyError,
      t: (key: string) => key,
      relaunch,
      ...overrides,
    } as Parameters<typeof selfRefreshAction>[0],
  }
}

describe("selfRefreshAction", () => {
  it("stops the daemon before relaunching, never after", async () => {
    const d = deps()
    await selfRefreshAction(d.deps, skewed)
    expect(d.order).toEqual(["restart-daemon", "relaunch"])
  })

  it("does nothing at all when the confirm is declined", async () => {
    const d = deps({ confirm: vi.fn(async () => false) })
    expect(await selfRefreshAction(d.deps, skewed)).toBe(false)
    expect(d.restartDaemon).not.toHaveBeenCalled()
    expect(d.relaunch).not.toHaveBeenCalled()
  })

  it("leaves a daemon someone else is already restarting alone", async () => {
    const d = deps()
    await selfRefreshAction(d.deps, { ...skewed, daemonRestarting: true })
    expect(d.restartDaemon).not.toHaveBeenCalled()
    expect(d.relaunch).toHaveBeenCalledTimes(1)
  })

  it("says why and does not relaunch when the daemon stays newer or does not come back", async () => {
    const kept = deps()
    kept.restartDaemon.mockResolvedValue({ version: "0.9.160", keptOver: "0.9.159" } as never)
    expect(await selfRefreshAction(kept.deps, skewed)).toBe(false)
    expect(kept.notifyError).toHaveBeenCalledWith("update.refresh.daemonNewer")
    const failed = deps()
    failed.restartDaemon.mockRejectedValue(new Error("the daemon did not come back"))
    expect(await selfRefreshAction(failed.deps, skewed)).toBe(false)
    expect(failed.notifyError).toHaveBeenCalledWith("the daemon did not come back")
    expect(kept.relaunch).not.toHaveBeenCalled()
    expect(failed.relaunch).not.toHaveBeenCalled()
  })

  it("reports rather than acts when there is nothing to refresh", async () => {
    const d = deps()
    expect(await selfRefreshAction(d.deps, { ...skewed, daemonVersion: "0.9.159" })).toBe(false)
    expect(d.notifyError).toHaveBeenCalledWith("update.refresh.alreadyCurrent")
    expect(d.relaunch).not.toHaveBeenCalled()
  })

  it("refuses to relaunch an install that is gone, and says why", async () => {
    const d = deps()
    expect(await selfRefreshAction(d.deps, { ...skewed, staleInstall: "gone" })).toBe(false)
    expect(d.notifyError).toHaveBeenCalledWith("update.refresh.installGone")
    expect(d.restartDaemon).not.toHaveBeenCalled()
    expect(d.relaunch).not.toHaveBeenCalled()
  })
})
