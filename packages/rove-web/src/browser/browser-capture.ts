import { t } from "../i18n/index.ts"
import { CAPTURE_BEACON, CAPTURE_VIDEO } from "../ui/shell/panel.ts"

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

const START_MS = 2000
const START_TRIES = 4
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

type Seen = Uint8ClampedArray | undefined

export interface Capture {
  readonly grab: (box: Box, cut?: Cut) => HTMLCanvasElement | Promise<HTMLCanvasElement>
  readonly look: (box: Box) => Promise<void>
  readonly settled: (box: Box, moves: boolean) => Promise<boolean>
  readonly stop: () => void
}

function thumber() {
  const small = document.createElement("canvas")
  small.width = THUMB
  small.height = THUMB
  return (from: CanvasImageSource, { x, y, width, height }: Crop): Seen => {
    const ctx = small.getContext("2d", { willReadFrequently: true })
    ctx?.drawImage(from, x, y, width, height, 0, 0, THUMB, THUMB)
    return ctx?.getImageData(0, 0, THUMB, THUMB).data
  }
}

export function watch(see: (box: Box) => Seen | Promise<Seen>, hold: (first: boolean) => number) {
  let last: Seen
  let taken = false
  const moved = async (box: Box) => {
    for (const end = performance.now() + LATE_PICTURE_MS; performance.now() < end; ) {
      const now = await see(box)
      if (!last || !now || otherPicture(last, now)) return true
      await new Promise((next) => setTimeout(next, LOOK_MS))
    }
    return false
  }
  return {
    look: async (box: Box) => {
      last = await see(box)
    },
    took: (seen: Seen) => {
      last = seen ?? last
      taken = true
    },
    settled: async (box: Box, moves: boolean) => {
      if (moves && !(await moved(box))) return false
      const need = hold(!taken)
      if (need <= 0) return true
      let held = await see(box)
      let since = performance.now()
      for (const end = since + MOVING_PICTURE_MS; performance.now() < end && performance.now() - since < need; ) {
        await new Promise((next) => setTimeout(next, LOOK_MS))
        const now = await see(box)
        if (!held || !now || !otherPicture(held, now)) continue
        held = now
        since = performance.now()
      }
      return true
    },
  }
}

async function start(video: HTMLVideoElement, stream: MediaStream): Promise<void> {
  for (let tries = 0; tries < START_TRIES; tries++) {
    video.srcObject = stream
    const late = new Promise<false>((done) => setTimeout(done, START_MS, false))
    if (await Promise.race([video.play().then(() => true), late])) return
    video.srcObject = null
  }
  throw new Error(t("browser.captureStuck"))
}

const HELD_MS = 5 * 60_000
const BEACON_MS = 2500

let held: { readonly stream: MediaStream; readonly video: HTMLVideoElement } | null = null
let letGo: ReturnType<typeof setTimeout> | undefined

export function endCapture(): void {
  clearTimeout(letGo)
  for (const track of held?.stream.getTracks() ?? []) track.stop()
  held?.video.remove()
  held = null
}

const isLive = () => held?.stream.getVideoTracks()[0]?.readyState === "live"

const cropIn = (stream: MediaStream, video: HTMLVideoElement, box: Box): Crop => {
  const frame = { width: video.videoWidth, height: video.videoHeight }
  const page = pageIn(stream.getVideoTracks()[0]?.getSettings().displaySurface, frame, window)
  return cropRect(
    { left: box.left + page.left, top: box.top + page.top, width: box.width, height: box.height },
    page,
    frame,
  )
}

const BEACONS = [
  [255, 0, 255],
  [0, 255, 0],
] as const
let beacons = 0

async function showsNow({ stream, video }: NonNullable<typeof held>): Promise<boolean> {
  const color = BEACONS[beacons++ % 2] ?? BEACONS[0]
  const beacon = document.createElement("div")
  beacon.className = CAPTURE_BEACON
  beacon.style.backgroundColor = `rgb(${color.join()})`
  const thumb = thumber()
  const end = performance.now() + BEACON_MS
  const until = async (lit: boolean) => {
    while (performance.now() < end && isLive()) {
      const seen = thumb(video, cropIn(stream, video, { left: 4, top: 4, width: 8, height: 8 }))
      const middle = (THUMB * THUMB + THUMB) * 2
      if (color.every((n, i) => Math.abs((seen?.[middle + i] ?? 128) - n) < 90) === lit) return true
      await new Promise((next) => setTimeout(next, LOOK_MS))
    }
    return false
  }
  document.body.append(beacon)
  try {
    if (!(await until(true))) return false
  } finally {
    beacon.remove()
  }
  return until(false)
}

async function sharedScreen() {
  clearTimeout(letGo)
  if (held && isLive() && (await showsNow(held))) return held
  endCapture()
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "browser" },
    preferCurrentTab: true,
    selfBrowserSurface: "include",
  } as DisplayMediaStreamOptions)
  const video = document.createElement("video")
  held = { stream, video }
  try {
    video.muted = true
    video.playsInline = true
    video.className = CAPTURE_VIDEO
    document.body.append(video)
    await start(video, stream)
  } catch (err) {
    endCapture()
    throw err
  }
  return held
}

export async function openCapture(): Promise<Capture> {
  const { stream, video } = await sharedScreen()
  const stop = () => {
    if (!isLive()) return endCapture()
    clearTimeout(letGo)
    letGo = setTimeout(endCapture, HELD_MS)
  }
  const cropOf = (box: Box) => cropIn(stream, video, box)
  const thumb = thumber()
  const eye = watch(
    (box) => thumb(video, cropOf(box)),
    (first) => (first ? NEW_PICTURE_MS : SAME_PICTURE_MS),
  )
  const grab = (box: Box, cut?: Cut) => {
    const crop = cropOf(cut ? cutOf(box, cut) : box)
    const canvas = document.createElement("canvas")
    canvas.width = crop.width
    canvas.height = crop.height
    canvas
      .getContext("2d", { willReadFrequently: true })
      ?.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
    eye.took(thumb(video, cropOf(box)))
    return canvas
  }
  return { stop, look: eye.look, settled: eye.settled, grab }
}

export function snapCapture(snap: (part: Crop) => Promise<HTMLCanvasElement>): Capture {
  const thumb = thumber()
  let fresh: { readonly all: HTMLCanvasElement; readonly seen: Seen } | undefined
  const eye = watch(
    async (box) => {
      const all = await snap({ x: 0, y: 0, width: Math.round(box.width), height: Math.round(box.height) })
      fresh = { all, seen: thumb(all, { x: 0, y: 0, width: all.width, height: all.height }) }
      return fresh.seen
    },
    () => 0,
  )
  return {
    stop: () => {},
    look: async (box) => {
      await eye.look(box)
      fresh = undefined
    },
    settled: eye.settled,
    grab: async (box, cut = { top: 0, bottom: 1, from: 0, to: 1 }) => {
      const seen = fresh
      fresh = undefined
      eye.took(seen?.seen)
      const part = (wide: number, tall: number): Crop => ({
        x: Math.round(wide * cut.from),
        y: Math.round(tall * cut.top),
        width: Math.round(wide * (cut.to - cut.from)),
        height: Math.round(tall * (cut.bottom - cut.top)),
      })
      if (!seen) return snap(part(box.width, box.height))
      const { x, y, width, height } = part(seen.all.width, seen.all.height)
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      canvas
        .getContext("2d", { willReadFrequently: true })
        ?.drawImage(seen.all, x, y, width, height, 0, 0, width, height)
      return canvas
    },
  }
}

export async function captureBox(box: Box, name: string): Promise<File> {
  const capture = await openCapture()
  try {
    return await pngOf(await capture.grab(box), name)
  } finally {
    capture.stop()
  }
}
