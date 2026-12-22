import { expect, test, vi } from "vitest"
import { publishTaskAction } from "../../src/tui-react/workspace/actions/publish-task-action"

function setup(preflight: object, yes = true) {
  const said: string[] = []
  const publish = vi.fn(async () => ({ branch: "feat", pushed: true, pr: { url: "https://x/9" } }))
  const confirm = vi.fn(async (_body: string) => yes)
  const say = (message: string) => void said.push(message)
  const deps = {
    host: "dev",
    preflight: async () => ({ branch: "feat", landedOn: "main", baseDir: "/r", ...preflight }) as never,
    publish,
    confirm,
    notifyInfo: say,
    notifyNeedsInput: say,
    notifyError: say,
    t: (key: string, params?: Record<string, string | number>) => `${key} ${JSON.stringify(params ?? {})}`,
  }
  return { deps, said, publish, confirm }
}

test("the question names the computer and the open pull request, and a dirty checkout there does not stop a push", async () => {
  const h = setup({ refusal: "MAIN_CHECKOUT_DIRTY", prs: [{ state: "open", number: 9 }] })
  expect(await publishTaskAction(h.deps)).toBe(true)
  expect(h.confirm.mock.calls[0]?.[0]).toBe('worktrees.land.publishOpenBody {"branch":"feat","host":"dev","number":9}')
  expect(h.said).toEqual(['worktrees.land.published {"branch":"feat","number":"9"}'])
})

test("nothing is pushed when there is nothing to push, or the person says no", async () => {
  for (const h of [
    setup({ refusal: "EMPTY_BRANCH" }),
    setup({ prs: [{ state: "merged", number: 9, base: "main", newCommits: 0 }] }),
    setup({}, false),
  ]) {
    expect(await publishTaskAction(h.deps)).toBe(false)
    expect(h.publish).not.toHaveBeenCalled()
  }
})
