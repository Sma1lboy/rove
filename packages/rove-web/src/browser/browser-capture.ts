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

type Box = Size & { readonly left: number; readonly top: number }

const NEW_PICTURE_MS = 300
const SAME_PICTURE_MS = 150
const MOVING_PICTURE_MS = 1500
const LATE_PICTURE_MS = 4000
const LOOK_MS = 50
const THUMB = 96
const OTHER_PICTURE = 0.5

export function otherPicture(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let off = 0
  for (let i = 0; i < a.length; i++) off += Math.abs((a[i] ?? 0) - (b[i] ?? 0))
  return off / a.length > OTHER_PICTURE
}

export interface Cut {
  readonly top: number
  readonly bottom: number
  readonly from: number
  readonly to: number
}

export const cutOf = (box: Box, cut: Cut): Box => ({
  left: box.left + box.width * cut.from,
  top: box.top + box.height * cut.top,
  width: box.width * (cut.to - cut.from),
  height: box.height * (cut.bottom - cut.top),
})

export async function pngOf(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"))
  if (!blob) throw new Error("empty capture")
  return new File([blob], name, { type: "image/png" })
}

export interface Capture {
  readonly grab: (box: Box, cut?: Cut) => HTMLCanvasElement
  readonly shot: (box: Box, name: string) => Promise<File>
  readonly settled: (box: Box) => Promise<boolean>
  readonly stop: () => void
}

export async function openCapture(): Promise<Capture> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "browser" },
    preferCurrentTab: true,
    selfBrowserSurface: "include",
  } as DisplayMediaStreamOptions)
  const stop = () => {
    for (const track of stream.getTracks()) track.stop()
  }
  const video = document.createElement("video")
  try {
    video.muted = true
    video.srcObject = stream
    await video.play()
  } catch (err) {
    stop()
    throw err
  }
  const cropOf = (box: Box) => {
    const frame = { width: video.videoWidth, height: video.videoHeight }
    const page = pageIn(stream.getVideoTracks()[0]?.getSettings().displaySurface, frame, window)
    return cropRect(
      { left: box.left + page.left, top: box.top + page.top, width: box.width, height: box.height },
      page,
      frame,
    )
  }
  const small = document.createElement("canvas")
  small.width = THUMB
  small.height = THUMB
  const thumb = ({ x, y, width, height }: Crop) => {
    const ctx = small.getContext("2d", { willReadFrequently: true })
    ctx?.drawImage(video, x, y, width, height, 0, 0, THUMB, THUMB)
    return ctx?.getImageData(0, 0, THUMB, THUMB).data
  }
  let last: Uint8ClampedArray | undefined
  const moved = async (box: Box) => {
    for (const end = performance.now() + LATE_PICTURE_MS; performance.now() < end; ) {
      const now = thumb(cropOf(box))
      if (!last || !now || otherPicture(last, now)) return true
      await new Promise((next) => setTimeout(next, LOOK_MS))
    }
    return false
  }
  const grab = (box: Box, cut?: Cut) => {
    const crop = cropOf(cut ? cutOf(box, cut) : box)
    const canvas = document.createElement("canvas")
    canvas.width = crop.width
    canvas.height = crop.height
    canvas
      .getContext("2d", { willReadFrequently: true })
      ?.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
    last = thumb(cropOf(box))
    return canvas
  }
  return {
    stop,
    settled: async (box) => {
      const first = !last
      if (!(await moved(box))) return false
      let held = thumb(cropOf(box))
      let since = performance.now()
      for (const end = since + MOVING_PICTURE_MS; performance.now() < end; ) {
        if (performance.now() - since >= (first ? NEW_PICTURE_MS : SAME_PICTURE_MS)) break
        await new Promise((next) => setTimeout(next, LOOK_MS))
        const now = thumb(cropOf(box))
        if (!held || !now || !otherPicture(held, now)) continue
        held = now
        since = performance.now()
      }
      return true
    },
    grab,
    shot: (box, name) => pngOf(grab(box), name),
  }
}

export async function captureBox(box: Box, name: string): Promise<File> {
  const capture = await openCapture()
  try {
    return await capture.shot(box, name)
  } finally {
    capture.stop()
  }
}
