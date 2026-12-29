import { createControlDispatch, takeLine } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  type LiveStateStore,
  createHeadlessHostBridge,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import type { HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { typedInput } from "@sma1lboy/rove-core/engine/headless/typed-input.ts"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => vi.useRealTimers())

function host() {
  const sent: string[] = []
  const noop: unknown = new Proxy(() => {}, { get: () => noop, apply: () => undefined })
  let state: ReturnType<LiveStateStore["get"]> = {
    engine: "claude",
    working: true,
    followUps: true,
    followUpsKept: true,
    mode: null,
    modes: [],
    text: "",
    settled: "",
    tool: null,
    ask: null,
    followUpsWaiting: [],
    took: [],
  }
  const live: LiveStateStore = {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...patch }
    },
    writeNow: () => {},
    clearTimer: () => {},
  }
  const turn = {
    sessionId: "",
    handoff: null,
    stops: 0,
    checkin: false,
    interrupted: false,
    accept: () => {},
    answer: null,
  } as unknown as HostTurnState
  const bridge = createHeadlessHostBridge({
    engine: "claude",
    cwd: "/tmp",
    io: noop as never,
    live,
    reporter: { report: async () => {}, raiseGate: async () => false } as never,
    turn,
    report: () => {},
    onFollowUps: (waiting) => live.set({ followUpsWaiting: waiting }),
  })
  turn.submit = (text) => void sent.push(text)
  const renew = vi.fn()
  const control = createControlDispatch({
    renew,
    live,
    turn,
    pending: bridge.pending,
    defer: bridge.defer,
    reply: bridge.reply,
    setMode: () => {},
    session: {} as HeadlessSession,
    io: noop as never,
  })
  return { bridge, control, live, sent, turn, renew }
}

it("only accepts an update while idle with no draft, pending paste, queued message or newer turn", async () => {
  const { live, control, renew, bridge } = host()
  const update = () => control(JSON.stringify({ op: "renew", pid: process.pid, until: Date.now() + 1000 }))
  const feed = typedInput({
    line: () => {},
    interrupt: () => {},
    cycle: () => {},
    echo: () => {},
    draft: (draft) => live.set({ draft }),
  })
  update()
  bridge.pending.add("next", "waiting")
  live.set({ working: false })
  update()
  await bridge.pending.cancel("next")
  feed("\x1b[200~")
  update()
  feed("a\x1b[201~")
  update()
  feed("\x7f")
  expect(renew).not.toHaveBeenCalled()
  update()
  live.set({ movedAt: Date.now() })
  update()
  expect(renew).toHaveBeenCalledTimes(1)
})

const relayed = [
  "[ROVE PEER] from task 01M9 (skill)\n\nsucceeded: done",
  '[ROVE ROUTINE] "digest" run #1 — report\n\nCheck the repo',
  "[check-in] Nobody wrote this and the owner does not see it.",
  "[WeChat from alice] hello",
  "[Lark] DM from ou_1\nmessage_id=m1\n\nhello",
  "[Routine Daily #2] report ready",
]

it("peer, routine, check-in and chat-app messages do not enter the follow-up waiting list", () => {
  const { bridge, control, live, sent, turn } = host()
  for (const [i, text] of relayed.entries())
    control(JSON.stringify({ op: "message", id: `m-${i}`, text, own: i === 0 }))
  expect(bridge.pending.waiting()).toEqual([])
  expect(live.get().followUpsWaiting).toEqual([])
  expect(sent).toEqual(relayed)

  for (const text of relayed) takeLine({ live, turn, defer: bridge.defer }, text)
  expect(bridge.pending.waiting()).toEqual([])
  expect(live.get().followUpsWaiting).toEqual([])

  control(JSON.stringify({ op: "follow-up", id: "owner-1", text: "owner typed this while busy" }))
  expect(bridge.pending.waiting().map((one) => [one.id, one.text])).toEqual([
    ["owner-1", "owner typed this while busy"],
  ])
  expect(live.get().followUpsWaiting?.map((one) => one.id)).toEqual(["owner-1"])
})

it("names a waiting message as sent from the moment it leaves the list until the engine has had time to write it down", async () => {
  vi.useFakeTimers()
  const { bridge, control, live, sent } = host()
  const followUp = (id: string, text: string) => control(JSON.stringify({ op: "follow-up", id, text }))
  const named = () => live.get().followUpsSent?.map((one) => one.id) ?? []
  followUp("k1", "why does it keep asking me")
  followUp("k2", "/compact")
  followUp("k3", "never mind")
  await bridge.pending.cancel("k3")
  expect(named()).toEqual([])

  bridge.host.turnEnd()
  expect(sent).toEqual(["why does it keep asking me"])
  expect(live.get().followUpsWaiting?.map((one) => one.id)).toEqual(["k2"])
  expect(live.get().followUpsSent).toEqual([{ id: "k1", text: "why does it keep asking me", at: Date.now() }])

  vi.advanceTimersByTime(60_000)
  expect(named()).toEqual(["k1"])
  live.set({ working: false })
  bridge.host.turnEnd()
  expect(named()).toEqual(["k1"])
  vi.advanceTimersByTime(5000)
  expect(named()).toEqual([])
  expect(sent).toEqual(["why does it keep asking me", "/compact"])
})
