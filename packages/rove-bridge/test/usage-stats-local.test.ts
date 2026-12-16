import { afterEach, expect, test } from "bun:test"
import { AREA_OPS } from "../src/ops/index.ts"
import type { OpTable } from "../src/ops/types.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

test("usage.stats runs only for a page on this machine; through a tunnel it is refused before any scan", async () => {
  const real = AREA_OPS["usage.stats"]
  if (!real) throw new Error("usage.stats is not registered")
  let runs = 0
  const areaOps: OpTable = {
    "usage.stats": { ...real, run: async () => ({ runs: ++runs }) },
    "usage.get": { kind: "read", destructive: false, wraps: "test", run: async () => ({ usage: [] }) },
  }
  const h = start({ areaOps })
  const tunnelled = await connect(h.url, { ...AUTH, "cf-connecting-ip": "203.0.113.9" })
  const refused = await tunnelled.call("usage.stats")
  expect(refused).toMatchObject({ ok: false, error: { code: "LOCAL_ONLY" } })
  expect((await tunnelled.call("usage.get")).ok).toBe(true)
  expect(runs).toBe(0)
  const local = await connect(h.url, AUTH)
  expect((await local.call("usage.stats")).result).toEqual({ runs: 1 })
})
