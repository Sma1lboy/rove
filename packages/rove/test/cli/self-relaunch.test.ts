import { type SelfRefreshInputs, planSelfRefresh, selfRelaunchArgv } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import { describe, expect, it } from "vitest"

const base: SelfRefreshInputs = {
  daemonVersion: "0.9.159",
  clientVersion: "0.9.159",
  staleInstall: null,
  daemonRestarting: false,
}

describe("planSelfRefresh", () => {
  it("offers nothing when both halves already run the same build", () => {
    expect(planSelfRefresh(base)).toEqual({ kind: "current" })
  })

  it("stays quiet while the daemon's build is still unknown", () => {
    expect(planSelfRefresh({ ...base, daemonVersion: null })).toEqual({ kind: "current" })
  })

  it("restarts an older daemon too; beside a newer one it only relaunches, and follows as it starts", () => {
    expect(planSelfRefresh({ ...base, daemonVersion: "0.9.160" })).toEqual({ kind: "refresh", restartDaemon: false })
    expect(planSelfRefresh({ ...base, daemonVersion: "0.9.100" })).toEqual({ kind: "refresh", restartDaemon: true })
  })

  it("relaunches only itself while a daemon is already being replaced", () => {
    expect(planSelfRefresh({ ...base, daemonRestarting: true })).toEqual({ kind: "refresh", restartDaemon: false })
  })

  it("a restart in flight outranks the skew it is about to cause", () => {
    expect(planSelfRefresh({ ...base, daemonVersion: "0.9.100", daemonRestarting: true })).toEqual({
      kind: "refresh",
      restartDaemon: false,
    })
  })

  it("refuses outright when this install is gone", () => {
    expect(
      planSelfRefresh({ ...base, daemonVersion: "0.9.160", staleInstall: "install is gone", daemonRestarting: true }),
    ).toEqual({ kind: "unavailable", reason: "install-gone" })
  })
})

describe("selfRelaunchArgv", () => {
  it("reproduces the invocation, runtime flags included", () => {
    expect(
      selfRelaunchArgv({
        execPath: "/home/u/.bun/bin/bun",
        execArgv: ["--conditions=browser"],
        argv: ["/home/u/.bun/bin/bun", "/repo/src/cli/rove.ts", "--zen"],
      }),
    ).toEqual(["/home/u/.bun/bin/bun", "--conditions=browser", "/repo/src/cli/rove.ts", "--zen"])
  })
})
