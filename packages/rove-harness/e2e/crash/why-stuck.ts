import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import type { Browser, BrowserContext, Page } from "@playwright/test"

const ANSWER_MS = 3000
const PAGE_PROCESS = /--type=renderer|WebKitWebProcess|WPEWebProcess/
const onPurpose = new WeakSet<Page>()

export const BROWSER_CRASHED = "THE BROWSER CRASHED"
export const PAGE_FROZEN = "the page does not answer, and its process has not crashed"

export const killedOnPurpose = (page: Page): void => {
  onPurpose.add(page)
}

export function pageProcesses(): number[] {
  const all = spawnSync("ps", ["-axo", "pid=,ppid=,args="], { encoding: "utf8" })
    .stdout.split("\n")
    .flatMap((line) => {
      const [, pid, ppid, args] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? []
      return pid && ppid && args ? [{ pid: Number(pid), ppid: Number(ppid), args }] : []
    })
  const ours = new Set([process.pid])
  for (let before = 0; before !== ours.size; ) {
    before = ours.size
    for (const { pid, ppid } of all) if (ours.has(ppid)) ours.add(pid)
  }
  return all.filter(({ pid, args }) => ours.has(pid) && PAGE_PROCESS.test(args)).map(({ pid }) => pid)
}

function writesItsDump(pid: number): boolean {
  try {
    return /^CoreDumping:\s*1$/m.test(readFileSync(`/proc/${pid}/status`, "utf8"))
  } catch {
    return false
  }
}

export const dumpingNow = (): number[] => (process.platform === "linux" ? pageProcesses().filter(writesItsDump) : [])

function endPagesBeforeTheyCrash(browser: Browser, context: BrowserContext): void {
  if (process.platform !== "linux" || browser.browserType().name() !== "webkit") return
  const close = context.close.bind(context)
  context.close = async (how) => {
    if (browser.contexts().length === 1) {
      for (const page of context.pages()) killedOnPurpose(page)
      for (const pid of pageProcesses())
        try {
          process.kill(pid, "SIGKILL")
        } catch {}
    }
    await close(how)
  }
}

const crashed = (): string => `${BROWSER_CRASHED} (seen at ${new Date().toISOString()})`

async function askPage(page: Page): Promise<"alive" | "dead" | "silent"> {
  if (page.context().browser()?.isConnected() === false) return "dead"
  if (page.isClosed() || onPurpose.has(page)) return "alive"
  const answer = page.evaluate(() => 1).then(
    () => "alive" as const,
    (err) => (!page.isClosed() && /crash|closed/i.test(String(err)) ? ("dead" as const) : ("alive" as const)),
  )
  return Promise.race([answer, Bun.sleep(ANSWER_MS).then(() => "silent" as const)])
}

export async function whyStuck(pages: readonly Page[], dumpingBefore: readonly number[]): Promise<string | null> {
  const answers = await Promise.all(pages.map(askPage))
  const fresh = dumpingNow().filter((pid) => !dumpingBefore.includes(pid))
  if (answers.includes("silent") && fresh.length)
    return `${BROWSER_CRASHED} (page process ${fresh.join(", ")}, still writing its dump; stack in crash-${fresh[0]}.txt on GitHub)`
  if (answers.includes("dead")) return crashed()
  if (!answers.includes("silent")) return null
  const again = await Promise.all(pages.map(askPage))
  if (again.includes("dead")) return crashed()
  return again.includes("silent") ? PAGE_FROZEN : null
}

export async function saidWhy(err: unknown, browser: Browser | null | undefined, dumpingBefore: readonly number[]): Promise<string> {
  const pages = browser?.contexts().flatMap((context) => context.pages()) ?? []
  const why = await whyStuck(pages, dumpingBefore)
  return `${why ? `${why}; the step said: ` : ""}${String(err).split("\n").slice(0, 3).join(" ")}`
}

export function tellCrashes<B extends Browser>(browser: B): B {
  const open = browser.newContext.bind(browser)
  browser.newContext = async (look) => {
    const context = await open(look)
    endPagesBeforeTheyCrash(browser, context)
    context.on("page", (page) =>
      page.on("crash", () => {
        if (!onPurpose.has(page) && !page.isClosed()) console.log(`✗ a page on screen: ${crashed()}`)
      }),
    )
    return context
  }
  return browser
}

export async function shut(browser: Browser, ms = 15_000): Promise<void> {
  const closed = await Promise.race([browser.close().then(() => true), Bun.sleep(ms).then(() => false)])
  if (!closed) console.log(`  the browser did not finish closing in ${ms / 1000} s; left to end with the walk`)
}
