// GET /next -> pending js ; POST /done -> result ; POST /run (body js) -> waits for result
let pending: { js: string; done: (s: string) => void } | null = null
Bun.serve({ port: 18977, hostname: "127.0.0.1", idleTimeout: 120, async fetch(req) {
  const p = new URL(req.url).pathname
  if (p === "/next") { const js = pending?.js ?? ""; if (pending) pending.js = ""; return new Response(js) }
  if (p === "/done") { const t = await req.text(); pending?.done(t); pending = null; return new Response("") }
  const js = await req.text()
  return new Response(await new Promise<string>((done) => { pending = { js, done }; setTimeout(() => done("TIMEOUT"), 90_000) }))
} })
