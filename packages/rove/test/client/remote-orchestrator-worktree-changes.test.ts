import {
  type WorktreeChangesMap,
  parseWorktreeChangesPayload,
  sameWorktreeChangesMap,
} from "@sma1lboy/rove-client/client/remote-orchestrator-worktree-changes.ts"
import { describe, expect, it } from "vitest"

describe("worktree.changes pure helpers", () => {
  it("parseWorktreeChangesPayload maps the daemon's unreadable paths to null", () => {
    expect(parseWorktreeChangesPayload({ changes: { "/wt": { added: 1, deleted: 0 } } })).toEqual(
      new Map([["/wt", { added: 1, deleted: 0 }]]),
    )
    const withUnreadable = parseWorktreeChangesPayload({
      changes: { "/wt": { added: 1, deleted: 0 } },
      unreadable: ["/wt/broken"],
    })
    expect(withUnreadable?.has("/wt/broken")).toBe(true)
    expect(withUnreadable?.get("/wt/broken")).toBeNull()
  })

  it("tells a folder outside git from one that could not be read", () => {
    const map = parseWorktreeChangesPayload({ changes: {}, unreadable: ["/plain", "/broken"], noRepo: ["/plain"] })
    expect(map).toEqual(
      new Map([
        ["/plain", "no-repo"],
        ["/broken", null],
      ]),
    )
    expect(sameWorktreeChangesMap(new Map([["/plain", null]]), new Map([["/plain", "no-repo"]]))).toBe(false)
  })

  it("sameWorktreeChangesMap tells an unreadable entry from a missing one", () => {
    const unreadable: WorktreeChangesMap = new Map([["/wt", null]])
    expect(sameWorktreeChangesMap(unreadable, new Map([["/wt", null]]))).toBe(true)
    expect(sameWorktreeChangesMap(unreadable, new Map([["/wt", { added: 0, deleted: 0 }]]))).toBe(false)
    expect(sameWorktreeChangesMap(unreadable, new Map())).toBe(false)
  })
})
