import { expect, test } from "bun:test"
import { ownerActed, watchOwner } from "../src/inbox/viewing.ts"

test("only what the owner does while connected is reported, at most once a minute", () => {
  const listeners = new Map<string, (event: Event) => void>()
  const real = globalThis.window
  globalThis.window = {
    addEventListener: (kind: string, run: (event: Event) => void) => void listeners.set(kind, run),
    removeEventListener: (kind: string) => void listeners.delete(kind),
  } as never
  try {
    let now = 0
    let state = "open"
    const sent: string[] = []
    const client = {
      conn: { get: () => ({ state }) },
      request: async (op: string) => void sent.push(op),
    }
    const stop = watchOwner(client as never, () => now)
    const press = (isTrusted: boolean) => listeners.get("pointerdown")?.({ isTrusted } as Event)
    now = 3 * 3_600_000
    expect(sent).toEqual([])
    press(false)
    expect(sent).toEqual([])
    state = "connecting"
    press(true)
    state = "open"
    expect(sent).toEqual([])
    press(true)
    ownerActed()
    expect(sent).toEqual(["owner.active"])
    now += 60_000
    ownerActed()
    expect(sent).toHaveLength(2)
    stop()
    expect(listeners.size).toBe(0)
  } finally {
    globalThis.window = real
  }
})
