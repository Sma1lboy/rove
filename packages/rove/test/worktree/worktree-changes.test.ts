import {
  parsePorcelain,
  pickPushedChanges,
  sameWorktreeChanges,
} from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import { describe, expect, test } from "vitest"

describe("parsePorcelain", () => {
  test("returns zeros for empty input", () => {
    expect(parsePorcelain("")).toEqual({ added: 0, deleted: 0 })
  })

  test("counts modified, added, untracked as `added`", () => {
    const text = [" M src/a.ts", "M  src/b.ts", "A  src/c.ts", "?? src/d.ts", ""].join("\n")
    expect(parsePorcelain(text)).toEqual({ added: 4, deleted: 0 })
  })

  test("counts deletions in either column as `deleted`", () => {
    const text = [" D src/a.ts", "D  src/b.ts", "AD src/c.ts", ""].join("\n")
    expect(parsePorcelain(text)).toEqual({ added: 0, deleted: 3 })
  })

  test("ignores branch-header line if present", () => {
    const text = ["## main...origin/main [ahead 2, behind 1]", " M src/a.ts", " D src/b.ts", ""].join("\n")
    expect(parsePorcelain(text)).toEqual({ added: 1, deleted: 1 })
  })
})

describe("pickPushedChanges", () => {
  const pushed = new Map([["/wt/a", { added: 3, deleted: 1 }]])

  test("null/undefined map → null (local-poller fallback engages)", () => {
    expect(pickPushedChanges(null, "/wt/a")).toBeNull()
    expect(pickPushedChanges(undefined, "/wt/a")).toBeNull()
  })

  test("absent keys share one zeros reference (memo-equality friendly)", () => {
    expect(pickPushedChanges(pushed, "/wt/x")).toBe(pickPushedChanges(new Map(), "/wt/y"))
  })
})

describe("sameWorktreeChanges", () => {
  test("compares both counts", () => {
    expect(sameWorktreeChanges({ added: 1, deleted: 2 }, { added: 1, deleted: 2 })).toBe(true)
    expect(sameWorktreeChanges({ added: 1, deleted: 2 }, { added: 1, deleted: 3 })).toBe(false)
    expect(sameWorktreeChanges({ added: 0, deleted: 0 }, { added: 1, deleted: 0 })).toBe(false)
  })

  test("a change in `ahead` alone is a change", () => {
    expect(sameWorktreeChanges({ added: 0, deleted: 0, ahead: 0 }, { added: 0, deleted: 0, ahead: 1 })).toBe(false)
    expect(sameWorktreeChanges({ added: 0, deleted: 0 }, { added: 0, deleted: 0, ahead: 0 })).toBe(false)
    expect(sameWorktreeChanges({ added: 0, deleted: 0, ahead: 2 }, { added: 0, deleted: 0, ahead: 2 })).toBe(true)
  })
})

describe("pickPushedChanges and the daemon's unreadable list", () => {
  test("separates counts, not-collected, and could-not-read", () => {
    const pushed = new Map<string, { added: number; deleted: number } | null>([
      ["/wt/ok", { added: 2, deleted: 1 }],
      ["/wt/broken", null],
    ])
    expect(pickPushedChanges(pushed, "/wt/ok")).toEqual({ added: 2, deleted: 1 })
    expect(pickPushedChanges(pushed, "/wt/broken")).toBe("unknown")
    expect(pickPushedChanges(pushed, "/wt/never-collected")).toEqual({ added: 0, deleted: 0 })
  })
})
