const queue = []
const where = () => {
  const el = document.activeElement
  return el ? `${el.tagName}${el.getAttribute("aria-label") ? `:${el.getAttribute("aria-label")}` : ""}` : "none"
}
const say = (what) => {
  const text = document.body?.innerText ?? ""
  const line = /Reconnecting[^\n]*/.exec(text)?.[0] ?? "connected"
  queue.push(`${new Date().toISOString().slice(11, 23)} ${what} focus=${where()} hasFocus=${document.hasFocus()} link=${line} vv=${Math.round(visualViewport?.height ?? 0)}`)
}
for (const type of ["pointerdown", "pointerup", "pointercancel", "touchstart", "touchend", "touchcancel", "click", "contextmenu", "focusin", "focusout"])
  window.addEventListener(type, (e) => {
    const late = Math.round(performance.now() - e.timeStamp)
    say(`${type} on=${e.target?.tagName ?? "?"} late=${late}ms`)
    if (type === "click") setTimeout(() => say("after-click"), 0)
  }, true)
visualViewport?.addEventListener("resize", () => say("viewport"))
let was = performance.now()
let link = ""
setInterval(() => {
  const now = performance.now()
  if (now - was > 1200) say(`page-stood-still ${Math.round(now - was)}ms`)
  was = now
  const next = /Reconnecting[^\n]*/.exec(document.body?.innerText ?? "")?.[0] ?? "connected"
  if (next !== link) say(`link-was ${link || "unknown"}`)
  link = next
}, 200)
let busy = false
setInterval(async () => {
  if (busy || !queue.length) return
  busy = true
  const lines = queue.slice(0, 8)
  try {
    await fetch(`/__probe?${encodeURIComponent(lines.join("|"))}`, { cache: "no-store" })
    queue.splice(0, lines.length)
  } catch {}
  busy = false
}, 300)
say("page-open")
