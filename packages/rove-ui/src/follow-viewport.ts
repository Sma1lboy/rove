export function followVisualViewport(): void {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  const KEYBOARD_PX = 120
  const TAP_MS = 150
  const touch = window.matchMedia("(pointer: coarse)")
  let tallest = 0
  let width = 0
  const typing = () => {
    const el = document.activeElement
    return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
  }
  const sync = () => {
    const visible = Math.round(vv.height)
    const offsetTop = Math.max(0, Math.round(vv.offsetTop))
    if (window.innerWidth !== width) {
      width = window.innerWidth
      tallest = 0
    }
    if (!typing()) tallest = 0
    tallest = touch.matches ? Math.max(tallest, visible, window.innerHeight) : window.innerHeight
    const keyboard = tallest - visible > KEYBOARD_PX
    const moved = keyboard !== root.hasAttribute("data-keyboard")
    const dialog = moved ? document.querySelector<HTMLElement>(".overlay:not(.is-leaving) .dialog") : null
    const from = dialog?.getBoundingClientRect().top
    root.style.setProperty("--vvh", `${visible}px`)
    root.style.setProperty("--vvt", `${offsetTop}px`)
    root.toggleAttribute("data-keyboard", keyboard)
    if (dialog && from !== undefined && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const dy = from - dialog.getBoundingClientRect().top
      if (dy)
        dialog.animate({ translate: [`0 ${dy}px`, "0 0"] }, { duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)" })
    }
    if (keyboard && dialog?.contains(document.activeElement))
      document.activeElement?.scrollIntoView({ block: "nearest" })
    if (vv.scale === 1 && window.scrollY !== 0) window.scrollTo(0, 0)
  }
  const focusMoved = () => {
    if (typing()) sync()
    else setTimeout(sync, TAP_MS)
  }
  vv.addEventListener("resize", sync)
  vv.addEventListener("scroll", sync)
  window.addEventListener("scroll", sync, { passive: true })
  document.addEventListener("focusin", focusMoved)
  document.addEventListener("focusout", focusMoved)
  sync()
}
