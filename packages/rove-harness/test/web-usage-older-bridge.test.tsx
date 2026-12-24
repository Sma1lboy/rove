// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { remember } from "rove-web/src/lib/remembered.ts"
import { AppModel } from "rove-web/src/model.ts"
import { UsageView } from "rove-web/src/usage/usage-page.tsx"
import { afterEach, expect, test, vi } from "vitest"

const stored = vi.hoisted(() => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    },
  })
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  return values
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
const root = createRoot(container)
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const NOTICE = "Update Rove on your computer to see use by session."
const REPO = "/Users/someone/private-repo"
const outcomes = { merged: 7, closed: 2, abandoned: 1, costPerMerged: { tau: 4_000, usd: 3.21 }, unpriced: 0 }
const sum = { tokens: 2, output: 1, weighted: 5, cost: 0, unpricedTokens: 0 }
const engine = { engine: "stale-engine", total: sum, sessions: [], untied: sum }
const sessions = { sessions: { today: [engine], week: [engine] }, readers: ["claude"], scanning: null, failed: false }

test("with an older Rove the Usage page keeps its receipt and outcomes and asks for an update once, until Rove is updated", async () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 6, 15) })
  locale.set("en")
  const turn = {
    taskId: "T1",
    repo: REPO,
    vendor: "claude",
    model: "opus-old",
    startedAt: Date.now() - 60_000,
    endedAt: Date.now(),
    usage: { input_tokens: 1_200, output_tokens: 300 },
    usd: 1,
  }
  const refuse = (code: string) => () => {
    throw new BridgeRequestError(code, code)
  }
  const replies: Record<string, () => unknown> = {
    "usage.receipt": refuse("UNKNOWN_OP"),
    "usage.outcomes": refuse("UNKNOWN_OP"),
    "usage.sessions": refuse("UNKNOWN_OP"),
    "turns.list": () => ({ turns: [turn], readers: ["claude"] }),
    "repo.digest": () => ({ repos: [REPO], outcomes }),
    "engines.list": () => ({ engines: [] }),
    "usage.get": () => ({ usage: null }),
  }
  remember(new BridgeClient("ws://earlier", "test"), "usage.sessions", {}, sessions)
  const client = new BridgeClient("ws://test", "test")
  const request = vi
    .spyOn(client, "request")
    .mockImplementation((async (op: string) => replies[op]?.() ?? new Promise(() => {})) as never)
  const asked = (op: string) => request.mock.calls.filter(([name]) => name === op)
  const count = () => ({ receipt: asked("turns.list").length, outcomes: asked("repo.digest").length })
  const connect = (state: "open" | "retrying") =>
    act(async () => client.conn.set({ state, hello: null, failures: 0 } as never))
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const text = () => container.textContent ?? ""
  const retries = () => [...container.querySelectorAll("button")].filter((button) => button.textContent === "Retry")

  await connect("open")
  await act(async () => root.render(<UsageView model={new AppModel(client)} />))
  await wait(0)
  expect(text()).toContain("opus-old")
  expect(text()).toContain("1.5k")
  expect(text()).toContain("$3.21")
  expect(text().split(NOTICE)).toHaveLength(2)
  expect(text()).not.toContain("By session")
  expect(text()).not.toContain("stale-engine")
  expect(retries()).toHaveLength(0)
  expect(asked("turns.list")).toEqual([["turns.list", { sinceDays: 14, limit: 500 }]])
  expect(asked("repo.digest")).toEqual([["repo.digest", { sinceDays: 14 }]])

  turn.usage.input_tokens = 2_200
  await wait(130_000)
  await act(async () => document.dispatchEvent(new Event("visibilitychange")))
  expect(text()).toContain("2.5k")
  expect(count().outcomes).toBeGreaterThan(1)
  expect(asked("usage.sessions")).toHaveLength(1)
  expect(text()).toContain(NOTICE)
  const disk = [...stored].flat().join("\n")
  expect(disk).toContain("opus-old")
  expect(disk).not.toContain(REPO)

  for (const op of ["usage.receipt", "usage.outcomes", "usage.sessions"]) replies[op] = refuse("USAGE_UNREADABLE")
  const beforeError = count()
  await connect("retrying")
  await connect("open")
  await wait(45_000)
  expect(text()).not.toContain(NOTICE)
  expect(text()).toContain("By session")
  expect(retries().length).toBeGreaterThanOrEqual(2)
  expect(count()).toEqual(beforeError)

  replies["usage.sessions"] = () => sessions
  replies["usage.outcomes"] = () => ({ outcomes: { ...outcomes, merged: 88 } })
  const beforeRetry = asked("usage.sessions").length
  for (const button of retries()) await act(async () => button.click())
  await wait(60_000)
  expect(asked("usage.sessions").length).toBeGreaterThan(beforeRetry)
  expect(text()).toContain("stale-engine")
  expect(text()).toContain("88")
  expect(count()).toEqual(beforeError)
})
