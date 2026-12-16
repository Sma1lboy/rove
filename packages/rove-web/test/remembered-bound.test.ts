import { expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { lastReply, remember, requestRemembered } from "../src/lib/remembered.ts"

test("the reply cache keeps the newest 200 and drops the oldest", () => {
  const client = {} as BridgeClient
  for (let i = 0; i < 201; i++) remember(client, "diff.file", { path: `p${i}` }, i)
  expect(lastReply<number>(client, "diff.file", { path: "p0" })).toBeUndefined()
  expect(lastReply<number>(client, "diff.file", { path: "p1" })).toBe(1)
  expect(lastReply<number>(client, "diff.file", { path: "p200" })).toBe(200)
  remember(client, "diff.file", { path: "p1" }, 1)
  remember(client, "diff.file", { path: "p201" }, 201)
  expect(lastReply<number>(client, "diff.file", { path: "p1" })).toBe(1)
  expect(lastReply<number>(client, "diff.file", { path: "p2" })).toBeUndefined()
})

test("concurrent remembered requests for the same op and params share one in-flight call", async () => {
  let calls = 0
  let resolve!: (value: unknown) => void
  let reject!: (err: Error) => void
  const client = {
    request: () => {
      calls++
      return new Promise((res, rej) => {
        resolve = res
        reject = rej
      })
    },
  } as unknown as BridgeClient

  const a = requestRemembered<string>(client, "engines.list")
  const b = requestRemembered<string>(client, "engines.list")
  expect(calls).toBe(1)
  resolve("ok")
  expect(await Promise.all([a, b])).toEqual(["ok", "ok"])
  expect(lastReply<string>(client, "engines.list")).toBe("ok")

  const c = requestRemembered<string>(client, "engines.list")
  expect(calls).toBe(2)
  reject(new Error("boom"))
  await expect(c).rejects.toThrow("boom")

  const d = requestRemembered<string>(client, "engines.list")
  expect(calls).toBe(3)
  resolve("recovered")
  expect(await d).toBe("recovered")
})
