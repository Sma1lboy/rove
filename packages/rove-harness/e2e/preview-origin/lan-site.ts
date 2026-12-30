import { readFileSync } from "node:fs"
import { join } from "node:path"

const ROWS = Array.from({ length: 80 }, (_, i) => `<p>Shelf ${i + 1}</p>`).join("")

const LOGO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGPkqvVngAEmOAsvBwAqiwDehYSI6wAAAABJRU5ErkJggg==", "base64")

export function lanSite(address: string, name: string, certIn?: string) {
  const hits: string[] = []
  const round = { to: "" }
  const server = Bun.serve({
    port: 0,
    hostname: address,
    ...(certIn ? { tls: { key: readFileSync(join(certIn, "key.pem")), cert: readFileSync(join(certIn, "cert.pem")) } } : {}),
    async fetch(req, srv) {
      const { pathname, search, searchParams } = new URL(req.url)
      hits.push(`${req.method} ${pathname}${search}`)
      if (pathname === "/ws" && srv.upgrade(req)) return undefined
      if (pathname === "/login") return new Response("in", { headers: { "Set-Cookie": "session=ok; HttpOnly; Path=/" } })
      if (pathname === "/me") return new Response(req.headers.get("cookie")?.includes("session=ok") ? "owner" : "nobody")
      if (pathname === "/logo.png") return new Response(LOGO, { headers: { "Content-Type": "image/png" } })
      if (pathname === "/away") return new Response(null, { status: 302, headers: { Location: `http://169.254.169.254/latest?from=${name}` } })
      if (pathname === "/to") return new Response(null, { status: 302, headers: { Location: String(searchParams.get("to")) } })
      if (pathname === "/round") return new Response(null, { status: 302, headers: { Location: round.to } })
      const added = req.method === "POST" ? String((await req.formData()).get("item")) : ""
      const here = `${certIn ? "https" : "http"}://${req.headers.get("host")}`
      const body = `<h1 id="name">${name}</h1><p id="host">${req.headers.get("host")}</p><p id="added">${added}</p><p id="at">${pathname}</p>
<a id="next" href="/next">Next</a> <a id="whole" href="${here}/whole">Whole address</a>
<form method="post" action="${here}/add"><input name="item" value="lamp"><button id="add">Add</button></form><img src="/logo.png" style="position:fixed;right:20px;top:220px;width:40px;height:40px">${ROWS}`
      return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${name}</title><style>body{font:15px system-ui;margin:24px}</style>${body}`, {
        headers: { "Content-Type": "text/html" },
      })
    },
    websocket: { message: (ws, said) => void ws.send(`${name}:${said}`) },
  })
  return { port: server.port as number, hits, round, stop: () => server.stop(true) }
}
