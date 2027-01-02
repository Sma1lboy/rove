import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from "node:fs"
import { connect, createServer } from "node:net"
import { join } from "node:path"
import { PREFIX, REPO, SHOTS, TGZ, api, install, seed, version, web } from "./lib.ts"
import { firstSession } from "./route.ts"
const port = Number(process.env.CLIENTS_PORT ?? 7661)
install(TGZ())
console.log("version", version())
seed()
firstSession()
const pages = join(PREFIX, "lib/node_modules/@sma1lboy/rove/dist/web")
copyFileSync(join(import.meta.dirname, "probe.js"), join(pages, "assets/probe.js"))
const index = readFileSync(join(pages, "index.html"), "utf8")
writeFileSync(join(pages, "index.html"), index.replace("</head>", '<script type="module" src="/assets/probe.js"></script></head>'))
const w = await web(port)
const t0 = Date.now()
let n = 0
createServer((c) => {
  const u = connect(port, "127.0.0.1")
  const id = ++n
  const from = Date.now()
  let what = ""
  let sent = 0
  let status = ""
  c.on("data", (d) => {
    for (const [, q] of d.toString("latin1").matchAll(/GET \/__probe\?(\S*) HTTP/g))
      for (const line of decodeURIComponent(q ?? "").split("|")) appendFileSync(join(SHOTS, "probe.txt"), `${line}\n`)
    if (!what) appendFileSync(join(SHOTS, "asked.txt"), `${from - t0} #${id} ASK ${(what = d.toString("latin1").split(" HTTP")[0]?.slice(0, 120) ?? "")}\n`)
  })
  u.on("data", (d) => {
    status ||= d.toString("latin1").slice(9, 12)
    sent += d.length
  })
  let over = false
  const end = (who: string) => {
    if (over) return
    over = true
    appendFileSync(join(SHOTS, "asked.txt"), `${Date.now() - t0} #${id} END by ${who} ${status} ${sent}B after ${Date.now() - from}ms ${what}\n`)
  }
  c.pipe(u)
  u.pipe(c)
  c.on("error", () => u.destroy()).on("close", () => (end("phone"), u.destroy()))
  u.on("error", () => c.destroy()).on("end", () => end("rove"))
}).listen(port + 1, "127.0.0.1")
setInterval(() => appendFileSync(join(SHOTS, "asked.txt"), `${Date.now() - t0} -- ${new Date().toISOString()}\n`), 10_000)
writeFileSync(process.env.CLIENTS_LINK as string, w.url.replace(`:${port}`, `:${port + 1}`))
console.log("serving", port, REPO)
setInterval(() => writeFileSync(`${process.env.CLIENTS_LINK}.tasks`, JSON.stringify(api("list"))), 5000)
