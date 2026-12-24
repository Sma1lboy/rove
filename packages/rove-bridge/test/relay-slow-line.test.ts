import { afterEach, expect, test } from "bun:test"
import net from "node:net"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { RelayTunnelClient } from "@hsinsekai-nanami/client"
import { startRelay } from "./relay-fixture.ts"

const CODE = "c".repeat(43)
const FILE = 1024 * 1024
const FILES = 24
const HEARTBEAT_MS = 15_000
const realInterval = globalThis.setInterval
const cleanup: (() => void)[] = []

afterEach(() => {
  globalThis.setInterval = realInterval
  for (const fn of cleanup.splice(0)) fn()
})

async function uploadLine(to: number) {
  const line = { sent: 0, open: true }
  const held: (() => void)[] = []
  const proxy = net.createServer((near) => {
    const far = net.connect(to, "127.0.0.1")
    far.pipe(near)
    near.on("data", (bytes) => {
      line.sent += bytes.length
      far.write(bytes)
      if (line.open) return
      near.pause()
      held.push(() => near.resume())
    })
    near.on("close", () => far.destroy())
    far.on("close", () => near.destroy())
    near.on("error", () => {})
    far.on("error", () => {})
  })
  await new Promise<void>((ready) => proxy.listen(0, "127.0.0.1", ready))
  cleanup.push(() => proxy.close())
  const letSome = () => {
    for (const resume of held.splice(0)) resume()
  }
  return { url: `http://127.0.0.1:${(proxy.address() as net.AddressInfo).port}`, line, letSome }
}

async function pageOverLine() {
  const beats: (() => void)[] = []
  globalThis.setInterval = ((fn: () => void, ms: number) => {
    if (ms === HEARTBEAT_MS) beats.push(fn)
    return realInterval(ms === HEARTBEAT_MS ? () => {} : fn, ms)
  }) as typeof setInterval
  const relay = startRelay()
  const { url, line, letSome } = await uploadLine(Number(new URL(relay.url).port))
  const read = { bytes: 0 }
  const web = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (req) => {
      if (new URL(req.url).pathname === "/small") return new Response("small")
      let part = 0
      return new Response(
        new ReadableStream({
          pull: (out) => {
            if (part === 16) return out.close()
            read.bytes += FILE / 16
            out.enqueue(new Uint8Array(FILE / 16).fill(part++))
          },
        }),
      )
    },
  })
  const seen: string[] = []
  const connected = Promise.withResolvers<void>()
  const agent = new RelayAgent({
    serverUrl: url,
    code: CODE,
    localPort: web.port ?? 0,
    quiet: true,
    proxy: "",
    onDiag: (e) => {
      seen.push(e.type)
      if (e.type === "connected") connected.resolve()
    },
  })
  const client = new RelayTunnelClient({ serverUrl: relay.url, code: CODE, quiet: true })
  cleanup.push(
    () => client.close(),
    () => agent.stop(),
    relay.stop,
    () => void web.stop(true),
  )
  agent.start()
  await connected.promise
  await client.connect()
  line.open = false
  const arrived: Uint8Array[] = []
  const files = Promise.all(
    Array.from({ length: FILES }, async () => arrived.push((await client.fetch("/file")).bytes())),
  )
  files.catch(() => {})
  await settled(() => read.bytes)
  return { client, files, arrived, line, letSome, seen, beat: () => beats.at(-1)?.() }
}

async function settled(value: () => number): Promise<void> {
  for (let [last, same] = [-1, 0]; same < 10; await Bun.sleep(20)) {
    same = value() === last && last > 0 ? same + 1 : 0
    last = value()
  }
}

test("a small answer does not wait for every file before it, and the files arrive whole", async () => {
  const { client, files, arrived, line, letSome } = await pageOverLine()
  const small = client.fetch("/small")
  line.open = true
  letSome()
  expect((await small).text()).toBe("small")
  expect(arrived.length).toBeLessThan(FILES / 2)
  await files
  const whole = Buffer.concat(Array.from({ length: 16 }, (_, part) => new Uint8Array(FILE / 16).fill(part)))
  for (const file of arrived) expect(whole.equals(file)).toBe(true)
})

test("a slow upload keeps the connection, a dead one ends it", async () => {
  const { line, letSome, seen, beat } = await pageOverLine()
  beat()
  beat()
  expect(seen).not.toContain("heartbeat-missed")
  for (let round = 0; round < 6; round++) {
    const before = line.sent
    while (line.sent < before + FILE) {
      letSome()
      await Bun.sleep(1)
    }
    beat()
  }
  expect(seen).not.toContain("heartbeat-missed")
  await settled(() => line.sent)
  for (let missed = 0; missed < 5; missed++) beat()
  expect(seen).toContain("heartbeat-missed")
})
