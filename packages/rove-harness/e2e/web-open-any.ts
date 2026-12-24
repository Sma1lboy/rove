import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { hand } from "./cross/page.ts"
import { WIDE, check, editor, home, shoot, visit, walk } from "./docs/stand.ts"
import { line } from "./slow-line.ts"
import { worktree } from "./tour/seed.ts"

const WEB = process.env.OPEN_WEB ?? "?"
const MB = Number(process.env.OPEN_MB ?? 50)
const KBS = Number(process.env.OPEN_KBS ?? 0)
const EDIT = process.env.OPEN_HOW !== "view"
const GIVE_UP_MS = Number(process.env.OPEN_GIVE_UP ?? 400) * 1000
const LINE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const REST = LINE.repeat(Math.floor((MB * 1024 * 1024 - 8192) / Buffer.byteLength(LINE)))
let work = ""

const watch = () => {
  if (window !== window.top) return
  const log: string[] = []
  const waiting = new Map<string, { op: string; at: number }>()
  const now = () => Math.round(performance.now())
  Object.assign(window, { __log: log, __waiting: waiting })
  const known = new WeakSet<WebSocket>()
  const send = WebSocket.prototype.send
  WebSocket.prototype.send = function (data) {
    if (!known.has(this)) {
      known.add(this)
      log.push(`${now()} SOCKET IN USE`)
      this.addEventListener("message", (e) => {
        const text = String(e.data)
        const [, id, at, total] = /^(?:\{"id":|~)(\d+)(?: (\d+) (\d+) )?/.exec(text.slice(0, 60)) ?? []
        const asked = id && waiting.get(id)
        if (!asked || (total && Number(at) + 20_000 < Number(total))) return
        waiting.delete(id)
        const took = now() - asked.at
        if (took > 500 || /^files\.text|^diff\.file$/.test(asked.op)) log.push(`${now()} answer ${asked.op} #${id} after ${took} ms, ${total ?? text.length} chars ${text.includes('"ok":false') ? text.slice(0, 200) : ""}`)
      })
      this.addEventListener("close", (e) => log.push(`${now()} SOCKET CLOSED ${e.code}`))
    }
    const text = String(data)
    const id = /"id":(\d+)/.exec(text.slice(0, 60))?.[1]
    const op = /"op":"([^"]+)"/.exec(text.slice(0, 100))?.[1]
    if (id && op) {
      waiting.set(id, { op, at: now() })
      if (/^files\.text|^diff\.file$/.test(op)) log.push(`${now()} ask ${op} #${id}`)
    }
    return send.call(this, data)
  }
}

const open = async (context: BrowserContext, task: string) => {
  const name = `any-${MB}.txt`
  await writeFile(join(work, name), `first\n${REST}`)
  await context.addInitScript(watch)
  const { quick, mode } = hand(false)
  const page = await visit(context, task, false)
  await page.waitForTimeout(1500)
  if (KBS) line.bytesPerMs = (KBS * 1024) / 1000
  const passed = line.passed
  await quick(page, name)
  const began = performance.now()
  if (EDIT) await mode(page, "Edit")
  const what = EDIT ? editor(page).first() : page.getByText(LINE.trim().slice(0, 20)).first()
  const came = await what.waitFor({ timeout: GIVE_UP_MS }).then(() => true, () => false)
  const took = ((performance.now() - began) / 1000).toFixed(1)
  const said = await page.evaluate(() => {
    const w = window as unknown as { __log: string[]; __waiting: Map<string, { op: string; at: number }> }
    return [...w.__log, ...[...w.__waiting].map(([id, { op, at }]) => `STILL WAITING ${op} #${id} since ${at}`), `now ${Math.round(performance.now())}`]
  })
  const closed = said.filter((one) => one.includes("SOCKET IN USE")).length - 1
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ")
  console.log(`OPEN ${WEB} ${EDIT ? "edit" : "view"} ${MB} MB at ${KBS || "full"} KB/s: ${came ? "came" : "DID NOT COME"} after ${took} s, reconnects ${closed}, bytes ${line.passed - passed}${/cut off 3/.test(text) ? ", SAYS CUT OFF" : ""}`)
  for (const one of said) console.log(`  ${one}`)
  if (!came) console.log(`  page says: ${text.slice(-400)}`)
  await shoot(page, `open-${WEB}-${MB}-${KBS}`)
  check(`${WEB}: it opens`, came)
}

await walk([["open", WIDE, open]], {
  prepare: async (_, A) => {
    work = await worktree(home, A)
  },
})
