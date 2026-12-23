const TUNNEL_PATH = "/__alma_e2e__"
const SILENT_MS = 5000

let tunnel: { readonly ws: WebSocket; heardAt: number } | null = null
const watched = new WeakSet<object>()

function follow(ws: WebSocket): void {
  if (tunnel?.ws === ws || !ws.url.endsWith(TUNNEL_PATH)) return
  const mine = { ws, heardAt: Date.now() }
  tunnel = mine
  ws.addEventListener("message", () => {
    mine.heardAt = Date.now()
  })
}

export function watchTunnel(): void {
  const proto = WebSocket.prototype
  if (watched.has(proto)) return
  watched.add(proto)
  const send = proto.send
  proto.send = function (data) {
    follow(this)
    send.call(this, data)
  }
}

export function dropSilentTunnel(): void {
  if (!tunnel || Date.now() - tunnel.heardAt < SILENT_MS) return
  const { ws } = tunnel
  tunnel = null
  ws.dispatchEvent(new CloseEvent("close", { code: 1006 }))
  ws.onclose = null
  ws.close()
}
