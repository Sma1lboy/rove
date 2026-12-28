;(() => {
  const host = window.__roveHost
  if (!host || window.__roveEdges) return
  window.__roveEdges = true

  const AGAIN_MS = 50
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const ink = canvas.getContext("2d", { willReadFrequently: true })
  const wide = (el) => el.getBoundingClientRect().width >= innerWidth - 1
  const covers = (el) => getComputedStyle(el).position === "fixed" && el.getBoundingClientRect().height >= innerHeight - 1
  const under = (y) => document.elementsFromPoint(innerWidth / 2, y).filter((el) => wide(el) && !el.closest(".is-leaving"))
  const drawn = (layers) => {
    ink.clearRect(0, 0, 1, 1)
    for (const el of layers.reverse()) {
      ink.fillStyle = getComputedStyle(el).backgroundColor
      ink.fillRect(0, 0, 1, 1)
    }
    const [r, g, b] = ink.getImageData(0, 0, 1, 1).data
    return `rgb(${r}, ${g}, ${b})`
  }

  let told = ""
  let waiting = 0
  const look = () => {
    waiting = 0
    const top = under(1)
    const now = top.some(covers) ? `${drawn(top)}|${drawn(under(innerHeight - 1))}` : ""
    if (now !== told) host.tell("edges", (told = now))
  }
  const soon = () => {
    waiting ||= setTimeout(look, AGAIN_MS)
  }
  new MutationObserver(() => {
    if (waiting) return
    requestAnimationFrame(look)
    soon()
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "class", "style"] })
  for (const type of ["animationend", "transitionend", "resize"]) addEventListener(type, soon, true)
})()
