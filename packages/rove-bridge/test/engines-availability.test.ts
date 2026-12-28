import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"

describe("engine availability in bridge data layer", () => {
  test("uninstalled built-in engines stay out of engines.list even when not disabled in Settings", async () => {
    const prev = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "bridge-engines-uninstalled-"))
    const api: BridgeApi = {
      verb: async <T>() =>
        ({
          engines: [
            { id: "claude", name: "Claude", command: "claude", protocol: "claude", builtin: true },
            { id: "bob", name: "IBM Bob", command: "bob chat --trust", protocol: "bob", builtin: true },
          ],
        }) as T,
      rpc: () => Promise.reject(new Error("unused")),
    }
    const probe = async (id: string) => ({
      vendor: id,
      binary:
        id === "bob" ? { found: false as const, error: "not found" } : { found: true as const, path: `/bin/${id}` },
      account: null,
    })
    try {
      const ops = createRoveOps({} as RoveDaemonClient, undefined, api, probe)
      expect((await ops.engines()).map((e) => e.id)).toEqual(["claude"])
      expect(
        (await ops.engines({ all: true })).map((e) => ({ id: e.id, installed: e.installed, enabled: e.enabled })),
      ).toEqual([
        { id: "claude", installed: true, enabled: true },
        { id: "bob", installed: false, enabled: false },
      ])
    } finally {
      if (prev === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
      else process.env.ROVE_HOME_DIR = prev
    }
  })

  test("a handoff checks only the engine it goes to, without listing any engine's models", async () => {
    const verbs: string[] = []
    const api: BridgeApi = {
      verb: async <T>(name: string) => {
        verbs.push(name)
        return { taskId: "T2", session: "T2::tab-1" } as T
      },
      rpc: () => Promise.reject(new Error("unused")),
    }
    const probe = async (id: string) => ({
      vendor: id,
      binary: id === "codex" ? { found: true as const, path: "/bin/codex" } : { found: false as const, error: "none" },
      account: null,
    })
    const ops = createRoveOps({} as RoveDaemonClient, undefined, api, probe)
    const handoff = { kind: "handoff" as const, prompt: "go on" }
    await expect(ops.newTab("T1", { ...handoff, engine: "bob" })).rejects.toThrow("Handoff target unavailable")
    expect(await ops.newTab("T1", { ...handoff, engine: "codex" })).toEqual({ tabId: "tab-1", taskId: "T2" })
    expect(verbs).toEqual(["add"])
  })
})
