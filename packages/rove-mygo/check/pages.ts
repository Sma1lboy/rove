import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { type Browser, chromium } from "playwright-core"
import { BUILD, FONTS } from "../scripts/paths.ts"
import { compareTrees } from "./accessibility.ts"
import { type App, atMost, launch, sleep, until } from "./app.ts"
import known from "./pages.json"
import { CHAT, RECTS, type Rect, TERMINAL_LINE, chatButton, compareRects, find, messageShown } from "./probe.ts"
import type { Report } from "./report.ts"

export const PAGES: Record<string, string | null> = {
  home: null,
  bots: "Bots",
  kanban: "Kanban",
  routines: "Routines",
  issues: "Issues",
  mods: "Mods",
  connectors: "Connectors",
  settings: "Settings",
  chat: CHAT,
}
const AT_ONCE = 3
const SCREEN = "globalThis.__terminal?.snapshot() ?? ''"
const SHOTS = resolve(BUILD, "check")
const FACES = [
  ["regular", 400],
  ["medium", 500],
  ["semibold", 600],
  ["bold", 700],
] as const
const faces = FACES.map(
  ([name, weight]) =>
    `@font-face{font-family:"JetBrains Mono";font-weight:${weight};src:url(/f/jetbrains_mono_${name}.ttf)}`,
).join("")

function serve() {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url)
      const path = pathname.startsWith("/f/") ? resolve(FONTS, pathname.slice(3)) : resolve(BUILD, `js${pathname}`)
      const file = Bun.file(path)
      return (await file.exists()) ? new Response(file) : new Response("", { status: 404 })
    },
  })
}

async function settled(read: () => Promise<Rect[]>, not = ""): Promise<Rect[]> {
  let last = ""
  for (let calm = 0, tries = 0; calm < 6 && tries < 100; tries++) {
    const now = JSON.stringify(await read())
    calm = now === last && now !== not && now.length > 100 ? calm + 1 : 0
    last = now
    await sleep(150)
  }
  return JSON.parse(last)
}

async function openInBrowser(browser: Browser, origin: string, name: string, open: string | null) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 868 },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
    colorScheme: "dark",
  })
  await page.goto(`${origin}/chromium.html?x`)
  await page.addStyleTag({ content: faces })
  await until(name, () => page.evaluate(find(open ?? "New session")))
  const before = JSON.stringify(await settled(() => page.evaluate(RECTS)))
  if (open) await page.mouse.click(...((await page.evaluate(find(open))) as [number, number]))
  if (open === CHAT) {
    await page.mouse.click(...((await until("the chat button", () => page.evaluate(chatButton))) as [number, number]))
    await until("the messages in Chromium", () => page.evaluate(messageShown), 10_000)
  }
  return { page, rects: await settled(() => page.evaluate(RECTS), open ? before : "") }
}

export async function goTo(app: App, open: string) {
  await app.click(...((await until(open, () => app.ev(find(open)))) as [number, number]))
  if (open !== CHAT) return
  await until("the session's terminal", async () => (await app.ev(SCREEN)).includes(TERMINAL_LINE), 10_000)
  await app.click(...((await until("the chat button", () => app.ev(chatButton))) as [number, number]))
  await until("the messages", () => app.ev(messageShown), 10_000)
}

export async function openOurs(name: string, open: string | null) {
  const app = await launch({ ROVE_MYGO_QUERY: "x", ROVE_MYGO_DARK: "1" })
  try {
    await until(name, () => app.ev(find(open ?? "New session")))
    const before = JSON.stringify(await settled(() => app.ev(RECTS)))
    if (open) await goTo(app, open)
    return { app, rects: await settled(() => app.ev(RECTS), open ? before : "") }
  } catch (error) {
    await app.close()
    throw error
  }
}

function compareSizes(report: Report, name: string, theirs: Rect[], ours: Rect[]) {
  const result = compareRects(theirs, ours)
  const [differ, missing] = (known as Record<string, number[]>)[name] ?? [0, 0]
  const fine = result.wrong <= differ! && result.missing <= missing! && result.same > 100
  const line = `${result.same} same, ${result.wrong} differ (known ${differ}), ${result.missing} missing (known ${missing}), ${result.moved} moved`
  report.add(`page ${name}`, fine, fine ? line : [line, ...result.details.slice(0, 12)].join("\n    "))
}

export async function checkPages(report: Report, wants: { sizes: boolean; names: boolean }) {
  mkdirSync(SHOTS, { recursive: true })
  const server = serve()
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const names = Object.keys(PAGES)
  const next = async (): Promise<void> => {
    const name = names.shift()
    if (!name) return
    const [theirs, ours] = await Promise.allSettled([
      openInBrowser(browser, `http://127.0.0.1:${server.port}`, name, PAGES[name]!),
      openOurs(name, PAGES[name]!),
    ])
    try {
      if (theirs.status === "rejected") throw theirs.reason
      if (ours.status === "rejected") throw ours.reason
      const [{ page }, { app }] = [theirs.value, ours.value]
      await page.screenshot({ path: resolve(SHOTS, `${name}-chromium.png`) })
      await app.shot(resolve(SHOTS, `${name}-mygo.png`))
      if (wants.sizes) compareSizes(report, name, theirs.value.rects, ours.value.rects)
      if (wants.names) await report.guard(`accessibility ${name}`, () => compareTrees(report, name, page, app))
    } finally {
      if (theirs.status === "fulfilled") await theirs.value.page.close()
      if (ours.status === "fulfilled") await ours.value.app.close()
    }
    await next()
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, next))
  } finally {
    server.stop(true)
    await atMost(5000, browser.close())
  }
}
