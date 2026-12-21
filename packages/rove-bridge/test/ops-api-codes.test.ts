import { expect, test } from "bun:test"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { createBridgeApi } from "../src/ops/api.ts"

test("a daemon refusal reaches the browser under its own code, not RPC_ERROR", async () => {
  const refuse = (name: string) => () => Promise.reject(Object.assign(new Error("why"), { name }))
  for (const [name, code] of [
    ["STALE", "STALE"],
    ["NAME_TAKEN", "NAME_TAKEN"],
    ["TypeError", "RPC_ERROR"],
  ]) {
    const api = createBridgeApi({ request: refuse(name as string) } as unknown as RoveDaemonClient)
    await expect(api.rpc("inbox.tokenEdit", {})).rejects.toMatchObject({ code, message: "why" })
  }
})
