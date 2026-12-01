
import { join } from "node:path"
import type { Page } from "@playwright/test"
import type { CastMarker } from "../../src/lib/cast.ts"

export type Cue = (label: string) => Promise<void>

export type Point = number | string | { readonly cue: string; readonly offset: number }

export type Segment = {
  readonly from: Point
  readonly to: Point
  readonly rate: number
}

export type TakeSession = {
  close(): Promise<void>
  reopen(): Promise<void>
}

export type ClipsOutput = {
  readonly cutFile: string
  readonly dir: string
  readonly fps: number
}

export type CellRegion = { readonly col0: number; readonly row0: number; readonly col1: number; readonly row1: number }

export type ColorProbe = {
  readonly label: string
  readonly at: Point
  readonly region: CellRegion
  readonly rgb: readonly [number, number, number]
  readonly tolerance: number
  readonly minPixels: number
}

export type Film = {
  readonly name: string
  readonly setup?: () => Promise<void>
  readonly ready?: string
  readonly take: (page: Page, cue: Cue, session: TakeSession) => Promise<void>
  readonly afterTake?: () => Promise<void> | void
  readonly viewport?: { readonly width: number; readonly height: number }
  readonly cut?: readonly Segment[]
  readonly out: {
    readonly mp4?: string
    readonly gif?: string
    readonly gifWidth?: number
    readonly clips?: ClipsOutput
  }
  readonly wallpaper?: string
  readonly renderScale?: number
  readonly colorProbes?: readonly ColorProbe[]
}

export const VIEWPORT = { width: 1280, height: 800 } as const
export const FPS = 24
export const FILMS_DIR = join(import.meta.dirname, "..", "films")

export function castPath(name: string): string {
  return join(FILMS_DIR, `${name}.cast.gz`)
}

export function pointTime(point: Point, markers: readonly CastMarker[]): number {
  if (typeof point === "number") return point
  const cue = typeof point === "string" ? point : point.cue
  const marker = markers.find((m) => m.label === cue)
  if (!marker) throw new Error(`cut references cue ${JSON.stringify(cue)}, which the take never recorded`)
  return marker.t + (typeof point === "string" ? 0 : point.offset)
}

export function frameTimes(cut: readonly Segment[], markers: readonly CastMarker[], fps: number): number[] {
  const at = (point: Point): number => pointTime(point, markers)
  const times: number[] = []
  for (const segment of cut) {
    const from = at(segment.from)
    const to = at(segment.to)
    if (to <= from || !(segment.rate > 0)) throw new Error(`segment ${JSON.stringify(segment)} is empty or runs backwards`)
    const frames = Math.round(((to - from) / segment.rate) * fps)
    for (let k = 0; k < frames; k += 1) times.push(from + (k * segment.rate) / fps)
  }
  return times
}
