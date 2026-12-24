;(() => {
  const say = (message) => webkit.messageHandlers.picture.postMessage(message)
  const SMALLEST = 64
  let held = null
  document.addEventListener(
    "touchstart",
    (e) => {
      const img = e.touches.length === 1 && e.target instanceof HTMLImageElement ? e.target : null
      const r = img?.getBoundingClientRect()
      const ours = img?.dataset.roveHeld !== undefined
      if (!img?.complete || r.width < SMALLEST || r.height < SMALLEST || (!ours && getComputedStyle(img).webkitTouchCallout === "none")) {
        if (held) say(null)
        held = null
        return
      }
      held = img
      img.dataset.roveHeld = ""
      img.style.webkitTouchCallout = "none"
      say({ x: r.left, y: r.top, width: r.width, height: r.height, radius: parseFloat(getComputedStyle(img).borderTopLeftRadius) || 0 })
    },
    { capture: true, passive: true },
  )
  const drawn = async (img) => {
    const canvas = document.createElement("canvas")
    const scale = Math.max(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight, 1))
    canvas.width = Math.round((img.naturalWidth || img.width) * scale)
    canvas.height = Math.round((img.naturalHeight || img.height) * scale)
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height)
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"))
  }
  window.__rovePicture = async () => {
    const img = held
    if (!img) return null
    const src = img.currentSrc || img.src
    const { of, read } = window.__roveBlobs
    const file = of(src) ?? (await fetch(src).then((r) => (r.ok ? r.blob() : null), () => null))
    if (!file) return { name: img.alt, url: src }
    const kept = file.type.includes("svg") ? ((await drawn(img).catch(() => null)) ?? file) : file
    return { name: img.alt, ...(await read(kept)) }
  }
})()
