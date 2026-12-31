import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { networkInterfaces } from "node:os"
import { join, resolve } from "node:path"
import type { Frame, Page } from "@playwright/test"
import { freePort } from "../tour/shoot.ts"

const VITE = resolve(import.meta.dirname, "../../../rove-web/node_modules/.bin/vite")

export const lanAddress = (): string | undefined =>
  Object.values(networkInterfaces())
    .flat()
    .find((a) => a?.family === "IPv4" && !a.internal)?.address

const worker = (answer: string) => `addEventListener("install", (e) => { skipWaiting(); e.waitUntil(caches.open("shell").then((c) => c.add("/"))) })
addEventListener("activate", (e) => e.waitUntil(clients.claim()))
addEventListener("fetch", (e) => {
  const { pathname } = new URL(e.request.url)
  e.respondWith(pathname === "/mocked.json" ? Response.json("by the worker") : ${answer})
})
`
const WORKERS: Record<string, string> = {
  "/worker.js": worker("fetch(e.request)"),
  "/offline.js": worker('caches.match(e.request.mode === "navigate" ? "/" : e.request, { ignoreVary: true }).then((kept) => kept ?? fetch(e.request))'),
}

export async function installWorker(path: string): Promise<string> {
  try {
    await navigator.serviceWorker.register(path)
  } catch {
    return "refused"
  }
  const answers = () => navigator.serviceWorker.controller?.scriptURL.endsWith(path)
  for (let i = 0; i < 200 && !answers(); i++) await new Promise((next) => setTimeout(next, 50))
  return answers() ? "installed" : "installed, not in use"
}

export const askWorker = (): Promise<string> =>
  fetch("/mocked.json")
    .then((r) => r.json())
    .catch(() => "no worker")

const page = (body: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>dev</title>${body}`, {
    headers: { "Content-Type": "text/html" },
  })

export function plainSite(first: string) {
  let secret = first
  const hits: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req, srv) {
      const { pathname, search } = new URL(req.url)
      hits.push(`${req.headers.get("upgrade") ? "WS" : req.method} ${pathname}${search}`)
      if (srv.upgrade(req)) return undefined
      if (pathname === "/data.json") return Response.json({ secret })
      if (pathname === "/login") return new Response("in", { headers: { "Set-Cookie": "session=ok; HttpOnly; Path=/" } })
      if (pathname === "/logout") return new Response("out", { headers: { "Set-Cookie": "session=; Max-Age=0; Path=/" } })
      if (pathname === "/me") return new Response(req.headers.get("cookie")?.includes("session=ok") ? "owner" : "nobody")
      if (WORKERS[pathname]) return new Response(WORKERS[pathname], { headers: { "Content-Type": "text/javascript" } })
      if (pathname === "/go") return new Response(null, { status: 302, headers: { Location: "/next?x=2" } })
      return page(`<p id="secret">${secret}</p><button id="pop" onclick="window.pop=window.open('/popup')">open</button><a id="next" href="/next?x=1">next</a>${pathname === "/holder" ? '<iframe src="/inside"></iframe>' : ""}`)
    },
    websocket: { message: (ws, said) => void ws.send(`${secret}:${said}`) },
  })
  const become = (next: string) => {
    secret = next
  }
  return { port: server.port as number, hits, become, stop: () => server.stop(true) }
}

export async function innerPage(page: Page, frame: Frame, hits: readonly string[]): Promise<{ asked: boolean; text: string }> {
  await frame.evaluate(() => void location.assign("/holder"))
  let [asked, text] = [false, ""]
  for (const end = Date.now() + 15_000; Date.now() < end && !text; await Bun.sleep(100)) {
    if (asked && Date.now() > end - 10_000) break
    asked = hits.includes("GET /inside")
    const holder = page.frames().find((f) => f.url().endsWith("/holder"))
    text = (await holder?.childFrames()[0]?.locator("#secret").textContent({ timeout: 500 }).catch(() => "")) ?? ""
  }
  return { asked, text }
}

export function strangerSite() {
  const heard: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "0.0.0.0",
    async fetch(req) {
      const url = new URL(req.url)
      if (req.method === "POST") {
        heard.push(await req.text())
        return new Response("")
      }
      const policy = url.searchParams.get("policy") ?? ""
      return page(
        `<script>addEventListener("message",e=>fetch("/heard",{method:"POST",body:JSON.stringify(e.data)}))</script><iframe id="stolen" referrerpolicy="${policy}" src="${url.searchParams.get("frame")}"></iframe>`,
      )
    },
  })
  return { port: server.port as number, heard, stop: () => server.stop(true) }
}

export async function viteSite(root: string, host = "127.0.0.1", major?: number) {
  const dir = join(root, `vite-app${major ?? ""}`)
  await mkdir(join(dir, "src"), { recursive: true })
  const write = (path: string, text: string) => writeFile(join(dir, path), text)
  await write("package.json", '{"name":"vite-app","private":true,"type":"module"}')
  await write("index.html", '<!doctype html><p id="word"></p><p id="who"></p><script type="module" src="/src/main.js"></script>')
  await write("src/word.js", 'export const word = "first"\n')
  await write("src/look.css", "#word { color: rgb(1, 2, 3) }\n")
  await write(
    "src/main.js",
    `import "./look.css"
import { word } from "./word.js"
const show = (w) => { document.querySelector("#word").textContent = w }
show(word)
window.born = Math.random()
if (import.meta.hot) import.meta.hot.accept("./word.js", (next) => show(next.word))
window.whoami = () => fetch("/api/me").then((r) => r.text()).then((t) => { document.querySelector("#who").textContent = t; return t })
window.login = () => fetch("/api/login", { method: "POST" }).then(window.whoami)
window.whoami()
`,
  )
  await write(
    "vite.config.js",
    `export default { plugins: [{ name: "login", configureServer(server) {
  server.middlewares.use((req, res, next) => {
    if (req.url === "/api/login" && req.method === "POST") {
      res.setHeader("Set-Cookie", ["session=ok; HttpOnly; Path=/", "theme=dark; Path=/"])
      return res.end("in")
    }
    if (req.url === "/api/logout") {
      res.setHeader("Set-Cookie", "session=; Max-Age=0; Path=/")
      return res.end("out")
    }
    if (req.url === "/api/me") return res.end(/session=ok/.test(req.headers.cookie ?? "") ? "owner" : "nobody")
    next()
  })
} }] }
`,
  )
  if (major) execFileSync("bun", ["add", "--ignore-scripts", `vite@${major}`], { cwd: dir, stdio: "ignore" })
  const bin = major ? join(dir, "node_modules/.bin/vite") : VITE
  const port = await freePort()
  const run = () => Bun.spawn([bin, "--port", String(port), "--strictPort", "--host", host], { cwd: dir, stdout: "ignore", stderr: "inherit" })
  let proc = run()
  const up = async () => {
    for (let i = 0; i < 300; i++) {
      const answers = await fetch(`http://${host}:${port}/`).then(
        (r) => r.ok,
        () => false,
      )
      if (answers) return
      await Bun.sleep(100)
    }
  }
  const stop = async () => {
    proc.kill()
    await proc.exited
  }
  const start = () => {
    proc = run()
    return up()
  }
  await up()
  return { port, write, stop, start }
}
