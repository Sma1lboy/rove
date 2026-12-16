import { describe, expect, test } from "bun:test"
import { chatOnScreen, resumesChat } from "../src/rail/phone-return.ts"

const screen = { pane: "workspace", page: null, group: null, composing: false, task: null, listed: true } as const

describe("which chat a phone comes back to", () => {
  test("a group or a bot's chat on screen is remembered, an ordinary session is not", () => {
    expect(chatOnScreen({ ...screen, page: "bots", group: "g1" })).toEqual({ group: "g1" })
    expect(chatOnScreen({ ...screen, task: { id: "b1", bot: true } })).toEqual({ bot: "b1" })
    expect(chatOnScreen({ ...screen, task: { id: "t1", bot: false } })).toBeNull()
    expect(chatOnScreen({ ...screen, page: "bots" })).toBeNull()
    expect(chatOnScreen({ ...screen, composing: true, task: { id: "b1", bot: true } })).toBeNull()
  })

  test("going back to the list forgets it, so a reload stays on the list", () => {
    expect(chatOnScreen({ ...screen, pane: "sidebar", page: "bots", group: "g1" })).toBeNull()
    expect(chatOnScreen({ ...screen, pane: "sidebar", task: { id: "b1", bot: true } })).toBeNull()
  })

  test("nothing is decided before the sessions are listed", () => {
    expect(chatOnScreen({ ...screen, listed: false })).toBe("unknown")
    expect(chatOnScreen({ ...screen, listed: true })).toBeNull()
  })

  test("a reload reopens only the chat that was open, never another one", () => {
    expect(resumesChat({ group: "g1" }, { page: "bots", group: "g1", taskId: "b1" })).toBe(true)
    expect(resumesChat({ group: "g1" }, { page: "bots", group: "g2", taskId: null })).toBe(false)
    expect(resumesChat({ group: "g1" }, { page: null, group: "g1", taskId: null })).toBe(false)
    expect(resumesChat({ bot: "b1" }, { page: null, group: null, taskId: "b1" })).toBe(true)
    expect(resumesChat({ bot: "b1" }, { page: null, group: null, taskId: "b2" })).toBe(false)
    expect(resumesChat({ bot: "b1" }, { page: "routines", group: null, taskId: "b1" })).toBe(false)
    expect(resumesChat(null, { page: "bots", group: "g1", taskId: "b1" })).toBe(false)
  })
})
