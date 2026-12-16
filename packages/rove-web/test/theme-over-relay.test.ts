import { afterAll, expect, mock, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"

const asked: string[] = []
Reflect.set(globalThis, "__roveRelay", {
  fetch: async (path: string) => {
    asked.push(path)
    return new Response("export const slots = { 'rail.row': () => null }")
  },
})
const direct = { ...(await import("../src/relay/relay-transport.ts")) }
const overRelay = "../src/relay/relay-transport.ts?theme-over-relay"
const relayed = { ...(await import(overRelay)) }
mock.module("../src/relay/relay-transport.ts", () => relayed)
afterAll(() => {
  mock.module("../src/relay/relay-transport.ts", () => direct)
  Reflect.deleteProperty(globalThis, "__roveRelay")
})

const fresh = "../src/theme-package/runtime.ts?theme-over-relay"

test("through the relay, a theme pack's components load over the tunnel, once", async () => {
  const { loadThemePackages, themePackageStore }: typeof import("../src/theme-package/runtime.ts") = await import(fresh)
  const reply = {
    dir: "/home/u/.rove/themes",
    active: "felt",
    light: "felt",
    dark: "felt",
    packs: [
      {
        id: "felt",
        manifest: { theme: {} },
        fingerprint: "fp1",
        hasComponents: true,
        bundleUrl: "/themes/felt/bundle.js?v=fp1",
      },
    ],
    errors: [],
  }
  const client = { request: async () => reply } as unknown as BridgeClient
  await loadThemePackages(client)
  await loadThemePackages(client)
  expect(themePackageStore.get().runtimeErrors).toEqual([])
  expect(Object.keys(themePackageStore.get().slotComponents)).toEqual(["rail.row"])
  expect(asked).toHaveLength(1)
  expect(asked[0]).toStartWith("/themes/felt/bundle.js?v=fp1&boot=")
})
