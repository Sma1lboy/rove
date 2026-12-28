import { sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
import type { Report } from "./report.ts"
import { type Side, browserSide, ourSide, settle } from "./sides.ts"

interface Scenario {
  name: string
  items: string
  local?: boolean
  prepare?: (side: Side, backend: Backend) => Promise<unknown>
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
    local: true,
    items: `[...document.querySelectorAll('[role="tablist"] [data-tab]')]`,
    prepare: async (side, backend) => {
      const tabs = () => side.ev(`document.querySelectorAll('[role="tablist"] [data-tab]').length`)
      await click(side, "CTidy the README")
      if (!(await tabs())) {
        const { tasks } = backend.run("list")
        const { id } = tasks.find((task: any) => task.title === "Tidy the README")
        backend.run("panel-show", "--task-id", id, "--view", "browser", "--url", backend.url)
        await until("a panel tab", tabs)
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
  return { name: el.dataset.tab ?? el.dataset.engine ?? (el.querySelector(".row-title") ?? el).textContent.trim().replace(/\\d+/g, "").slice(0, 24), x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2, top: r.top, left: r.left }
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
  const [a, b] = [before[from]!, before[Math.min(to, before.length - 1)]!]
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
    off: [Math.round(lifted.left - a.left - (b.x - a.x)) || 0, Math.round(lifted.top - a.top - (b.y - a.y)) || 0],
    after: after.map((item) => item.name),
  }
}

const stored = (names: string[]) => `(() => {
  const names = ${JSON.stringify(names)}
  const value = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i))).find((v) => names.every((name) => v.includes(name))) ?? ""
  return [...names].sort((a, b) => value.indexOf(a) - value.indexOf(b))
})()`

async function onPage<T>(open: () => Promise<Side>, backend: Backend, { items, prepare }: Scenario, use: (side: Side) => Promise<T>) {
  const side = await open()
  try {
    await until("the page", () => side.ev(`!!document.querySelector("button")`))
    await settle()
    await prepare?.(side, backend)
    await until("things to drag", () => side.ev(`${items}.filter((el) => el.getClientRects().length).length > 1`))
    await settle()
    return await use(side)
  } finally {
    await side.close()
  }
}

async function walk(open: () => Promise<Side>, backend: Backend, scenario: Scenario) {
  const { items, local } = scenario
  const first = await onPage(open, backend, scenario, async (side) => {
    const done = await drag(side, items, 0, 2)
    return { ...done, saved: local ? ((await side.ev(stored(done.before))) as string[]) : undefined }
  })
  const { before, off, after } = first
  const kept =
    first.saved ??
    (await onPage(open, backend, scenario, async (side) => {
      const names: string[] = (await side.ev(read(items))).map((item: Item) => item.name)
      await drag(side, items, names.indexOf(before[0]!), 0)
      return names
    }))
  const places = (names: string[]) => names.map((name) => before.indexOf(name))
  return { changed: after.join() !== before.join(), off, after: places(after), kept: places(kept) }
}

export async function checkDrag(report: Report, backend: Backend) {
  for (const scenario of SCENARIOS) {
    await report.guard(`drag: ${scenario.name}`, async () => {
      const got = []
      for (const [who, open] of Object.entries({ Chromium: browserSide, here: ourSide }))
        got.push(
          await walk(() => open(backend.url), backend, scenario).catch((error) => {
            throw new Error(`${who}: ${error}`)
          }),
        )
      const [a, b] = got.map((x) => JSON.stringify(x))
      report.add(`drag: ${scenario.name}`, a === b && got[0]!.changed && got[0]!.after.join() === got[0]!.kept.join(), a === b ? b : `Chromium ${a}, here ${b}`)
    })
  }
}
