import { describe, expect, test } from "bun:test"
import type { LiveSession } from "../../src/tui-react/panes/sidebar/orphan-tabs"
import { sameSessions } from "../../src/tui-react/panes/sidebar/use-host-sessions"

const session = (over: Partial<LiveSession> = {}): LiveSession =>
  ({ key: "task-1:tab-1", alive: true, title: "claude", ...over }) as LiveSession

describe("sameSessions", () => {
  test("reports a change on each field the tree reads", () => {
    expect(sameSessions([session()], [session({ key: "task-2:tab-1" })])).toBe(false)
    expect(sameSessions([session()], [session({ alive: false })])).toBe(false)
    expect(sameSessions([session()], [session({ title: "codex" })])).toBe(false)
    expect(sameSessions([session()], [session({ restored: true })])).toBe(false)
    expect(sameSessions([session({ restored: true })], [session({ restored: true })])).toBe(true)
  })

  test("a respawned shell changes the inventory even when its key, title and liveness match", () => {
    expect(sameSessions([session({ pid: 101 })], [session({ pid: 202 })])).toBe(false)
    expect(sameSessions([session()], [session({ pid: 202 })])).toBe(false)
    expect(sameSessions([session({ pid: 101 })], [session({ pid: null })])).toBe(false)
    expect(sameSessions([session({ pid: 101 })], [session({ pid: 101 })])).toBe(true)
    expect(sameSessions([], [])).toBe(true)
  })
})
