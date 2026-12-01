import type { ExecCtx } from "@sma1lboy/rove-core/orchestrator/worktree/exec-deps.ts"
import { type ListDeps, adoptablePaths } from "@sma1lboy/rove-core/orchestrator/worktree/manager-list.ts"
import { expect, it } from "vitest"

const MAIN = "/repos/beta"
const LINKED = "/repos/beta-feature"

const PORCELAIN = [
  `worktree ${MAIN}\nHEAD aaa\nbranch refs/heads/main\n`,
  `worktree ${LINKED}\nHEAD bbb\nbranch refs/heads/feature\n`,
].join("\n")

function deps(): ListDeps {
  return {
    ctxFor: () => ({ dir: MAIN, remote: false }) as unknown as ExecCtx,
    async runGitStdout(_ctx, args) {
      if (args[0] === "worktree") return PORCELAIN
      throw new Error(`unexpected git ${args.join(" ")}`)
    },
    runGitStdoutAt: async () => "",
    isDirty: async () => false,
  }
}

const ctx = (dir: string): ExecCtx => ({ dir, remote: false }) as unknown as ExecCtx

it("never offers the repository's primary checkout, even when asked from a linked worktree", async () => {
  expect(await adoptablePaths(deps(), ctx(LINKED))).toEqual([])
})

it("still offers a sibling linked worktree when asked from the primary checkout", async () => {
  expect(await adoptablePaths(deps(), ctx(MAIN))).toEqual([{ path: LINKED, branch: "feature", head: "bbb" }])
})
