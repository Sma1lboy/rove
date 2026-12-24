const GLIDE_MS = 450
const EASE = "cubic-bezier(0.2, 0, 0, 1)"
const WORDMARK_WAIT_MS = 3000

function shownWordmark(): HTMLElement | null {
  const el = document.querySelector<HTMLElement>("[data-wordmark]")
  const box = el?.getBoundingClientRect()
  return el && box && box.width > 0 && box.height > 0 ? el : null
}

export function handOff(): void {
  const logo = document.getElementById("relay-logo")
  if (!logo) return
  logo.dataset.still = ""
  const from = logo.getBoundingClientRect()
  const overlay = document.createElement("div")
  overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none"
  const ground = document.createElement("div")
  ground.style.cssText = "position:absolute;inset:0;background:var(--rs-paper)"
  logo.style.cssText = `position:fixed;margin:0;left:${from.left}px;top:${from.top}px;transform-origin:0 0`
  overlay.append(ground, logo)
  document.body.append(overlay)
  const started = performance.now()
  const settle = () => {
    const target = document.fonts.status === "loaded" ? shownWordmark() : null
    const none = document.querySelector("[data-no-wordmark]") !== null
    if (!target && !none && performance.now() - started < WORDMARK_WAIT_MS) {
      requestAnimationFrame(settle)
      return
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    const timing = { duration: GLIDE_MS, easing: EASE, fill: "forwards" as const }
    if (target && !still) {
      const to = target.getBoundingClientRect()
      const scale = to.width / from.width
      const dx = to.left + to.width / 2 - from.left - (from.width * scale) / 2
      const dy = to.top + to.height / 2 - from.top - (from.height * scale) / 2
      target.style.visibility = "hidden"
      logo.animate({ transform: ["none", `translate(${dx}px, ${dy}px) scale(${scale})`] }, timing)
      ground.animate({ opacity: [1, 0] }, timing).finished.then(() => {
        target.style.visibility = ""
        overlay.remove()
      })
    } else {
      overlay.animate({ opacity: [1, 0] }, { ...timing, duration: 300 }).finished.then(() => overlay.remove())
    }
  }
  requestAnimationFrame(settle)
}
