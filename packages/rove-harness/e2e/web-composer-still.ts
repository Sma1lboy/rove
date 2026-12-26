import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { click } from "./web-align-open.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const site = await openWebSite(process.env.ROVE_COMPOSER_URL)
const browser = await engine.launch()
const failures: string[] = []

const check = (where: string, what: string, ok: boolean, detail = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${where}: ${what}${ok || !detail ? "" : `: ${detail}`}`)
  if (!ok) failures.push(`${where}: ${what}${detail ? `: ${detail}` : ""}`)
}

type SeenSvg = { opacity: number; scale: string; animations: string[] }
type Face = {
  id: number
  label: string | null
  x: number
  y: number
  sx: number
  sy: number
  w: number
  h: number
  svg: SeenSvg | null
}
type Frame = { faces: Face[] }
interface SendWatch {
  frames: Frame[]
  ids: WeakMap<Element, number>
  next: number
}
declare global {
  interface Window {
    sendWatch: SendWatch
  }
}

function record(): void {
  const ids = new WeakMap<Element, number>()
  const watch: SendWatch = { frames: [], ids, next: 1 }
  Object.defineProperty(window, "sendWatch", { value: watch, configurable: true })
  const id = (el: Element): number => {
    const known = ids.get(el)
    if (known) return known
    const fresh = watch.next++
    ids.set(el, fresh)
    return fresh
  }
  const selector = `form[data-composer] button[type="submit"], form[data-composer] button[aria-label="Stop"]`
  const tick = (): void => {
    const faces: Face[] = []
    for (const el of document.querySelectorAll(selector)) {
      if (!(el instanceof HTMLElement) || el.offsetParent === null) continue
      const box = el.getBoundingClientRect()
      const form = el.closest("form")?.getBoundingClientRect()
      const svg = el.querySelector("svg")
      const style = svg ? getComputedStyle(svg) : null
      faces.push({
        id: id(el),
        label: el.getAttribute("aria-label"),
        x: Math.round((box.x - (form?.x ?? 0)) * 100) / 100,
        y: Math.round((box.y - (form?.y ?? 0)) * 100) / 100,
        sx: Math.round(box.x * 100) / 100,
        sy: Math.round(box.y * 100) / 100,
        w: Math.round(box.width * 100) / 100,
        h: Math.round(box.height * 100) / 100,
        svg:
          svg && style
            ? {
                opacity: Math.round(Number(style.opacity) * 1000) / 1000,
                scale: style.scale,
                animations: svg.getAnimations().map((a) => (a instanceof CSSAnimation ? a.animationName : a.id)),
              }
            : null,
      })
    }
    watch.frames.push({ faces })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const moving = (face: Face): string => {
  if (!face.svg) return ""
  if (face.svg.animations.length) return `${face.label} icon animates ${face.svg.animations.join(",")}`
  if (face.svg.opacity < 1) return `${face.label} icon opacity ${face.svg.opacity}`
  if (face.svg.scale !== "none" && face.svg.scale !== "1") return `${face.label} icon scale ${face.svg.scale}`
  return ""
}

const jumped = (frames: readonly Frame[], phone: boolean): string => {
  const at = new Map<number, string>()
  for (const frame of frames)
    for (const face of frame.faces) {
      const left = phone ? face.x : face.sx
      const top = phone ? face.y : face.sy
      const box = `${left},${top},${face.w},${face.h}`
      const known = at.get(face.id)
      if (known === undefined) at.set(face.id, box)
      else if (known !== box) return `#${face.id} ${face.label} jumped from ${known} to ${box}`
    }
  return ""
}

const mountIndex = (frames: readonly Frame[]): number => {
  if (!frames.length) return -1
  if (!frames[0].faces.length) return frames.findIndex((frame) => frame.faces.length > 0)
  const old = new Set(frames[0].faces.map((face) => face.id))
  return frames.findIndex((frame) => frame.faces.some((face) => !old.has(face.id)))
}

async function watchStill(page: Page, where: string, name: string, act: () => Promise<void>): Promise<void> {
  await page.evaluate(() => {
    window.sendWatch.frames.length = 0
  })
  await act()
  await page
    .waitForFunction(() => window.sendWatch.frames.length >= 10, undefined, { timeout: STEP_MS })
    .catch(() => {})
  const frames = await page.evaluate(() => window.sendWatch.frames)
  const moves = frames.flatMap((frame) => frame.faces.map(moving)).filter(Boolean)
  check(where, `${name}: the send button stays still`, frames.length >= 10 && moves.length === 0, moves[0] ?? "")
}

async function watchSwitch(
  page: Page,
  where: string,
  name: string,
  act: () => Promise<void>,
  want: boolean,
): Promise<void> {
  await page.evaluate(() => {
    window.sendWatch.frames.length = 0
  })
  await act()
  const done = await page
    .waitForFunction(
      (need) => {
        const seen = window.sendWatch.frames
        if (seen.length < 6) return false
        return seen.slice(-6).every((frame) => (frame.faces.length > 0) === need)
      },
      want,
      { timeout: STEP_MS },
    )
    .then(
      () => true,
      () => false,
    )
  check(where, `${name} settles on ${want ? "a composer" : "a page without one"}`, done)
  if (!done || !want) return
  const frames = await page.evaluate(() => window.sendWatch.frames)
  const first = mountIndex(frames)
  if (first < 0) return check(where, `${name} shows a send button`, false)
  const shown = frames.slice(first)
  const opening = shown[0].faces.map(moving).filter(Boolean).join("; ")
  const ever = shown.flatMap((frame) => frame.faces.map(moving)).filter(Boolean)[0] ?? ""
  const slid = jumped(shown, where === "phone")
  check(where, `${name}: the send button is final on its first frame`, opening === "", opening)
  check(where, `${name}: the send icon never pops in`, ever === "", ever)
  check(where, `${name}: the send button does not move`, slid === "", slid)
}

async function desktop(): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.addInitScript(record)
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  const where = "desktop"
  const go = (name: string) => () => click(page, name)
  await watchSwitch(page, where, "list to a bot chat", go("Alfred"), true)
  await watchSwitch(page, where, "bot to group chat", go("Release planning"), true)
  await watchSwitch(page, where, "group chat to bot", go("Alfred"), true)
  await watchSwitch(page, where, "bot to a session terminal", go("Fix flaky refund webhook test"), false)
  await watchSwitch(page, where, "terminal to the session Chat", go("Chat"), true)
  await watchSwitch(page, where, "Chat to Kanban", go("Kanban"), false)
  await watchSwitch(page, where, "Kanban to a session Chat", go("Fix flaky refund webhook test"), true)
  await watchStill(page, where, "Chat to Settings", go("Settings"))
  await watchStill(page, where, "Settings back to the chat", async () => {
    await page.keyboard.press("Escape")
  })
  await watchSwitch(page, where, "chat to a bot chat", go("Alfred"), true)

  await watchSwitch(page, where, "bot to group chat for typing", go("Release planning"), true)
  const field = page.locator("[data-group-chat] [data-bot] textarea").filter({ visible: true }).first()
  const send = page.locator(`form[data-composer] button[type="submit"]`).filter({ visible: true }).first()
  await page.evaluate(() => {
    window.sendWatch.frames.length = 0
  })
  await field.fill("a")
  await page
    .waitForFunction(() => window.sendWatch.frames.length >= 6, undefined, { timeout: STEP_MS })
    .catch(() => {})
  const typed = (await page.evaluate(() => window.sendWatch.frames)).flatMap((frame) => frame.faces.map(moving)).filter(Boolean)[0] ?? ""
  check(where, "typing turns the send button ready without a pop", typed === "", typed)

  await page.evaluate(() => {
    window.sendWatch.frames.length = 0
  })
  await send.click()
  const spun = await page
    .waitForFunction(
      () => {
        const seen = window.sendWatch.frames
        let dots = false
        for (const frame of seen) {
          const face = frame.faces[0]
          if (!face) continue
          if (!face.svg) dots = true
          else if (dots) return true
        }
        return false
      },
      undefined,
      { timeout: STEP_MS },
    )
    .then(
      () => true,
      () => false,
    )
  check(where, "sending shows the busy button and returns to send", spun)
  let dots = false
  let swapped = false
  for (const frame of await page.evaluate(() => window.sendWatch.frames)) {
    const face = frame.faces[0]
    if (!face) continue
    if (!face.svg) {
      dots = true
      continue
    }
    if (dots) {
      swapped = face.svg.animations.includes("pop-in") || face.svg.opacity < 1
      break
    }
  }
  check(where, "send to busy and back still plays the swap pop", swapped)
  await context.close()
}

async function phone(): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.addInitScript(record)
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  const where = "phone"
  const press = (name: string) => () =>
    page
      .getByRole("button", { name, exact: false })
      .filter({ visible: true })
      .first()
      .tap()
  await watchSwitch(page, where, "list to a bot chat", press("Alfred"), true)
  await watchSwitch(page, where, "bot chat back to the list", press("Sessions"), false)
  await watchSwitch(page, where, "list to a group chat", press("Release planning"), true)
  await watchSwitch(page, where, "group chat back to the list", press("Back to the list"), false)
  await watchSwitch(page, where, "list to the bot chat again", press("Alfred"), true)
  await context.close()
}

try {
  await desktop()
  await phone()
} finally {
  await browser.close()
  site.close()
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
