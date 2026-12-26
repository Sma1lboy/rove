import { reducedMotion } from "../../ui.ts"

const box = (): HTMLElement | null => document.querySelector("[data-bot] [data-tp-part='composer']")
const EASE = { duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)" }

export const composerFoot = (): number | undefined => box()?.getBoundingClientRect().bottom

export function settleComposer(from: number | undefined): void {
  if (from === undefined || reducedMotion()) return
  let tries = 0
  const place = (): void => {
    const el = box()
    if (!el) {
      if (++tries < 10) requestAnimationFrame(place)
      return
    }
    const by = from - el.getBoundingClientRect().bottom
    if (Math.abs(by) > 1 && Math.abs(by) < 120)
      el.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], EASE)
  }
  requestAnimationFrame(place)
}
