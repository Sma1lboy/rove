import { chromium } from "playwright-core"
import { atMost, launch, sleep } from "./app.ts"

export interface Side {
  ev(script: string): Promise<any>
  click(x: number, y: number, button?: "left" | "right"): Promise<unknown>
  press(key: string): Promise<unknown>
  type(text: string): Promise<unknown>
  move(x: number, y: number): Promise<unknown>
  down(x: number, y: number): Promise<unknown>
  up(x: number, y: number): Promise<unknown>
  shot(path: string): Promise<unknown>
  close(): Promise<void>
}

export async function browserSide(url: string): Promise<Side> {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  await page.goto(url)
  return {
    ev: (script) => page.evaluate(script),
    click: (x, y, button) => page.mouse.click(x, y, { button }),
    press: (key) => page.keyboard.press(key.replace("Cmd+", "Meta+")),
    type: (text) => page.keyboard.type(text),
    move: (x, y) => page.mouse.move(x, y),
    down: async (x, y) => {
      await page.mouse.move(x, y)
      await page.mouse.down()
    },
    up: async (x, y) => {
      await page.mouse.move(x, y)
      await page.mouse.up()
    },
    shot: (path) => page.screenshot({ path }),
    close: async () => void (await atMost(5000, browser.close())),
  }
}

export async function ourSide(url: string): Promise<Side> {
  const app = await launch({ ROVE_MYGO_URL: url })
  return {
    ev: app.ev,
    click: (x, y, button) => app.input({ type: "click", x, y, button }),
    press: (key) => app.press(key.replace(/^Arrow/, "")),
    type: app.type,
    move: (x, y) => app.input({ type: "pointerMove", x, y }),
    down: (x, y) => app.input({ type: "pointerDown", x, y }),
    up: (x, y) => app.input({ type: "pointerUp", x, y }),
    shot: app.shot,
    close: app.close,
  }
}

export const FOCUSED = `(() => {
  const el = document.activeElement
  if (!el) return "none"
  const name = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.textContent || ""
  return el.localName + " " + name.trim().replace(/\\d+/g, "").slice(0, 24)
})()`

export const settle = () => sleep(350)
