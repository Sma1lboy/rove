import { createHash } from "node:crypto"
import { type WebSocket, WebSocketServer } from "ws"

export function startRelay(): Promise<{ url: string; close(): void; dialed(): number }> {
  const agents = new Map<string, WebSocket>()
  const clients = new Map<string, { ws: WebSocket; th: string }>()
  let next = 0
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" })
  wss.on("connection", (ws, req) => {
    const url = new URL(req.url ?? "/", "http://x")
    const phone = /^\/c\/([A-Za-z0-9_-]+)\/__alma_e2e__$/.exec(url.pathname)
    if (url.pathname === "/agent") {
      const th = url.searchParams.get("th") ?? ""
      ws.on("message", (raw) => {
        const frame = JSON.parse(String(raw))
        if (frame.t === "register") {
          agents.set(th, ws)
          ws.send(JSON.stringify({ t: "registered" }))
        } else if (frame.t === "wmsg") {
          const peer = clients.get(frame.id)?.ws
          peer?.send(frame.s ?? Buffer.from(frame.b, "base64"), { binary: frame.s === undefined })
        } else if (frame.t === "wclose") clients.get(frame.id)?.ws.close()
      })
      ws.on("close", () => {
        if (agents.get(th) !== ws) return
        agents.delete(th)
        for (const c of clients.values()) if (c.th === th) c.ws.close(1011)
      })
      return
    }
    if (!phone) return ws.close()
    const th = createHash("sha256")
      .update(phone[1] ?? "")
      .digest("hex")
    const agent = agents.get(th)
    if (!agent) return ws.close(4404)
    const id = `t${++next}`
    clients.set(id, { ws, th })
    agent.send(JSON.stringify({ t: "wopen", id, path: "/__alma_e2e__" }))
    ws.on("message", (raw, binary) => {
      const wire = binary ? { b: Buffer.from(raw as Buffer).toString("base64") } : { s: String(raw) }
      agents.get(th)?.send(JSON.stringify({ t: "wmsg", id, ...wire }))
    })
    ws.on("close", () => {
      clients.delete(id)
      agents.get(th)?.send(JSON.stringify({ t: "wclose", id }))
    })
  })
  return new Promise((resolve) =>
    wss.on("listening", () => {
      const port = (wss.address() as { port: number }).port
      resolve({ url: `http://127.0.0.1:${port}`, close: () => wss.close(), dialed: () => next })
    }),
  )
}
