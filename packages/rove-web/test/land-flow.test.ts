import { afterEach, beforeEach, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"
import { landFlow } from "../src/sessions/task-flows.tsx"
import { dialog, toasts } from "../src/ui.ts"

const page = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement }
beforeEach(() => {
  Object.assign(globalThis, {
    window: { setTimeout: (run: () => void) => void run(), matchMedia: () => ({ matches: false }) },
    HTMLElement: class {},
    document: { activeElement: null, body: null, documentElement: {} },
  })
})
afterEach(() => {
  dialog.set(null)
  toasts.set([])
  Object.assign(globalThis, page)
})

function setup(
  preflight: object,
  row: Partial<TaskRow> = {},
  land: object = { landedOn: "main", commit: "abcdef123" },
) {
  const task = { id: "t", title: "t", label: "t", kind: "task", branch: "feat", pr: null, ...row } as TaskRow
  const calls: string[] = []
  const request = async (op: string, args: { kind?: string }) => {
    calls.push(args.kind ?? op)
    if (op === "task.landPreflight") return { landedOn: "main", ahead: 1, ...preflight }
    return op === "task.land" ? land : { prompt: "p" }
  }
  const model = {
    tasks: { get: () => ({ tasks: [task] }) },
    remote: { get: () => [] },
    tabs: { get: () => ({}) },
    selection: { get: () => ({ taskId: "t", tabId: null }) },
    engineTarget: () => ({ taskId: "t" }),
    client: { request },
    act: request,
  } as unknown as AppModel
  return { model, task, calls }
}

const open = () =>
  (dialog.get() as ReactElement<{ title: string; body: string; confirmLabel: string; onConfirm: () => Promise<void> }>)
    .props

test.each([
  [{ conflicts: ["a.ts"] }, "a.ts", "landConflicts"],
  [{ ahead: 0, refusal: "EMPTY_BRANCH_DIRTY_WORKTREE", dirtyFiles: ["b.ts"] }, "b.ts", "commit"],
  [{ ahead: 0, refusal: "EMPTY_BRANCH_DIRTY_WORKTREE", landed: true, dirtyFiles: ["d.ts"] }, "d.ts", "commit"],
  [{ refusal: "MAIN_CHECKOUT_DIRTY", baseDir: "/repo", dirtyFiles: ["c.ts"] }, "/repo", "task.landPreflight"],
  [{ ahead: 0, refusal: "EMPTY_BRANCH", landed: true }, "main", "task.archive"],
  [{ prs: [{ state: "merged", number: 9, newCommits: 0 }] }, "#9", "task.archive"],
  [
    { prs: [{ state: "merged", number: 9, newCommits: 0 }], keeps: { why: "uncommitted", files: ["e.ts"] } },
    "e.ts",
    "commit",
  ],
])("a branch that cannot land says why and its button does the next step: %o", async (preflight, names, next) => {
  const { model, task, calls } = setup(preflight)
  await landFlow(model, task)
  expect(open().body).toContain(names)
  await open().onConfirm()
  await Bun.sleep(0)
  expect(calls).toEqual(["task.landPreflight", next])
})

test("with several repositories the confirm says for each one whether its worktree goes", async () => {
  const repo = { status: "ready", landedOn: "main", ahead: 1 }
  const repos = [
    { ...repo, name: "web" },
    { ...repo, name: "api", landedOn: "dev", keeps: { why: "uncommitted", files: ["n.md"] } },
    { ...repo, name: "docs", status: "skipped" },
  ]
  const { model, task } = setup({ repos })
  await landFlow(model, task)
  const [web, api, ...rest] = open().body.split("\n\n")
  expect(web).toMatch(/^web: .*into main .*then remove this worktree/)
  expect(api).toMatch(/^api: .*into dev .*This worktree stays.*n\.md/)
  expect(rest).toEqual([])
})

test("the confirm names what stays, and an open PR, and says so only when it is true", async () => {
  const plain = setup({})
  await landFlow(plain.model, plain.task)
  expect(open().body).toContain("then remove this worktree")
  expect(open().body).not.toContain("PR")
  const kept = setup(
    { keeps: { why: "uncommitted", files: ["n.md"] }, prs: [{ state: "open", number: 7 }] },
    {},
    { landedOn: "main", commit: "abcdef123", worktree: { removed: false, reason: "DIRTY" } },
  )
  await landFlow(kept.model, kept.task)
  expect(open().body).not.toContain("remove this worktree")
  expect(open().body).toContain("n.md")
  expect(open().body).toContain("#7")
  await open().onConfirm()
  expect(toasts.get()[0]?.text).toContain("n.md")
  toasts.get()[0]?.action?.run()
  expect(kept.calls.at(-1)).toBe("commit")
})
