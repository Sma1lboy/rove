import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, WIDE, address, check, walk } from "./docs/stand.ts"

const TIMES = Number(process.env.RAIL_TIMES ?? 8)
const label = process.env.RAIL_LABEL ?? ""

async function look(page: Page) {
  const heard: { op: string; at: number }[] = []
  const asked = new Map<unknown, string>()
  page.on("websocket", (socket) => {
    const read = (data: string | Buffer) => {
      try {
        return JSON.parse(String(data)) as { id?: unknown; op?: string; event?: string; type?: string; channel?: string }
      } catch {
        return {}
      }
    }
    socket.on("framesent", ({ payload }) => {
      const m = read(payload)
      if (m.op) asked.set(m.id, m.op)
    })
    socket.on("framereceived", ({ payload }) => {
      const m = read(payload)
      heard.push({ op: asked.get(m.id) ?? `push:${m.event ?? m.channel ?? m.type ?? "?"}`, at: Date.now() })
    })
  })
  await page.addInitScript(() => {
    if (window !== window.top) return
    type Seen = { name: string; top: number }
    const log: { at: number; came: string[]; went: string[]; moved: { name: string; by: number }[]; rows: number }[] = []
    Object.assign(window, { __rail: log })
    let last = new Map<string, Seen>()
    const tick = () => {
      const now = new Map<string, Seen>()
      const rail = [...document.querySelectorAll("[data-tp-region='rail']")].find((el) => (el as HTMLElement).checkVisibility())
      let rows = 0
      for (const el of rail?.querySelectorAll<HTMLElement>("[data-row], button") ?? []) {
        const row = el.getAttribute("data-row")
        if (!row && el.closest("[data-row]")) continue
        const box = el.getBoundingClientRect()
        if (!box.height) continue
        const name = (el.innerText || el.title || el.getAttribute("aria-label") || "").trim().split("\n")[0]?.slice(0, 32) ?? ""
        let key = row ? `row ${row}` : `button ${name}`
        while (now.has(key)) key += "'"
        if (row) rows++
        now.set(key, { name: row ? name || row : `[${name}]`, top: Math.round(box.top) })
      }
      const came = [...now].filter(([k]) => !last.has(k)).map(([, v]) => v.name)
      const went = [...last].filter(([k]) => !now.has(k)).map(([, v]) => v.name)
      const moved = [...now].flatMap(([k, v]) => {
        const was = last.get(k)
        return was && was.top !== v.top ? [{ name: v.name, by: v.top - was.top }] : []
      })
      if (came.length || went.length || moved.length) log.push({ at: Date.now(), came, went, moved, rows })
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const read = async (from: number, what: string) => {
    await page.waitForTimeout(6_000)
    const log = await page.evaluate(
      () => (window as unknown as { __rail: { at: number; came: string[]; went: string[]; moved: { name: string; by: number }[]; rows: number }[] }).__rail,
    )
    const first = log.find((e) => e.rows > 2)?.at ?? 0
    const shifts = log.filter((e) => e.at > first && e.moved.length > 0)
    const by = shifts.map((e) => Math.max(...e.moved.map((m) => Math.abs(m.by))))
    console.log(
      `RAIL ${label} ${what} first-rows=${first - from}ms shifts=${shifts.length} furthest-step=${Math.max(0, ...by)}px last-shift=+${(shifts.at(-1)?.at ?? first) - first}ms`,
    )
    for (const e of log) {
      const ops = heard.filter((h) => h.at <= e.at + 5 && h.at > e.at - 60).map((h) => h.op)
      const steps = [...new Set(e.moved.map((m) => m.by))].map((by) => `${by}px x${e.moved.filter((m) => m.by === by).length} (${e.moved.find((m) => m.by === by)?.name})`)
      console.log(`  +${e.at - from}ms rows=${e.rows} came=${JSON.stringify(e.came.slice(0, 30))} went=${JSON.stringify(e.went.slice(0, 12))} moved=${JSON.stringify(steps.slice(0, 6))} after=${ops.join(",")}`)
    }
  }
  return { read }
}

const open = (size: string) => async (context: BrowserContext) => {
  const browser = context.browser()
  const look1 = size === "390" ? PHONE : WIDE
  for (let i = 0; i < TIMES; i++) {
    const own = await browser!.newContext(look1)
    const page = await own.newPage()
    const { read } = await look(page)
    let from = Date.now()
    await page.goto(address())
    await read(from, `${size} open#${i}`)
    from = Date.now()
    await page.reload()
    await read(from, `${size} reload#${i}`)
    await own.close()
  }
  check(`measured ${size}`, true)
}

await walk([
  ["wide", WIDE, open("1440")],
  ["phone", PHONE, open("390")],
])
