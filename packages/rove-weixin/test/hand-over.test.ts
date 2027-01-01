import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type WeixinBridge, startWeixinBridge } from "../src/bridge.ts"
import type { RoveOps } from "../src/commands.ts"
import { toBubbles } from "../src/format.ts"
import { type NotifyingRoutine, RoutineTracker } from "../src/routines.ts"
import { WeixinStore } from "../src/store.ts"
import { FAKE_BOT_ID, FAKE_OWNER, FAKE_TOKEN, FakeIlink, waitFor } from "./fake-ilink.ts"

let fake: FakeIlink
let store: WeixinStore
let bridge: WeixinBridge | null = null
let got: string[]
let answered: string[]

const account = () => ({
  accountId: FAKE_BOT_ID,
  token: FAKE_TOKEN,
  baseUrl: fake.url,
  ownerUserId: FAKE_OWNER,
  allow: [],
  savedAt: "",
  bot: "scout",
})
const gate = {
  id: "g-5",
  taskId: "T",
  tabId: null,
  question: "Merge?",
  options: [{ key: "a", label: "Merge" }],
  status: "open",
  createdAt: "",
}

function start(send: () => Promise<unknown> = async () => {}): WeixinBridge {
  const ops = {
    send: async (_task: string, _tab: string, prompt: string) => {
      got.push(prompt.split("\n")[0] ?? "")
      await send()
      return { tab: "tab-1" }
    },
    gates: async () => [gate],
    answerGate: async (id: string) => {
      answered.push(id)
      return { delivered: true }
    },
    notifyingRoutineRuns: async () => [],
    botSession: async () => "T",
    notify: async () => {},
    taskRunning: async () => false,
  } as unknown as RoveOps
  bridge = startWeixinBridge({
    store,
    ops,
    log: () => {},
    pollTimeoutMs: 5_000,
    typingTimings: { keepaliveMs: 20, warmupMs: 50, maxMs: 200 },
  })
  return bridge
}
const polled = (times: number) => waitFor(() => expect(fake.polls.length).toBe(times))

beforeEach(async () => {
  fake = await new FakeIlink().start()
  fake.holdMs = 3_000
  store = new WeixinStore(mkdtempSync(join(tmpdir(), "weixin-hand-over-")))
  store.writeAccount(account())
  got = []
  answered = []
})
afterEach(async () => {
  bridge?.stop()
  await fake.stop()
})

const OTHER = { accountId: "other@im.bot", token: "other", ownerUserId: "other@im.wechat" }
test.each([
  ["logout", () => store.clearAccount()],
  ["binding another account", () => store.writeAccount({ ...account(), ...OTHER })],
])("%s takes effect on the poll already running", async (_, change) => {
  start()
  await polled(1)
  change()
  fake.deliver({ from: FAKE_OWNER, text: "hello" })
  fake.deliver({ from: FAKE_OWNER, text: "/answer g-5 a" })
  await Bun.sleep(300)
  expect([got, answered]).toEqual([[], []])
  expect(store.readState(FAKE_BOT_ID).peers).toEqual({})
})

test("a message handed over while Rove stops is not handed over again", async () => {
  let go = () => {}
  const held = new Promise<void>((resolve) => {
    go = resolve
  })
  const first = start(() => held)
  await polled(1)
  fake.deliver({ from: FAKE_OWNER, text: "deploy", id: "m-1" })
  await waitFor(() => expect(got).toHaveLength(1))
  first.stop()
  go()
  await waitFor(() => expect(store.readState(FAKE_BOT_ID).syncBuf).toBe("buf-1"))
  start()
  await polled(2)
  fake.deliver({ from: FAKE_OWNER, text: "deploy", id: "m-1" })
  fake.deliver({ from: FAKE_OWNER, text: "and the docs", id: "m-2" })
  await waitFor(() => expect(got).toHaveLength(2))
  expect(got).toEqual(["[WeChat] deploy", "[WeChat] and the docs"])
})

test("a message the bot did not confirm is not called lost", async () => {
  start(() => Promise.reject(Object.assign(new Error("no answer"), { code: "UNCONFIRMED" })))
  fake.deliver({ from: FAKE_OWNER, text: "deploy" })
  const [reply] = await fake.waitForSends(1)
  expect(reply?.text).toContain("It may have arrived")
  expect(reply?.text).not.toContain("did not reach")
})

test("a routine that was running when Rove started still reports, and an old report does not", () => {
  const run = (id: string, over: object) => ({
    id,
    runNumber: 7,
    status: "dispatched",
    deliveryStatus: "awaiting",
    ...over,
  })
  const routine = (...runs: object[]) => [{ id: "r", name: "nightly", runs }] as unknown as NotifyingRoutine[]
  const response = { text: "3 failures", at: "" }
  const old = run("old", { response, deliveryStatus: "reported" })
  const tracker = new RoutineTracker()
  expect(tracker.observe(routine(run("now", {}), old))).toEqual([])
  const done = run("now", { response, deliveryStatus: "reported" })
  expect(tracker.observe(routine(done, old)).map(({ run }) => run.id)).toEqual(["now"])
  expect(tracker.observe(routine(done, old))).toEqual([])
})

test("an emoji where a long text is cut stays whole", () => {
  const text = `${"a".repeat(1799)}😀b`
  expect(toBubbles(text).join("")).toBe(text)
  expect(toBubbles(text).every((bubble) => bubble.isWellFormed())).toBe(true)
  const long = Array.from({ length: 6 }, () => "😀".repeat(900)).join("\n")
  expect(toBubbles(long).every((bubble) => bubble.isWellFormed())).toBe(true)
})
