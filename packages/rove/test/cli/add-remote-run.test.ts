import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  isKeychainSupported: vi.fn(() => false),
  setKeychainPassword: vi.fn(() => true),
  getKeychainPassword: vi.fn(() => "pw"),
  remoteKeychainRef: vi.fn((host: string, user: string, port?: number) => `rove-ssh:${user}@${host}:${port ?? 22}`),
  passwordAnswer: "hunter2",
}))

vi.mock("@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts", () => ({
  promptHidden: vi.fn(async () => mocks.passwordAnswer),
}))

vi.mock("@sma1lboy/rove-core/exec/exec-host.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/exec/exec-host.ts")>()
  return {
    ...actual,
    RemoteExecHost: vi.fn().mockImplementation(() => ({ run: mocks.run })),
  }
})

vi.mock("@sma1lboy/rove-core/exec/keychain.ts", () => ({
  isKeychainSupported: mocks.isKeychainSupported,
  setKeychainPassword: mocks.setKeychainPassword,
  getKeychainPassword: mocks.getKeychainPassword,
  remoteKeychainRef: mocks.remoteKeychainRef,
}))

import { getRemoteRepos, getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { updateStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { runAddRemote } from "../../src/cli/machine/add-remote.ts"

let home: string
let originalHome: string | undefined
let logSpy: MockInstance<typeof console.log>
let errSpy: MockInstance<typeof process.stderr.write>
let outSpy: MockInstance<typeof process.stdout.write>
let exitSpy: MockInstance<typeof process.exit>

function enableRemoteProjects(): void {
  updateStateFile((state) => {
    ;(state as Record<string, unknown>)["experimental.remoteProjects"] = true
    return undefined
  })
}

beforeEach(() => {
  originalHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-add-remote-"))
  process.env.ROVE_HOME_DIR = home

  mocks.run.mockReset().mockResolvedValue({ exitCode: 0, stdout: "", stderr: "" })
  mocks.isKeychainSupported.mockReset().mockReturnValue(false)
  mocks.setKeychainPassword.mockReset().mockReturnValue(true)
  mocks.getKeychainPassword.mockReset().mockReturnValue("pw")

  logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined)
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
  exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`)
  }) as never)
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
  logSpy.mockRestore()
  errSpy.mockRestore()
  outSpy.mockRestore()
  exitSpy.mockRestore()
})

function log(): string {
  return logSpy.mock.calls.map((c) => String(c[0])).join("\n")
}
function err(): string {
  return errSpy.mock.calls.map((c) => String(c[0])).join("")
}

describe("runAddRemote gating + validation", () => {
  it("prints help even when the experimental flag is off", async () => {
    await runAddRemote(["--help"])
    expect(outSpy.mock.calls.join("")).toContain("Usage: rove add --remote")
    expect(exitSpy).not.toHaveBeenCalled()
  })

  it("refuses with exit 1 when the experimental flag is off", async () => {
    await expect(runAddRemote(["--host", "h", "--user", "u", "--path", "/srv", "--key"])).rejects.toThrow("exit 1")
    expect(err()).toContain("remote projects are experimental and disabled")
  })

  it("requires host, user, path, and exactly one auth method", async () => {
    enableRemoteProjects()

    await expect(runAddRemote(["--user", "u", "--path", "/srv", "--key"])).rejects.toThrow("exit 2")
    expect(err()).toContain("--host is required")

    errSpy.mockClear()
    await expect(runAddRemote(["--host", "h", "--path", "/srv", "--key"])).rejects.toThrow("exit 2")
    expect(err()).toContain("--user is required")

    errSpy.mockClear()
    await expect(runAddRemote(["--host", "h", "--user", "u", "--key"])).rejects.toThrow("exit 2")
    expect(err()).toContain("--path (remote base path) is required")

    errSpy.mockClear()
    await expect(runAddRemote(["--host", "h", "--user", "u", "--path", "/srv"])).rejects.toThrow("exit 2")
    expect(err()).toContain("an auth method is required")

    errSpy.mockClear()
    await expect(runAddRemote(["--host", "h", "--user", "u", "--path", "/srv", "--key", "--password"])).rejects.toThrow(
      "exit 2",
    )
    expect(err()).toContain("choose ONE of --key or --password")
  })

  it("--password on a platform without keychain support fails with exit 1", async () => {
    enableRemoteProjects()
    mocks.isKeychainSupported.mockReturnValue(false)
    await expect(runAddRemote(["--host", "h", "--user", "u", "--path", "/srv", "--password"])).rejects.toThrow("exit 1")
    expect(err()).toContain("--password needs the macOS keychain")
  })
})

describe("runAddRemote key-auth registration", () => {
  it("persists the remote repo + savedRepos key and probes the base path", async () => {
    enableRemoteProjects()

    await runAddRemote(["--host", "box", "--user", "dev", "--path", "/srv/work", "--port", "2222", "--key", "/k"])

    const key = "ssh://dev@box:2222/srv/work"
    expect(getSavedRepos()).toContain(key)
    expect(getRemoteRepos()[key]).toMatchObject({
      host: "box",
      user: "dev",
      port: 2222,
      basePath: "/srv/work",
      auth: { kind: "key", keyPath: "/k" },
    })
    expect(log()).toContain(`added remote project ${key} (base /srv/work)`)
    expect(mocks.run).toHaveBeenCalledWith(["test", "-d", "/srv/work"])
    expect(log()).toContain("ok")
  })

  it("keeps the project saved when the probe cannot connect", async () => {
    enableRemoteProjects()
    mocks.run.mockRejectedValue(new Error("connection refused"))

    await runAddRemote(["--host", "box", "--user", "dev", "--path", "/srv", "--key"])

    expect(log()).toContain("could not connect (connection refused)")
    expect(log()).toContain("the project is saved")
    expect(getRemoteRepos()["ssh://dev@box/srv"]).toBeDefined()
  })
})

describe("runAddRemote password-auth registration", () => {
  beforeEach(() => {
    mocks.isKeychainSupported.mockReturnValue(true)
    mocks.passwordAnswer = "hunter2"
  })

  it("prompts for the password, stores it in the keychain, and persists only the ref", async () => {
    enableRemoteProjects()

    await runAddRemote(["--host", "box", "--user", "dev", "--path", "/srv", "--password"])

    const ref = "rove-ssh:dev@box:22"
    expect(mocks.setKeychainPassword).toHaveBeenCalledWith(ref, "hunter2")
    const stored = getRemoteRepos()["ssh://dev@box/srv"]
    expect(stored?.auth).toEqual({ kind: "password", keychainRef: ref })
    expect(JSON.stringify(stored)).not.toContain("hunter2")
    expect(mocks.run).toHaveBeenCalledWith(["test", "-d", "/srv"])
  })

  it("an empty password aborts with exit 1 before any keychain write", async () => {
    enableRemoteProjects()
    mocks.passwordAnswer = ""
    await expect(runAddRemote(["--host", "box", "--user", "dev", "--path", "/srv", "--password"])).rejects.toThrow(
      "exit 1",
    )
    expect(err()).toContain("empty password")
    expect(mocks.setKeychainPassword).not.toHaveBeenCalled()
    expect(getRemoteRepos()["ssh://dev@box/srv"]).toBeUndefined()
  })

  it("a keychain write failure aborts with exit 1 and registers nothing", async () => {
    enableRemoteProjects()
    mocks.setKeychainPassword.mockReturnValue(false)
    await expect(runAddRemote(["--host", "box", "--user", "dev", "--path", "/srv", "--password"])).rejects.toThrow(
      "exit 1",
    )
    expect(err()).toContain("failed to store the password in the keychain")
    expect(getRemoteRepos()["ssh://dev@box/srv"]).toBeUndefined()
  })
})
