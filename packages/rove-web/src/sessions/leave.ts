import { turnRound } from "@sma1lboy/rove-ui/motion.tsx"
import { hud } from "../keys/prefix-state.ts"
import { uaBackActive } from "../shell/back/layers.ts"
import { LEAVE_MS, dialog, menu, reducedMotion } from "../ui.ts"

function leaveCopies(selector: string): void {
  if (reducedMotion() || uaBackActive()) return
  for (const el of document.querySelectorAll<HTMLElement>(`${selector}:not(.is-leaving)`)) {
    const ghost = el.cloneNode(true) as HTMLElement
    ghost.classList.add("is-leaving")
    ghost.inert = true
    ghost.setAttribute("aria-hidden", "true")
    if (el.matches(".prefix-guide")) {
      const { left, top, width, height } = el.getBoundingClientRect()
      Object.assign(ghost.style, {
        position: "fixed",
        margin: "0",
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
      })
    }
    document.body.append(ghost)
    turnRound(ghost, el)
    const from = el.querySelectorAll<HTMLElement>("*")
    const to = ghost.querySelectorAll<HTMLElement>("*")
    from.forEach((node, i) => {
      const copy = to[i]
      if (el.matches(".menu") && node.getAnimations().length) copy.style.opacity = getComputedStyle(node).opacity
      if (node.scrollTop) copy.scrollTop = node.scrollTop
      if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
        ;(copy as HTMLInputElement | HTMLTextAreaElement).value = node.value
      }
    })
    window.setTimeout(() => ghost.remove(), LEAVE_MS + 60)
  }
}

function dropGhosts(selector: string): void {
  for (const el of document.querySelectorAll(`${selector}.is-leaving`)) el.remove()
}

function finishScrimFade(): void {
  for (const el of document.querySelectorAll<HTMLElement>(".overlay:not(.is-leaving)")) {
    for (const a of el.getAnimations()) if (a instanceof CSSAnimation && a.animationName === "fade-in") a.finish()
  }
}

export function watchLeaving(): void {
  let lastDialog = dialog.get()
  let closedAt = Number.NEGATIVE_INFINITY
  dialog.subscribe(() => {
    const next = dialog.get()
    if (next === null && lastDialog !== null) {
      closedAt = performance.now()
      leaveCopies(".overlay")
    } else if (next !== null) {
      const swap = lastDialog !== null || performance.now() - closedAt < LEAVE_MS
      dropGhosts(".overlay")
      if (swap) requestAnimationFrame(finishScrimFade)
    }
    lastDialog = next
  })
  let lastMenu = menu.get()
  menu.subscribe(() => {
    const next = menu.get()
    if (next === null && lastMenu !== null) leaveCopies(".menu")
    else if (next !== null) dropGhosts(".menu")
    lastMenu = next
  })
  let lastGuide = hud.get().guide
  hud.subscribe(() => {
    const next = hud.get().guide
    if (next === null && lastGuide !== null) leaveCopies(".prefix-guide")
    else if (next !== null) dropGhosts(".prefix-guide")
    lastGuide = next
  })
}
