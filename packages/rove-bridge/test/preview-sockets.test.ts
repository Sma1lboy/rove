import { afterEach, describe, expect, test } from "bun:test"
import { type AddressInfo, createServer } from "node:net"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { RelayTunnelClient } from "@hsinsekai-nanami/client"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { startRelay } from "./relay-fixture.ts"
import { start, stopServers } from "./server-harness.ts"

const TELLS_1001 = Bun.semver.satisfies(Bun.version, ">=1.4.0")
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
})

function devServer(port = 0) {
  const heard: string[] = []
  const left: number[] = []
  const server = Bun.serve<{ path: string }, never>({
    port,
    hostname: "127.0.0.1",
    async fetch(req, srv) {
      const path = new URL(req.url).pathname
      if (path === "/slow") await Bun.sleep(150)
      const headers = path === "/graphql" ? { "Sec-WebSocket-Protocol": "graphql-ws" } : undefined
      return srv.upgrade(req, { data: { path }, headers }) ? undefined : new Response("page")
    },
    websocket: {
      open(ws) {
        const { path } = ws.data
        ws.send("hello")
        if (/^\/\d+$/.test(path)) ws.close(Number(path.slice(1)), "why")
      },
      message(ws, said) {
        heard.push(String(said))
        if (ws.data.path === "/killed") ws.terminate()
      },
      close: (_, code) => void left.push(code),
    },
  })
  cleanup.push(() => void server.stop(true))
  return { port: server.port as number, heard, left, open: () => server.pendingWebSockets }
}

const until = async (done: () => boolean) => {
  for (const end = Date.now() + 5_000; !done() && Date.now() < end; ) await Bun.sleep(5)
  expect(done()).toBe(true)
}

async function preview(port: number) {
  const first = 31_000 + Math.floor(Math.random() * 20_000)
  const proxy = new LocalPortProxy({ preview: { portRange: { first, last: first + 40 } } })
  proxy.previews.serveOn("127.0.0.1")
  cleanup.push(() => proxy.revokeCredential("me"))
  const page = { origin: "http://127.0.0.1:9", own: true, relayed: false, closed: new AbortController().signal }
  const { origin, ticket } = (await proxy.openFor("me", port, page)) as unknown as Record<string, string>
  const opened = await fetch(`${origin}/__rove/open`, {
    method: "POST",
    body: ticket,
    headers: { Origin: `${origin}` },
  })
  const headers = { Cookie: opened.headers.getSetCookie()[0]?.split(";")[0] ?? "", Origin: `${origin}` }
  const open = (path: string, protocols: string[] = []) =>
    new WebSocket(`${origin?.replace("http", "ws")}${path}`, {
      headers,
      ...(protocols.length > 0 ? { protocols } : {}),
    } as unknown as string[])
  const get = (accept: string) => fetch(`${origin}/`, { headers: { ...headers, Accept: accept } })
  return { proxy, open, get }
}

const story = (ws: WebSocket) =>
  new Promise<string>((done) => {
    const said: string[] = []
    ws.onopen = () => void said.push("open")
    ws.onmessage = ({ data }) => {
      said.push(String(data))
      if (ws.url.endsWith("/killed")) ws.send("die")
    }
    ws.onclose = ({ code }) => done([...said, code].join(" "))
  })

const freePort = async () => {
  const server = createServer()
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  const { port } = server.address() as AddressInfo
  await new Promise((closed) => server.close(closed))
  return port
}

describe("a page's WebSocket is the dev server's", () => {
  test("it opens only when the dev server is there, so a page that waits for a restart goes on waiting", async () => {
    const port = await freePort()
    const { open, get } = await preview(port)
    const down = open("/", ["vite-ping"])
    let opened = false
    down.onopen = () => {
      opened = true
    }
    await new Promise((over) => {
      down.onclose = over
    })
    expect(opened).toBe(false)
    const page = await get("text/html")
    expect([page.status, page.headers.get("refresh")]).toEqual([502, "1"])
    expect((await get("*/*")).headers.get("refresh")).toBeNull()

    devServer(port)
    expect(await story(open("/4001", ["vite-ping"]))).toBe("open hello 4001")
  })

  test("it ends the way the dev server ended it, and a lost one is no clean end", async () => {
    const { port } = devServer()
    const { open } = await preview(port)
    const direct = (path: string) => story(new WebSocket(`ws://127.0.0.1:${port}${path}`))
    for (const path of ["/1011", "/1012", "/4001", "/killed", ...(TELLS_1001 ? ["/1001", "/1005"] : [])])
      expect(`${path} ${await story(open(path))}`).toBe(`${path} ${await direct(path)}`)
  })

  test("the dev server hears how the page left", async () => {
    const { port, left } = devServer()
    const { open } = await preview(port)
    for (const leave of [
      (ws: WebSocket) => ws.close(4002),
      (ws: WebSocket) => (ws as WebSocket & { terminate(): void }).terminate(),
    ]) {
      const ws = open("/")
      await new Promise((ready) => {
        ws.onopen = ready
      })
      leave(ws)
      const heard = left.length
      await until(() => left.length > heard)
    }
    expect(left).toEqual([4002, 1006])
  })

  test("it speaks the protocol the dev server chose", async () => {
    const { port } = devServer()
    const { open } = await preview(port)
    const ws = open("/graphql", ["graphql-transport-ws", "graphql-ws"])
    await new Promise((ready) => {
      ws.onopen = ready
    })
    expect(ws.protocol).toBe("graphql-ws")
    ws.close()
  })

  test("everything sent the moment it opens arrives", async () => {
    const dev = devServer()
    const { open } = await preview(dev.port)
    const ws = open("/slow")
    await new Promise((ready) => {
      ws.onopen = ready
    })
    const sent = Array.from({ length: 200 }, (_, i) => `m${i}`)
    for (const said of sent) ws.send(said)
    await until(() => dev.heard.length === sent.length)
    expect(dev.heard).toEqual(sent)
    ws.close()
  })

  test("a credential taken back while the dev server is still answering opens nothing", async () => {
    const { port, open: held } = devServer()
    const { open, proxy } = await preview(port)
    const told = story(open("/slow"))
    await Bun.sleep(50)
    proxy.revokeCredential("me")
    expect(await told).not.toContain("open")
    await until(() => held() === 0)
  })
})

test("over the relay the page is told the same", async () => {
  const relay = startRelay()
  const proxy = new LocalPortProxy()
  const ingress = start({ tokenInQuery: true, localProxy: proxy })
  const connected = Promise.withResolvers<void>()
  const code = "s".repeat(43)
  const agent = new RelayAgent({
    serverUrl: relay.url,
    code,
    localPort: Number(new URL(ingress.url).port),
    quiet: true,
    onStateChange: (s) => s.state === "connected" && connected.resolve(),
  })
  agent.start()
  cleanup.push(() => agent.stop(), relay.stop)
  await connected.promise
  const client = new RelayTunnelClient({ serverUrl: relay.url, code, quiet: true })
  cleanup.push(() => client.close())
  await client.connect()

  const hear = async (port: number, path: string) => {
    const { basePath } = proxy.grant("me", port)
    const sock = await client.openSocket(`${basePath}${path}&_rove_wsp=a%2Cgraphql-ws&_rove_wsm=MARK`)
    const said: string[] = []
    sock.onmessage = (data) => {
      said.push(String(data))
      if (path.startsWith("killed")) sock.send("die")
    }
    await until(() => said.some((s) => s.includes('"code"')))
    sock.close()
    return said
  }
  const { port } = devServer()
  const end = (code: number, reason = "") => `MARK${JSON.stringify({ code, reason })}`
  expect(await hear(port, "1012?x")).toEqual(['MARK{"protocol":"a"}', "hello", end(1012, "why")])
  expect((await hear(port, "killed?x")).at(-1)).toStartWith('MARK{"code":1006')
  expect(await hear(await freePort(), "?x")).toEqual([end(1006)])
})
