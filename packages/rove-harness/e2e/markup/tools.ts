import type { Frame, Page } from "@playwright/test"

interface Spot {
  readonly kind: string
  readonly text: string
  readonly hidden: boolean
  readonly left: number
  readonly top: number
  readonly bottom: number
}

const spotsIn = () => {
  const all: { kind: string; text: string; hidden: boolean; left: number; top: number; bottom: number }[] = []
  for (const host of document.querySelectorAll("[data-rove-marks]"))
    for (const svg of (Reflect.get(window, "__roveRoots") as WeakMap<Element, ShadowRoot>).get(host)?.querySelectorAll<SVGElement>("svg") ?? []) {
      const { left, top, bottom } = svg.firstElementChild!.getBoundingClientRect()
      all.push({ kind: svg.firstElementChild!.tagName, text: svg.textContent ?? "", hidden: svg.style.visibility === "hidden", left, top, bottom })
    }
  return all
}

export const keepShadows = () => {
  const real = Element.prototype.attachShadow
  const roots = new WeakMap<Element, ShadowRoot>()
  Reflect.set(window, "__roveRoots", roots)
  Element.prototype.attachShadow = function (init) {
    const root = real.call(this, init)
    roots.set(this, root)
    return root
  }
}

export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()

export interface Marked {
  readonly page: Page
  readonly bar: Page
  readonly frame: () => Promise<Frame>
  readonly box: () => Promise<{ x: number; y: number; width: number; height: number }>
}

export function tools({ page, bar, frame, box }: Marked) {
  const spots = async () => (await frame()).evaluate(spotsIn)
  const until = async (what: string, ok: () => Promise<boolean>, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(50)) if (await ok().catch(() => false)) return true
    console.log(`  never: ${what}`)
    return false
  }
  const top = async (sel = "") => (await frame()).evaluate((s) => Math.round((s ? document.querySelector(s) : document.scrollingElement)!.scrollTop), sel)
  const rest = async (sel = "") => {
    let was = -1
    for (let i = 0; i < 60; i++) {
      const now = await top(sel)
      if (now === was) return now
      was = now
      await page.waitForTimeout(120)
    }
    return was
  }
  const rect = async (sel: string) =>
    (await frame()).evaluate((s) => {
      const { left, top, width, height } = document.querySelector(s)!.getBoundingClientRect()
      return { left, top, width, height }
    }, sel)
  const middle = async (sel: string, up = 0.5) => {
    const [b, r] = [await box(), await rect(sel)]
    return [b.x + r.left + Math.min(r.width, 300) / 2, b.y + r.top + r.height * up] as const
  }
  const drag = async (points: readonly (readonly [number, number])[], slow = 0) => {
    await page.mouse.move(...points[0]!)
    await page.mouse.down()
    for (const point of points.slice(1)) {
      await page.mouse.move(...point, { steps: 2 })
      if (slow) await page.waitForTimeout(slow)
    }
    await page.mouse.up()
  }
  const circle = async (sel: string, [rx, ry] = [150, 24], slow = 0) => {
    const [x, y] = await middle(sel)
    await drag(Array.from({ length: 25 }, (_, i) => [x + rx * Math.cos((i / 24) * 6.4 - 2), y + ry * Math.sin((i / 24) * 6.4 - 2)] as const), slow)
  }
  const off = async (n: number, sel: string) => {
    const [spot, r] = [(await spots())[n]!, await rect(sel)]
    return [Math.round(spot.left - r.left), Math.round(spot.top - r.top)] as const
  }
  const near = (a: readonly number[], b: readonly number[]) => a.every((n, i) => Math.abs(n - b[i]!) <= 1)
  const use = async (name: string) => {
    await button(bar, name).click()
    await page.waitForTimeout(200)
  }
  const begin = async () => {
    const mark = button(bar, "Mark up this page")
    const more = button(bar, "More tools")
    await mark.or(more).first().waitFor()
    if (await mark.isVisible()) await mark.click()
    else {
      await more.click()
      await bar.getByRole("menuitem", { name: "Mark up this page", exact: true }).click()
    }
    return until("the page takes marks", async () => (await frame()).evaluate(() => document.querySelectorAll("[data-rove-marks]").length === 2))
  }
  return { frame, box, spots, until, top, rest, rect, middle, drag, circle, off, near, use, begin }
}
