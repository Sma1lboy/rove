import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { type MachineConfig, addMachine, getMachine, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { REMOTE_WORKSPACE_FILE, remoteWorkspaceDir, rxScript } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import {
  createSandboxMachine,
  disposeSandboxMachine,
  e2bApiKey,
  parseSandboxExecArgs,
  saveE2bKey,
  setE2bGithub,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { machineSshArgs, sandboxExecShim } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import {
  RemoteBackend,
  closeSandboxIfUnused,
  closeSandboxOwnedBy,
} from "@sma1lboy/rove-core/orchestrator/workspace/remote.ts"
import { beforeEach, describe, expect, test, vi } from "vitest"

const killed = vi.hoisted(() => [] as string[])
const created = vi.hoisted(() => [] as { envs?: Record<string, string> }[])
const remote = vi.hoisted(() => ({ tasks: [] as unknown[], running: [] as string[], silent: false, killFails: false }))

vi.mock("@sma1lboy/rove-core/machines/forward.ts", () => ({
  requireMachine: (alias: string) => ({ alias }),
  forwardVerb: async () =>
    remote.silent
      ? { ok: false, error: { code: "MACHINE_UNREACHABLE", message: "did not answer" } }
      : { ok: true, result: { tasks: remote.tasks } },
}))

vi.mock("e2b", () => ({
  Sandbox: {
    list: ({ apiKey }: { apiKey: string }) => {
      let done = false
      return {
        get hasNext() {
          return !done
        },
        nextItems: async () => {
          done = true
          if (apiKey !== "good-key" && apiKey !== "test-key") throw new Error(`401: bad key ${apiKey}`)
          return remote.running.map((sandboxId) => ({ sandboxId }))
        },
      }
    },
    create: async (opts: { envs?: Record<string, string> }) => {
      created.push(opts)
      return {
        sandboxId: "sbfailing0001",
        commands: {
          run: async () => {
            throw new Error("npm: network down")
          },
        },
        kill: async () => {
          killed.push("sbfailing0001")
        },
      }
    },
    kill: async (id: string) => {
      if (remote.killFails) throw new Error("E2B: 500 internal error")
      killed.push(id)
      return true
    },
  },
}))

const sandboxMachine = (id: string): MachineConfig => ({
  host: id,
  auth: { kind: "key" },
  sandbox: { provider: "e2b", id },
})

beforeEach(() => {
  killed.length = 0
  created.length = 0
  remote.tasks = []
  remote.running = []
  remote.silent = false
  remote.killFails = false
  process.env.E2B_API_KEY = "test-key"
})

describe("an E2B sandbox as a machine", () => {
  test("its commands reach the sandbox through the exec shim, as rx sends them over ssh", () => {
    const home = mkdtempSync(join(tmpdir(), "rove-sb-"))
    const shim = sandboxExecShim("e2b-test", home)
    mkdirSync(dirname(shim), { recursive: true })
    writeFileSync(shim, '#!/bin/sh\n[ "$1" = sb-1 ] || exit 9\nexec sh -c "$2"\n')
    chmodSync(shim, 0o755)
    const worktree = mkdtempSync(join(tmpdir(), "rove-sb-wt-"))
    const rx = join(home, "rx")
    writeFileSync(rx, rxScript(machineSshArgs("e2b-test", sandboxMachine("sb-1"), { home }), worktree))
    chmodSync(rx, 0o755)
    const run = (command: string) => spawnSync(rx, [command], { encoding: "utf8" })

    expect(run("pwd").stdout.trim()).toBe(worktree)
    expect(run("exit 7").status).toBe(7)
  })

  test("sandbox-exec takes its command the way ssh does, and answers --help", () => {
    expect(parseSandboxExecArgs(["sb-1", "ls", "-la"])).toEqual({ tty: false, id: "sb-1", command: "ls -la" })
    expect(parseSandboxExecArgs(["-t", "sb-1", "htop"])).toEqual({ tty: true, id: "sb-1", command: "htop" })
    expect(parseSandboxExecArgs(["sb-1", "ls", "--help"])).toMatchObject({ command: "ls --help" })
    expect(parseSandboxExecArgs(["--help"])).toEqual({ help: true })
    expect(parseSandboxExecArgs(["-v", "sb-1", "exit"])).toBeTypeOf("string")
    expect(parseSandboxExecArgs(["sb-1"])).toBeTypeOf("string")
  })

  test("a sandbox whose setup fails is killed and never registered", async () => {
    await expect(createSandboxMachine({})).rejects.toThrow("network down")
    expect(killed).toEqual(["sbfailing0001"])
    expect(listMachines()).toEqual([])
  })

  test("disposing a sandbox machine kills the sandbox and forgets the machine", async () => {
    addMachine("e2b-gone", sandboxMachine("sbgone"))
    await disposeSandboxMachine("e2b-gone")
    expect(killed).toEqual(["sbgone"])
    expect(getMachine("e2b-gone")).toBeNull()
  })

  test("a sandbox stays while another session still uses it, and closes with the last one", async () => {
    addMachine("e2b-shared", sandboxMachine("sbshared"))
    remote.running = ["sbshared"]
    remote.tasks = [{ id: "other-session" }]
    await closeSandboxIfUnused("e2b-shared")
    expect(killed).toEqual([])
    remote.tasks = []
    await closeSandboxIfUnused("e2b-shared")
    expect(killed).toEqual(["sbshared"])
    expect(getMachine("e2b-shared")).toBeNull()
  })

  test("a sandbox opened with a session closes with that session, deleted or archived, and not with another", async () => {
    const link = (alias: string, taskId: string) => {
      const dir = remoteWorkspaceDir(alias, `/home/user/wt/${taskId}`, "repo")
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: alias, taskId, path: "/x" }))
      return { path: dir, repo: dir, branch: "" }
    }
    const owned = (id: string): MachineConfig => ({
      ...sandboxMachine(id),
      sandbox: { provider: "e2b", id, owner: `here-${id}`, ownerRemote: `there-${id}` },
    })
    const dispose = (target: { path: string; repo: string; branch: string }) =>
      new RemoteBackend().dispose(target, { force: false, deleteBranch: false })

    addMachine("e2b-owned", owned("sbowned"))
    const guest = link("e2b-owned", "guest")
    const lateGuest = link("e2b-owned", "late-guest")
    await dispose(guest)
    await closeSandboxOwnedBy("some-other-session")
    expect(killed).toEqual([])
    await dispose(link("e2b-owned", "there-sbowned"))
    expect(killed).toEqual(["sbowned"])
    expect(getMachine("e2b-owned")).toBeNull()
    await dispose(lateGuest)
    expect(existsSync(lateGuest.path)).toBe(false)

    addMachine("e2b-shelved", owned("sbshelved"))
    await closeSandboxOwnedBy("here-sbshelved")
    expect(killed).toEqual(["sbowned", "sbshelved"])
  })

  test("deleting the last session closes a sandbox that does not answer; a failed kill marks the machine", async () => {
    const link = (alias: string, taskId: string) => {
      const dir = remoteWorkspaceDir(alias, `/home/user/wt/${taskId}`, "repo")
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: alias, taskId, path: "/x" }))
      return { path: dir, repo: dir, branch: "" }
    }
    const dispose = (target: { path: string; repo: string; branch: string }) =>
      new RemoteBackend().dispose(target, { force: false, deleteBranch: false })
    remote.silent = true
    remote.running = ["sbwedged", "sbstuck"]

    addMachine("e2b-wedged", sandboxMachine("sbwedged"))
    const first = link("e2b-wedged", "t1")
    const last = link("e2b-wedged", "t2")
    await dispose(first)
    expect(killed).toEqual([])
    await dispose(last)
    expect(killed).toEqual(["sbwedged"])
    expect(getMachine("e2b-wedged")).toBeNull()

    remote.killFails = true
    addMachine("e2b-stuck", sandboxMachine("sbstuck"))
    await dispose(link("e2b-stuck", "t3"))
    expect(getMachine("e2b-stuck")?.sandbox?.closeFailed).toMatch(/500/)
  })

  test("a new sandbox gets no GitHub token until the user allows it", async () => {
    setE2bGithub(false)
    await expect(createSandboxMachine({})).rejects.toThrow()
    expect(created[0]?.envs?.GH_TOKEN).toBeUndefined()
  })
})

describe("connecting E2B", () => {
  test("a key E2B accepts is saved readable only by this user; a rejected one is not saved or echoed", async () => {
    vi.stubEnv("E2B_API_KEY", "")
    const rejected = await saveE2bKey("wrong-key").catch((err: Error) => err)
    expect(rejected?.message).toMatch(/did not accept/)
    expect(rejected?.message).not.toContain("wrong-key")
    expect(e2bApiKey()).not.toBe("wrong-key")
    await saveE2bKey(" good-key ")
    const file = join(roveStateDir(), "e2b.json")
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(file, "utf8")).apiKey).toBe("good-key")
    expect(e2bApiKey()).toBe("good-key")
  })
})
