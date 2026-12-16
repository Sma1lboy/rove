import { type RefObject, useEffect, useRef, useState } from "react"
import { reducedMotion } from "../ui.ts"

export interface EyeCenter {
  readonly cx: number
  readonly cy: number
}

export interface EyeOffset {
  readonly x: number
  readonly y: number
}

export type EyePairGaze = readonly [EyeOffset, EyeOffset]

export interface EyeGazeBounds {
  readonly maxX: number
  readonly maxY: number
}

export interface EyeGazeSpec {
  readonly viewBoxSize: number
  readonly eyes: readonly [EyeCenter, EyeCenter]
  readonly bounds: EyeGazeBounds
}

export interface EyeGazeConfig {
  readonly saturationDistance: number
  readonly convergence: number
  readonly maxOffset: {
    readonly builtin: EyeGazeBounds
    readonly built: EyeGazeBounds
  }
}

export const EYE_GAZE_CONFIG: EyeGazeConfig = {
  saturationDistance: 240,
  convergence: 0.75,
  maxOffset: {
    builtin: { maxX: 2.0, maxY: 1.6 },
    built: { maxX: 3.4, maxY: 2.6 },
  },
}

export const ZERO_EYE_OFFSET: EyeOffset = { x: 0, y: 0 }
export const ZERO_EYE_PAIR: EyePairGaze = [ZERO_EYE_OFFSET, ZERO_EYE_OFFSET]

export function computeEyeOffset(
  eye: EyeOffset,
  pointer: EyeOffset,
  bounds: EyeGazeBounds,
  saturationDistance = EYE_GAZE_CONFIG.saturationDistance,
): EyeOffset {
  const dx = pointer.x - eye.x
  const dy = pointer.y - eye.y
  const denom = Math.hypot(dx, dy, saturationDistance)
  if (denom === 0) return ZERO_EYE_OFFSET
  return {
    x: (dx / denom) * bounds.maxX || 0,
    y: (dy / denom) * bounds.maxY || 0,
  }
}

export function computeEyePairGaze(
  rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  spec: EyeGazeSpec,
  pointer: EyeOffset,
  config: Pick<EyeGazeConfig, "saturationDistance" | "convergence"> = EYE_GAZE_CONFIG,
): EyePairGaze {
  if (rect.width <= 0 || rect.height <= 0 || spec.viewBoxSize <= 0) return ZERO_EYE_PAIR
  const sx = rect.width / spec.viewBoxSize
  const sy = rect.height / spec.viewBoxSize
  const left = { x: rect.left + spec.eyes[0].cx * sx, y: rect.top + spec.eyes[0].cy * sy }
  const right = { x: rect.left + spec.eyes[1].cx * sx, y: rect.top + spec.eyes[1].cy * sy }
  const midX = (left.x + right.x) / 2
  const midY = (left.y + right.y) / 2
  const c = config.convergence
  const originL = { x: midX + c * (left.x - midX), y: midY + c * (left.y - midY) }
  const originR = { x: midX + c * (right.x - midX), y: midY + c * (right.y - midY) }
  return [
    computeEyeOffset(originL, pointer, spec.bounds, config.saturationDistance),
    computeEyeOffset(originR, pointer, spec.bounds, config.saturationDistance),
  ]
}

const quantize = (v: number): number => Math.round(v * 100) / 100 || 0

const quantizePair = ([l, r]: EyePairGaze): EyePairGaze => [
  { x: quantize(l.x), y: quantize(l.y) },
  { x: quantize(r.x), y: quantize(r.y) },
]

const samePair = (a: EyePairGaze, b: EyePairGaze): boolean =>
  a[0].x === b[0].x && a[0].y === b[0].y && a[1].x === b[1].x && a[1].y === b[1].y

interface HubTarget {
  readonly host: HTMLElement
  readonly spec: EyeGazeSpec
  readonly apply: (next: EyePairGaze) => void
  visible: boolean
}

const targets = new Set<HubTarget>()
const byElement = new WeakMap<Element, HubTarget>()
let observer: IntersectionObserver | null = null
let mq: MediaQueryList | null = null
let lastPointer: EyeOffset | null = null
let rafId = 0

function flush(): void {
  rafId = 0
  if (mq?.matches || !lastPointer) {
    for (const target of targets) target.apply(ZERO_EYE_PAIR)
    return
  }
  const vw = window.innerWidth
  const vh = window.innerHeight
  for (const target of targets) {
    if (!target.visible) continue
    const rect = target.host.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
      continue
    }
    target.apply(quantizePair(computeEyePairGaze(rect, target.spec, lastPointer)))
  }
}

function schedule(): void {
  if (!rafId) rafId = requestAnimationFrame(flush)
}

function onPointerMove(e: PointerEvent): void {
  if (e.pointerType === "touch" || mq?.matches) return
  lastPointer = { x: e.clientX, y: e.clientY }
  schedule()
}

function onPointerLeave(e: Event): void {
  if ("pointerType" in e && (e as PointerEvent).pointerType === "touch") return
  lastPointer = null
  schedule()
}

function onMotionChange(): void {
  if (mq?.matches) {
    lastPointer = null
    schedule()
  }
}

function attachHub(): void {
  mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null
  if (typeof IntersectionObserver === "function") {
    observer = new IntersectionObserver((entries) => {
      let revealed = false
      for (const entry of entries) {
        const target = byElement.get(entry.target)
        if (!target) continue
        if (!target.visible && entry.isIntersecting) revealed = true
        target.visible = entry.isIntersecting
      }
      if (revealed && lastPointer) schedule()
    })
  }
  window.addEventListener("pointermove", onPointerMove, { passive: true })
  document.documentElement.addEventListener("pointerleave", onPointerLeave)
  window.addEventListener("blur", onPointerLeave)
  mq?.addEventListener("change", onMotionChange)
}

function detachHub(): void {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  window.removeEventListener("pointermove", onPointerMove)
  document.documentElement.removeEventListener("pointerleave", onPointerLeave)
  window.removeEventListener("blur", onPointerLeave)
  mq?.removeEventListener("change", onMotionChange)
  observer?.disconnect()
  observer = null
  mq = null
  lastPointer = null
}

function subscribeTarget(target: HubTarget): () => void {
  if (targets.size === 0) attachHub()
  targets.add(target)
  byElement.set(target.host, target)
  observer?.observe(target.host)
  return () => {
    observer?.unobserve(target.host)
    byElement.delete(target.host)
    targets.delete(target)
    if (targets.size === 0) detachHub()
  }
}

export function useEyeGaze(
  active: boolean,
  spec: EyeGazeSpec,
): { hostRef: RefObject<HTMLSpanElement | null>; gaze: EyePairGaze } {
  const hostRef = useRef<HTMLSpanElement>(null)
  const [gaze, setGaze] = useState<EyePairGaze>(ZERO_EYE_PAIR)
  useEffect(() => {
    if (!active || reducedMotion()) {
      setGaze(ZERO_EYE_PAIR)
      return
    }
    const host = hostRef.current
    if (!host) return
    return subscribeTarget({
      host,
      spec,
      visible: true,
      apply: (next) => setGaze((prev) => (samePair(prev, next) ? prev : next)),
    })
  }, [active, spec])
  return { hostRef, gaze: active ? gaze : ZERO_EYE_PAIR }
}
