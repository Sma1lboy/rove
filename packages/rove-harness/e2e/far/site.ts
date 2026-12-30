export {}
const [name = "SITE", port = "0", hostname = "127.0.0.1"] = process.argv.slice(2)
let said = 0
const page = (title: string, body: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>${title}</title><link rel="stylesheet" href="/look.css"><h1>${title}</h1>${body}`, {
    headers: { "Content-Type": "text/html" },
  })
const LIVE = `<p>Orders today: <b id="orders"></b></p><p id="socket"></p><p><a id="next" href="/next">Orders</a></p>
<script>new EventSource("/events").onmessage = (e) => { document.querySelector("#orders").textContent = e.data }
const dial = () => { const ws = new WebSocket("ws://" + location.host + "/ws"); ws.onopen = () => ws.send("hi")
ws.onmessage = (e) => { document.querySelector("#socket").textContent = e.data }; ws.onclose = () => { document.querySelector("#socket").textContent = "closed"; setTimeout(dial, 500) } }
dial()</script>`

const server = Bun.serve({
  port: Number(port),
  hostname,
  idleTimeout: 0,
  fetch(req, srv) {
    const { pathname } = new URL(req.url)
    if (srv.upgrade(req)) return undefined
    if (pathname === "/look.css") return new Response("body{font:16px system-ui;margin:32px;background:#f4efe6;color:#30261c}h1{color:rgb(138, 59, 18)}", { headers: { "Content-Type": "text/css" } })
    if (pathname === "/data.json") return Response.json({ name })
    if (pathname === "/big.bin") return new Response(new Uint8Array(20_000_000).fill(7) as BodyInit)
    if (pathname === "/login") return new Response("in", { headers: { "Set-Cookie": "session=ok; HttpOnly; Path=/" } })
    if (pathname === "/me") return new Response(req.headers.get("cookie")?.includes("session=ok") ? "owner" : "nobody")
    if (pathname === "/events") {
      let timer: ReturnType<typeof setInterval>
      return new Response(
        new ReadableStream({
          start: (to) => {
            timer = setInterval(() => to.enqueue(`data: ${++said}\n\n`), 200)
          },
          cancel: () => void clearInterval(timer),
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    return pathname === "/next" ? page(`${name} orders`, "<p>Nothing yet</p>") : page(name, LIVE)
  },
  websocket: { message: (ws, text) => void ws.send(`${name}:${text}`) },
})
console.log(`listening ${server.port}`)
