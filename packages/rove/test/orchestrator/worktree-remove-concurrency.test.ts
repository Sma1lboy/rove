import { WORKTREE_REMOVE_CONCURRENCY } from "@sma1lboy/rove-core/orchestrator/worktree/concurrency.ts"
import { type RemoveDeps, removeWorktree } from "@sma1lboy/rove-core/orchestrator/worktree/manager-remove.ts"
import { describe, expect, it } from "vitest"

describe("removeWorktree under a batch delete", () => {
  it("runs at most WORKTREE_REMOVE_CONCURRENCY removals at once and still finishes every one", async () => {
    let active = 0
    let peak = 0
    const release: Array<() => void> = []
    const deps = {
      execForPath: () => ({ isRemote: false, exists: async () => false }),
      findRepoFor: async () => {
        active++
        peak = Math.max(peak, active)
        await new Promise<void>((resolve) => release.push(resolve))
        active--
        return null
      },
    } as unknown as RemoveDeps

    const all = Promise.all(Array.from({ length: 6 }, (_, i) => removeWorktree(deps, `/tmp/wt-${i}`)))
    for (let done = 0; done < 6; done++) {
      await expect.poll(() => release.length).toBeGreaterThan(0)
      expect(active).toBeLessThanOrEqual(WORKTREE_REMOVE_CONCURRENCY)
      release.shift()?.()
    }
    await all
    expect(peak).toBe(WORKTREE_REMOVE_CONCURRENCY)
  })
})
