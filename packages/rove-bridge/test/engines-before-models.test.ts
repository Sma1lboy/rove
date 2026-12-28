import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"
import { AUTH, connect, fakeOps, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

describe("engines.list while a CLI hangs listing its models", () => {
  test("answers with every engine at once, keeps the models known before, and says more are coming", async () => {
    const home = mkdtempSync(join(tmpdir(), "bridge-engines-hang-"))
    const before = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = home
    mkdirSync(join(home, ".rove"), { recursive: true })
    const kept = { at: 1, models: [{ id: "gpt-kept" }] }
    writeFileSync(
      join(home, ".rove", "model-lists.json"),
      JSON.stringify({ "codex debug models an-older-codex": kept }),
    )
    const listing = Promise.withResolvers<unknown>()
    const api = {
      verb: () => listing.promise,
      rpc: () => Promise.reject(new Error("unused")),
    } as unknown as BridgeApi
    const probe = async (id: string) => ({
      vendor: id,
      binary: id === "bob" ? { found: false as const, error: "none" } : { found: true as const, path: `/bin/${id}` },
      account: id === "claude" ? { kind: "none" as const } : null,
    })
    try {
      const { engines } = createRoveOps({} as RoveDaemonClient, undefined, api, probe)
      const c = await connect(start({ ops: { ...fakeOps(), engines } }).url, AUTH)
      type Reply = { engines: { id: string; ready: boolean; models: unknown }[]; modelsPending?: boolean }
      const early = (await c.call("engines.list")).result as Reply
      expect(early.modelsPending).toBe(true)
      expect(early.engines.find((e) => e.id === "claude")).toMatchObject({ installed: true, ready: false })
      expect(early.engines.find((e) => e.id === "codex")).toMatchObject({ ready: true, models: [{ id: "gpt-kept" }] })
      expect(early.engines.some((e) => e.id === "bob")).toBe(false)

      listing.resolve({
        engines: [
          {
            id: "codex",
            name: "Codex",
            command: "codex",
            protocol: "codex",
            builtin: true,
            models: [{ id: "gpt-new" }],
          },
        ],
      })
      await Bun.sleep(0)
      const whole = (await c.call("engines.list")).result as Reply
      expect(whole.modelsPending).toBeUndefined()
      expect(whole.engines).toMatchObject([{ id: "codex", models: [{ id: "gpt-new" }] }])
    } finally {
      if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
      else process.env.ROVE_HOME_DIR = before
    }
  })
})
