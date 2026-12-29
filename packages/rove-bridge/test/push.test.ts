import { describe, expect, test } from "bun:test"
import { createECDH } from "node:crypto"
import { mkdtempSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { admit, stillAdmitted } from "../src/auth/admit.ts"
import { NoticeFeed } from "../src/feeds/notices.ts"
import type { TasksPayload } from "../src/transport/protocol.ts"
import { PushHub, type PushMessage } from "../src/transport/push.ts"
import { b64url } from "../src/transport/web-push.ts"

const ua = createECDH("prime256v1")
ua.generateKeys()
const sub = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: b64url(ua.getPublicKey()), auth: b64url(Buffer.alloc(16, 1)) },
})
const tasks = (states: Record<string, string>, over: { row?: object; attention?: object[]; gates?: object[] } = {}) =>
  ({
    tasks: Object.entries(states).map(([id, state]) => ({
      id,
      title: `T ${id}`,
      activity: { state, forMs: 0 },
      ...over.row,
    })),
    attention: over.attention ?? [],
    gates: over.gates ?? [],
  }) as unknown as TasksPayload

function hub(
  opts: {
    crossTask?: boolean
    finished?: boolean
    holdMs?: number
    valid?: (c: string) => boolean
    answer?: () => number
    notices?: NoticeFeed
  } = {},
) {
  const path = join(mkdtempSync(join(tmpdir(), "rove-push-")), "bridge", "push.json")
  const sent: { endpoint: string; message: PushMessage }[] = []
  let listener: ((p: TasksPayload) => void) | null = null
  const h = new PushHub({
    path,
    feed: {
      subscribe(l) {
        listener = l
        return () => {
          listener = null
        }
      },
    },
    notices: opts.notices,
    crossTask: () => opts.crossTask ?? true,
    finishedAlerts: () => opts.finished ?? true,
    stateWord: (state) => state,
    holdMs: opts.holdMs ?? 0,
    credentialValid: opts.valid ?? (() => true),
    send: async (target, message) => {
      sent.push({ endpoint: target.endpoint, message })
      return opts.answer?.() ?? 201
    },
  })
  const push = (states: Record<string, string>, over?: Parameters<typeof tasks>[1]) => h.onTasks(tasks(states, over))
  return { h, path, sent, push, following: () => listener !== null }
}

const FCM = "https://fcm.googleapis.com/fcm/send/a"

describe("PushHub", () => {
  test("a browser is still called whichever way it was let in, and dropped once that way closes", async () => {
    const open = { token: "shared", localOpen: true, devices: ["phone"] }
    const enter = (bearer: string, local: boolean) => {
      const req = new Request("http://127.0.0.1/ws", { headers: { authorization: `Bearer ${bearer}` } })
      const who = admit(
        req,
        { local, from: "127.0.0.1", log: () => {} },
        { token: open.token, deviceOf: (t) => (t === "phone-token" ? "phone" : null) },
      )
      if (who instanceof Response) throw new Error(`refused: ${who.status}`)
      return who.credential
    }
    const now = { ...open }
    const { h, path, sent, push } = hub({ valid: (c) => stillAdmitted(c, now) })
    h.subscribe(sub(`${FCM}1`), enter("shared", false))
    h.subscribe(sub(`${FCM}2`), enter("phone-token", false))
    h.subscribe(sub(`${FCM}3`), enter("", true))
    await push({ a: "running" })
    await push({ a: "turn_complete" })
    expect(sent.map((s) => s.endpoint)).toEqual([`${FCM}1`, `${FCM}2`, `${FCM}3`])
    const stillCalled = async (change: Partial<typeof now>) => {
      Object.assign(now, change)
      sent.length = 0
      await push({ a: "running" })
      await push({ a: "turn_complete" })
      const stored = JSON.parse(readFileSync(path, "utf8")).subscriptions.map((s: { endpoint: string }) => s.endpoint)
      expect(sent.map((s) => s.endpoint)).toEqual(stored)
      return stored
    }
    expect(await stillCalled({ localOpen: false })).toEqual([`${FCM}1`, `${FCM}2`])
    expect(await stillCalled({ devices: [] })).toEqual([`${FCM}1`])
    expect(await stillCalled({ token: "rotated" })).toEqual([])
  })

  test("keys and subscriptions live in an owner-only file; the task list is read only while someone is subscribed", () => {
    const { h, path, following } = hub()
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(following()).toBe(false)
    h.subscribe(sub(FCM), "phone")
    expect(following()).toBe(true)
    expect(JSON.parse(readFileSync(path, "utf8")).subscriptions[0].credential).toBe("phone")
    expect(h.unsubscribe(FCM, "someone-else")).toBe(false)
    expect(h.unsubscribe(FCM, "phone")).toBe(true)
    expect(following()).toBe(false)
  })

  test("the first list only seeds; a task entering done or needs-you is pushed once", async () => {
    const { h, sent, push } = hub()
    h.subscribe(sub(FCM), "phone")
    await push({ a: "turn_complete", b: "running" })
    expect(sent).toEqual([])
    await push({ a: "turn_complete", b: "permission_needed" })
    await push({ a: "turn_complete", b: "permission_needed" })
    expect(sent).toEqual([
      { endpoint: FCM, message: { taskId: "b", kind: "needs_input", title: "T b", body: "permission_needed" } },
    ])
  })

  test("nothing is pushed while a page is on screen, or with cross-task notices off", async () => {
    const shown = hub()
    shown.h.subscribe(sub(FCM), "phone")
    await shown.push({ a: "running" })
    shown.h.setVisible("bridge-1", true)
    await shown.push({ a: "turn_complete" })
    expect(shown.sent).toEqual([])
    shown.h.setVisible("bridge-1", false)
    await shown.push({ a: "running" })
    await shown.push({ a: "turn_complete" })
    expect(shown.sent.length).toBe(1)

    const off = hub({ crossTask: false })
    off.h.subscribe(sub(FCM), "phone")
    await off.push({ a: "running" })
    await off.push({ a: "turn_complete" })
    expect(off.sent).toEqual([])
  })

  test("a muted session and a session another one started push nothing; with finished alerts off only a stop that needs you does", async () => {
    for (const row of [{ muted: true }, { dispatcherTaskId: "boss" }]) {
      const quiet = hub()
      quiet.h.subscribe(sub(FCM), "phone")
      await quiet.push({ a: "running" }, { row })
      await quiet.push({ a: "turn_complete" }, { row })
      await quiet.push({ a: "permission_needed" }, { row })
      expect(quiet.sent).toEqual([])
    }
    const off = hub({ finished: false })
    off.h.subscribe(sub(FCM), "phone")
    await off.push({ a: "running" })
    await off.push({ a: "turn_complete" })
    await off.push({ a: "permission_needed" })
    expect(off.sent.map((s) => s.message.kind)).toEqual(["needs_input"])
  })

  test("a session that raises a question pushes the question instead of finished, until its next turn", async () => {
    const { h, sent, push } = hub()
    h.subscribe(sub(FCM), "phone")
    const asked = {
      row: { dispatcherTaskId: "boss" },
      attention: [{ taskId: "a", tabId: "tab-1", state: "decision_needed", episodeKey: "g-1", gateId: "g-1", at: 5 }],
      gates: [{ id: "g-1", taskId: "a", question: "Ship it?" }],
    }
    await push({ a: "running" })
    await push({ a: "running" }, asked)
    await push({ a: "turn_complete" }, asked)
    expect(sent.map((s) => s.message)).toEqual([{ taskId: "a", kind: "needs_input", title: "T a", body: "Ship it?" }])
    await push({ a: "running" }, { attention: asked.attention })
    await push({ a: "turn_complete" }, { attention: asked.attention })
    expect(sent.map((s) => s.message.kind)).toEqual(["needs_input", "done"])
  })

  test("an answer still waiting to reach the agent is not pushed as a new question", async () => {
    const { h, sent, push } = hub()
    h.subscribe(sub(FCM), "phone")
    const ask = { taskId: "a", tabId: null, state: "decision_needed", episodeKey: "g-1", gateId: "g-1", at: 5 }
    const gates = [{ id: "g-1", taskId: "a", question: "Ship it?" }]
    await push({ a: "running" })
    await push({ a: "running" }, { attention: [ask], gates })
    await push({ a: "running" })
    await push({ a: "running" }, { attention: [{ ...ask, owed: true }], gates })
    expect(sent.map((s) => s.message.kind)).toEqual(["needs_input"])
  })

  test("a missing report that lands just after the turn ended replaces that turn's finished", async () => {
    const { h, sent, push } = hub({ holdMs: 20 })
    h.subscribe(sub(FCM), "phone")
    await push({ a: "running", b: "running" })
    await push({ a: "turn_complete", b: "turn_complete" })
    const attention = [{ taskId: "a", tabId: null, state: "report_missing", episodeKey: "d-1", at: 6 }]
    await push({ a: "turn_complete", b: "turn_complete" }, { attention })
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 40)
    await promise
    expect(sent.map((s) => [s.message.taskId, s.message.kind])).toEqual([
      ["a", "needs_input"],
      ["b", "done"],
    ])
  })

  test("a notice sent with push reaches every phone even while a page is open; one without push never does", async () => {
    const notices = new NoticeFeed()
    const { h, sent } = hub({ notices, crossTask: false })
    h.subscribe(sub(FCM), "phone")
    h.setVisible("bridge-1", true)
    const at = Date.now()
    notices.push({ title: "build green", kind: "done", at })
    notices.push({
      title: "3 PRs wait on you",
      body: "#12 #14 #19",
      kind: "done",
      source: "Daybook",
      at: at + 1,
      push: true,
    })
    notices.push({ title: "untitled", kind: "error", taskId: "t1", at: at + 2, push: true })
    await Bun.sleep(0)
    expect(sent.map((s) => s.message)).toEqual([
      { taskId: "", kind: "done", title: "Daybook", body: "3 PRs wait on you\n#12 #14 #19", tag: `notice:${at + 1}` },
      { taskId: "t1", kind: "error", title: "Rove", body: "untitled", tag: `notice:${at + 2}` },
    ])
    h.unsubscribe(FCM, "phone")
    notices.push({ title: "after", kind: "done", at: at + 3, push: true })
    await Bun.sleep(0)
    expect(sent.length).toBe(2)
  })

  test("a revoked credential's subscription is dropped unsent, and a push service's 410 drops its own", async () => {
    const revoked = hub({ valid: (c) => c !== "old-phone" })
    revoked.h.subscribe(sub(FCM), "old-phone")
    await revoked.push({ a: "running" })
    await revoked.push({ a: "turn_complete" })
    expect(revoked.sent).toEqual([])
    expect(JSON.parse(readFileSync(revoked.path, "utf8")).subscriptions).toEqual([])

    const gone = hub({ answer: () => 410 })
    gone.h.subscribe(sub(FCM), "phone")
    await gone.push({ a: "running" })
    await gone.push({ a: "error" })
    expect(gone.sent.length).toBe(1)
    expect(gone.h.subscribed(FCM, "phone")).toBe(false)
  })

  test("a push service that is failing or out of reach keeps the subscription", async () => {
    const answers: (() => number)[] = [
      () => 500,
      () => 429,
      () => {
        throw new Error("offline")
      },
      () => 201,
    ]
    const { h, sent, push } = hub({ answer: () => answers.shift()?.() ?? 201 })
    h.subscribe(sub(FCM), "phone")
    for (let n = 1; n <= 4; n++) {
      await push({ a: "running" })
      await push({ a: "turn_complete" })
      expect(sent).toHaveLength(n)
      expect(h.subscribed(FCM, "phone")).toBe(true)
    }
  })

  test("only a browser push service and well-formed keys can subscribe", () => {
    const { h } = hub()
    expect(() => h.subscribe(sub("https://192.168.1.5/hook"), "phone")).toThrow(/push service/)
    expect(() =>
      h.subscribe({ ...sub(FCM), keys: { p256dh: b64url(Buffer.alloc(65)), auth: b64url(Buffer.alloc(16)) } }, "p"),
    ).toThrow(/P-256/)
    expect(() => h.subscribe({ ...sub(FCM), keys: { p256dh: b64url(ua.getPublicKey()), auth: "AAAA" } }, "p")).toThrow(
      /16 bytes/,
    )
  })
})
