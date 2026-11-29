import { describe, expect, it } from "vitest"
import { MockTaskPty } from "../../src/tui/panes/terminal/pty-mock"
import type { TaskPtyOpts } from "../../src/tui/panes/terminal/pty-types"
import { PtyRegistry } from "../../src/tui/panes/terminal/registry"

const mockFactory = (opts: TaskPtyOpts) => new MockTaskPty(opts)

describe("PtyRegistry", () => {
  it("acquire reuses the live PTY for the same task (engine keeps running)", () => {
    const reg = new PtyRegistry(mockFactory)
    const a = reg.acquire("t1", "/wt")
    const b = reg.acquire("t1", "/wt")
    expect(b).toBe(a)
    expect(reg.size).toBe(1)
  })

  it("acquire replaces an externally-killed PTY instead of returning a corpse", () => {
    const reg = new PtyRegistry(mockFactory)
    const a = reg.acquire("t1", "/wt")
    a.kill()
    const b = reg.acquire("t1", "/wt")
    expect(b).not.toBe(a)
    expect(b.killed).toBe(false)
  })

  it("get/has hide dead PTYs and prune them", () => {
    const reg = new PtyRegistry(mockFactory)
    const a = reg.acquire("t1", "/wt")
    expect(reg.has("t1")).toBe(true)
    a.kill()
    expect(reg.get("t1")).toBeNull()
    expect(reg.has("t1")).toBe(false)
    expect(reg.size).toBe(0)
  })

  it("release kills and forgets; releasing an absent id is a no-op", () => {
    const reg = new PtyRegistry(mockFactory)
    const a = reg.acquire("t1", "/wt")
    reg.release("t1")
    expect(a.killed).toBe(true)
    expect(reg.size).toBe(0)
    reg.release("missing")
  })

  it("releaseAll leaves no live shells behind", () => {
    const reg = new PtyRegistry(mockFactory)
    const a = reg.acquire("t1", "/a")
    const b = reg.acquire("t2", "/b")
    reg.releaseAll()
    expect(a.killed).toBe(true)
    expect(b.killed).toBe(true)
    expect(reg.size).toBe(0)
  })

  it("reset kills the old shell and hands back a fresh one", () => {
    const reg = new PtyRegistry(mockFactory)
    const a = reg.acquire("t1", "/wt")
    const fresh = reg.reset("t1", "/wt")
    expect(a.killed).toBe(true)
    expect(fresh).not.toBe(a)
    expect(reg.get("t1")).toBe(fresh)
  })

  it("resetIfCurrent only replaces the expected live PTY", () => {
    const reg = new PtyRegistry(mockFactory)
    const first = reg.acquire("t1", "/wt")
    const second = reg.reset("t1", "/wt")

    expect(reg.resetIfCurrent("t1", first, "/wt")).toBeNull()
    expect(second.killed).toBe(false)
    expect(reg.get("t1")).toBe(second)

    const third = reg.resetIfCurrent("t1", second, "/wt")
    expect(third).not.toBeNull()
    expect(second.killed).toBe(true)
    expect(reg.get("t1")).toBe(third)
  })
})

describe("releaseWhere (task-scoped teardown)", () => {
  it("kills exactly the matching task's tab PTYs and leaves the rest alive", () => {
    const reg = new PtyRegistry(mockFactory)
    const a1 = reg.acquire("task-a::tab-1", "/a")
    const a2 = reg.acquire("task-a::tab-2", "/a")
    const b1 = reg.acquire("task-b::tab-1", "/b")
    reg.releaseWhere((id) => id.startsWith("task-a::"))
    expect(a1.killed).toBe(true)
    expect(a2.killed).toBe(true)
    expect(b1.killed).toBe(false)
    expect(reg.size).toBe(1)
  })
})
