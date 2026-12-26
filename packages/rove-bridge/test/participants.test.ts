import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ParticipantError } from "@sma1lboy/rove-daemon/daemon/contracts/participant-contracts.ts"
import { GuestLinks } from "../src/auth/guest.ts"
import { PARTICIPANT_TOKEN_PREFIX, ParticipantLinks } from "../src/auth/participants.ts"
import { AREA_OPS } from "../src/ops/index.ts"
import { OPS } from "../src/transport/protocol.ts"
import { connect, parts } from "./guest-harness.ts"
import { fakeApi } from "./task-ops-harness.ts"

const dirs: string[] = []
const closers: Array<() => void> = []

afterEach(() => {
  for (const close of closers.splice(0)) close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setupParticipants() {
  const dir = mkdtempSync(join(tmpdir(), "rove-part-bridge-"))
  dirs.push(dir)
  const ports = new Map<string, number>()
  const stored = new Map<
    string,
    { id: string; taskId: string; name: string; code: string; sha256: string; createdAt: string; expiresAt: string }
  >()
  const said: Array<{ id: string; text: string; once: string }> = []
  const queue: Array<{ id: string; from: "me" | "owner"; text: string; at: number }> = []
  let seq = 0
  const { api } = fakeApi({
    "read-output": { source: "history", history: { messages: [] } },
  })
  api.rpc = (async (name: string, payload?: Record<string, unknown>) => {
    if (name === "participant.invite") {
      const id = `p-${(++seq).toString(16).padStart(12, "0")}`
      const one = {
        id,
        taskId: String(payload?.taskId),
        name: String(payload?.name),
        code: String(payload?.code),
        sha256: String(payload?.sha256),
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      }
      stored.set(id, one)
      return { participant: one }
    }
    if (name === "participant.list") {
      const taskId = payload?.taskId
      const list = [...stored.values()].filter((one) => !taskId || one.taskId === taskId)
      return { participants: list, ...(taskId ? { offered: true } : {}) }
    }
    if (name === "participant.end") {
      const id = String(payload?.id)
      const ended = stored.delete(id)
      return { ended, landing: false }
    }
    if (name === "participant.say") {
      const id = String(payload?.id)
      if (!stored.has(id)) throw new ParticipantError("PARTICIPANT_GONE", "ended")
      const qid = `q-${queue.length + 1}`
      said.push({ id, text: String(payload?.text), once: String(payload?.once) })
      queue.push({ id: qid, from: "me", text: String(payload?.text), at: Date.now() })
      return { id: qid }
    }
    if (name === "participant.takeBack") {
      const id = String(payload?.id)
      if (!stored.has(id)) throw new ParticipantError("PARTICIPANT_GONE", "ended")
      const idx = queue.findIndex((item) => item.id === payload?.queueId)
      if (idx < 0) return { cancelled: false, reason: "not-found" }
      queue.splice(idx, 1)
      return { cancelled: true }
    }
    if (name === "participant.view") {
      const id = String(payload?.id)
      if (!stored.has(id)) throw new ParticipantError("PARTICIPANT_GONE", "ended")
      return { state: "idle", rows: [...queue] }
    }
    throw new Error(`unexpected rpc ${name}`)
  }) as typeof api.rpc

  const links = new ParticipantLinks({
    server: () => "https://relay.example",
    web: { root: dir },
    api,
    transcripts: { subscribe: () => () => {}, poke: () => {} },
    roveVersion: "0.0.0",
    titleOf: async (taskId) => (taskId === "t1" ? "Multiplayer session" : null),
    tunnel: (code, port) => {
      ports.set(code, port)
      return { stop: () => ports.delete(code) }
    },
  })
  closers.push(() => links.close())

  const guests = new GuestLinks({
    path: join(dir, "guests.json"),
    server: () => "https://relay.example",
    web: { root: dir },
    api,
    transcripts: { subscribe: () => () => {}, poke: () => {} },
    roveVersion: "0.0.0",
    titleOf: async (taskId) => (taskId === "t1" ? "Multiplayer session" : null),
    tunnel: (code, port) => {
      ports.set(code, port)
      return { stop: () => ports.delete(code) }
    },
  })
  closers.push(() => guests.close())

  return { links, guests, ports, said, queue }
}

describe("participant rooms and authorization boundaries", () => {
  test("participant room allows only scoped ops, refuses all owner/admin ops, and pins taskId", async () => {
    const { links, ports, said } = setupParticipants()
    const invited = await links.invite("t1", "Alice")
    const p = parts(invited.link)
    const token = p.get("token") ?? ""
    const code = p.get("code") ?? ""
    expect(token.startsWith(PARTICIPANT_TOKEN_PREFIX)).toBe(true)

    const port = ports.get(code) ?? 0
    expect(await connect(port, "part-wrong").opened).toBe(false)

    const conn = connect(port, token)
    expect(await conn.opened).toBe(true)

    const hello = await conn.request("hello")
    expect(hello.ok).toBe(true)
    expect(hello.result).toMatchObject({
      participant: { id: invited.participant.id, taskId: "t1", title: "Multiplayer session", name: "Alice" },
    })

    const allowed = new Set([
      "hello",
      "output.read",
      "transcript.subscribe",
      "transcript.unsubscribe",
      "participant.view",
      "participant.say",
      "participant.takeBack",
    ])
    const forbidden = [...new Set([...OPS, ...Object.keys(AREA_OPS)])].filter((op) => !allowed.has(op))
    for (const op of [...forbidden, "guest.ask", "participant.invite", "participant.end", "participant.list"]) {
      expect((await conn.request(op, { taskId: "t1" })).error?.code, op).toBe("FORBIDDEN")
    }

    const sent = await conn.request("participant.say", { text: "add tests", once: "k1" })
    expect(sent.ok).toBe(true)
    expect(said).toEqual([{ id: invited.participant.id, text: "add tests", once: "k1" }])

    const view = await conn.request("participant.view")
    expect(view.ok).toBe(true)
    expect(view.result).toMatchObject({ state: "idle", rows: [{ id: "q-1", text: "add tests" }] })

    const taken = await conn.request("participant.takeBack", { queueId: "q-1" })
    expect(taken.result).toEqual({ cancelled: true })

    conn.ws.close()
  })

  test("revoking a participant immediately cuts live sockets and refuses reconnects", async () => {
    const { links, ports } = setupParticipants()
    const invited = await links.invite("t1", "Alice")
    const p = parts(invited.link)
    const port = ports.get(p.get("code") ?? "") ?? 0
    const token = p.get("token") ?? ""

    const live = connect(port, token)
    expect(await live.opened).toBe(true)

    const ended = await links.end(invited.participant.id)
    expect(ended).toEqual({ ended: true, landing: false })
    expect(await live.closed).toBe(4401)
    expect(live.events).toContain("guest.ended")

    const retry = connect(port, token)
    expect(await retry.opened).toBe(false)
  })

  test("ordinary guest link cannot invoke participant ops", async () => {
    const { guests, ports } = setupParticipants()
    const shared = await guests.share("t1")
    const p = parts(shared.link)
    const guest = connect(ports.get(p.get("code") ?? "") ?? 0, p.get("token") ?? "")
    expect(await guest.opened).toBe(true)
    for (const op of [
      "participant.say",
      "participant.takeBack",
      "participant.view",
      "participant.invite",
      "participant.end",
      "participant.list",
    ]) {
      expect(
        (await guest.request(op, { text: "sneak", once: "1", queueId: "q-1", taskId: "t1" })).error?.code,
        op,
      ).toBe("FORBIDDEN")
    }
    guest.ws.close()
  })
})
