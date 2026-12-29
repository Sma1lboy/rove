import { afterEach, beforeEach, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { commitRuns } from "../src/review/commit-run.ts"
import { landFlow, syncBaseFlow } from "../src/sessions/task-flows.tsx"
import { createStore } from "../src/store.ts"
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
  commitRuns.set({})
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
    if (op === "task.landPreflight" && preflight instanceof Error) throw preflight
    if (op === "task.landPreflight") return { landedOn: "main", ahead: 1, ...preflight }
    return op === "task.land" ? land : { prompt: "p" }
  }
  const model = {
    tasks: createStore({ tasks: row.machine ? [] : [task] }),
    remote: createStore(row.machine ? [task] : []),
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
  expect(calls).toEqual(["task.landPreflight", ...(next === "commit" ? ["commit", "tab.send"] : [next])])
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
  await Bun.sleep(0)
  expect(kept.calls.slice(-2)).toEqual(["commit", "tab.send"])
})

test("the confirm is red only when landing removes a worktree", async () => {
  const keeps = { why: "uncommitted", files: ["n.md"] }
  const repo = { status: "ready", landedOn: "main", ahead: 1, keeps }
  const tone = async (preflight: object) => {
    const { model, task } = setup(preflight)
    await landFlow(model, task)
    return (dialog.get() as ReactElement<{ tone: string }>).props.tone
  }
  expect(await tone({})).toBe("danger")
  expect(await tone({ keeps })).toBe("primary")
  expect(
    await tone({
      repos: [
        { ...repo, name: "a" },
        { ...repo, name: "b" },
      ],
    }),
  ).toBe("primary")
  expect(
    await tone({
      repos: [
        { ...repo, name: "a" },
        { ...repo, name: "b", keeps: undefined },
      ],
    }),
  ).toBe("danger")
})

test("a slow PR check shows at once that it is looking, and closing that drops the answer", async () => {
  const { model, task } = setup({ prs: [] })
  let answer = (_: object) => {}
  model.client.request = (() =>
    new Promise((resolve) => {
      answer = resolve
    })) as never
  const landing = landFlow(model, task)
  await Bun.sleep(450)
  expect(dialog.get()).not.toBeNull()
  dialog.set(null)
  const first = answer
  const again = landFlow(model, task)
  expect(answer).not.toBe(first)
  first({ landedOn: "main", ahead: 1 })
  await landing
  expect(dialog.get()).toBeNull()
  const second = answer
  await landFlow(model, task)
  expect(answer).toBe(second)
  second({ landedOn: "main", ahead: 1 })
  await again
  expect(dialog.get()).not.toBeNull()
})

const away = { machine: { id: "far", label: "far" } }

test("a session on another computer is published, and the dialog says what its PR is", async () => {
  const open7 = setup(
    { refusal: "MAIN_CHECKOUT_DIRTY", conflicts: ["a.ts"], prs: [{ state: "open", number: 7 }] },
    away,
    { landedOn: "main", commit: "abcdef123", published: { prUrl: "https://github.com/o/r/pull/7", prError: null } },
  )
  await landFlow(open7.model, open7.task)
  expect(open().body).toContain("far")
  expect(open().body).toContain("PR #7, which is already open")
  expect(open().confirmLabel).toBe("Push to PR")
  await open().onConfirm()
  expect(open7.calls).toEqual(["task.landPreflight", "task.land"])

  const unread = setup({ prs: [{ state: "unread" }] }, away)
  await landFlow(unread.model, unread.task)
  expect(open().body).not.toContain("too old to check")
  expect(open().body).toContain("GitHub did not answer")

  const merged = setup({ prs: [{ state: "merged", number: 7, newCommits: 0 }] }, away)
  await landFlow(merged.model, merged.task)
  await open().onConfirm()
  expect(merged.calls).toEqual(["task.landPreflight", "task.archive"])
})

test("publishing several repositories says for each one whether it was pushed, and is an error when one was not", async () => {
  const pr = { url: "https://github.com/o/web/pull/7" }
  const repos = [
    { name: "web", branch: "feat", pushed: true, pr },
    { name: "docs", branch: "feat", pushed: false, pr: null, unchanged: true },
    { name: "api", branch: "feat", pushed: false, pr: null, error: "remote rejected" },
  ]
  const several = setup({ prs: [] }, { ...away, extraRepoCount: 2 } as Partial<TaskRow>, {
    landedOn: "main",
    commit: "abcdef123",
    published: { prUrl: pr.url, prError: null, repos },
  })
  await landFlow(several.model, several.task)
  expect(open().body).toContain("3 repositories on far")
  await open().onConfirm()
  const [said] = toasts.get()
  expect(said?.text).toContain("Pushed 1 of 3 repositories")
  expect(said?.text).toContain(`web: PR ${pr.url}`)
  expect(said?.text).toContain("docs: no commits")
  expect(said?.text).toContain("api: not pushed: remote rejected")
  expect(said?.tone).toBe("error")
})

test("code on another computer with its agent here is published from there, and the dialog names the computer and the repository", async () => {
  const linked = setup({ prs: [] }, { workspaceOn: "far", kind: "dir", ownsBranch: true, repo: "/links/demo" })
  await landFlow(linked.model, linked.task)
  expect(open().body).toContain("of demo lives on far")
  expect(open().confirmLabel).toBe("Push & open PR")
})

test("another computer too old to be asked still publishes and says the PR is unknown; one that is gone opens nothing", async () => {
  const old = setup(new BridgeRequestError("MACHINE_VERSION_SKEW", "old"), away)
  await landFlow(old.model, old.task)
  expect(open().body).toContain("too old to check")
  const ignored = setup({}, away)
  await landFlow(ignored.model, ignored.task)
  expect(open().body).toContain("too old to check")
  dialog.set(null)
  const gone = setup(new BridgeRequestError("MACHINE_UNREACHABLE", "far is not answering"), away)
  await landFlow(gone.model, gone.task)
  expect(dialog.get()).toBeNull()
  expect(toasts.get().at(-1)?.text).toContain("far is not answering")
})

test("a push whose other repositories could not be checked is not shown as a success", async () => {
  const published = { prUrl: "https://x/7", prError: null, othersUnread: true }
  const { model, task } = setup({}, { machine: { id: "dev", label: "dev" } as never }, { landedOn: "x", published })
  await landFlow(model, task)
  await open().onConfirm()
  expect(toasts.get()[0]).toMatchObject({ tone: "error" })
  expect(toasts.get()[0]?.text).toContain("dev did not say whether this session has others")
  expect(toasts.get()[0]?.text).toContain("https://x/7")
})

test("a sync the other computer never answered is not called a failure", async () => {
  const lost = new BridgeRequestError("MACHINE_NO_ANSWER", "may or may not have happened", {})
  const client = { request: async () => Promise.reject(lost) }
  const model = {
    client,
    tasks: createStore({ tasks: [{ id: "t", label: "t" } as TaskRow] }),
    remote: createStore([] as TaskRow[]),
  } as unknown as AppModel
  await syncBaseFlow(model, "t")
  expect(toasts.get()[0]?.text).toBe(lost.message)
})
