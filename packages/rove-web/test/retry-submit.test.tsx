import { afterEach, beforeEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const savedSession = globalThis.sessionStorage
const savedLocal = globalThis.localStorage
const page = {
  window: globalThis.window,
  document: globalThis.document,
  HTMLElement: globalThis.HTMLElement,
  Notification: globalThis.Notification,
}
const session = new Map<string, string>()
const local = new Map<string, string>()
const storage = (map: Map<string, string>) => ({
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => void map.set(key, value),
  removeItem: (key: string) => void map.delete(key),
})

beforeEach(() => {
  session.clear()
  local.clear()
  Object.assign(globalThis, {
    sessionStorage: storage(session),
    localStorage: storage(local),
    window: { setTimeout: () => 0 },
    document: { activeElement: null, body: null },
    HTMLElement: class {},
    Notification: { permission: "denied" },
  })
})
afterEach(async () => {
  const ui = await import("../src/ui.ts")
  ui.dialog.set(null)
  ui.toasts.set([])
  ui.newSession.set(null)
  Object.assign(globalThis, {
    sessionStorage: savedSession,
    localStorage: savedLocal,
    window: page.window,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Notification: page.Notification,
  })
})

test("a retry submit leaves the original open in a toast whose action archives it", async () => {
  const ui = await import("../src/ui.ts")
  const { t } = await import("../src/i18n/index.ts")
  const { tc } = await import("../src/shell/tui-copy.ts")
  const { useSessionSubmit } = await import("../src/new-session/new-session-submit.ts")
  ui.toasts.set([])

  const sent: { op: string; args: Record<string, unknown> }[] = []
  const request = async (op: string, args: Record<string, unknown> = {}) => {
    sent.push({ op, args })
    if (op === "repo.probe") return { ok: true, repo: args.path, git: true }
    if (op === "task.spawn") return { taskIds: ["T2"] }
    if (op === "task.archive") return { changed: [args.taskId] }
    if (op === "task.archivePreflight") return { tasks: [] }
    return {}
  }
  const original = { id: "T1", label: "orig", repo: "/repo" }
  const model = {
    client: { request },
    tasks: createStore({ tasks: [original, { id: "T2" }], gates: [], attention: [] }),
    standIn() {},
    standOut() {},
    remote: createStore([]),
    tabs: { get: () => ({}) },
    selection: { get: () => ({ taskId: null, tabId: null }) },
    select() {},
    selectWhenListed() {},
    act: request,
  } as unknown as AppModel
  const seed = {
    retryOf: { id: original.id, label: original.label },
    repo: "/repo",
    worktree: true,
    engine: "claude",
  }
  ui.newSession.set(seed)
  const sets = {
    set: { engine: "claude", model: "", effort: "" },
    of: () => ({ engine: "claude", model: "", effort: "" }),
    change() {},
    keep() {},
  }
  const input = {
    model,
    seed,
    remote: false,
    machine: "",
    machineName: "",
    remotePick: null,
    remotePlain: false,
    remoteBase: "",
    remoteInPlace: false,
    remoteCheckoutPath: null,
    engineThere: false,
    sandbox: null,
    auto: false,
    primary: "/repo",
    sandboxRepo: "/repo",
    repos: ["/repo"],
    setRepos() {},
    setSaved() {},
    toClones: [],
    setToClones() {},
    ungrouped: false,
    bases: {},
    branchName: "",
    worktree: true,
    engineId: "claude",
    engineName: "Claude",
    engines: [{ id: "claude", name: "Claude" }],
    sets,
    missingEngines: undefined,
    shellOn: false,
    pickIds: [],
    prompt: "fix it",
    expandPrompt: (text: string) => text,
    readyAttachments: async () => [],
    clearAttachments() {},
    attachmentCount: 0,
    run: async (fn: (at?: Date) => Promise<void>, at?: Date) => {
      await fn(at)
    },
    request,
    setError() {},
  }
  const starts: ((at?: Date) => Promise<void>)[] = []
  function Probe() {
    starts.push(useSessionSubmit(input as never).start)
    return null
  }
  renderToStaticMarkup(<Probe />)
  const start = starts[0]
  if (!start) throw new Error("submit did not render")

  await start()
  await Bun.sleep(0)

  expect(sent).toContainEqual({ op: "task.spawn", args: expect.objectContaining({ repo: "/repo", prompt: "fix it" }) })
  expect(ui.dialog.get()).toBeNull()
  const toast = ui.toasts.get()[0]
  expect(ui.toasts.get()).toHaveLength(1)
  expect(toast?.text).toBe(t("newSession.retryKept", { title: original.label }))
  expect(toast?.action?.label).toBe(tc("tasks", "menu.archive"))

  toast?.action?.run()
  await Bun.sleep(0)
  expect(sent).toContainEqual({ op: "task.archive", args: { taskId: original.id, archived: true } })
})
