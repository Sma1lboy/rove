import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { type Browser, chromium } from "playwright-core"
import { BUILD, FONTS } from "../scripts/paths.ts"
import { launch, sleep, until } from "./app.ts"
import known from "./pages.json"
import { RECTS, type Rect, compareRects, find } from "./probe.ts"
import type { Report } from "./report.ts"

const PAGES: Record<string, string | null> = {
  home: null,
  bots: "Bots",
  kanban: "Kanban",
  routines: "Routines",
  issues: "Issues",
  mods: "Mods",
  connectors: "Connectors",
  settings: "Settings",
  chat: "Verify refund webhook signatures",
}
const AT_ONCE = 3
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
  for (let calm = 0, tries = 0; calm < 3 && tries < 100; tries++) {
    const now = JSON.stringify(await read())
    calm = now === last && now !== not && now.length > 100 ? calm + 1 : 0
    last = now
    await sleep(150)
  }
  return JSON.parse(last)
}

async function browserRects(browser: Browser, origin: string, name: string, open: string | null): Promise<Rect[]> {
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
  const rects = await settled(() => page.evaluate(RECTS), open ? before : "")
  await page.screenshot({ path: resolve(SHOTS, `${name}-chromium.png`) })
  await page.close()
  return rects
}

async function ourRects(name: string, open: string | null): Promise<Rect[]> {
  const app = await launch({ ROVE_MYGO_QUERY: "x", ROVE_MYGO_DARK: "1" })
  try {
    await until(name, () => app.ev(find(open ?? "New session")))
    const before = JSON.stringify(await settled(() => app.ev(RECTS)))
    if (open) await app.click(...((await app.ev(find(open))) as [number, number]))
    const rects = await settled(() => app.ev(RECTS), open ? before : "")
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
    const allowed = (known as Record<string, number>)[name] ?? 0
    const fine = result.wrong <= allowed && result.same > 100
    const line = `${result.same} same, ${result.wrong} differ (known ${allowed}), ${result.moved} moved, ${result.missing} missing`
    report.add(`page ${name}`, fine, fine ? line : [line, ...result.details.slice(0, 12)].join("\n    "))
    await next()
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, next))
  } finally {
    await browser.close()
    server.stop(true)
  }
}
