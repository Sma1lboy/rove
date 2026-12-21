import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"

test("engines.list follows the order saved in Settings, though the engine scan itself is cached", async () => {
  const prev = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "bridge-engine-order-"))
  const api: BridgeApi = {
    verb: async <T>() =>
      ({
        engines: ["alpha", "beta", "gamma"].map((id) => ({ id, name: id, command: id, protocol: id, builtin: false })),
      }) as T,
    rpc: () => Promise.reject(new Error("unused")),
  }
  const probe = async (id: string) => ({
    vendor: id,
    binary: { found: true as const, path: `/bin/${id}` },
    account: null,
  })
  try {
    const ops = createRoveOps({} as RoveDaemonClient, undefined, api, probe)
    expect((await ops.engines()).map((e) => e.id)).toEqual(["alpha", "beta", "gamma"])
    mkdirSync(dirname(kvStatePath()), { recursive: true })
    writeFileSync(kvStatePath(), JSON.stringify({ engineOrder: ["gamma", "alpha"] }))
    expect((await ops.engines()).map((e) => e.id)).toEqual(["gamma", "alpha", "beta"])
  } finally {
    if (prev === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = prev
  }
})
