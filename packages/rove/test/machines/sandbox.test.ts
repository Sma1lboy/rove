import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { type MachineConfig, addMachine, getMachine, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { rxScript } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { createSandboxMachine, disposeSandboxMachine } from "@sma1lboy/rove-core/machines/sandbox.ts"
import { machineSshArgs, sandboxExecShim } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { beforeEach, describe, expect, test, vi } from "vitest"

const killed = vi.hoisted(() => [] as string[])

vi.mock("e2b", () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: "sbfailing0001",
      commands: {
        run: async () => {
          throw new Error("npm: network down")
        },
      },
      kill: async () => {
        killed.push("sbfailing0001")
      },
    }),
    kill: async (id: string) => {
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
})
