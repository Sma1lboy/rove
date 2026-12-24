import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Browser, BrowserContext, Page } from "@playwright/test"
import { type FileHome, OTHER, TASK, openSession, showFiles } from "../data-files/file-home.ts"
import { tone } from "../fixtures/tone.ts"
import { openFile, openRelay } from "./relay.ts"

export interface Said {
  readonly what: string
  readonly wrong: string
}

export const FRAME = 'iframe[src="/relay-media/frame"]'
const NEW = resolve(import.meta.dirname, "../../../..")

export async function wide(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(showFiles, TASK)
  return context
}

export async function tab(context: BrowserContext, url: string): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  await openSession(page, url)
  return page
}

export async function disguised(browser: Browser, url: string): Promise<Said> {
  const context = await wide(browser)
  try {
    const page = await tab(context, url)
    await page.evaluate(() => {
      const look = setInterval(() => {
        for (const frame of document.querySelectorAll("iframe")) {
          const src = frame.contentDocument?.querySelector("video")?.getAttribute("src")
          if (!src) continue
          document.documentElement.dataset.media = src
          clearInterval(look)
        }
      }, 4)
    })
    await openFile(page, "page.webm", false)
    await page.locator("html[data-media]").waitFor({ state: "attached" })
    const src = (await page.locator("html").getAttribute("data-media")) ?? ""
    const opened = await context.newPage()
    const reply = await opened.goto(new URL(src, page.url()).href).catch(() => null)
    await opened.waitForTimeout(500)
    const title = await opened.title().catch(() => "")
    const headers = await page.evaluate(async (at) => {
      const got = await fetch(at)
      const text = await got.text()
      const of = (name: string) => got.headers.get(name) ?? ""
      return { text, policy: of("content-security-policy"), sniff: of("x-content-type-options") }
    }, src)
    const wrong = [
      title === "ran" && "its script ran",
      !headers.text.includes("<script>") && `the address gave something else: ${headers.text.slice(0, 40)}`,
      !headers.policy.includes("default-src 'none'; media-src ") && `policy: ${headers.policy}`,
      headers.sniff !== "nosniff" && `sniffing: ${headers.sniff}`,
    ].filter(Boolean)
    const how = reply ? "opened" : "not opened"
    return { what: `a web page named .webm runs no script at its own address (${how})`, wrong: wrong.join(", ") }
  } finally {
    await context.close()
  }
}

export async function previewKept(browser: Browser, one: string, two: string): Promise<Said> {
  const site = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) =>
      new Response(`<!doctype html><p>${new URL(req.url).pathname}</p>`, {
        headers: { "Content-Type": "text/html" },
      }),
  })
  const context = await wide(browser)
  try {
    const first = await tab(context, one)
    await openFile(first, "README.md", false)
    const bar = first.locator("input.browser-url").filter({ visible: true })
    await bar.click()
    await first.waitForTimeout(300)
    await bar.fill(`http://localhost:${site.port}/start`)
    await bar.press("Enter")
    const preview = first.frameLocator('iframe[src*="/__port/"]')
    await preview.getByText("/start").waitFor()
    const second = await tab(context, two)
    await openFile(second, "long.wav", false)
    await second.frameLocator(FRAME).locator("audio").waitFor()
    await first.bringToFront()
    const got = await preview.locator("body").evaluate(async () => (await fetch("/next")).text())
    const shown = got.includes("<p>/next") ? "" : got.slice(0, 80)
    return { what: "a recording in one tab leaves another computer's port preview alone", wrong: shown }
  } finally {
    await context.close()
    await site.stop(true)
  }
}

export async function rewritten(browser: Browser, url: string, _two: string, repo: string): Promise<Said> {
  const context = await wide(browser)
  try {
    const page = await tab(context, url)
    const lengthOnceLoaded = () =>
      page
        .frameLocator(FRAME)
        .locator("audio")
        .evaluate(async (el: HTMLMediaElement) => {
          for (let i = 0; i < 100 && !(el.duration > 0); i++) await new Promise((next) => setTimeout(next, 50))
          return Math.round(el.duration)
        })
    await openFile(page, "long.wav", false)
    const was = await lengthOnceLoaded()
    await openFile(page, "README.md", false)
    await page.locator(FRAME).waitFor({ state: "detached" })
    writeFileSync(join(repo, "data", "long.wav"), tone(1200))
    await openFile(page, "long.wav", false)
    for (let i = 0; i < 40 && !(await page.locator(FRAME).count()); i++) await page.waitForTimeout(100)
    await page.waitForTimeout(3000)
    const now = (await page.locator(FRAME).count()) ? await lengthOnceLoaded() : 0
    const what = "a recording written again since it last played streams its new contents"
    return { what, wrong: was === 1800 && now === 1200 ? "" : `${was} s, then ${now} s` }
  } finally {
    await context.close()
  }
}

export async function notified(browser: Browser, url: string): Promise<Said> {
  const context = await wide(browser)
  try {
    const page = await tab(context, url)
    await openFile(page, "clip.webm", false)
    const video = page.frameLocator(FRAME).locator("video")
    await video.waitFor()
    await video.click()
    const [worker] = context.serviceWorkers()
    if (!worker) throw new Error("no service worker")
    await worker.evaluate((taskId) => {
      const event = Object.assign(new Event("notificationclick"), {
        notification: { close() {}, data: { taskId } },
        waitUntil() {},
      })
      self.dispatchEvent(event)
    }, OTHER)
    const picked = await page
      .getByText("No open tabs in this session")
      .waitFor({ timeout: 8000 })
      .then(
        () => true,
        () => false,
      )
    const what = "a notification opens its session while a player has the focus"
    return { what, wrong: picked ? "" : "it stayed where it was" }
  } finally {
    await context.close()
  }
}

export async function takenOver(
  browser: Browser,
  old: string,
  port: number,
  out: string,
  home: (origin: string) => Promise<FileHome>,
): Promise<Said> {
  const shell = mkdtempSync(join(tmpdir(), "rove-shell-"))
  const built = (checkout: string) => join(checkout, "packages/rove-web/dist/relay")
  cpSync(built(NEW), shell, { recursive: true })
  cpSync(join(built(old), "sw.js"), join(shell, "sw.js"))
  const relay = await openRelay(NEW, port, out, shell)
  const context = await wide(browser)
  let bridge: FileHome | null = null
  try {
    bridge = await home(relay.origin)
    const page = await tab(context, bridge.url)
    await openFile(page, "long.wav", false)
    await page.getByRole("button", { name: /Load and play/ }).waitFor()
    writeFileSync(join(shell, "sw.js"), readFileSync(join(built(NEW), "sw.js")))
    const served = async () => (await fetch(`${relay.origin}/sw.js`)).text()
    for (let i = 0; !(await served()).includes("rove.mediaPing"); i++) {
      if (i > 120) throw new Error("the relay kept serving the old worker")
      await Bun.sleep(250)
    }
    await page.evaluate(async () => {
      let changed = false
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        changed = true
      })
      for (let i = 0; i < 30 && !changed; i++) {
        await (await navigator.serviceWorker.getRegistration())?.update()
        await new Promise((next) => setTimeout(next, 1000))
      }
      if (!changed) throw new Error("the new worker never took over")
    })
    await openFile(page, "clip.webm", false)
    const streams = await page
      .locator(FRAME)
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      )
    const what = "a page that was open during a deploy streams the next recording"
    return { what, wrong: streams ? "" : "it still offers the whole download" }
  } finally {
    await context.close()
    await bridge?.close()
    await relay.close()
    rmSync(shell, { recursive: true, force: true })
  }
}
