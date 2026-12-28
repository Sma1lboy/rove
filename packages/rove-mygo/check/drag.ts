import { sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
import type { Report } from "./report.ts"
import { type Side, browserSide, ourSide, settle } from "./sides.ts"

interface Scenario {
  name: string
  items: string
  prepare?: (side: Side) => Promise<unknown>
}

const click = async (side: Side, name: string, nth = 0) => {
  const found = `[...document.querySelectorAll("button, [role^=menuitem]")].filter((el) => (el.getAttribute("aria-label") || el.textContent).trim().startsWith(${JSON.stringify(name)}) && el.getClientRects().length)[${nth}]`
  await until(name, () => side.ev(`!!(${found})`))
  await side.ev(`(${found}).click()`)
  await settle()
}

const SCENARIOS: Scenario[] = [
  {
    name: "session rows",
    items: `[...document.querySelectorAll("[data-row][data-drag]")].filter((el) => /Tidy the README|Choose a session|Page the audit/.test(el.textContent))`,
    prepare: async (side) => {
      await click(side, "Group and sort", 1)
      await click(side, "Sort by")
      await click(side, "Manual")
      await side.press("Escape")
      await settle()
    },
  },
  {
    name: "panel tabs",
    items: `[...document.querySelectorAll('[role="tablist"] [data-tab]')]`,
    prepare: async (side) => {
      const tabs = () => side.ev(`document.querySelectorAll('[role="tablist"] [data-tab]').length`)
      if (!(await tabs())) {
        await click(side, "CTidy the README")
        await side.press("Cmd+K")
        await settle()
        await side.type("browser")
        await side.press("Enter")
        await settle()
      }
      while ((await tabs()) < 3) await click(side, "New tab")
    },
  },
  {
    name: "engines",
    items: `[...document.querySelectorAll("[data-engine]")]`,
    prepare: async (side) => {
      await click(side, "Settings")
      await click(side, "Engines")
    },
  },
]

const read = (items: string) => `${items}.filter((el) => el.getClientRects().length).map((el) => {
  const r = el.getBoundingClientRect()
  return { name: el.dataset.tab ?? (el.querySelector(".row-title") ?? el).textContent.trim().replace(/\\d+/g, "").slice(0, 24), x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2, top: r.top, left: r.left }
})`

interface Item {
  name: string
  x: number
  y: number
  top: number
  left: number
}

async function drag(side: Side, items: string, from: number, to: number) {
  const before: Item[] = await side.ev(read(items))
  const [a, b] = [before[from]!, before[to]!]
  await side.down(a.x, a.y)
  for (let i = 1; i <= 8; i++) {
    await side.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8)
    await sleep(30)
  }
  await settle()
  const held: Item[] = await side.ev(read(items))
  const lifted = held.find((item) => item.name === a.name)!
  await side.up(b.x, b.y)
  await settle()
  await sleep(1000)
  const after: Item[] = await side.ev(read(items))
  return {
    before: before.map((item) => item.name),
    moved: [Math.round(lifted.left - a.left), Math.round(lifted.top - a.top)],
    after: after.map((item) => item.name),
  }
}

async function walk(side: Side, { items, prepare }: Scenario) {
  const ready = async () => {
    await until("the page", () => side.ev(`!!document.querySelector("button")`))
    await settle()
    await prepare?.(side)
    await until("two things to drag", () => side.ev(`${items}.length > 2`))
    await settle()
  }
  await ready()
  const { before, moved, after } = await drag(side, items, 0, 2)
  await side.ev(`globalThis.__old = true`)
  await side.ev(`location.reload()`).catch(() => {})
  await sleep(1500)
  await ready()
  const reloaded = !(await side.ev(`!!globalThis.__old`))
  const kept: string[] = (await side.ev(read(items))).map((item: Item) => item.name)
  await drag(side, items, kept.indexOf(before[0]!), 0)
  const places = (names: string[]) => names.map((name) => before.indexOf(name))
  return { reloaded, changed: after.join() !== before.join(), moved, after: places(after), kept: places(kept) }
}

export async function checkDrag(report: Report, backend: Backend) {
  for (const scenario of SCENARIOS) {
    await report.guard(`drag: ${scenario.name}`, async () => {
      const got = []
      for (const open of [browserSide, ourSide]) {
        const side = await open(backend.url)
        try {
          got.push(await walk(side, scenario))
        } finally {
          await side.close()
        }
      }
      const [a, b] = got.map((x) => JSON.stringify(x))
      report.add(`drag: ${scenario.name}`, a === b && got[0]!.changed, a === b ? b : `Chromium ${a}, here ${b}`)
    })
  }
}
