import { chromium } from "playwright-core"
import { atMost, launch, sleep, until } from "./app.ts"
import { CHAT, row } from "./probe.ts"
import type { Report } from "./report.ts"

const SCRIPT = `(async () => {
  const seen = []
  const hear = (e) => seen.push([e.type, JSON.stringify(e.state), location.pathname + location.search + location.hash])
  addEventListener("popstate", hear)
  addEventListener("hashchange", () => seen.push(["hashchange", location.hash]))
  const wait = () => new Promise((done) => setTimeout(done, 200))
  const first = history.length
  const now = () => seen.push([history.length - first, JSON.stringify(history.state), location.pathname + location.search + location.hash])
  const start = location.href
  history.replaceState({ n: 0 }, "")
  history.pushState({ n: 1 }, "", "/one?x=1")
  history.pushState({ n: 2 }, "", "#two")
  now()
  history.back(); await wait(); now()
  history.back(); await wait(); now()
  history.go(-9); await wait(); now()
  history.go(2); await wait(); now()
  history.forward(); await wait(); now()
  history.go(-1); await wait()
  history.pushState({ n: 3 }, "", "three"); now()
  history.go(-2); await wait(); now()
  removeEventListener("popstate", hear)
  return seen.map(String)
})()`

const arrow = (name: string) => `(() => {
  const el = document.querySelector('button[aria-label="${name}"]')
  const r = el?.getBoundingClientRect()
  return r && !el.disabled ? [r.left + r.width / 2, r.top + r.height / 2] : null
})()`

async function inChromium() {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  try {
    const page = await browser.newPage()
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<p>" }))
    await page.goto("http://demo/?")
    return (await page.evaluate(SCRIPT)) as string[]
  } finally {
    await atMost(5000, browser.close())
  }
}

export async function checkHistory(report: Report) {
  const app = await launch()
  try {
    const [theirs, ours] = [await inChromium(), (await app.ev(SCRIPT)) as string[]]
    const differs = theirs.findIndex((line, i) => line !== ours[i])
    const same = differs < 0 && theirs.length === ours.length
    report.add("history as in Chromium", same, same ? "" : `${theirs.join("; ")}\n${ours.join("; ")}`)

    const title = () => app.ev("document.title") as Promise<string>
    const open = async (at: number[]) => {
      await app.click(at[0]!, at[1]!)
      await sleep(800)
      return title()
    }
    const at = async (name: string) => (await until(`the row ${name}`, () => app.ev(row(name)), 8000)) as number[]
    const first = await open(await at("Add pagination to invoices"))
    const second = await open(await at(CHAT))
    report.add("history two chats differ", first !== second, `${first} / ${second}`)
    for (const [name, expected] of [
      ["Back", first],
      ["Forward", second],
    ] as const) {
      const got = await open((await until(`the ${name} arrow`, () => app.ev(arrow(name)), 8000)) as number[])
      report.add(`history ${name} arrow`, got === expected, got === expected ? "" : `${got} / ${expected}`)
    }

    await app.ev(`history.pushState({ side: 1 }, "", "#side")`)
    await app.ev(`__host("history-check", "3")`)
    await until("the back mouse button", () => app.ev(`location.hash === ""`), 8000)
    await app.ev(`__host("history-check", "4")`)
    await until("the forward mouse button", () => app.ev(`location.hash === "#side"`), 8000)
    report.add("history side mouse buttons", true)
  } finally {
    await app.close()
  }
}
