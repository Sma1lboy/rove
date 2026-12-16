import { afterEach, describe, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { lastReply, remember } from "../src/lib/remembered.ts"
import type { AppModel } from "../src/model.ts"
import { parseSavedEngines, rememberPreferredEngine } from "../src/sessions/task-dialogs.tsx"

const origStorage = globalThis.localStorage

function stubStorage(): Map<string, string> {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  })
  return data
}

afterEach(() => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: origStorage })
})

describe("saved engines preference", () => {
  const engines = [
    { id: "claude", name: "Claude", ready: true, enabled: true },
    { id: "antigravity", name: "Antigravity", ready: true, enabled: true },
  ]

  test("reads both the legacy array shape and the preferred-preserving object", () => {
    expect(parseSavedEngines(engines)).toEqual({ engines })
    expect(parseSavedEngines({ engines, preferred: "antigravity" })).toEqual({ engines, preferred: "antigravity" })
    expect(parseSavedEngines(null)).toBeUndefined()
  })

  test("rememberPreferredEngine updates both the remembered reply and localStorage immediately", () => {
    const store = stubStorage()
    const model = { client: {} as BridgeClient } as AppModel
    remember(model, "engines.list", undefined, { engines, preferred: "claude" })
    rememberPreferredEngine(model, "antigravity")
    expect(lastReply<{ preferred?: string }>(model, "engines.list")?.preferred).toBe("antigravity")
    expect(parseSavedEngines(JSON.parse(store.get("rove.web.engines") ?? "null"))?.preferred).toBe("antigravity")
  })
})
