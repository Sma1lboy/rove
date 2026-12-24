window.__roveFrames = (selector, moved, found) => {
  const frames = new Map()
  const SPOTS = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]
  const byId = (id) => [...frames].find(([, known]) => known.id === id)?.[0]
  let ids = 0
  let ticking = 0
  let scanning = 0
  const tick = () => {
    ticking = 0
    for (const [el, known] of frames) {
      if (!el.isConnected) {
        frames.delete(el)
        moved(el, known.id, null)
        continue
      }
      const r = el.getBoundingClientRect()
      const top = el.style.pointerEvents === "none" ? el.parentElement : el
      const shown =
        r.width > 0 && r.height > 0 &&
        SPOTS.every(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y) === top)
      const now = [el.getAttribute("src"), r.left, r.top, r.width, r.height, shown].join(" ")
      if (now === known.last) continue
      known.last = now
      moved(el, known.id, { x: r.left, y: r.top, width: r.width, height: r.height, shown })
    }
    if (frames.size > 0) ticking = requestAnimationFrame(tick)
  }
  const scan = () => {
    scanning = 0
    for (const el of document.querySelectorAll(selector)) {
      if (frames.has(el)) continue
      frames.set(el, { id: ++ids, last: "" })
      found?.(el, ids)
    }
    if (frames.size > 0 && !ticking) tick()
  }
  new MutationObserver(() => {
    scanning ||= requestAnimationFrame(scan)
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] })
  return {
    byId,
    still(id, jpeg) {
      const el = byId(id)
      if (el) el.style.background = `url(data:image/jpeg;base64,${jpeg}) 0 0 / 100% 100% no-repeat`
    },
  }
}
