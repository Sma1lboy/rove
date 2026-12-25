import { describe, expect, test } from "bun:test"
import { chatLeftOpen, chatOnScreen, noteChatOpen, resumesChat } from "../src/rail/phone-return.ts"

const screen = { pane: "workspace", page: null, group: null, composing: false, task: null, listed: true } as const

describe("which chat a phone comes back to", () => {
  test("a group, a bot's chat or an ordinary session on screen is remembered", () => {
    expect(chatOnScreen({ ...screen, page: "bots", group: "g1" })).toEqual({ group: "g1" })
    expect(chatOnScreen({ ...screen, task: "b1" })).toEqual({ task: "b1" })
    expect(chatOnScreen({ ...screen, task: "t1" })).toEqual({ task: "t1" })
    expect(chatOnScreen({ ...screen, page: "bots" })).toBeNull()
    expect(chatOnScreen({ ...screen, composing: true, task: "b1" })).toBeNull()
  })

  test("going back to the list forgets it, so a reload stays on the list", () => {
    expect(chatOnScreen({ ...screen, pane: "sidebar", page: "bots", group: "g1" })).toBeNull()
    expect(chatOnScreen({ ...screen, pane: "sidebar", task: "b1" })).toBeNull()
  })

  test("nothing is decided before the sessions are listed", () => {
    expect(chatOnScreen({ ...screen, listed: false })).toBe("unknown")
    expect(chatOnScreen({ ...screen, listed: true })).toBeNull()
  })

  test("a reload reopens only the chat that was open, never another one", () => {
    expect(resumesChat({ group: "g1" }, { page: "bots", group: "g1", taskId: "b1" })).toBe(true)
    expect(resumesChat({ group: "g1" }, { page: "bots", group: "g2", taskId: null })).toBe(false)
    expect(resumesChat({ group: "g1" }, { page: null, group: "g1", taskId: null })).toBe(false)
    expect(resumesChat({ task: "b1" }, { page: null, group: null, taskId: "b1" })).toBe(true)
    expect(resumesChat({ task: "b1" }, { page: null, group: null, taskId: "b2" })).toBe(false)
    expect(resumesChat({ task: "b1" }, { page: "routines", group: null, taskId: "b1" })).toBe(false)
    expect(resumesChat(null, { page: "bots", group: "g1", taskId: "b1" })).toBe(false)
  })

  test("what an older version stored for a bot's chat still counts", () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")
    const kept = new Map<string, string>()
    const box = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    }
    Object.defineProperty(globalThis, "sessionStorage", { value: box, configurable: true })
    try {
      kept.set("rove.web.phoneChat", "bot:b1")
      expect(chatLeftOpen()).toEqual({ task: "b1" })
      for (const place of [{ task: "t1" }, { group: "g1" }, null]) {
        noteChatOpen(place)
        expect(chatLeftOpen()).toEqual(place)
      }
    } finally {
      if (real) Object.defineProperty(globalThis, "sessionStorage", real)
      else Reflect.deleteProperty(globalThis, "sessionStorage")
    }
  })
})
