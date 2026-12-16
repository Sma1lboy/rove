import { afterEach, expect, test } from "bun:test"

afterEach(() => Reflect.deleteProperty(globalThis, "__roveRelay"))

test("through the relay, a bridge script loads over the tunnel as a blob: URL", async () => {
  const asked: string[] = []
  Reflect.set(globalThis, "__roveRelay", {
    fetch: async (path: string) => {
      asked.push(path)
      return new Response("registerProcessor('x', class {})")
    },
  })
  const fresh = "../src/relay/relay-transport.ts?relay"
  const { bridgeScriptUrl }: typeof import("../src/relay/relay-transport.ts") = await import(fresh)
  const url = await bridgeScriptUrl("/dictation-worklet.js")
  expect(asked).toEqual(["/dictation-worklet.js"])
  expect(url.startsWith("blob:")).toBe(true)
  expect(await (await fetch(url)).text()).toBe("registerProcessor('x', class {})")
})
