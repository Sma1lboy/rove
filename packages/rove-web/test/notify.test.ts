import { afterEach, beforeEach, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"

const kept = new Map<string, string>()
const stub = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
stub("localStorage", {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
})
const { noticeState, showNotice, watching } = await import("../src/inbox/notify.ts")
const { failureShownHere } = await import("../src/new-session/opening-session.ts")
const { createStore } = await import("../src/store.ts")
const { askForPush, disablePush, startPush } = await import("../src/relay/web-push.ts")
const { ViewingReport } = await import("../src/inbox/viewing.ts")
const { newSession, toasts } = await import("../src/ui.ts")
const { t } = await import("../src/i18n/index.ts")
const before = ["Notification", "window", "document", "navigator", "PushManager"].map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
)

const KEY = "AQID"
let asked = 0
let permission = "default"
let answer = "granted"
let device: { endpoint: string; key: string } | null = null
const bridge = new Set<string>()
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

const client = {
  request: async (op: string, args: { endpoint?: string; subscription?: { endpoint: string } } = {}) => {
    if (op === "push.key") return { publicKey: KEY }
    if (op === "push.status") return { subscribed: bridge.has(args.endpoint ?? "") }
    if (op === "push.subscribe") bridge.add(args.subscription?.endpoint ?? "")
    if (op === "push.unsubscribe") bridge.delete(args.endpoint ?? "")
    return {}
  },
} as unknown as BridgeClient

const subscription = () =>
  device && {
    endpoint: device.endpoint,
    options: { applicationServerKey: Uint8Array.from(atob(device.key), (c) => c.charCodeAt(0)).buffer },
    toJSON: () => ({ endpoint: device?.endpoint }),
    unsubscribe: async () => {
      device = null
    },
  }

beforeEach(() => {
  kept.clear()
  bridge.clear()
  toasts.set([])
  asked = 0
  permission = "default"
  answer = "granted"
  device = null
  const registration = {
    pushManager: {
      getSubscription: async () => subscription(),
      subscribe: async () => {
        device = { endpoint: "https://push.example/a", key: KEY }
        return subscription()
      },
    },
  }
  stub("window", { isSecureContext: true, PushManager: {}, Notification: {}, matchMedia: () => ({ matches: false }) })
  stub("navigator", {
    language: "en",
    serviceWorker: {
      register: async () => registration,
      getRegistration: async () => registration,
      ready: Promise.resolve(registration),
    },
  })
  stub("Notification", {
    get permission() {
      return permission
    },
    requestPermission: async () => {
      if (permission === "default") asked++
      if (permission === "default") permission = answer
      return permission
    },
  })
})
afterEach(() => {
  for (const [name, was] of before) {
    if (was) Object.defineProperty(globalThis, name, was)
    else Reflect.deleteProperty(globalThis, name)
  }
})

test("someone who never chose is asked at their first send, once, and ends up subscribed", async () => {
  await startPush(client)
  expect([asked, bridge.size]).toEqual([0, 0])
  askForPush(client)
  await settle()
  expect([asked, bridge.size]).toEqual([1, 1])
  permission = "default"
  answer = "default"
  kept.set("rove.web.push", "asked")
  askForPush(client)
  expect(asked).toBe(1)
})

test("a browser that already allows notifications is subscribed on its own and can say no there", async () => {
  permission = "granted"
  await startPush(client)
  expect([asked, bridge.size]).toEqual([0, 1])
  expect(toasts.get().map((item) => item.text)).toEqual([t("inbox.pushOn")])
  toasts.get()[0]?.action?.run()
  await settle()
  expect(bridge.size).toBe(0)
  await startPush(client)
  askForPush(client)
  await settle()
  expect([asked, bridge.size]).toEqual([0, 0])
})

test("turning it off stays off, and a refusal in the browser is not asked about again", async () => {
  await disablePush(client)
  await startPush(client)
  askForPush(client)
  await settle()
  kept.clear()
  permission = "denied"
  await startPush(client)
  askForPush(client)
  await settle()
  expect([asked, bridge.size]).toEqual([0, 0])
})

test("a subscription that belongs to another computer is left alone", async () => {
  permission = "granted"
  device = { endpoint: "https://push.example/other", key: "BAUG" }
  await startPush(client)
  expect(device?.endpoint).toBe("https://push.example/other")
  expect(bridge.size).toBe(0)
})

test("nothing happens where push cannot work", async () => {
  stub("window", { isSecureContext: false })
  permission = "granted"
  await startPush(client)
  expect([asked, bridge.size, toasts.get().length]).toEqual([0, 0, 0])
})

test("the open session is only being watched while Rove has the focus", () => {
  const model = { isOpen: () => true }
  let focused = true
  const page = { visibilityState: "visible", hasFocus: () => focused, documentElement: { dataset: {} as object } }
  stub("document", page)
  expect(watching(model, "a")).toBe(true)
  focused = false
  expect(watching(model, "a")).toBe(false)
  page.documentElement.dataset = { windowFocused: "true" }
  expect(watching(model, "a")).toBe(true)
  page.documentElement.dataset = {}
  stub("window", { matchMedia: () => ({ matches: true }) })
  expect(watching(model, "a")).toBe(true)
  page.visibilityState = "hidden"
  expect(watching(model, "a")).toBe(false)
})

test("the bridge hears when the focus leaves, and the page knows whether it was told", () => {
  let focused = true
  stub("document", { visibilityState: "visible", hasFocus: () => focused, documentElement: { dataset: {} } })
  const sent: unknown[] = []
  const report = new ViewingReport({ request: async (_op: string, shown: unknown) => void sent.push(shown) } as never)
  report.send({ taskId: "A" }, false)
  focused = false
  expect(report.saysAway()).toBe(false)
  report.send({ taskId: "A" }, false)
  expect(report.saysAway()).toBe(true)
  expect(sent).toEqual([
    { taskId: "A", attended: true },
    { taskId: "A", attended: false },
  ])
})

test("a notice names the state with the Inbox's word", () => {
  expect(noticeState({ kind: "error" }, "rate_limited")).toBe(t("inbox.state.rateLimited"))
  expect(noticeState({ kind: "needs_input" }, "permission_needed")).toBe(t("inbox.state.needsInput"))
  expect(noticeState({ kind: "done" }, "idle")).toBe(t("inbox.state.done"))
  const ask = { taskId: "a", state: "decision_needed", at: 1 }
  expect(noticeState({ kind: "needs_input", ask }, "running")).toBe(t("inbox.state.decision"))
})

test("a start that failed on the New session page, where the reason is already shown, raises no toast", () => {
  const model = { selection: createStore({}), tabs: createStore({}), isOpen: () => false } as never
  const task = { id: "T1", label: "Fix login" } as never
  newSession.set({ ungrouped: true })
  failureShownHere("T1")
  showNotice(model, task, "error", "Engine exited")
  expect(toasts.get()).toEqual([])
  failureShownHere(null)
  showNotice(model, task, "error", "Engine exited")
  expect(toasts.get().map((item) => item.text)).toEqual(["Fix login · Engine exited"])
  newSession.set(null)
})

test("a notice keeps the session's name, what it wants and what it asks apart, so the name can be cut", () => {
  const model = { selection: createStore({}), tabs: createStore({}), isOpen: () => false } as never
  const label = "Change the title of the first page to tonight's moon phase and say why"
  showNotice(model, { id: "T2", label } as never, "needs_input", "Needs input", undefined, "Which colour?")
  const notice = toasts.get().find((item) => item.action?.taskId === "T2")?.action?.notice
  expect(notice).toEqual({ name: label, state: "Needs input", ask: "Which colour?" })
})
