import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { hand } from "./cross/page.ts"
import { WIDE, check, editor, home, shoot, visit, walk } from "./docs/stand.ts"
import { line } from "./slow-line.ts"
import { worktree } from "./tour/seed.ts"

const MB = 1024 * 1024
const HOW = process.env.SLOW_HOW ?? "at-once"
const LOG = "/tmp/walk-sends.log"
const ROUNDS = Number(process.env.SLOW_ROUNDS ?? 5)
let work = ""

const chars = Array.from({ length: 3000 }, (_, i) => String.fromCodePoint(0x4e00 + i * 6))
const text = (mb: number) => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const lines: string[] = []
  for (let bytes = 0; bytes < mb * MB - 200; bytes += 91) lines.push(Array.from({ length: 30 }, () => chars[next(3000)]).join(""))
  return lines.join("\n")
}

const watch = () => {
  if (window !== window.top) return
  const w = window as unknown as { __log: string[]; __waiting: Map<string, { op: string; at: number }> }
  w.__log = []
  w.__waiting = new Map()
  const now = () => Math.round(performance.now())
  const known = new WeakSet<WebSocket>()
  const send = WebSocket.prototype.send
  WebSocket.prototype.send = function (data) {
    if (!known.has(this)) {
      known.add(this)
      w.__log.push(`${now()} socket in use`)
      this.addEventListener("message", (e) => {
        const id = /^\{"id":(\d+)/.exec(String(e.data).slice(0, 60))?.[1]
        const asked = id && w.__waiting.get(id)
        if (!asked) return
        w.__waiting.delete(id)
        if (/^files\.text|^diff\.file$/.test(asked.op)) w.__log.push(`${now()} answer ${asked.op} #${id} after ${now() - asked.at} ms, ${String(e.data).length} chars`)
      })
    }
    const head = String(data).slice(0, 100)
    const id = /"id":(\d+)/.exec(head)?.[1]
    const op = /"op":"([^"]+)"/.exec(head)?.[1]
    if (id && op) w.__waiting.set(id, { op, at: now() })
    return send.call(this, data)
  }
}

interface Sent { t: number; head: string; chars: number; result: number; before: number; after: number }
const sends = (): Sent[] => existsSync(LOG) ? readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Sent) : []

const round = (n: number) => async (context: BrowserContext, task: string) => {
  const medium = HOW.startsWith("medium")
  const names = medium ? ["m1.txt", "m2.txt", "m3.txt", "m4.txt"] : ["long.txt"]
  const mb = medium ? 4 : 10
  for (const name of names) await writeFile(join(work, name), `first ${name}\n${text(mb)}`)
  await context.addInitScript(watch)
  line.bytesPerMs = 0
  const page: Page = await visit(context, task, false)
  const { quick, mode } = hand(false)
  await Bun.sleep(1500)
  if (medium) writeFileSync("/tmp/walk-noise", "")
  await Bun.sleep(1000)
  rmSync(LOG, { force: true })
  line.bytesPerMs = MB / 1000
  const began = Date.now()
  for (const name of names) {
    await quick(page, name)
    await Bun.sleep(medium ? 1500 : 0)
  }
  if (HOW.includes("wait")) await page.getByText(`first ${names.at(-1)}`).first().waitFor({ timeout: 60_000 }).catch(() => console.log("  the View did not come in 60 s"))
  const pressed = Date.now()
  await mode(page, "Edit")
  const came = await editor(page).first().waitFor({ timeout: 75_000 }).then(() => true, () => false)
  const took = Date.now() - pressed
  await Bun.sleep(12_000)
  rmSync("/tmp/walk-noise", { force: true })
  const log = sends()
  const ops = new Map<string, string>()
  const lost = log.filter((s) => s.result === 0)
  const { waiting, seen } = await page.evaluate(() => {
    const w = window as unknown as { __log: string[]; __waiting: Map<string, { op: string; at: number }> }
    return { waiting: [...w.__waiting].map(([id, { op, at }]) => ({ id, op, age: Math.round(performance.now() - at) })), seen: w.__log }
  })
  for (const { id, op } of waiting) ops.set(id, op)
  const named = (s: Sent) => {
    const id = /^\{"id":(\d+)/.exec(s.head)?.[1]
    return id ? `answer to ${ops.get(id) ?? "?"} #${id}` : (/"event":"([^"]+)"/.exec(s.head)?.[1] ?? s.head)
  }
  const count = new Map<string, number>()
  for (const s of lost) count.set(named(s).replace(/ #\d+/, ""), (count.get(named(s).replace(/ #\d+/, "")) ?? 0) + 1)
  console.log(`SLOW ${HOW} round ${n}: ${came ? "editor" : "NO EDITOR"} ${took} ms after Edit; ${log.length} sends: ${log.filter((s) => s.result > 0).length} went, ${log.filter((s) => s.result < 0).length} queued, ${lost.length} DROPPED; most waiting ${(Math.max(0, ...log.map((s) => s.after)) / MB).toFixed(1)} MB; sockets ${seen.filter((l) => l.includes("socket in use")).length}`)
  console.log(`  dropped: ${[...count].map(([what, times]) => `${what} x${times}`).join(", ") || "nothing"}`)
  const old = waiting.filter((one) => one.age > 10_000)
  console.log(`  never answered: ${old.map(({ op, id }) => `${op} #${id}`).join(", ") || "nothing"}`)
  for (const s of log.filter((s, i) => s.chars > 200_000 || (s.result === 0 && i % 5 === 0)).slice(0, 25)) console.log(`  +${s.t - began} ms ${s.head.slice(0, 40)} ${s.chars} chars, send gave ${s.result}, waiting ${(s.before / MB).toFixed(1)} -> ${(s.after / MB).toFixed(1)} MB`)
  for (const l of seen.slice(-12)) console.log(`  page: ${l}`)
  if (n === 1 || !came) await shoot(page, `slow-${HOW}-${n}`)
  check(`${HOW} round ${n}: the editor comes`, came)
  check(`${HOW} round ${n}: nothing was dropped`, lost.length === 0, lost.length)
}

await walk(Array.from({ length: ROUNDS }, (_, i) => [`round-${i + 1}`, WIDE, round(i + 1)] as const), {
  prepare: async (_, A) => {
    work = await worktree(home, A)
    home.env.ROVE_SEND_LOG = LOG
    if (HOW.includes("zip")) home.env.ROVE_SEND_ZIP = "1"
  },
})
