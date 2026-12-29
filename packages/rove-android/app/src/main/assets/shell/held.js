;(() => {
  const host = window.__roveHost
  const files = window.__roveFiles
  if (!host || !files || window.__roveHeld) return

  const SMALLEST = 64
  const TWICE_MS = 1_000
  let link = null
  let ours = null
  let at = Number.NEGATIVE_INFINITY

  const pictureAt = (target) => {
    const inside = target instanceof HTMLImageElement ? [target] : [...(target.closest("button,a,figure")?.querySelectorAll("img") ?? [])]
    const [img] = inside
    if (inside.length !== 1 || !img.complete || !img.naturalWidth) return null
    const r = img.getBoundingClientRect()
    return r.width >= SMALLEST && r.height >= SMALLEST ? img : null
  }
  const linkAt = (target) => {
    const found = target.closest("a[href]")
    if (!found) return null
    if (["mailto:", "tel:"].includes(found.protocol)) return found
    return /^https?:$/.test(found.protocol) && found.origin !== location.origin ? found : null
  }

  const drawn = (img) => {
    const canvas = document.createElement("canvas")
    const scale = Math.max(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height)
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"))
  }
  const read = async (img) => {
    const src = img.currentSrc || img.src
    const file = files.of(src) ?? (await fetch(src).then((r) => (r.ok ? r.blob() : null), () => null))
    if (!file) return { url: src }
    const kept = file.type.includes("svg") ? ((await drawn(img).catch(() => null)) ?? file) : file
    return { type: kept.type, data: await files.bytes(kept) }
  }

  addEventListener(
    "contextmenu",
    (e) => {
      if (!(e.target instanceof Element)) return
      const again = performance.now() - at < TWICE_MS
      const img = pictureAt(e.target)
      const found = linkAt(e.target)
      if (!img && !found) return
      e.preventDefault()
      ours = e
      if (again) return
      at = performance.now()
      link = found
      host.tell("held", JSON.stringify({ link: found?.href ?? null, name: (img?.alt ?? "").replace(/^transcript-[0-9a-f]+\.\w+$/, ""), picture: img !== null }))
      if (img) void read(img).then((file) => host.tell("heldPicture", JSON.stringify(file)))
    },
    true,
  )
  addEventListener("dragstart", (e) => e.target instanceof Element && !e.target.closest("[draggable='true']") && e.preventDefault(), true)

  const quiet = (e) => e === ours && e.stopPropagation()
  const listen = () => document.documentElement.addEventListener("contextmenu", quiet, true)
  if (document.documentElement) listen()
  else document.addEventListener("DOMContentLoaded", listen, { once: true })

  window.__roveHeld = {
    open() {
      window.__roveBack.freshTouch()
      link?.click()
    },
  }
})()
