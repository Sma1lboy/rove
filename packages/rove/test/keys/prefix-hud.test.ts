import {
  type RegisteredBinding,
  configurePrefix,
  dispatchKeyEvent,
  resetPrefixConfiguration,
  resetPrefixState,
} from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { prefixHudState, resetPrefixHud } from "@sma1lboy/rove-client/keys/prefix-hud.ts"
import { afterEach, describe, expect, test } from "vitest"

function event(name: string, ctrl = false) {
  let defaultPrevented = false
  return {
    name,
    ctrl,
    meta: false,
    option: false,
    shift: false,
    get defaultPrevented() {
      return defaultPrevented
    },
    preventDefault() {
      defaultPrevented = true
    },
  }
}

function registration(id: number, key: string, bindingId?: string): RegisteredBinding {
  return { id, config: () => ({ enabled: true, bindings: [{ key, prefix: true, cmd: () => {}, id: bindingId }] }) }
}

afterEach(() => {
  resetPrefixConfiguration()
  resetPrefixState()
  resetPrefixHud()
})

describe("prefix HUD feed", () => {
  test("arming the prefix raises the armed flag; resolving lands an entry and disarms", () => {
    const stack = [registration(1, "t", "tab.new")]

    dispatchKeyEvent(stack, event("a", true), 100)
    expect(prefixHudState()).toMatchObject({
      guide: {
        kind: "prefix",
        armedAt: 100,
        options: [{ stroke: "t", action: "tab.new" }],
      },
    })

    dispatchKeyEvent(stack, event("t"), 200)
    const snap = prefixHudState()
    expect(snap.guide).toBeNull()
    expect(snap.entries).toHaveLength(1)
    expect(snap.entries[0]).toMatchObject({ prefixKey: "ctrl+a", stroke: "t", action: "tab.new", at: 200 })
  })

  test("the guide remains available throughout the default prefix window", () => {
    const stack = [registration(1, "t", "tab.new")]

    dispatchKeyEvent(stack, event("a", true), 100)
    dispatchKeyEvent(stack, event("t"), 4_900)

    expect(prefixHudState().entries[0]).toMatchObject({ stroke: "t", action: "tab.new" })
  })

  test("the guide follows LIFO, deduplication, and modal barriers", () => {
    const stack: RegisteredBinding[] = [
      {
        id: 1,
        config: () => ({
          enabled: true,
          bindings: [
            { key: "t", prefix: true, cmd: () => {}, id: "lower.tab" },
            { key: "f", prefix: true, cmd: () => {}, id: "lower.fork" },
          ],
        }),
      },
      {
        id: 2,
        config: () => ({
          enabled: true,
          modal: true,
          bindings: [{ key: "t", prefix: true, cmd: () => {}, id: "modal.tab" }],
        }),
      },
    ]

    dispatchKeyEvent(stack, event("a", true), 100)

    expect(prefixHudState().guide?.options).toEqual([{ stroke: "t", action: "modal.tab" }])
  })

  test("unbound strokes disarm silently", () => {
    const stack = [registration(1, "t", "tab.new")]

    dispatchKeyEvent(stack, event("a", true), 100)
    dispatchKeyEvent(stack, event("x"), 200)

    expect(prefixHudState()).toEqual({ guide: null, entries: [] })
  })

  test.each(["a", "x"])("repeating ctrl+%s only forwards the second stroke to the terminal", (key) => {
    const chord = `ctrl+${key}`
    configurePrefix({ key: "ctrl+a", extraKeys: ["ctrl+x"], timeoutMs: 5000 })
    const forwarded: string[] = []
    const terminal = {
      id: 2,
      config: () => ({ bindings: [{ key: chord, passthrough: true, cmd: () => forwarded.push(chord) }] }),
    }
    const stack = [registration(1, "t"), terminal]
    dispatchKeyEvent(stack, event(key, true), 100)
    expect(forwarded).toEqual([])
    dispatchKeyEvent(stack, event(key, true), 200)
    expect(forwarded).toEqual([chord])
    expect(prefixHudState()).toEqual({ guide: null, entries: [] })
  })

  test("an explicit prefix binding wins over literal forwarding", () => {
    const stack = [registration(1, "ctrl+a", "custom")]
    dispatchKeyEvent(stack, event("a", true), 100)
    dispatchKeyEvent(stack, event("a", true), 200)
    expect(prefixHudState().entries.map((entry) => entry.action)).toEqual(["custom"])
  })

  test("escape cancels the armed sequence without landing an entry", () => {
    const stack = [registration(1, "t", "tab.new")]

    dispatchKeyEvent(stack, event("a", true), 100)
    dispatchKeyEvent(stack, event("escape"), 200)

    const snap = prefixHudState()
    expect(snap.guide).toBeNull()
    expect(snap.entries).toHaveLength(0)
  })

  test("an expired sequence disarms without landing an entry", () => {
    configurePrefix({ key: "ctrl+a", timeoutMs: 1000 })
    const stack = [registration(1, "t", "tab.new")]

    dispatchKeyEvent(stack, event("a", true), 100)
    dispatchKeyEvent(stack, event("t"), 5000)

    const snap = prefixHudState()
    expect(snap.guide).toBeNull()
    expect(snap.entries).toHaveLength(0)
  })

  test("the feed keeps only the latest three entries", () => {
    const stack = ["t", "x", "y", "z"].map((key, index) => registration(index, key))

    dispatchKeyEvent(stack, event("a", true), 0)
    dispatchKeyEvent(stack, event("t"), 1)
    dispatchKeyEvent(stack, event("a", true), 1000)
    dispatchKeyEvent(stack, event("x"), 1001)
    dispatchKeyEvent(stack, event("a", true), 2000)
    dispatchKeyEvent(stack, event("y"), 2001)
    dispatchKeyEvent(stack, event("a", true), 3000)
    dispatchKeyEvent(stack, event("z"), 3001)

    const strokes = prefixHudState().entries.map((entry) => entry.stroke)
    expect(strokes).toEqual(["x", "y", "z"])
  })

  test("a direct modifier chord lands an entry with an empty prefixKey", () => {
    const stack: RegisteredBinding[] = [
      { id: 1, config: () => ({ enabled: true, bindings: [{ key: "ctrl+t", cmd: () => {}, id: "tab.new" }] }) },
    ]

    dispatchKeyEvent(stack, event("t", true), 100)

    expect(prefixHudState().entries[0]).toMatchObject({ prefixKey: "", stroke: "ctrl+t", action: "tab.new" })
  })

  test("a plain pane letter does not land an entry", () => {
    const stack: RegisteredBinding[] = [
      { id: 1, config: () => ({ enabled: true, bindings: [{ key: "j", cmd: () => {}, id: "sidebar.nav" }] }) },
    ]

    dispatchKeyEvent(stack, event("j"), 100)

    expect(prefixHudState().entries).toHaveLength(0)
  })

  test("a shift+letter chord does not land an entry — it is just typing uppercase", () => {
    const stack: RegisteredBinding[] = [
      { id: 1, config: () => ({ enabled: true, bindings: [{ key: "shift+p", cmd: () => {}, id: "sidebar.pin" }] }) },
    ]

    dispatchKeyEvent(stack, { ...event("p"), shift: true }, 100)

    expect(prefixHudState().entries).toHaveLength(0)
  })

  test("a prefix binding without an id falls back to its chord as the action", () => {
    const stack = [registration(1, "t")]

    dispatchKeyEvent(stack, event("a", true), 100)
    dispatchKeyEvent(stack, event("t"), 200)

    expect(prefixHudState().entries[0]?.action).toBe("t")
  })
})
