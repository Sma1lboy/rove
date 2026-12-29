// @vitest-environment jsdom
import type { GroupMember, GroupThread } from "@sma1lboy/rove-core/bots/group.ts"
import { type ReactNode, act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { stopping, stopKey, stopMember } from "rove-web/src/bots/bot-group-activity.tsx"
import { type ShownBoard, addBoardItem, boardRun } from "rove-web/src/bots/bot-group-board.tsx"
import { cancelQueued, resumeQueue } from "rove-web/src/bots/bot-group-composer.tsx"
import { type GroupMsg } from "rove-web/src/bots/bot-group-messages.ts"
import { OfferCard, offers, setOffer, takeOffer } from "rove-web/src/bots/bot-group-offer.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { t } from "rove-web/src/i18n/index.ts"
import { remember, useRemembered } from "rove-web/src/lib/remembered.ts"
import type { AppModel } from "rove-web/src/model.ts"
import { toasts } from "rove-web/src/ui.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

type Call = {
  op: string
  args: Record<string, unknown>
  resolve: (value: unknown) => void
  reject: (err: unknown) => void
}

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"))
  toasts.set([])
  offers.set({})
  stopping.set(new Set())
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
  toasts.set([])
  offers.set({})
  stopping.set(new Set())
})

function client() {
  const bridge = new BridgeClient("ws://test", "test")
  bridge.conn.set({ state: "open", hello: null, failures: 0 } as never)
  const calls: Call[] = []
  vi.spyOn(bridge, "request").mockImplementation(
    ((op: string, args: Record<string, unknown> = {}) =>
      new Promise((resolve, reject) => calls.push({ op, args, resolve, reject }))) as never,
  )
  return { bridge, calls }
}

const modelOf = (bridge: BridgeClient) => ({ client: bridge }) as unknown as AppModel
const said = () => toasts.get().map((item) => item.text)

const flush = async (rounds = 6) => {
  await act(async () => {
    for (let i = 0; i < rounds; i++) await Promise.resolve()
  })
}

async function mount(node: ReactNode) {
  root = createRoot(container)
  await act(async () => root?.render(node))
  await flush()
}

const show = () => container.textContent

const BoardProbe = ({ bridge, id }: { bridge: BridgeClient; id: string }) => {
  const read = useRemembered<ShownBoard>(bridge, "bots.boardRead", { id })
  return (
    <span>
      {(read.value?.items ?? [])
        .map((item) => `${item.id}:${item.done ? "done" : "open"}${item.pending ? ":pending" : ""}`)
        .join(",")}
    </span>
  )
}

const ThreadProbe = ({ bridge, id }: { bridge: BridgeClient; id: string }) => {
  const read = useRemembered<GroupThread>(bridge, "bots.groupRead", { id })
  return <span>{read.value?.queue?.map((q) => q.id).join(",") ?? "none"}</span>
}

const board = (): ShownBoard => ({
  next: 2,
  items: [{ id: "b1", kind: "todo", text: "One", by: { kind: "owner" }, at: 1 }],
})

const thread = (): GroupThread => ({
  group: { id: "g1", name: "G", members: [], seq: 0, updated: 1, last: "", lastBy: "" },
  turn: null,
  queue: [{ id: "q1", members: [], text: "waiting" }],
})

async function mountBoard(bridge: BridgeClient, calls: Call[], id: string) {
  remember(bridge, "bots.boardRead", { id }, board())
  await mount(<BoardProbe bridge={bridge} id={id} />)
  const read = calls.find((call) => call.op === "bots.boardRead")
  await act(async () => {
    read?.resolve(board())
    await Promise.resolve()
    await Promise.resolve()
  })
}

test("ticking and removing a board item show at once and come back on failure", async () => {
  const { bridge, calls } = client()
  await mountBoard(bridge, calls, "g1")
  const model = modelOf(bridge)
  expect(show()).toBe("b1:open")
  await act(async () => {
    boardRun(model, "g1", "bots.boardDone", { item: "b1", done: true })
  })
  expect(show()).toBe("b1:done")
  await act(async () => {
    calls.find((call) => call.op === "bots.boardDone")?.reject(new Error("no"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("b1:open")
  expect(said()).toContain(t("bots.boardError"))

  await act(async () => {
    boardRun(model, "g1", "bots.boardRemove", { item: "b1" })
  })
  expect(show()).toBe("")
  await act(async () => {
    calls.find((call) => call.op === "bots.boardRemove")?.reject(new Error("no"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("b1:open")
})

test("a new board item appears dimmed at once and leaves on failure", async () => {
  const { bridge, calls } = client()
  await mountBoard(bridge, calls, "g1")
  const model = modelOf(bridge)
  await act(async () => {
    void addBoardItem(model, "g1", { kind: "point", text: "Two" }).catch(() => {})
  })
  expect(show()).toMatch(/^b1:open,pending:\d+:open:pending$/)
  await act(async () => {
    calls.find((call) => call.op === "bots.boardAdd")?.reject(new Error("no"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("b1:open")
})

test("offers track taking, gone and declining", async () => {
  const { bridge, calls } = client()
  const model = modelOf(bridge)
  const after = { reloadRead: vi.fn(), reloadBoard: vi.fn(), reloadHistoryAt: vi.fn(() => Promise.resolve()) }
  takeOffer(model, "g1", { ref: "3.1", seq: 3 }, [0], after)
  expect(offers.get()["3.1"]).toBe("taking")
  takeOffer(model, "g1", { ref: "3.1", seq: 3 }, [0], after)
  expect(calls.filter((call) => call.op === "bots.offerTake")).toHaveLength(1)
  await act(async () => {
    calls.find((call) => call.op === "bots.offerTake")?.resolve({ added: ["b-2"], same: [], left: 0 })
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(offers.get()["3.1"]).toBe("gone")
  expect(after.reloadRead).toHaveBeenCalled()

  takeOffer(model, "g1", { ref: "3.2", seq: 3 }, null, after)
  expect(offers.get()["3.2"]).toBe("declining")
  await act(async () => {
    calls.find((call) => call.op === "bots.offerDecline")?.reject(new Error("no"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(offers.get()["3.2"]).toBeUndefined()
  expect(said()).toContain(t("bots.offerBusy"))
})

test("offer card draws each state", () => {
  const member: GroupMember = { id: "alice", taskId: "B-ALICE", name: "Alice", handle: "alice" }
  const m = {
    ref: "3.1",
    seq: 3,
    who: member,
    state: "done",
    text: "",
    at: 1,
    offer: { items: [{ kind: "todo", text: "One" }], full: false },
  } as unknown as GroupMsg
  setOffer("3.1", "taking")
  const taking = renderToStaticMarkup(<OfferCard m={m} take={() => {}} />)
  expect(taking).toContain('aria-busy="true"')
  setOffer("3.1", "declining")
  expect(renderToStaticMarkup(<OfferCard m={m} take={() => {}} />)).toContain('data-msg-offer="declined"')
  setOffer("3.1", "gone")
  expect(renderToStaticMarkup(<OfferCard m={m} take={() => {}} />)).toBe("")
})

test("stopping a member marks it, ignores a second press and clears on failure", async () => {
  const { bridge, calls } = client()
  const model = modelOf(bridge)
  const done = vi.fn()
  const member: GroupMember = { id: "alice", taskId: "B-ALICE", name: "Alice", handle: "alice" }
  stopMember(model, "g1", 4, member, done)
  expect(stopping.get().has(stopKey("g1", 4, "B-ALICE"))).toBe(true)
  stopMember(model, "g1", 4, member, done)
  expect(calls.filter((call) => call.op === "bots.groupStop")).toHaveLength(1)
  await act(async () => {
    calls.find((call) => call.op === "bots.groupStop")?.reject(new Error("no"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(stopping.get().has(stopKey("g1", 4, "B-ALICE"))).toBe(false)
  expect(done).toHaveBeenCalled()
  expect(said()).toContain(t("bots.stopError"))
})

test("removing a queued message hides it at once and brings it back on failure", async () => {
  const { bridge, calls } = client()
  remember(bridge, "bots.groupRead", { id: "g1" }, thread())
  await mount(<ThreadProbe bridge={bridge} id="g1" />)
  const read = calls.find((call) => call.op === "bots.groupRead")
  await act(async () => {
    read?.resolve(thread())
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("q1")
  const model = modelOf(bridge)
  let going: Promise<boolean> | undefined
  await act(async () => {
    going = cancelQueued(model, "g1", thread().queue?.[0] as never)
  })
  expect(show()).toBe("")
  await act(async () => {
    calls.find((call) => call.op === "bots.groupCancel")?.reject(new Error("no"))
    await going
  })
  expect(show()).toBe("q1")
  expect(await going).toBe(false)
  expect(said()).toContain(t("bots.queueCancelFailed"))
})

test("failing to resume the queue says so and rejects", async () => {
  const { bridge, calls } = client()
  const model = modelOf(bridge)
  const going = resumeQueue(model, "g1")
  const failed = going.catch((err: unknown) => err)
  expect(calls.find((call) => call.op === "bots.groupResume")).toBeTruthy()
  await act(async () => {
    calls.find((call) => call.op === "bots.groupResume")?.reject(new Error("no"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect((await failed) instanceof Error).toBe(true)
  expect(said()).toContain(t("bots.queueResumeFailed"))
})
