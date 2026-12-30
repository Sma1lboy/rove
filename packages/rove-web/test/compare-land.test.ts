import { afterEach, beforeEach, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import { keepAttempt, landAttempt } from "../src/diff/compare-keep.tsx"
import type { AppModel } from "../src/model.ts"
import { dialog, toasts } from "../src/ui.ts"

interface Confirm {
  body: string
  onConfirm: () => Promise<void>
  escalate: {
    when: (err: unknown) => boolean
    body: (err: unknown) => string
    run: (secondary: boolean) => Promise<void>
  }
}

const attempt = (id: string, more: Partial<TaskRow> = {}) =>
  ({ id, title: id, label: id, branch: `b-${id}`, engine: { id, name: id }, ...more }) as TaskRow

function setup(
  rows: TaskRow[],
  over: {
    preflight?: object
    land?: () => object
    refuse?: (id: string, force: boolean) => Error | null
    owner?: string
  } = {},
) {
  const archived: string[] = []
  const restored: { taskId: string; only?: readonly string[] }[] = []
  const live = [...rows]
  const model = {
    remote: { get: () => live.filter((row) => row.machine) },
    tasks: { get: () => ({ tasks: live.filter((row) => !row.machine) }) },
    client: {
      request: async (op: string) => {
        if (op === "task.landPreflight") return over.preflight ?? { landedOn: "main", ahead: 1 }
        if (op === "machines.list") return { machines: [{ alias: "box", sandbox: true, sandboxOwner: over.owner }] }
        if (op === "diff.files") return { base: "main", files: [{ path: "x", scope: "working" }] }
        return over.land?.() ?? { landedOn: "main", commit: "abcdef123" }
      },
    },
    act: async (op: string, args: { taskId: string; archived: boolean; force?: boolean; only?: readonly string[] }) => {
      if (op !== "task.archive") return
      if (!args.archived) return void restored.push({ taskId: args.taskId, only: args.only })
      const err = over.refuse?.(args.taskId, args.force === true)
      if (err) throw err
      archived.push(args.taskId + (args.force ? "!" : ""))
      return { changed: [args.taskId, `${args.taskId}-child`] }
    },
  } as unknown as AppModel
  return { model, archived, restored, live }
}

const open = () => (dialog.get() as ReactElement<Confirm>).props
const failure = (run: Promise<void>) =>
  run.then(
    () => null,
    (err: unknown) => err as Error,
  )
const rows = () => [attempt("a"), attempt("b"), attempt("c")]

const page = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement }
const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true, writable: true })
  Object.assign(globalThis, {
    window: { setTimeout: () => 0 },
    HTMLElement: class {},
    document: { activeElement: null, body: null, documentElement: {} },
  })
})
afterEach(() => {
  dialog.set(null)
  toasts.set([])
  Object.assign(globalThis, page)
  if (storage) Object.defineProperty(globalThis, "localStorage", storage)
  else Reflect.deleteProperty(globalThis, "localStorage")
})

test("landing archives the attempts the dialog listed, and not one that joined while it was open", async () => {
  const [a, b, c] = rows() as [TaskRow, TaskRow, TaskRow]
  const { model, archived, live } = setup([a, b, c])
  await landAttempt(model, a, [a, b, c])
  live.push(attempt("late"))
  await open().onConfirm()
  expect(archived).toEqual(["b", "c"])
})

test("nothing is archived when the winner does not land", async () => {
  const round = rows()
  const refused = setup(round, { preflight: { landedOn: "main", refusal: "MAIN_CHECKOUT_DIRTY" } })
  await landAttempt(refused.model, round[0] as TaskRow, round)
  await open().onConfirm()
  dialog.set(null)

  const conflict = setup(round, {
    land: () => {
      throw new Error("LAND_CONFLICT: a.ts")
    },
  })
  await landAttempt(conflict.model, round[0] as TaskRow, round)
  const err = await failure(open().onConfirm())
  expect(err?.message).toContain("a.ts")
  expect(open().escalate.when(err)).toBe(false)

  const pushed = setup(round, { land: () => ({ landedOn: "", commit: "", published: { prUrl: null, prError: "x" } }) })
  await landAttempt(pushed.model, round[0] as TaskRow, round)
  await open().onConfirm()
  expect([...refused.archived, ...conflict.archived, ...pushed.archived]).toEqual([])
})

test("an attempt that cannot be archived is named, the rest still are, and the retry takes only what is left", async () => {
  const round = [...rows(), attempt("d")]
  const { model, archived } = setup(round, {
    refuse: (id, force) => (id === "b" && !force ? new BridgeRequestError("TASK_BUSY", "busy") : null),
  })
  await landAttempt(model, round[0] as TaskRow, round)
  const { onConfirm, escalate } = open()
  const err = await failure(onConfirm())
  expect(archived).toEqual(["c", "d"])
  expect(escalate.when(err)).toBe(true)
  expect(escalate.body(err)).toContain("b (b-b)")
  expect(escalate.body(err)).not.toContain("b-c")
  await escalate.run(false)
  expect(archived).toEqual(["c", "d", "b!"])
})

test("the dialog names running attempts, stops only those, and never archives a sandbox's owner", async () => {
  const round = [
    attempt("a"),
    attempt("b", { activity: { state: "running", forMs: 1 } }),
    attempt("c", { workspaceOn: "box" }),
    attempt("d"),
  ]
  const preflight = { landedOn: "main", ahead: 1, keeps: { why: "uncommitted", files: ["x"] } }
  const { model, archived } = setup(round, { owner: "c", preflight })
  await landAttempt(model, round[0] as TaskRow, round)
  const { body, onConfirm } = open()
  expect(body).toContain("worktree stays")
  expect(body).not.toContain("remove this worktree")
  expect(body).toContain("(1): b (b-b)")
  expect(body).toContain("(1): c (b-c)")
  await onConfirm()
  expect(archived).toEqual(["b!", "d"])
})

test("keeping one of three idle attempts archives the others at once, and Undo brings back only what that archived", async () => {
  const round = rows()
  const { model, archived, restored } = setup(round)
  await keepAttempt(model, round[0] as TaskRow, round)
  expect(dialog.get()).toBeNull()
  expect(archived).toEqual(["b", "c"])
  expect(toasts.get().map((toast) => toast.text)).toEqual(["Archived 2 attempts"])
  toasts.get()[0]?.action?.run()
  expect(restored).toEqual([
    { taskId: "b", only: ["b", "b-child"] },
    { taskId: "c", only: ["c", "c-child"] },
  ])
})

test("keeping one while another still works asks first and archives nothing before the answer", async () => {
  const round = [attempt("a"), attempt("b", { activity: { state: "running", forMs: 1 } }), attempt("c")]
  const { model, archived } = setup(round)
  await keepAttempt(model, round[0] as TaskRow, round)
  expect(open().body).toContain("(1): b (b-b)")
  expect(archived).toEqual([])
  await open().onConfirm()
  expect(archived).toEqual(["b!", "c"])
  expect(toasts.get()[0]?.action).toBeDefined()
})

test("Keep names an idle attempt it could not archive, with no dialog", async () => {
  const round = rows()
  const { model, archived } = setup(round, { refuse: (id) => (id === "b" ? new Error("disk") : null) })
  await keepAttempt(model, round[0] as TaskRow, round)
  expect(dialog.get()).toBeNull()
  expect(archived).toEqual(["c"])
  expect(toasts.get().some((toast) => String(toast.text).includes("b (b-b): disk"))).toBe(true)
})

test("Keep names what it could not archive too, and says it in a toast when another dialog took its place", async () => {
  const round = [attempt("a"), attempt("b"), attempt("c", { activity: { state: "running", forMs: 1 } })]
  const { model, archived } = setup(round, { refuse: (id) => (id === "b" ? new Error("disk") : null) })
  await keepAttempt(model, round[0] as TaskRow, round)
  const { onConfirm } = open()
  dialog.set("another dialog")
  await onConfirm()
  expect(archived).toEqual(["c!"])
  expect(toasts.get().some((toast) => String(toast.text).includes("b (b-b): disk"))).toBe(true)
})

test("a failed landing is told in a toast once its dialog is gone, and Keep names a sandbox it left alone", async () => {
  const round = rows()
  const conflict = setup(round, {
    land: () => {
      throw new Error("LAND_CONFLICT: a.ts")
    },
  })
  await landAttempt(conflict.model, round[0] as TaskRow, round)
  const { onConfirm } = open()
  dialog.set("another dialog")
  await failure(onConfirm())
  expect(toasts.get().some((toast) => String(toast.text).includes("a.ts"))).toBe(true)

  const pair = [attempt("a"), attempt("c", { workspaceOn: "box" })]
  const boxed = setup(pair, { owner: "c" })
  await keepAttempt(boxed.model, pair[0] as TaskRow, pair)
  expect(toasts.get().some((toast) => String(toast.text).includes("c (b-c)"))).toBe(true)
  expect(boxed.archived).toEqual([])
})

test("a remembered sandbox that is closed by now does not keep its old owner from being archived", async () => {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return store.size
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  })
  const round = rows()
  const before = setup(round, { owner: "c" })
  await landAttempt(before.model, round[0] as TaskRow, round)
  expect(open().body).toContain("c (b-c)")
  const { model, archived } = setup(round)
  await landAttempt(model, round[0] as TaskRow, round)
  await open().onConfirm()
  expect(archived).toEqual(["b", "c"])
})

test("a round on another machine: landing publishes and archives nothing, Keep archives the rest over there", async () => {
  const machine = { id: "deck", label: "Deck" }
  const round = [attempt("a", { machine }), attempt("b", { machine }), attempt("c", { machine })]
  const pushed = setup(round, { land: () => ({ landedOn: "", commit: "", published: { prUrl: "u", prError: null } }) })
  await landAttempt(pushed.model, round[0] as TaskRow, round)
  expect(open().body).toContain("Deck")
  expect(open().body).toContain("The other 2 attempts stay")
  expect(open().body).toContain("1 file are not pushed")
  await open().onConfirm()
  expect(pushed.archived).toEqual([])

  const kept = setup(round)
  await keepAttempt(kept.model, round[0] as TaskRow, round)
  expect(kept.archived).toEqual(["b", "c"])
})
