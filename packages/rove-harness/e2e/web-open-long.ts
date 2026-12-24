import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { hand } from "./cross/page.ts"
import { WIDE, check, editor, home, shoot, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const WEB = process.env.OPEN_WEB ?? "?"
const LINE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const REST = LINE.repeat(Math.floor((50 * 1024 * 1024 - 8192) / Buffer.byteLength(LINE)))
const GIVE_UP_MS = 25_000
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
      this.addEventListener("message", (e) => {
        const text = String(e.data)
        const id = /^\{"id":(\d+)/.exec(text.slice(0, 60))?.[1]
        const asked = id && waiting.get(id)
        if (!asked) return
        waiting.delete(id)
        const took = now() - asked.at
        if (took > 500 || /^files\.text|^diff\.file$/.test(asked.op)) log.push(`${now()} answer ${asked.op} #${id} after ${took} ms, ${text.length} chars ${text.includes('"ok":false') ? text.slice(0, 200) : ""}`)
      })
      this.addEventListener("close", (e) => log.push(`${now()} SOCKET CLOSED ${e.code}`))
    }
    const text = String(data)
    const id = /"id":(\d+)/.exec(text.slice(0, 60))?.[1]
    const op = /"op":"([^"]+)"/.exec(text.slice(0, 100))?.[1]
    if (id && op) {
      waiting.set(id, { op, at: now() })
      if (/^files\.text|^diff\.file$/.test(op)) log.push(`${now()} ask ${op} #${id} ${text.slice(0, 160).replace(/"(path|taskId)":"[^"]*",?/g, "")}`)
    }
    return send.call(this, data)
  }
  const open = IDBFactory.prototype.open
  IDBFactory.prototype.open = function (...args) {
    const at = now()
    const asked = open.apply(this, args)
    for (const kind of ["success", "error", "blocked"]) asked.addEventListener(kind, () => log.push(`${now()} idb open ${args[0]} ${kind} after ${now() - at} ms`))
    return asked
  }
  let last = performance.now()
  let seen = false
  setInterval(() => {
    const gap = Math.round(performance.now() - last)
    last = performance.now()
    if (gap > 500) log.push(`${now()} page held for ${gap} ms`)
    if (!seen && document.querySelector("[data-text-editor] .cm-content")) {
      seen = true
      log.push(`${now()} EDITOR THERE`)
    }
  }, 50)
}

const busy = () => execFileSync("bash", ["-c", "top -b -n 2 -d 1 -w 160 -c | awk '/^top/{n++} n==2' | sed -n '1,14p' | cut -c1-150"], { encoding: "utf8" })

const open = async (context: BrowserContext, task: string) => {
  await writeFile(join(work, "typed-long.txt"), `first\n${REST}`)
  await context.addInitScript(watch)
  const { quick, mode } = hand(false)
  const page = await visit(context, task, false)
  const now = () => page.evaluate(() => Math.round(performance.now()))
  await quick(page, "typed-long.txt")
  const picked = await now()
  await mode(page, "Edit")
  const clicked = await now()
  const began = performance.now()
  const half = setTimeout(() => console.log(`  20 s and no editor, the machine:\n${busy()}`), 20_000)
  const came = await editor(page).first().waitFor({ timeout: GIVE_UP_MS }).then(() => true, () => false)
  clearTimeout(half)
  const took = Math.round(performance.now() - began)
  console.log(`OPEN ${WEB}: ${came ? "editor" : "NO EDITOR"} after ${took} ms (file picked at ${picked}, Edit pressed at ${clicked})`)
  const said = await Promise.race([
    page.evaluate(() => {
      const w = window as unknown as { __log: string[]; __waiting: Map<string, { op: string; at: number }> }
      return [...w.__log, ...[...w.__waiting].map(([id, { op, at }]) => `STILL WAITING ${op} #${id} since ${at}`), `now ${Math.round(performance.now())}`]
    }),
    Bun.sleep(8000).then(() => ["the page does not answer"]),
  ])
  for (const line of said) console.log(`  ${line}`)
  if (!came) {
    console.log(busy())
    await shoot(page, `stuck-${WEB}-${Date.now()}`)
  }
  if (!came) {
    const again = performance.now()
    await page.reload()
    const back = await editor(page).first().waitFor({ timeout: 60_000 }).then(() => true, () => false)
    const state = await page.evaluate(() => ({
      pressed: [...document.querySelectorAll("section[data-kind='browser'] button[aria-current='true']")].map((el) => el.textContent),
      log: [...(window as unknown as { __log: string[] }).__log],
    }))
    console.log(`RELOADED ${WEB}: ${back ? "editor" : "NO EDITOR"} after ${Math.round(performance.now() - again)} ms, pressed: ${state.pressed.join(",")}, View asked for the file: ${state.log.some((l) => l.includes("ask diff.file"))}`)
    for (const line of state.log) console.log(`  after reload: ${line}`)
    check("the editor comes after a reload", back)
  }
}

await walk([["open", WIDE, open]], {
  prepare: async (_, A) => {
    work = await worktree(home, A)
  },
})
