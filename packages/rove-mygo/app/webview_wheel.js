// WebKit keeps every turn of the wheel over a web view, where a browser scrolls
// what is around a frame that has nothing left to scroll. This runs in each
// frame and passes such a turn outwards, up to the app.
(() => {
  const TURN = "rove:wheel"
  const HELD_MS = 150
  let scrolledAt = 0
  const canScroll = (from, dx, dy) => {
    for (let el = from; el; el = el.parentElement) {
      const style = getComputedStyle(el)
      const free = (overflow) => (el === document.scrollingElement ? overflow !== "hidden" : /auto|scroll/.test(overflow))
      const { scrollTop: top, scrollLeft: left } = el
      if (dy && free(style.overflowY) && (dy < 0 ? top > 0 : top + el.clientHeight < el.scrollHeight - 1)) return true
      if (dx && free(style.overflowX) && (dx < 0 ? left > 0 : left + el.clientWidth < el.scrollWidth - 1)) return true
    }
    return false
  }
  const turned = (from, dx, dy) => {
    const now = performance.now()
    if (canScroll(from, dx, dy)) scrolledAt = now
    else if (now - scrolledAt < HELD_MS) scrolledAt = now
    else if (parent === window) window.__rove?.wheel(dx, dy)
    else parent.postMessage({ [TURN]: [dx, dy] }, "*")
  }
  addEventListener(
    "wheel",
    (event) => {
      // Over a frame, the turn is that frame's to tell of.
      if (event.target.localName === "iframe" || event.defaultPrevented || event.ctrlKey) return
      turned(event.target, event.deltaX, event.deltaY)
    },
    { passive: true },
  )
  addEventListener("message", (event) => {
    const turn = event.data?.[TURN]
    if (!Array.isArray(turn)) return
    event.stopImmediatePropagation()
    const frame = [...document.querySelectorAll("iframe")].find((one) => one.contentWindow === event.source)
    if (frame) turned(frame, Number(turn[0]) || 0, Number(turn[1]) || 0)
  })
})()
