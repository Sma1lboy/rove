import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { serveWebFile } from "../../rove-bridge/src/transport/web-static.ts"
import { checklist } from "./frame-strangers.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_MERMAID_SHOTS
const { failures, expect } = checklist("mermaid")
const site = await openWebSite()
const root = site.dir ?? ""
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: async (req) => (await serveWebFile({ root }, req)) ?? new Response("", { status: 404 }),
})
const origin = server.url.origin
const isMermaid = (url: string) => /\/mermaid\.min-[\w-]+\.js$/.test(url)

async function open(browser: Browser, phone: boolean, scheme: "light" | "dark", path: string) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: phone,
    colorScheme: scheme,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const asked: string[] = []
  const blocked: string[] = []
  page.on("request", (req) => asked.push(req.url()))
  page.on("console", (msg) => /Content.Security.Policy/i.test(msg.text()) && blocked.push(msg.text()))
  await page.goto(`${origin}/${path}`)
  const strangers = () => asked.filter((url) => !/^(data|blob):/.test(url) && !url.startsWith(origin))
  return { page, asked, blocked, strangers }
}

const tile = (page: Page) => page.locator('[data-tile="MermaidBlock"]')
const pick = (page: Page, name: string) => tile(page).getByText(name, { exact: true }).click()
const picture = (page: Page) =>
  tile(page)
    .locator("[data-md-diagram] img")
    .evaluate((img: HTMLImageElement) => img.decode().then(() => ({ src: img.src, width: img.naturalWidth, asked: img.width })))

async function gallery(browser: Browser, name: string) {
  const { page, asked, blocked, strangers } = await open(browser, false, "light", "gallery.html")
  await tile(page).locator('[data-md-diagram="drawn"]').waitFor()
  const flow = await picture(page)
  expect(flow.width > 100, `${name}: a flowchart is drawn at its own size (${flow.width}px)`)
  expect(page.workers().some((w) => w.url().includes("mermaid-worker")), `${name}: it is drawn off the page's thread`)
  expect(asked.filter(isMermaid).length === 1, `${name}: the drawing code is loaded once`)

  await tile(page).evaluate((el) => {
    const seen: string[] = []
    Reflect.set(window, "__seen", seen)
    const note = () => {
      const now = el.querySelector("[data-md-diagram]")?.getAttribute("data-md-diagram") ?? "none"
      if (seen.at(-1) !== now) seen.push(now)
    }
    new MutationObserver(note).observe(el, { subtree: true, childList: true, attributes: true })
  })
  await tile(page).getByRole("button", { name: "Write it again" }).click()
  await page.waitForFunction(() => (Reflect.get(window, "__seen") as string[]).join().endsWith("source,drawn"))
  await page.waitForTimeout(1_200)
  const seen = await page.evaluate(() => (Reflect.get(window, "__seen") as string[]).join())
  expect(/^(drawn,)?none,source,drawn$/.test(seen), `${name}: while a reply is written it goes from source to picture once (${seen})`)

  await page.evaluate(() => document.documentElement.style.setProperty("--paper", "#102030"))
  await page.waitForFunction((old) => {
    const img = document.querySelector<HTMLImageElement>("[data-tile=MermaidBlock] [data-md-diagram] img")
    return img && img.src !== old && decodeURIComponent(img.src).includes("background:#102030")
  }, flow.src)
  expect(true, `${name}: a new theme draws it again`)

  await tile(page).getByRole("button", { name: "Show source" }).click()
  expect((await tile(page).locator("pre").innerText()).includes("a[开始]"), `${name}: the source is one press away`)
  await tile(page).getByRole("button", { name: "Show diagram" }).click()
  await tile(page).locator("[data-md-diagram] img").click()
  await page.locator(".yarl__slide_image").first().waitFor()
  await page.keyboard.press("Escape")
  await page.locator(".yarl__slide_image").first().waitFor({ state: "detached" })
  expect(true, `${name}: a press enlarges it`)

  for (const kind of ["pie", "mindmap"]) {
    await pick(page, kind)
    await tile(page).locator('[data-md-diagram="drawn"]').waitFor()
    expect((await picture(page)).width > 100, `${name}: ${kind} is drawn`)
  }
  for (const kind of ["broken", "too big"]) {
    await pick(page, kind)
    await tile(page).locator('[data-md-diagram="failed"] pre').waitFor()
    expect((await tile(page).innerText()).includes("Can’t draw this diagram"), `${name}: ${kind} shows its source and why`)
  }
  await pick(page, "hostile")
  await tile(page).locator('[data-md-diagram="drawn"], [data-md-diagram="failed"]').waitFor()
  await page.waitForTimeout(500)
  expect(strangers().length === 0, `${name}: no diagram asks the network for anything (${strangers()})`)
  expect(blocked.length === 0, `${name}: nothing needs a wider page policy (${blocked[0] ?? ""})`)
  await page.context().close()
}

async function chat(browser: Browser, phone: boolean, scheme: "light" | "dark") {
  const size = phone ? "phone" : "desktop"
  const plain = await open(browser, phone, scheme, "demo.html?bots&long=3")
  await plain.page.getByText("Momo").first().click()
  await plain.page.getByText("Turn 3 done").waitFor()
  expect(!plain.asked.some((url) => /mermaid/.test(url)), `${size}: a chat with no diagram loads none of it`)
  await plain.page.context().close()

  const { page } = await open(browser, phone, scheme, "demo.html?bots&long=3&diagram")
  await page.getByText("Momo").first().click()
  await page.locator('[data-md-diagram="drawn"]').nth(1).waitFor()
  await page.locator('[data-md-diagram="failed"]').waitFor()
  const wide = await page.locator("[data-md-diagram] img").evaluateAll((all) =>
    all.some((img) => img.getBoundingClientRect().right > innerWidth || img.getBoundingClientRect().width < 100),
  )
  expect(!wide, `${size}: a diagram in a chat fits the column`)
  await page.waitForTimeout(600)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mermaid-${size}-${scheme}.png` })
  await page.context().close()
}

const chrome = await chromium.launch()
try {
  await gallery(chrome, "chromium")
  await chat(chrome, true, "light")
  await chat(chrome, false, "dark")
} finally {
  await chrome.close()
}
if (process.argv.includes("webkit")) {
  const safari = await webkit.launch()
  try {
    await gallery(safari, "webkit")
  } finally {
    await safari.close()
  }
}
await server.stop(true)
site.close()
if (failures.length) process.exit(1)
