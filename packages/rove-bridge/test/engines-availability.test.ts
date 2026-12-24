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
})
