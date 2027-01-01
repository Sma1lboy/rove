import { afterEach, describe, expect, jest, test } from "bun:test"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { RelayTunnelClient } from "@hsinsekai-nanami/client"
import type { GuestDeps } from "../src/auth/guest.ts"
import { newRoomKey, openRoom } from "../src/auth/room.ts"
import { AREA_OPS } from "../src/ops/index.ts"
import { OPS } from "../src/transport/protocol.ts"
import { cleanUp, connect, parts, setup } from "./guest-harness.ts"
import { startRelay } from "./relay-fixture.ts"

const closers: Array<() => void> = []
afterEach(() => {
  jest.useRealTimers()
  for (const close of closers.splice(0)) close()
  cleanUp()
})

const CODE = "k".repeat(43)
const TOKEN = `guest-${"t".repeat(43)}`
const TOKEN_SHA256 = "5fe40014110e963b1ad12cff67512110fbb9d8c379dc8c66315acbf381344b5f"
const inAnHour = () => new Date(Date.now() + 60 * 60 * 1000).toISOString()
const stored = (links: unknown[]) => `${JSON.stringify(links, null, 2)}\n`
const saved = (over: Record<string, string> = {}) => ({
  taskId: "t1",
  code: CODE,
  sha256: TOKEN_SHA256,
  expiresAt: inAnHour(),
  ...over,
})

function heldFeed() {
  const open = new Map<string, (update: never) => void>()
  let next = 0
  const transcripts = {
    subscribe: (at: { taskId: string }, push: (update: never) => void) => {
      const key = `${at.taskId}#${++next}`
      open.set(key, push)
      return () => void open.delete(key)
    },
    poke: () => {},
  } as unknown as GuestDeps["transcripts"]
  return { transcripts, open }
}

async function until(done: () => boolean): Promise<void> {
  while (!done()) await Bun.sleep(5)
}

describe("what a guest connection may ask for", () => {
  test("every request the owner's page can make is refused, except the few that read this session", async () => {
    const { make, calls, ports } = setup()
    const link = parts((await make().share("t1")).link)
    const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    await guest.opened
    const open = new Set(["hello", "output.read", "transcript.subscribe", "transcript.unsubscribe"])
    const ops = [...new Set([...OPS, ...Object.keys(AREA_OPS)])].filter((op) => !open.has(op))
    expect(ops.length).toBeGreaterThan(100)
    for (const op of [...ops, "nope", "constructor", "__proto__"])
      expect((await guest.request(op, { taskId: "t1" })).error?.code, op).toBe("FORBIDDEN")
    expect(calls).toEqual([])
  })

  test("it follows the shared session whatever id it sends, and stops when the guest leaves", async () => {
    const { transcripts, open } = heldFeed()
    const { make, ports } = setup(undefined, { transcripts })
    const link = parts((await make().share("t1")).link)
    const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    await guest.opened
    expect((await guest.request("transcript.subscribe", { taskId: "other", tab: "tab-9" })).ok).toBe(true)
    await guest.request("transcript.subscribe")
    expect([...open.keys()]).toEqual(["t1#2"])
    const said = new Promise<string>((resolve) => guest.ws.addEventListener("message", (ev) => resolve(ev.data)))
    const bot = { role: "user", fileNews: { files: [{ name: "MEMORY.md", lines: ["+ from another chat"] }] } }
    open.get("t1#2")?.({ taskId: "t1", source: "terminal", cursor: "c1", history: { messages: [bot] } } as never)
    const told = await said
    expect(JSON.parse(told)).toMatchObject({ event: "transcript.update", data: { taskId: "t1", cursor: "c1" } })
    expect(told).not.toContain("another chat")
    guest.ws.close()
    await until(() => open.size === 0)
  })

  test("a guest who leaves while the conversation is being opened leaves nothing behind", async () => {
    const { transcripts, open } = heldFeed()
    const title = Promise.withResolvers<string>()
    const asked = Promise.withResolvers<void>()
    let slow = false
    const titleOf = async () => {
      if (!slow) return "Fix login"
      asked.resolve()
      return title.promise
    }
    const { make, ports } = setup(undefined, { transcripts, titleOf })
    const link = parts((await make().share("t1")).link)
    const dial = () => connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    const [guest, other] = [dial(), dial()]
    await Promise.all([guest.opened, other.opened])
    slow = true
    void guest.request("transcript.subscribe")
    await asked.promise
    guest.ws.close()
    await guest.closed
    await Bun.sleep(20)
    title.resolve("Fix login")
    expect((await other.request("transcript.subscribe")).ok).toBe(true)
    expect(open.size).toBe(1)
  })

  test("at most five questions of one link wait for the owner", async () => {
    let next = 0
    const gates: { id: string }[] = []
    const { make, api, ports } = setup()
    const link = parts((await make().share("t1")).link)
    api.rpc = (async (name: string) => {
      if (name === "gate.list") return { gates }
      const gate = { id: `g-${++next}` }
      gates.push(gate)
      return { gate }
    }) as typeof api.rpc
    const dial = () => connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    const first = dial()
    await first.opened
    for (let i = 0; i < 5; i++) expect((await first.request("guest.ask", { text: `q${i}` })).ok).toBe(true)
    const second = dial()
    await second.opened
    expect((await second.request("guest.ask", { text: "again" })).error?.code).toBe("GUEST_BUSY")
    gates.pop()
    expect((await second.request("guest.ask", { text: "again" })).ok).toBe(true)
  })

  test("a frame that is no request is answered with an error, one over 64 KB ends the connection", async () => {
    const { make, ports } = setup()
    const link = parts((await make().share("t1")).link)
    const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    await guest.opened
    const said = new Promise<string>((resolve) => guest.ws.addEventListener("message", (ev) => resolve(ev.data)))
    guest.ws.send("[]")
    expect(JSON.parse(await said)).toMatchObject({ id: null, ok: false, error: { code: "BAD_FRAME" } })
    expect((await guest.request("hello")).ok).toBe(true)
    guest.ws.send("x".repeat(64 * 1024 + 1))
    expect(await guest.closed).not.toBe(1000)
  })
})

describe("who gets into a room", () => {
  test("a room hands on only the requests it was opened for, whatever its owner would answer", async () => {
    const { key, token } = newRoomKey("guest-")
    const answered: string[] = []
    let port = 0
    const room = openRoom(
      {
        server: () => "https://relay.example",
        web: { root: "/nonexistent" },
        tunnel: (_code, at) => {
          port = at
          return { stop: () => {} }
        },
      },
      key,
      { ops: new Set(["hello"]), answer: async (_visitor, op) => answered.push(op) },
    )
    closers.push(room.stop)
    const guest = connect(port, token)
    await guest.opened
    expect((await guest.request("hello")).ok).toBe(true)
    for (const op of ["tasks.list", "guest.ask", "constructor"])
      expect((await guest.request(op)).error?.code, op).toBe("FORBIDDEN")
    expect(answered).toEqual(["hello"])
  })

  test("one link's token opens its own room only, offered the way the page offers it", async () => {
    const { make, ports } = setup({ t1: "Fix login", t2: "Other" })
    const guests = make()
    const one = parts((await guests.share("t1")).link)
    const two = parts((await guests.share("t2")).link)
    const [a, b] = [one, two].map((l) => ports.get(l.get("code") ?? "") ?? 0) as [number, number]
    expect(a).not.toBe(b)
    expect(await connect(b, one.get("token") ?? "").opened).toBe(false)
    expect((await fetch(`http://127.0.0.1:${a}/ws`, { headers: { upgrade: "websocket" } })).status).toBe(401)
    const page = new WebSocket(`ws://127.0.0.1:${a}/ws`, ["rove.v1", `rove.bearer.${one.get("token")}`])
    await new Promise((resolve, reject) => {
      page.onopen = resolve
      page.onerror = reject
    })
    expect(page.protocol).toBe("rove.v1")
    page.close()
  })

  test("stopping one link cuts everyone on it at once and lets nobody back in; other links go on", async () => {
    const { transcripts, open } = heldFeed()
    const { make, ports } = setup({ t1: "Fix login", t2: "Other" }, { transcripts })
    const guests = make()
    const one = parts((await guests.share("t1")).link)
    const two = parts((await guests.share("t2")).link)
    const port = ports.get(one.get("code") ?? "") ?? 0
    const watching = [connect(port, one.get("token") ?? ""), connect(port, one.get("token") ?? "")]
    const other = connect(ports.get(two.get("code") ?? "") ?? 0, two.get("token") ?? "")
    for (const guest of [...watching, other]) {
      await guest.opened
      await guest.request("transcript.subscribe")
    }
    expect(open.size).toBe(3)

    jest.useFakeTimers()
    guests.stop("t1")
    expect(await connect(port, one.get("token") ?? "").opened).toBe(false)
    for (const guest of watching) {
      expect(await guest.closed).toBe(4401)
      expect(guest.events).toEqual(["guest.ended"])
    }
    jest.runAllTimers()
    jest.useRealTimers()
    await until(() => open.size === 1)
    expect((await other.request("hello")).ok).toBe(true)
    await until(() => ports.size === 1)
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    expect(guests.list().map((l) => l.taskId)).toEqual(["t2"])
  })

  test("an answer still being read when sharing stops never reaches the guest", async () => {
    const { make, api, ports } = setup()
    const guests = make()
    const link = parts((await guests.share("t1")).link)
    const asked = Promise.withResolvers<void>()
    const answer = Promise.withResolvers<unknown>()
    api.verb = (() => {
      asked.resolve()
      return answer.promise
    }) as typeof api.verb
    const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    await guest.opened
    const said: string[] = []
    guest.ws.addEventListener("message", (ev) => said.push(String(ev.data)))
    void guest.request("output.read")
    await asked.promise
    guests.stop("t1")
    answer.resolve({ source: "terminal", terminal: { tail: ["late"] } })
    await guest.closed
    expect(said.map((s) => JSON.parse(s).event)).toStrictEqual(["guest.ended"])
  })

  test("a link ends by itself at its time, and is not opened again after it", async () => {
    const { make, path, ports } = setup({ t1: "Fix login", t2: "Other" })
    const soon = saved({ expiresAt: new Date(Date.now() + 1500).toISOString() })
    const past = saved({ taskId: "t2", code: "p".repeat(43), expiresAt: new Date(Date.now() - 1).toISOString() })
    writeFileSync(path, stored([soon, past]))
    const guests = make()
    expect([...ports.keys()]).toEqual([CODE])
    const guest = connect(ports.get(CODE) ?? 0, TOKEN)
    expect(await guest.opened).toBe(true)
    expect(await guest.closed).toBe(4401)
    expect(guests.list()).toEqual([])
    expect(readFileSync(path, "utf8")).toBe("[]\n")
  })
})

describe("links already sent out", () => {
  test("a new link and its stored line keep the form earlier versions read", async () => {
    const { make, path } = setup()
    const { link, expiresAt } = await make().share("t1")
    expect(link).toMatch(/^https:\/\/relay\.example\/#code=[\w-]{43}&token=guest-[\w-]{43}$/)
    const hash = new Bun.CryptoHasher("sha256").update(parts(link).get("token") ?? "").digest("hex")
    expect(readFileSync(path, "utf8")).toBe(
      stored([{ taskId: "t1", code: parts(link).get("code"), sha256: hash, expiresAt }]),
    )
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(readFileSync(path, "utf8")).not.toContain("guest-")
  })

  test("closing the bridge cuts guests but keeps their links; a damaged file opens none", async () => {
    const { make, path, ports } = setup()
    const line = stored([saved()])
    writeFileSync(path, line)
    const guests = make()
    const guest = connect(ports.get(CODE) ?? 0, TOKEN)
    await guest.opened
    guests.close()
    expect(await guest.closed).toBe(4401)
    expect(readFileSync(path, "utf8")).toBe(line)
    expect(make().list()).toHaveLength(1)

    writeFileSync(path, "{")
    expect(make().list()).toEqual([])
    writeFileSync(path, stored([{ taskId: "t1", code: CODE }, null]))
    expect(make().list()).toEqual([])
  })

  test("a link stored by an earlier version opens through the relay, which reads none of it", async () => {
    const seen: string[] = []
    const relay = startRelay({ seen })
    closers.push(relay.stop)
    const { make, dir, path } = setup(undefined, { server: () => relay.url, tunnel: undefined })
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>rove client</title>")
    writeFileSync(path, stored([saved()]))
    const guests = make()
    await until(() => seen.some((frame) => frame.includes('"register"')))

    const client = new RelayTunnelClient({ serverUrl: relay.url, code: CODE, quiet: true })
    closers.push(() => client.close())
    await client.connect()
    expect((await client.fetch("/")).text()).toContain("rove client")
    const sock = await client.openSocket(`/ws?token=${TOKEN}`)
    const frames: { id?: number; ok?: boolean; event?: string }[] = []
    const closed = Promise.withResolvers<void>()
    sock.onmessage = (data) => frames.push(JSON.parse(String(data)))
    sock.onclose = () => closed.resolve()
    sock.send(JSON.stringify({ id: 1, op: "hello", args: {} }))
    await until(() => frames.length === 1)
    expect(frames[0]).toMatchObject({ id: 1, ok: true, result: { guest: { taskId: "t1", title: "Fix login" } } })

    guests.stop("t1")
    await closed.promise
    expect(frames.at(-1)?.event).toBe("guest.ended")
    const wire = seen.map((frame) => {
      const { b } = frame.startsWith("{") ? JSON.parse(frame) : { b: undefined }
      return b ? frame + Buffer.from(b, "base64").toString("latin1") : frame
    })
    for (const secret of ["Fix login", "rove client", "guest.ended", TOKEN, CODE])
      expect(
        wire.some((frame) => frame.includes(secret)),
        secret,
      ).toBe(false)
  })
})
