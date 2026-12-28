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

export interface Capture {
  readonly shot: (box: Box, name: string) => Promise<File>
  readonly settled: () => Promise<void>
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
  return {
    stop,
    settled: () =>
      new Promise((done) => {
        let over = false
        const end = () => {
          over = true
          clearTimeout(most)
          clearTimeout(quiet)
          done()
        }
        const most = setTimeout(end, MOVING_PICTURE_MS)
        let quiet = setTimeout(end, NEW_PICTURE_MS)
        const next = () => {
          if (over) return
          clearTimeout(quiet)
          quiet = setTimeout(end, SAME_PICTURE_MS)
          video.requestVideoFrameCallback?.(next)
        }
        video.requestVideoFrameCallback?.(next)
      }),
    shot: async (box, name) => {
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
    },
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
