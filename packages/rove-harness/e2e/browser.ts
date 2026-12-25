import { type Page, chromium, webkit } from "@playwright/test"
import { skip } from "./steps.ts"

export const engine = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
export const isChromium = (page: Page): boolean => page.context().browser()?.browserType().name() === "chromium"

export function skipped(what: string, why: string): void {
  skip(`${what} (${why})`)
}

export function whereStopped(err: unknown): string {
  const lines = String(err).split("\n")
  const waiting = lines.find((line) => line.includes("waiting for"))
  return [lines[0], waiting?.trim()].filter(Boolean).join(" ")
}

export interface Finger {
  readonly x: number
  readonly y: number
  readonly id?: number
}
export type Touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", ...down: Finger[]) => Promise<void>

export async function touching(page: Page): Promise<Touch> {
  if (isChromium(page)) {
    const cdp = await page.context().newCDPSession(page)
    return async (type, ...down) => void (await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: down }))
  }
  const held = await page.evaluateHandle(() => new Map<number, { target: Element; clientX: number; clientY: number }>())
  return (type, ...down) =>
    held.evaluate(
      (held, { type, down }) => {
        const was = new Map(held)
        held.clear()
        for (const { x, y, id = 0 } of down) {
          const target = was.get(id)?.target ?? document.elementFromPoint(x, y) ?? document.body
          held.set(id, { target, clientX: x, clientY: y })
        }
        const list = (from: typeof held) =>
          [...from].map(([identifier, at]) => ({ identifier, ...at, pageX: at.clientX + scrollX, pageY: at.clientY + scrollY }))
        const touches = list(held)
        const lifts = type === "touchEnd" || type === "touchCancel"
        const changed = list(lifts ? was : held).filter(({ identifier, clientX, clientY }) => {
          if (lifts) return !held.has(identifier)
          const before = was.get(identifier)
          return type === "touchStart" ? !before : before?.clientX !== clientX || before?.clientY !== clientY
        })
        const pointer = { touchStart: "pointerdown", touchMove: "pointermove", touchEnd: "pointerup", touchCancel: "pointercancel" }[type]
        for (const { identifier, target, clientX, clientY } of changed) {
          const at = { clientX, clientY, pointerId: identifier + 100, pointerType: "touch", isPrimary: identifier === Math.min(...was.keys(), ...held.keys()) }
          target.dispatchEvent(new PointerEvent(pointer, { ...at, buttons: lifts ? 0 : 1, bubbles: true, cancelable: true, composed: true }))
        }
        for (const target of new Set(changed.map((one) => one.target))) {
          const event = new Event(type.toLowerCase(), { bubbles: true, cancelable: type !== "touchCancel", composed: true })
          target.dispatchEvent(
            Object.assign(event, {
              touches,
              targetTouches: touches.filter((one) => one.target === target),
              changedTouches: changed.filter((one) => one.target === target),
            }),
          )
        }
      },
      { type, down },
    )
}

export const flick = (page: Page, x: number, y: number): Promise<void> =>
  page.evaluate(
    ([clientX, clientY]) => {
      for (const type of ["mousemove", "mouseup"]) {
        const under = document.elementFromPoint(clientX, clientY) ?? document.body
        under.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true }))
      }
    },
    [x, y] as const,
  )
