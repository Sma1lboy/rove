import { type Socket, createServer } from "node:net"
import { type Page, chromium, webkit } from "@playwright/test"

const NAME = process.env.ROVE_WALK_BROWSER === "webkit" ? "webkit" : "chromium"
const HTML = `<!doctype html><title>start</title><script type="module">
const at = new URL(location.href).searchParams
const n = Number(sessionStorage.getItem("n") ?? 0)
import("/assets/late.js").then(() => { document.title = "ok after " + n + " reloads" }, async (err) => {
  if (n >= 3) { document.title = "stuck after " + n + " reloads: " + err.message; return }
  sessionStorage.setItem("n", String(n + 1))
  await new Promise((done) => setTimeout(done, Number(at.get("wait"))))
  const way = at.get("way")
  if (way === "fetch") await fetch("/assets/late.js", { cache: "reload" }).catch(() => {})
  if (way === "replace") location.replace(location.href)
  else location.reload()
})
</script>`
const answer = (status: string, type: string, cache: string, body: string) =>
  `HTTP/1.1 ${status}\r\nContent-Type: ${type}\r\nCache-Control: ${cache}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`

let asked = 0
let how = "404"
let bad = 1
const server = createServer((socket: Socket) => {
  socket.on("error", () => {})
  socket.once("data", (data) => {
    const path = String(data).split(" ")[1] ?? ""
    if (!path.startsWith("/assets/late.js")) return socket.end(answer("200 OK", "text/html", "no-cache", HTML))
    asked++
    if (asked > bad) return socket.end(answer("200 OK", "text/javascript", "public, max-age=31536000, immutable", "export const a = 1"))
    if (how === "cut") return socket.destroy()
    socket.end(answer("404 Not Found", "text/plain", "no-store", "not found\n"))
  })
})
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
const { port } = server.address() as { port: number }

async function byHand(page: Page): Promise<() => number> {
  let n = 0
  await page.route(/late\.js/, (route) => {
    n++
    if (n > 1) return route.fulfill({ status: 200, contentType: "text/javascript", body: "export const a = 1" })
    return how === "cut" ? route.abort() : route.fulfill({ status: 404, body: "", headers: { "Cache-Control": "no-store" } })
  })
  return () => n
}

const browser = await (NAME === "webkit" ? webkit : chromium).launch()
console.log(`${NAME} ${browser.version()}`)
for (const by of ["server", "playwright"])
  for (how of ["404", "cut"])
    for (const way of ["reload", "replace", "fetch"])
      for (const wait of [0, 2000]) {
        const seen: string[] = []
        for (let i = 0; i < 3; i++) {
          asked = 0
          bad = 1
          const page = await (await browser.newContext()).newPage()
          const count = by === "playwright" ? await byHand(page) : () => asked
          await page.goto(`http://127.0.0.1:${port}/?way=${way}&wait=${wait}`)
          await page.waitForFunction(() => /^(ok|stuck)/.test(document.title), null, { timeout: 15_000 }).catch(() => {})
          seen.push(`${await page.title()} [asked ${count()}]`)
          await page.context().close()
        }
        console.log(`· failed by ${by}, ${how}, ${way} after ${wait} ms: ${seen.join(" | ")}`)
      }
await browser.close()
server.close()
process.exit(0)
