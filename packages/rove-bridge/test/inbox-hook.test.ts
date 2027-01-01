import { expect, test } from "bun:test"
import { startInboxAgent } from "../src/inbox-agent.ts"
import { inboxHook } from "../src/transport/inbox-hook.ts"

const KEY = "k".repeat(43)

function api(status = 202) {
  const calls: { name: string; payload: { key: string; headers: Record<string, string>; body: string } }[] = []
  return {
    calls,
    rpc: async <T>(name: string, payload?: unknown) => {
      calls.push({ name, payload: payload as never })
      return { status, reason: "r" } as T
    },
    verb: async () => ({}) as never,
  }
}

const req = (path: string, init: RequestInit = {}) => new Request(`http://bridge${path}`, { method: "POST", ...init })

test("the bridge's own webhook path passes raw bytes and only the allowlisted headers, with the same limits", async () => {
  const a = api()
  const body = new Uint8Array([0x7b, 0x7d])
  const res = await inboxHook(
    a as never,
    req(`/hooks/inbox/${KEY}`, {
      body,
      headers: { "content-type": "application/json", "x-github-event": "push", authorization: "Bearer x" },
    }),
    () => {},
  )
  expect([res?.status, await res?.text()]).toEqual([202, "accepted\n"])
  expect(a.calls[0]).toEqual({
    name: "inbox.hook",
    payload: { key: KEY, headers: { contentType: "application/json", event: "push" }, body: "e30=" },
  })
  expect(await inboxHook(a as never, req("/hooks/inbox/short"), () => {})).toBeNull()
  expect((await inboxHook(a as never, req(`/hooks/inbox/${KEY}`, { method: "GET" }), () => {}))?.status).toBe(405)
  const long = req(`/hooks/inbox/${KEY}`, { body: "{}", headers: { "x-github-delivery": "d".repeat(300) } })
  expect((await inboxHook(a as never, long, () => {}))?.status).toBe(400)
  const big = req(`/hooks/inbox/${KEY}`, { body: "x".repeat(1024 * 1024 + 1) })
  expect((await inboxHook(a as never, big, () => {}))?.status).toBe(413)
  expect(a.calls).toHaveLength(1)
  const down = { rpc: async () => Promise.reject(new Error("no daemon")), verb: async () => ({}) as never }
  expect((await inboxHook(down as never, req(`/hooks/inbox/${KEY}`, { body: "{}" }), () => {}))?.status).toBe(503)
})

test("a relay hook frame is acked with the daemon's answer for that frame's id", async () => {
  const acked = Promise.withResolvers<unknown>()
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (r, srv) => (srv.upgrade(r) ? undefined : new Response("no", { status: 400 })),
    websocket: {
      open(ws) {
        ws.send(JSON.stringify({ t: "hook", id: "frame-1", k: KEY, h: { contentType: "application/json" }, b: "e30=" }))
      },
      message(_ws, data) {
        const msg = JSON.parse(String(data))
        if (msg.t === "ack") acked.resolve(msg)
      },
    },
  })
  const target = { server: `http://127.0.0.1:${server.port}`, agentKey: "k" }
  const seen: unknown[] = []
  const stop = startInboxAgent(
    {
      rpc: async <T>(name: string, payload?: unknown) => {
        if (name === "inbox.hook") {
          seen.push(payload)
          return { status: 415, reason: "not_json" } as T
        }
        return target as T
      },
    },
    () => {},
  )
  expect(await acked.promise).toEqual({ t: "ack", id: "frame-1", status: 415 })
  stop()
  await server.stop(true)
  expect(seen).toEqual([{ key: KEY, headers: { contentType: "application/json" }, body: "e30=" }])
})
