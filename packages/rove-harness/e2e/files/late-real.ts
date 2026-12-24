import { type Socket, connect, createServer } from "node:net"
import { PHONE, openSession, until } from "./edge-page.ts"
import type { Scene } from "./edges.ts"
import { onPhone } from "./late-code.ts"

async function through(to: number, how: "404" | "cut", target: string, note: (s: string) => void) {
  let n = 0
  const server = createServer((from: Socket) => {
    const up = connect(to, "127.0.0.1")
    for (const [a, b] of [[from, up], [up, from]] as const) {
      a.on("error", () => b.destroy())
      a.on("close", () => b.destroy())
    }
    up.pipe(from)
    from.on("data", (data) => {
      if (!String(data).startsWith(`GET /assets/${target}-`)) return void up.write(data)
      note(`server: asked for the file, ${++n === 1 ? how : "sent"}`)
      if (n > 1) return void up.write(data)
      if (how === "cut") return void from.destroy()
      from.write("HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nContent-Length: 10\r\n\r\nnot found\n")
    })
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  return { port: (server.address() as { port: number }).port, stop: () => server.close() }
}

type Skip = "none" | "self" | "every"
const scene = (how: "404" | "cut", target: string, skip: Skip, i: number): Scene => [`real ${how} ${target} without ${skip} ${i}`, async ({ browser, at, check }, file) => {
  await file("why.txt", "one")
  const t0 = performance.now()
  const lines: string[] = []
  const note = (s: string) => void lines.push(`   ${String(Math.round(performance.now() - t0)).padStart(6)} ${s}`)
  const url = new URL(at.url)
  const proxy = await through(Number(url.port), how, target, note)
  url.port = String(proxy.port)
  const page = await (await browser.newContext(PHONE)).newPage()
  await page.addInitScript(
    ([skip, target]) => {
      if (skip === "none") return
      const add = Node.prototype.appendChild
      Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
        const link = node as unknown as HTMLLinkElement
        if (link.rel === "modulepreload" && (skip === "every" || link.href.includes(`/${target}-`))) return node
        return add.call(this, node) as T
      }
    },
    [skip, target] as const,
  )
  page.on("pageerror", (e) => note(`page error ${e.message.slice(0, 120)}`))
  page.on("domcontentloaded", () => note("page loaded anew"))
  const more = page.locator("[data-nav='browser-menu']").filter({ visible: true }).first()
  const item = page.getByRole("menuitem", { name: /^Close/ }).first()
  const reload = page.getByRole("button", { name: "Reload", exact: true }).filter({ visible: true }).first()
  const works = async () => {
    await openSession(page, at.task, more)
    await more.click()
    return until(() => item.isVisible(), 4000)
  }
  await onPhone(page, { ...at, url: url.href }, "why.txt").catch((e) => note(`open: ${String(e).split("\n")[0]?.slice(0, 160)}`))
  await Bun.sleep(5000)
  let presses = 0
  for (; presses < 3 && (await reload.isVisible()); presses++) {
    note("error page is up, press Reload")
    await reload.click()
    await Bun.sleep(5000)
  }
  const ok = !(await reload.isVisible()) && (await works().catch(() => false))
  note(`after ${presses} presses: ${ok ? "works" : (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 160)}`)
  if (!ok) {
    await page.goto(url.href)
    await Bun.sleep(5000)
    note(`opened again in the same tab: ${(await works().catch(() => false)) ? "works" : "still broken"}`)
  }
  console.log(`-- ${how} ${target}, preload left out: ${skip}, ${i}: ${presses} presses, ${ok ? "works" : "BROKEN"}\n${lines.join("\n")}`)
  check(`${how} ${target}, preload left out: ${skip}, ${i}: comes back by itself`, ok && presses === 0)
  proxy.stop()
}]
export const REAL: readonly Scene[] = [1, 2, 3].flatMap((i) =>
  ["lazy-panels", "page-view"].flatMap((target) => (["none", "self", "every"] as const).map((skip) => scene("404", target, skip, i))),
)
