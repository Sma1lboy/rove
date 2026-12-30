import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type BehaviorEnv, makeBehaviorEnv, runRove } from "./harness.ts"

let env: BehaviorEnv

beforeEach(async () => {
  env = await makeBehaviorEnv()
})
afterEach(() => env.dispose())

function daemon(): { roveVersion: string; daemonPid: number } {
  const { stdout } = runRove(["daemon", "status"], env)
  return JSON.parse(stdout)
}

describe.each(["0.9.300", "0.9.340"])("the published %s beside a newer daemon", (version) => {
  it("cannot take it down with a restart, and can with a stop", { timeout: 180_000 }, () => {
    const prefix = join(env.home, "older")
    const install = spawnSync("npm", ["install", "-g", "--prefix", prefix, `@sma1lboy/rove@${version}`], {
      env: env.env,
      encoding: "utf8",
    })
    expect(install.status, install.stderr).toBe(0)
    const older = (...args: string[]) =>
      spawnSync(join(prefix, "bin", "rove"), args, { env: env.env, encoding: "utf8", timeout: 60_000 })

    expect(runRove(["daemon", "restart"], env).code).toBe(0)
    const before = daemon()
    older("daemon", "restart")
    expect(daemon()).toMatchObject({ roveVersion: before.roveVersion, daemonPid: before.daemonPid })

    older("daemon", "stop")
    older("daemon", "restart")
    expect(daemon().roveVersion).toBe(version)
  })
})
