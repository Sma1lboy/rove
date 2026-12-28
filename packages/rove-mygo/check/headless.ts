import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import vm from "node:vm"
import { buildWeb } from "../scripts/build-web.ts"
import { BUILD } from "../scripts/paths.ts"
import { sleep, until } from "./app.ts"
import { CHAT, find, messageShown } from "./probe.ts"
import { Report } from "./report.ts"

const PAGES = [
  CHAT,
  "Bots",
  "Kanban",
  "Routines",
  "Issues",
  "Mods",
  "Connectors",
  "Settings",
]
const KNOWN_OPS = new Set("S n s k t g i c v ph sc f sel ob o lo x root an".split(" "))

const labelled = (name: string) =>
  `[...document.querySelectorAll("*")].find((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim() === ${JSON.stringify(name)}))`

function start() {
  const said: string[] = []
  const ops = new Map<string, number>()
  const count = (json: string) => {
    for (const [op] of JSON.parse(json)) ops.set(op, (ops.get(op) ?? 0) + 1)
  }
  const from = performance.now()
  const context = vm.createContext({
    __size: [1440, 868],
    __query: "x",
    __lang: "en",
    __dark: true,
    __reduceMotion: true,
    __store: {},
    __url: "",
    __now: () => performance.now() - from,
    __random: (n: number) => [...crypto.getRandomValues(new Uint8Array(n))],
    __timer_after: (id: number, ms: number) => void setTimeout(() => context.__timer(id), ms),
    __timer_cancel: () => {},
    __host: (op: string, arg: string) => {
      if (op === "batch") count(arg)
      else if (op === "log" && /^(error|warn):/.test(arg)) said.push(arg.slice(0, 400))
    },
    __sync: (arg: string) => {
      const at = arg.indexOf(" ")
      count(arg.slice(at + 1))
      const answers = arg
        .slice(0, at)
        .split(",")
        .map(() => [0, 0, 100, 20, 100, 20, 100, 20, 0, 0])
      return JSON.stringify(answers)
    },
  }) as any
  vm.runInContext(readFileSync(resolve(BUILD, "js/demo.js"), "utf8"), context, { filename: "demo.js" })
  return { ev: (script: string) => vm.runInContext(script, context), said, ops }
}

const CHAT_BUTTON = `document.querySelector('button[aria-label="Chat"]')`
const BROKEN = ["This page hit an error", "Could not open this session"]

export async function checkHeadless(report: Report) {
  const page = start()
  const drawn = () => page.ev(`document.querySelectorAll("#root *").length`) as number
  const still = async () => {
    for (let last = -1, calm = 0, tries = 0; calm < 5 && tries < 40; tries++) {
      await sleep(200)
      const now = drawn()
      calm = now === last ? calm + 1 : 0
      last = now
    }
  }
  const judge = (what: string, before: number) => {
    const errors = page.said.slice(before)
    const text = page.ev("document.body.textContent") as string
    errors.unshift(...BROKEN.filter((sign) => text.includes(sign)))
    if (what === CHAT && !page.ev(messageShown)) errors.unshift("no messages")
    const detail = [`${drawn()} elements`, ...errors.slice(0, 3)].join("\n    ")
    report.add(`headless: ${what}`, !errors.length && drawn() > 100, detail)
  }
  await until("the sidebar", () => page.ev(find("New session")))
  await still()
  judge("home", 0)
  for (const name of PAGES) {
    const before = page.said.length
    await until(name, () => page.ev(labelled(name)), 5000)
    page.ev(`${labelled(name)}.click()`)
    if (name === CHAT) {
      await until("the chat button", () => page.ev(CHAT_BUTTON), 5000)
      page.ev(`${CHAT_BUTTON}.click()`)
    }
    await still()
    judge(name, before)
  }
  const unknown = [...page.ops.keys()].filter((op) => !KNOWN_OPS.has(op))
  report.add("headless: every operation is known", !unknown.length, unknown.join(" ") || `${page.ops.size} kinds`)
}

if (import.meta.main) {
  const report = new Report()
  await report.guard("build", async () => {
    const { rules, selectors } = await buildWeb()
    report.add("build", rules > 2000, `${rules} rules, ${selectors} selectors`)
  })
  if (!report.failed) await report.guard("headless", () => checkHeadless(report))
  process.exit(report.failed ? 1 : 0)
}
