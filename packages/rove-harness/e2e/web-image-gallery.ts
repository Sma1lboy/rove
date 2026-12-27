import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { crc32, deflateSync } from "node:zlib"
import { type Browser, chromium, type Locator, webkit } from "@playwright/test"
import { chatFirst } from "./attach/faults.ts"
import { claim, PREFIX, release, sweepStale } from "./away/cleanup.ts"
import { type AwayHome, seedAway, stopHome } from "./away/fixture.ts"
import { step } from "./steps.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const KIND = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const failures: string[] = []

function check(what: string, ok: boolean): void {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}`)
  if (!ok) failures.push(what)
}

function png(w: number, h: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const raw = Buffer.alloc((w * 3 + 1) * h, 160)
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

async function viewer(browser: Browser, bridge: Bridge, w: AwayHome, images: string[], phone: boolean, title: string) {
  const at = phone ? "390" : "1440"
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: phone,
    isMobile: phone && KIND === chromium ? true : undefined,
    locale: "en-US",
  })
  await context.addInitScript(chatFirst, [...w.chats.values()].map((c) => c.taskId))
  const page = await context.newPage()
  await page.goto(bridge.url)
  await page.getByRole("button", { name: title }).filter({ visible: true }).first().click()
  if (!phone) await page.getByRole("button", { name: "Chat", exact: true }).filter({ visible: true }).first().click()
  const input = page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).last()
  await input.waitFor()
  const direct = page.locator('[data-tp-part="composer-attach"] input[type="file"]')
  if ((await direct.count()) > 0) await direct.first().setInputFiles(images)
  else {
    await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).last().click()
    await page.locator('[data-attach-action="files"] input[type="file"]').setInputFiles(images)
  }
  await page.locator('[data-field="attachments"] li').nth(images.length - 1).waitFor()
  await page.locator("[data-attachment-state]").first().waitFor({ state: "detached", timeout: 90_000 })
  await input.fill("look at these")
  if (phone) await page.locator('[data-tp-part="composer-row"] button[type="submit"]').filter({ visible: true }).last().tap()
  else await input.press("Enter")

  const sent = page.locator("img[data-gallery]").filter({ visible: true })
  await sent.nth(1).waitFor({ timeout: 30_000 })
  const opener = page.locator('button[data-image-state="ready"]').filter({ visible: true }).first()
  const echo = await opener.elementHandle()
  await page.waitForFunction((el) => !el?.isConnected, echo, { timeout: 20_000 }).catch(() => {})
  await sent.nth(1).waitFor()
  page.on("console", (m) => m.text().startsWith("Q ") && console.log(m.text()))
  const state = (label: string) =>
    page.evaluate((label) => {
      const img = document.querySelector<HTMLElement>(".yarl__slide_current img")
      const r = img?.getBoundingClientRect()
      const hit = document.elementFromPoint(24, 250)
      console.log("Q", label, "img", r && [r.x, r.y, r.width, r.height].map(Math.round).join(","), "transform", img?.parentElement?.getAttribute("style")?.slice(0, 160), "hit", hit?.tagName, hit?.className.toString().slice(0, 80))
    }, label)
  const lightbox = page.locator(".yarl__container")
  const image = page.locator(".yarl__slide_current .yarl__slide_image")
  const press = (target: Locator) => (phone ? target.tap() : target.click())
  const point = (x: number, y: number) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  const control = (name: string) => page.locator(`.yarl__container button[aria-label="${name}"]`)
  const open = async () => {
    await press(opener)
    await image.waitFor()
    await page.waitForTimeout(600)
  }
  const stays = async () => {
    await page.waitForTimeout(500)
    return (await lightbox.count()) > 0
  }
  const closes = () => lightbox.waitFor({ state: "detached", timeout: 3000 }).then(() => true, () => false)

  await open()
  const covered = await page.evaluate(() => {
    const img = document.querySelector(".yarl__slide_current img")?.getBoundingClientRect()
    if (!img) return ["no image"]
    return [...document.querySelectorAll(".yarl__container button")]
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.left < img.right && r.right > img.left && r.top < img.bottom && r.bottom > img.top
      })
      .map((el) => el.getAttribute("aria-label"))
  })
  check(`${at}: no control covers the image`, covered.length === 0)
  const box = await image.boundingBox()
  await point((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2)
  check(`${at}: pressing the image keeps it open`, await stays())
  await press(control("Next image"))
  check(`${at}: next keeps it open`, await stays())
  await press(control("Previous image"))
  check(`${at}: previous keeps it open`, await stays())
  if (phone) await state("before zoom")
  const width = (await image.boundingBox())?.width ?? 0
  const zoomed = (out: boolean) =>
    page.waitForFunction(
      ({ width, out }) => {
        const img = document.querySelector(".yarl__slide_current img")
        if (!img?.parentElement || img.parentElement.getAnimations().length > 0) return false
        const now = img.getBoundingClientRect().width
        return out ? Math.abs(now - width) < 1 : now > width + 1
      },
      { width, out },
    )
  await press(control("Zoom in"))
  await zoomed(false)
  check(`${at}: zoom keeps it open`, await stays())
  await press(control("Zoom out"))
  await zoomed(true)
  if (!phone) {
    await page.mouse.move(24, 270)
    await page.mouse.down()
    await page.mouse.move(114, 270, { steps: 8 })
    await page.mouse.up()
    check(`${at}: a drag on the blank keeps it open`, await stays())
  }
  if (phone) await state("at blank tap")
  await page.evaluate(() => {
    for (const type of ["pointerdown", "pointerup", "pointercancel", "click"])
      addEventListener(type, (e) => {
        const p = e as PointerEvent
        const img = document.querySelector(".yarl__slide_current img")
        const r = img?.getBoundingClientRect()
        console.log("Q at", type, r && [r.x, r.y, r.width, r.height].map(Math.round).join(","), "animations", img?.parentElement?.getAnimations().map((a) => `${a.playState}@${Math.round(Number(a.currentTime))}`).join(" "), "computed", img?.parentElement && getComputedStyle(img.parentElement).transform)
        console.log("Q native", type, p.pointerId, p.pointerType, Math.round(p.clientX), Math.round(p.clientY), (e.target as Element).className.toString().slice(0, 60))
      }, true)
  })
  await point(24, phone ? 250 : 270)
  check(`${at}: pressing the blank closes it`, await closes())
  await open()
  await press(control("Close"))
  check(`${at}: Close closes it`, await closes())
  if (phone) {
    await open()
    await page.evaluate(() => history.back())
    check(`${at}: going back closes it`, await closes())
    check(`${at}: going back keeps the chat`, await sent.nth(1).isVisible())
  }
  await opener.focus()
  await page.keyboard.press("Enter")
  await image.waitFor()
  await page.keyboard.press("ArrowRight")
  check(`${at}: an arrow key keeps it open`, await stays())
  await page.keyboard.press("Escape")
  check(`${at}: Escape closes it`, await closes())
  const returned = await page
    .waitForFunction((el) => el === document.activeElement, await opener.elementHandle(), { timeout: 3000 })
    .then(() => true, () => false)
  if (!returned) console.log(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 300)))
  check(`${at}: focus returns to the opener`, returned)
  await context.close()
}

await sweepStale(tmpdir(), console.log)
const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
let home: AwayHome | undefined
let bridge: Bridge | undefined
let browser: Browser | undefined
try {
  const version = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8")).version as string
  home = await seedAway(root, join(REPO, "packages/rove"), version)
  bridge = await startBridge(home.home)
  browser = await KIND.launch()
  const images = [join(home.home.root, "wide.png"), join(home.home.root, "tall.png")]
  await writeFile(images[0] as string, png(1600, 1000))
  await writeFile(images[1] as string, png(700, 1600))
  await viewer(browser, bridge, home, images, false, "Page the audit log")
  await viewer(browser, bridge, home, images, true, "Tidy the README")
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home.home)
  await release(root, false)
}
if (failures.length) {
  console.error(`${failures.length} failed: ${failures.join("; ")}`)
  process.exit(1)
}
process.exit(0)
