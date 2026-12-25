import { mkdirSync } from "node:fs"
import type { Browser, Page } from "@playwright/test"
import { chromium } from "@playwright/test"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SECONDS = 60
const SHOTS = process.env.ROVE_FACES_SHOTS
type State = "idle" | "asleep"

function countCommits(): void {
  Reflect.set(window, "__commits", 0)
  Reflect.set(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot: () => Reflect.set(window, "__commits", Reflect.get(window, "__commits") + 1),
  })
}

const site = await openWebSite(process.env.ROVE_FACES_URL)

async function opened(browser: Browser, bots: number, still: boolean, state: State): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1600 },
    reducedMotion: still ? "reduce" : "no-preference",
  })
  await page.addInitScript(countCommits)
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  await page.evaluate(
    ({ bots, state }) => {
      const demo = Reflect.get(window, "__roveDemo")
      demo.answer("bots.groupDelete", { id: "brief" })
      const now = demo.answer("tasks.subscribe")
      const yuzu = now.tasks.find((task: { id: string }) => task.id === "B-MOMO")
      const since = Date.now() - (state === "asleep" ? 2 * 3_600_000 : 0)
      const rowStatus = { kind: "idle", state: "turn_complete", since }
      const createdAt = new Date(since).toISOString()
      const tasks = Array.from({ length: bots }, (_, i) => ({
        ...yuzu,
        id: `B-${i}`,
        repo: `/Users/demo/.rove/bots/bot-${i}`,
        title: `Bot ${i + 1}`,
        label: `Bot ${i + 1}`,
        createdAt,
        rowStatus,
        activity: { state: "turn_complete", since, forMs: 0 },
        tabStatus: {},
      }))
      demo.put("tasks.subscribe", { ...now, tasks, gates: [], archived: [] })
      demo.push("tasks", demo.answer("tasks.subscribe"))
      window.dispatchEvent(new Event("focus"))
    },
    { bots, state },
  )
  await page.waitForTimeout(6000)
  return page
}

async function cost(browser: Browser, page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const all = await browser.newBrowserCDPSession()
  const read = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics")
    const { processInfo } = await all.send("SystemInfo.getProcessInfo")
    const cpu = (type: string) => processInfo.filter((one) => one.type === type).reduce((sum, one) => sum + one.cpuTime, 0)
    return {
      at: performance.now(),
      main: metrics.find((one) => one.name === "TaskDuration")?.value ?? 0,
      script: metrics.find((one) => one.name === "ScriptDuration")?.value ?? 0,
      page: cpu("renderer"),
      drawing: cpu("GPU"),
      commits: await page.evaluate(() => Reflect.get(window, "__commits") as number),
    }
  }
  const from = await read()
  await page.waitForTimeout(SECONDS * 1000)
  const to = await read()
  const seconds = (to.at - from.at) / 1000
  const share = (key: "main" | "script" | "page" | "drawing") => `${(((to[key] - from[key]) / seconds) * 100).toFixed(1)}%`
  return `page process ${share("page")}, main thread ${share("main")} (script ${share("script")}), drawing process ${share("drawing")}, commits/s ${((to.commits - from.commits) / seconds).toFixed(1)}`
}

async function within<T>(what: string, page: Page, work: Promise<T>): Promise<T> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Debugger.enable")
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<"late">((done) => {
    timer = setTimeout(() => done("late"), 20_000)
  })
  const first = await Promise.race([work.then((value) => ({ value })), late])
  clearTimeout(timer)
  if (first !== "late") {
    await cdp.detach()
    return first.value
  }
  const stack = new Promise<string>((done) => {
    cdp.on("Debugger.paused", (at) =>
      done(at.callFrames.slice(0, 15).map((one) => `${one.functionName || "?"} ${one.url.split("/").at(-1)}:${one.location.lineNumber}:${one.location.columnNumber}`).join("\n    ")),
    )
    setTimeout(() => done("no script was running"), 5000)
  })
  void cdp.send("Debugger.pause").catch(() => {})
  console.error(`STUCK: ${what} took over 20 s; the page was in:\n    ${await stack}`)
  process.exit(1)
}

async function measure(bots: number, still: boolean, state: State = "idle", behind = false, faceless = false): Promise<void> {
  const began = performance.now()
  const took = (what: string) => console.log(`  ${((performance.now() - began) / 1000).toFixed(0)}s ${what}`)
  const browser = await chromium.launch()
  try {
    const page = await opened(browser, bots, still, state)
    took("page ready")
    const seen = await within("counting faces", page, page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-rail-body] [data-bot-pose]")]
        .filter((face) => {
          const box = face.getBoundingClientRect()
          return box.width > 0 && box.top >= 0 && box.bottom <= innerHeight
        })
        .map((face) => face.dataset.botPose),
    ))
    took("faces counted")
    const name = `${bots} bots ${state}, ${still ? "motion off" : "motion on"}${behind ? ", page hidden" : ""}${faceless ? ", faces not drawn" : ""}`
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      await within("the picture", page, page.screenshot({ path: `${SHOTS}/${name.replaceAll(/[ ,]+/g, "-")}.png` }))
    }
    took("picture taken")
    if (faceless) {
      await page.addStyleTag({ content: "[data-bot-pose] { display: none !important }" })
      await page.waitForTimeout(1000)
    }
    if (behind)
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
        document.dispatchEvent(new Event("visibilitychange"))
      })
    console.log(`${name}: ${seen.length} faces on screen (${[...new Set(seen)].join(", ")}), ${await cost(browser, page)}`)
    took("measured")
    if (seen.length < bots || !seen.includes(state)) {
      console.error(`FAILED: ${name}: expected at least ${bots} faces ${state}`)
      process.exitCode = 1
    }
  } finally {
    await browser.close()
  }
  step()
}

try {
  const part = process.argv[2]
  if (part === "idle") {
    await measure(20, false)
    await measure(20, false, "idle", false, true)
  } else if (part === "bare") await measure(20, false, "idle", false, true)
  else if (part === "hidden") await measure(20, false, "idle", true)
  else if (part === "asleep") await measure(20, false, "asleep")
  else throw new Error("say idle, hidden or asleep")
} finally {
  site.close()
}
