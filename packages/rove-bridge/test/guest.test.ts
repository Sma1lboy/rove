import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GuestLinks } from "../src/auth/guest.ts"
import { docOps } from "../src/ops/files/docs.ts"
import { BridgeError } from "../src/transport/protocol.ts"
import { fakeApi } from "./task-ops-harness.ts"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setup(titles: Record<string, string | undefined> = { t1: "Fix login" }) {
  const dir = mkdtempSync(join(tmpdir(), "rove-guest-"))
  dirs.push(dir)
  const ports = new Map<string, number>()
  const { api, calls } = fakeApi({
    "gate.list": { gates: [] },
    "gate.raise": { gate: { id: "g-1" } },
    "read-output": { source: "terminal", terminal: { tail: ["hello"] } },
  })
  const state: { away: BridgeError | null } = { away: null }
  const make = () =>
    new GuestLinks({
      path: join(dir, "guests.json"),
      server: () => "https://relay.example",
      web: { root: dir },
      api,
      transcripts: { subscribe: () => () => {}, poke: () => {} },
      roveVersion: "0.0.0",
      titleOf: async (id) => {
        if (state.away) throw state.away
        return titles[id] ?? null
      },
      tunnel: (code, port) => {
        ports.set(code, port)
        return { stop: () => ports.delete(code) }
      },
    })
  return { make, calls, ports, titles, state }
}

function connect(port: number, token: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`)
  let next = 0
  const events: string[] = []
  const waiting = new Map<number, (frame: { ok?: boolean; result?: unknown; error?: { code: string } }) => void>()
  ws.onmessage = (ev) => {
    const frame = JSON.parse(String(ev.data))
    if (frame.event) events.push(frame.event)
    waiting.get(frame.id)?.(frame)
  }
  const opened = new Promise<boolean>((resolve) => {
    ws.onopen = () => resolve(true)
    ws.onerror = () => resolve(false)
  })
  const closed = new Promise<number>((resolve) => {
    ws.onclose = (ev) => resolve(ev.code)
  })
  const request = (op: string, args: Record<string, unknown> = {}) =>
    new Promise<{ ok?: boolean; result?: unknown; error?: { code: string } }>((resolve) => {
      const id = ++next
      waiting.set(id, resolve)
      ws.send(JSON.stringify({ id, op, args }))
    })
  return { opened, closed, request, ws, events }
}

const parts = (link: string) => new URLSearchParams(new URL(link).hash.slice(1))

describe("guest links", () => {
  test("while the session's computer is away the link stays, and the guest is not told its name", async () => {
    const { make, ports, titles, state } = setup()
    const guests = make()
    const share = await guests.share("t1")
    const guest = connect(ports.get(parts(share.link).get("code") ?? "") ?? 0, parts(share.link).get("token") ?? "")
    expect(await guest.opened).toBe(true)
    state.away = new BridgeError("MACHINE_UNREACHABLE", 'machine "my-laptop" did not answer', { machine: "my-laptop" })
    const reply = await guest.request("hello")
    expect(reply.error?.code).toBe("MACHINE_UNREACHABLE")
    expect(JSON.stringify(reply)).not.toContain("my-laptop")
    expect(guests.list()).toHaveLength(1)
    state.away = null
    expect((await guest.request("hello")).ok).toBe(true)
    titles.t1 = undefined
    await guest.request("hello")
    expect(guests.list()).toHaveLength(0)
  })

  test("a guest reads the shared session only, and a question waits for the owner", async () => {
    const { make, calls, ports } = setup()
    const guests = make()
    const share = await guests.share("t1")
    const code = parts(share.link).get("code") ?? ""
    const token = parts(share.link).get("token") ?? ""
    expect(token.startsWith("guest-")).toBe(true)
    const port = ports.get(code) ?? 0

    expect(await connect(port, "guest-wrong").opened).toBe(false)

    const guest = connect(port, token)
    expect(await guest.opened).toBe(true)
    const hello = await guest.request("hello")
    expect(hello.result).toMatchObject({ guest: { taskId: "t1", title: "Fix login" } })

    await guest.request("output.read", { taskId: "other", tab: "tab-9", session: "earlier", limit: 5 })
    expect(calls.at(-1)).toMatchObject({ verb: "read-output", argv: ["--task-id=t1", "--limit=5"] })

    const refused = [
      "term.attach",
      "tasks.subscribe",
      "task.delete",
      "api.invoke",
      "file.read",
      "file.part",
      "media.open",
    ]
    for (const op of [
      ...refused,
      "files.list",
      "files.find",
      "files.browse",
      "diff.file",
      "diff.files",
      "files.search",
      "files.searchStop",
      "files.text",
      "files.save",
      "chat.rewindPreview",
      "chat.rewind",
      "chat.fork",
    ]) {
      expect((await guest.request(op, { taskId: "t1" })).error?.code).toBe("FORBIDDEN")
    }

    expect((await guest.request("guest.ask", { text: "  why this approach?  ", name: "mei" })).result).toEqual({
      queued: true,
    })
    const raised = calls.flatMap((c) => ("rpc" in c && c.rpc === "gate.raise" ? [c.payload] : []))[0] as {
      forward: string
    }
    expect(raised).toMatchObject({ taskId: "t1", context: "why this approach?", recommended: "send" })
    expect(raised.forward).toContain("why this approach?")
    expect((await guest.request("guest.ask", { text: "" })).error?.code).toBe("BAD_ARGS")

    expect(guests.stop("t1")).toBe(true)
    expect(await guest.closed).toBe(4401)
    while (ports.size > 0) await Bun.sleep(20)
    expect(guest.events).toContain("guest.ended")
    expect(guests.list()).toEqual([])
  })

  test("a guest can neither read nor change a project document", async () => {
    const { make, calls, ports } = setup()
    const link = parts((await make().share("t1")).link)
    const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    await guest.opened
    await guest.request("hello")
    const before = calls.length
    const names = Object.keys(docOps)
    expect(names).toHaveLength(19)
    const args = {
      taskId: "t1",
      tabId: "tab-1",
      name: "plan.md",
      to: "b.md",
      text: "x",
      trash: "x plan.md",
      version: 1,
      path: "/etc/hosts",
      rev: "r1",
    }
    for (const op of names) expect((await guest.request(op, args)).error?.code, op).toBe("FORBIDDEN")
    const verb = { verb: "doc-list", args: ["--task-id", "t1"] }
    expect((await guest.request("api.invoke", verb)).error?.code).toBe("FORBIDDEN")
    expect(calls).toHaveLength(before)
  })

  test("a link survives a bridge restart, a new link replaces the old one, a gone session ends it", async () => {
    const { make, ports, titles } = setup()
    const first = await make().share("t1")
    const again = make()
    expect(again.list()).toEqual([{ taskId: "t1", expiresAt: first.expiresAt }])
    const token = parts(first.link).get("token") ?? ""
    const guest = connect(ports.get(parts(first.link).get("code") ?? "") ?? 0, token)
    expect(await guest.opened).toBe(true)

    const second = await again.share("t1")
    expect(await guest.closed).toBe(4401)
    expect(again.list()).toHaveLength(1)

    const fresh = connect(ports.get(parts(second.link).get("code") ?? "") ?? 0, parts(second.link).get("token") ?? "")
    await fresh.opened
    titles.t1 = undefined
    expect((await fresh.request("hello")).error?.code).toBe("TASK_NOT_FOUND")
    expect(again.list()).toEqual([])
    await expect(again.share("nope")).rejects.toMatchObject({ code: "TASK_NOT_FOUND" })
  })
})
