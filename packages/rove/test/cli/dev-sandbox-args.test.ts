import { describe, expect, it } from "vitest"
import { parseSandboxArgs } from "../../scripts/dev-sandbox-args"
import { sandboxChildEnv } from "../../scripts/dev-sandbox-env"

describe("parseSandboxArgs", () => {
  it("defaults to the run mode with no rove argv", () => {
    expect(parseSandboxArgs(["run"])).toEqual({ mode: "run", roveArgs: [] })
    expect(parseSandboxArgs([])).toEqual({ mode: "run", roveArgs: [] })
  })

  it("run forwards trailing rove argv; other modes still reject extras", () => {
    expect(parseSandboxArgs(["run", "api", "list"])).toEqual({ mode: "run", roveArgs: ["api", "list"] })
    expect(() => parseSandboxArgs(["reset", "extra"])).toThrow('unexpected argument "extra"')
  })

  it("--name selects a named instance and validates the name", () => {
    expect(parseSandboxArgs(["--name", "ex-a", "smoketest"])).toEqual({
      mode: "smoketest",
      name: "ex-a",
      roveArgs: [],
    })
    expect(() => parseSandboxArgs(["--name", "Bad Name"])).toThrow(/instance name/)
    expect(() => parseSandboxArgs(["--name"])).toThrow(/instance name/)
  })
})

describe("sandboxChildEnv", () => {
  it("overrides ambient home aliases in both namespaces", () => {
    const env = sandboxChildEnv("/tmp/isolated", {
      ROVE_HOME_DIR: "/real-rove-home",
    })

    expect(env.ROVE_HOME_DIR).toBe("/tmp/isolated")
    expect(env.ROVE_DEV).toBe("1")
  })

  it("pins socket and pid paths under the sandbox home so inherited overrides cannot outrank it", () => {
    const env = sandboxChildEnv("/tmp/isolated", {
      ROVE_DAEMON_SOCKET_PATH: "/run/user/1000/rove.sock",
      ROVE_PTY_SOCKET_PATH: "/run/user/1000/rove-pty.sock",
      ROVE_DAEMON_PID_PATH: "/home/dev/.rove/daemon.pid",
      ROVE_PTY_PID_PATH: "/home/dev/.rove/pty.pid",
    })

    expect(env.ROVE_DAEMON_SOCKET_PATH).toBe("/tmp/isolated/.rove/daemon.sock")
    expect(env.ROVE_PTY_SOCKET_PATH).toBe("/tmp/isolated/.rove/pty.sock")
    expect(env.ROVE_DAEMON_PID_PATH).toBe("/tmp/isolated/.rove/daemon.pid")
    expect(env.ROVE_PTY_PID_PATH).toBe("/tmp/isolated/.rove/pty.pid")
    expect(env.ROVE_HOME_DIR).toBe("/tmp/isolated")
  })

  it("keeps the operator's HOME so engines see production credentials", () => {
    const env = sandboxChildEnv("/tmp/isolated", { HOME: "/Users/op" })
    expect(env.HOME).toBe("/Users/op")
    expect(env.XDG_CONFIG_HOME).toBeUndefined()
    expect(env.ROVE_HOME_DIR).toBe("/tmp/isolated")
  })
})
