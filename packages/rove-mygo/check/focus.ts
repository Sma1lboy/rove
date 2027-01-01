import { sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
import type { Report } from "./report.ts"
import { FOCUSED, type Side, browserSide, changed, ourSide, settle } from "./sides.ts"

const byName = (name: string, nth = 0) =>
  `[...document.querySelectorAll("button")].filter((el) => (el.getAttribute("aria-label") || el.textContent).trim() === ${JSON.stringify(name)} && el.getClientRects().length)[${nth}]`
const OPEN = `[...document.querySelectorAll('.overlay:not(.is-leaving), dialog[aria-modal="true"], [role="menu"], [role="listbox"], [role="dialog"]')].filter((el) => el.getClientRects().length).length`
const INSIDE = `(() => {
  const open = [...document.querySelectorAll('.overlay:not(.is-leaving), dialog[aria-modal="true"], [role="menu"], [role="listbox"], [role="dialog"]')].filter((el) => el.getClientRects().length && !el.closest(".is-leaving"))
  return open.length ? open.some((el) => el.contains(document.activeElement)) : null
})()`

interface Scenario {
  name: string
  open: (side: Side) => Promise<unknown>
  keys: string[]
}

const onNewSession = (name: string) => async (side: Side) => {
  await side.ev(`(${byName("New session")}).click()`)
  await settle()
  await enterOn(name)(side)
}
const enterOn = (name: string, nth = 0) => async (side: Side) => {
  await until(name, () => side.ev(`!!(${byName(name, nth)})`))
  await side.ev(`(${byName(name, nth)}).focus()`)
  await side.press("Enter")
}
const button = (text: string) =>
  `[...document.querySelectorAll("button")].find((el) => el.textContent.trim().startsWith(${JSON.stringify(text)}) && el.getClientRects().length)`
const ENGINE = `[...document.querySelectorAll('button[aria-haspopup="menu"]')].filter((el) => el.getClientRects().length).at(-1)`
const ROW = `[...document.querySelectorAll("button")].find((el) => el.textContent.includes("Tidy the README"))`
const around = ["Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "ArrowDown", "ArrowDown", "ArrowUp"]

export const SCENARIOS: Scenario[] = [
  { name: "menu: group and sort", open: enterOn("Group and sort"), keys: around },
  { name: "menu: engine picker", open: async (side) => {
      await until("the engine button", () => side.ev(`!!(${ENGINE})`))
      await side.ev(`(${ENGINE}).focus()`)
      await side.press("Enter")
    }, keys: around },
  { name: "menu: folder picker", open: onNewSession("Choose folder"), keys: around },
  { name: "dialog: new group", open: enterOn("New group"), keys: around },
  { name: "menu: Enter picks an item", open: enterOn("Group and sort"), keys: ["ArrowDown", "Enter", "ArrowDown", "Enter"] },
  { name: "dialog: Enter on Close", open: enterOn("New group"), keys: ["Tab", "Enter"] },
  {
    name: "context menu of a session row",
    open: async (side) => {
      await side.ev(`(${ROW}).focus()`)
      const [x, y] = await side.ev(`(() => { const r = (${ROW}).getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2] })()`)
      await side.click(x, y, "right")
    },
    keys: ["ArrowDown", "ArrowDown", "ArrowUp", "Tab"],
  },
  { name: "add bot", open: enterOn("Add bot"), keys: around },
  {
    name: "command palette",
    open: async (side) => {
      await side.ev(`(${byName("Inbox 11")} ?? ${byName("New session")}).focus()`)
      await side.press(process.platform === "darwin" ? "Cmd+K" : "Ctrl+K")
    },
    keys: around,
  },
]

async function reset(side: Side) {
  for (let i = 0; i < 3 && (await side.ev(OPEN)); i++) {
    await side.press("Escape")
    await settle()
  }
  await side.ev(`(${byName("New session")}).click()`)
  await settle()
  await side.ev(`document.activeElement?.blur()`)
}

export async function walkFocus(side: Side, url: string, scenario: Scenario) {
  await reset(side)
  await until("the page", () => side.ev(`!!(${byName("New session")})`))
  await settle()
  const seen: string[] = []
  const note = async (what: string) =>
    seen.push(`${what}: ${(await side.ev(FOCUSED)).replace(/(Yuzu|Sudachi)Bots/, "a bot's chat")} | open ${await side.ev(OPEN)} inside ${await side.ev(INSIDE)}`)
  await scenario.open(side)
  await settle()
  await note("opened")
  const press = async (key: string) => {
    await side.press(key)
    await (key === "Enter" ? settle() : sleep(80))
  }
  for (const key of scenario.keys) {
    await press(key)
    if (key.endsWith("Tab") && (await side.ev(FOCUSED)).startsWith("body")) await press(key)
    await note(key)
  }
  await side.press("Escape")
  await settle()
  await note("Escape")
  return seen
}

const TOGGLE = `document.querySelector('button[aria-label="Collapse acme-api"]')`
const INWARD = button("Kanban")

interface Drawn {
  name: string
  focus: string
  area?: string
  prepare?: (side: Side) => Promise<unknown>
}

const DRAWN: Drawn[] = [
  { name: "a group's chevron shows with its button focused", focus: TOGGLE, area: `${TOGGLE}.querySelector("svg")` },
  { name: "the ring of a session row", focus: ROW },
  { name: "a ring with a negative offset", focus: INWARD },
]

async function walkDrawn(side: Side, { focus, area = focus, prepare }: Drawn) {
  await reset(side)
  await prepare?.(side)
  await until("the element", () => side.ev(`!!(${focus})`))
  await side.press("Tab")
  await settle()
  const [x, y, w, h] = await side.ev(`(() => { const r = (${area}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round) })()`)
  await side.ev(`document.activeElement?.blur()`)
  await settle()
  const before = await side.shot()
  await side.ev(`(${focus}).focus()`)
  await settle()
  const after = await side.shot()
  const inside = await changed([x, y, w, h], before, after)
  const around = await changed([x - 4, y - 4, w + 8, h + 8], before, after)
  return `inside ${inside > 0}, outside ${around > inside}`
}

export async function checkFocus(report: Report, backend: Backend) {
  const sides: Side[] = []
  try {
    for (const open of [browserSide, ourSide]) sides.push(await open(backend.url))
    const onBoth = async <T>(walk: (side: Side) => Promise<T>) => {
      const out: T[] = []
      for (const side of sides) out.push(await walk(side))
      return out
    }
    for (const drawn of DRAWN) {
      await report.guard(`focus: ${drawn.name}`, async () => {
        const [a, b] = await onBoth((side) => walkDrawn(side, drawn))
        report.add(`focus: ${drawn.name}`, a === b, `Chromium: ${a}; here: ${b}`)
      })
    }
    for (const scenario of SCENARIOS) {
      await report.guard(`focus: ${scenario.name}`, async () => {
        const [a, b] = await onBoth((side) => walkFocus(side, backend.url, scenario))
        const off = a!.findIndex((line, i) => line !== b![i])
        report.add(`focus: ${scenario.name}`, off < 0, off < 0 ? b!.join("; ") : `Chromium [${a![off]}], here [${b![off]}]`)
      })
    }
  } finally {
    for (const side of sides) await side.close()
  }
}
