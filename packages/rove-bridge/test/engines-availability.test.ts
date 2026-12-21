import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { type RoutingDeps, createRoutingOps } from "../src/ops/settings/routing.ts"
import type { BridgeApi, OpContext } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"

const NO_CTX = {} as OpContext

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

  test("uninstalled built-ins are kept out of auto-routing pickers and refused by setTier", async () => {
    const state: Record<string, unknown> = {}
    const deps = {
      load: () => ({ ...state }),
      update: (compute: (fresh: Record<string, unknown>) => Record<string, unknown>) => {
        Object.assign(state, compute({ ...state }))
      },
      installed: async () => ["claude"],
      statuses: async (ids: readonly string[]) =>
        ids.map((vendor) => ({
          vendor,
          binary: vendor === "claude" ? { found: true, path: "/bin/claude" } : { found: false, error: "not found" },
          account: null,
        })),
      integrations: () => [],
      engineName: (id: string) => id,
      defaultCommand: (id: string) => [id],
      secret: () => "none",
    } as unknown as RoutingDeps
    const ops = createRoutingOps(deps)
    const r = (await ops["autoRouting.get"]?.run({}, NO_CTX)) as { engines: { id: string }[] }
    expect(r.engines.map((e) => e.id)).toEqual(["claude"])
    await expect(ops["autoRouting.setTier"]?.run({ tier: "deep", engine: "bob" }, NO_CTX)).rejects.toMatchObject({
      code: "BAD_ARGS",
    })
  })
})
