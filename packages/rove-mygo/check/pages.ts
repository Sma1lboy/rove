import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { type Browser, chromium } from "playwright-core"
import { BUILD, FONTS } from "../scripts/paths.ts"
import { atMost, launch, sleep, until } from "./app.ts"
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

export function serve() {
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

export async function openInBrowser(browser: Browser, origin: string, name: string, open: string | null) {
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

async function browserRects(browser: Browser, origin: string, name: string, open: string | null): Promise<Rect[]> {
  const { page, rects } = await openInBrowser(browser, origin, name, open)
  await page.screenshot({ path: resolve(SHOTS, `${name}-chromium.png`) })
  await page.close()
  return rects
}

export async function openOurs(name: string, open: string | null) {
  const app = await launch({ ROVE_MYGO_QUERY: "x", ROVE_MYGO_DARK: "1" })
  try {
    await until(name, () => app.ev(find(open ?? "New session")))
    const before = JSON.stringify(await settled(() => app.ev(RECTS)))
    if (open) await app.click(...((await app.ev(find(open))) as [number, number]))
    if (open === CHAT) {
      await until("the session's terminal", async () => (await app.ev(SCREEN)).includes(TERMINAL_LINE), 10_000)
      await app.click(...((await until("the chat button", () => app.ev(chatButton))) as [number, number]))
      await until("the messages", () => app.ev(messageShown), 10_000)
    }
    return { app, rects: await settled(() => app.ev(RECTS), open ? before : "") }
  } catch (error) {
    await app.close()
    throw error
  }
}

async function ourRects(name: string, open: string | null): Promise<Rect[]> {
  const { app, rects } = await openOurs(name, open)
  try {
    await app.shot(resolve(SHOTS, `${name}-mygo.png`))
    return rects
  } finally {
    await app.close()
  }
}

export async function checkPages(report: Report, only: string[] = []) {
  mkdirSync(SHOTS, { recursive: true })
  const server = serve()
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const names = Object.keys(PAGES).filter((name) => !only.length || only.includes(name))
  const next = async (): Promise<void> => {
    const name = names.shift()
    if (!name) return
    const open = PAGES[name]!
    const [theirs, ours] = await Promise.all([
      browserRects(browser, `http://127.0.0.1:${server.port}`, name, open),
      ourRects(name, open),
    ])
    const result = compareRects(theirs, ours)
    const [differ, missing] = (known as Record<string, number[]>)[name] ?? [0, 0]
    const fine = result.wrong <= differ! && result.missing <= missing! && result.same > 100
    const line = `${result.same} same, ${result.wrong} differ (known ${differ}), ${result.missing} missing (known ${missing}), ${result.moved} moved`
    report.add(`page ${name}`, fine, fine ? line : [line, ...result.details.slice(0, 12)].join("\n    "))
    await next()
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, next))
  } finally {
    server.stop(true)
    await atMost(5000, browser.close())
  }
}
