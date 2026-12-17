interface Size {
  readonly width: number
  readonly height: number
}

export interface Crop extends Size {
  readonly x: number
  readonly y: number
}

export function cropRect(box: Size & { left: number; top: number }, viewport: Size, frame: Size): Crop {
  const sx = frame.width / viewport.width
  const sy = frame.height / viewport.height
  const x = Math.min(frame.width, Math.max(0, Math.round(box.left * sx)))
  const y = Math.min(frame.height, Math.max(0, Math.round(box.top * sy)))
  return {
    x,
    y,
    width: Math.min(frame.width - x, Math.round(box.width * sx)),
    height: Math.min(frame.height - y, Math.round(box.height * sy)),
  }
}

export interface Win {
  readonly innerWidth: number
  readonly innerHeight: number
  readonly outerWidth: number
  readonly outerHeight: number
  readonly screenX: number
  readonly screenY: number
  readonly screen: Size
}

export function pageIn(surface: string | undefined, frame: Size, w: Win): Size & { left: number; top: number } {
  const page = { left: 0, top: 0, width: w.innerWidth, height: w.innerHeight }
  const bars = { left: (w.outerWidth - w.innerWidth) / 2, top: w.outerHeight - w.innerHeight }
  const win = { ...bars, width: w.outerWidth, height: w.outerHeight }
  const screen = { left: w.screenX + bars.left, top: w.screenY + bars.top, ...w.screen }
  const named = { browser: page, window: win, monitor: screen }[surface ?? ""]
  if (named) return named
  const off = (s: Size) => Math.abs(s.width / s.height - frame.width / frame.height)
  return [page, win, screen].reduce((a, b) => (off(b) < off(a) ? b : a))
}

export function canCapture(): boolean {
  return typeof navigator.mediaDevices?.getDisplayMedia === "function"
}

export function captureElement(el: HTMLElement, name: string): Promise<File> {
  return captureBox(el.getBoundingClientRect(), name)
}

export async function captureBox(box: Size & { left: number; top: number }, name: string): Promise<File> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "browser" },
    preferCurrentTab: true,
    selfBrowserSurface: "include",
  } as DisplayMediaStreamOptions)
  try {
    const video = document.createElement("video")
    video.muted = true
    video.srcObject = stream
    await video.play()
    const frame = { width: video.videoWidth, height: video.videoHeight }
    const page = pageIn(stream.getVideoTracks()[0]?.getSettings().displaySurface, frame, window)
    const crop = cropRect(
      { left: box.left + page.left, top: box.top + page.top, width: box.width, height: box.height },
      page,
      frame,
    )
    const canvas = document.createElement("canvas")
    canvas.width = crop.width
    canvas.height = crop.height
    canvas.getContext("2d")?.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"))
    if (!blob) throw new Error("empty capture")
    return new File([blob], name, { type: "image/png" })
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }
}

export async function captureBackdropWithMarks(
  backdropDataUrl: string,
  svg: SVGSVGElement | null,
  name: string,
): Promise<File> {
  const img = new Image()
  img.src = backdropDataUrl
  await img.decode()
  const canvas = document.createElement("canvas")
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("canvas unavailable")
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  if (svg) {
    const rect = svg.getBoundingClientRect()
    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg")
    clone.setAttribute("width", String(rect.width || canvas.width))
    clone.setAttribute("height", String(rect.height || canvas.height))
    const color = getComputedStyle(svg).stroke || "#e5734a"
    clone.setAttribute("stroke", color)
    clone.setAttribute("fill", "none")
    clone.setAttribute("stroke-width", "2.5")
    clone.setAttribute("stroke-linecap", "round")
    clone.setAttribute("stroke-linejoin", "round")
    const originalTexts = svg.querySelectorAll("text")
    const clonedTexts = clone.querySelectorAll("text")
    for (let i = 0; i < clonedTexts.length; i++) {
      const node = clonedTexts[i]
      const orig = originalTexts[i]
      if (!node) continue
      const cs = orig ? getComputedStyle(orig) : null
      node.setAttribute("fill", cs?.fill && cs.fill !== "none" ? cs.fill : color)
      node.setAttribute("stroke", "none")
      node.setAttribute("font-family", cs?.fontFamily || "ui-monospace, monospace")
      node.setAttribute("font-size", cs?.fontSize || "13px")
      node.setAttribute("font-weight", cs?.fontWeight || "600")
    }
    const blobUrl = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }),
    )
    try {
      const overlay = new Image()
      overlay.src = blobUrl
      await overlay.decode()
      ctx.drawImage(overlay, 0, 0, canvas.width, canvas.height)
    } finally {
      URL.revokeObjectURL(blobUrl)
    }
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"))
  if (!blob) throw new Error("empty capture")
  return new File([blob], name, { type: "image/png" })
}
