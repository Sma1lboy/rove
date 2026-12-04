import { expect, test } from "bun:test"
import { startInboxAgent } from "../src/inbox-agent.ts"

test("a relay that stops answering heartbeats gets a fresh socket", async () => {
  let opens = 0
  let echoed = false
  const second = Promise.withResolvers<void>()
  const server = Bun.serve({
    port: 0,
    fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no", { status: 400 })),
    websocket: {
      open() {
        if (++opens === 2) second.resolve()
      },
      message(ws, data) {
        if (echoed) return
        echoed = true
        ws.send(String(data))
      },
    },
  })
  const target = { server: `http://127.0.0.1:${server.port}`, agentKey: "k" }
  const stop = startInboxAgent({ rpc: async <T>() => target as T }, () => {}, 20)
  await second.promise
  stop()
  await server.stop(true)
  expect(opens).toBe(2)
})
