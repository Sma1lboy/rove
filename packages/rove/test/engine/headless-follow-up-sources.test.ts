import { createControlDispatch, takeLine } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  type LiveStateStore,
  createHeadlessHostBridge,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import type { HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { expect, it } from "vitest"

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
  const control = createControlDispatch({
    live,
    turn,
    pending: bridge.pending,
    defer: bridge.defer,
    reply: bridge.reply,
    setMode: () => {},
    session: {} as HeadlessSession,
    io: noop as never,
  })
  return { bridge, control, live, sent, turn }
}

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
