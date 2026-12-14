import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react"

export const INTRO = 1400
export const LOOP = 8000
const BEAT = 40

const subs = new Set<() => void>()
let beat = 0
let epoch = -1
function frame(): void {
  if (epoch < 0) epoch = performance.now()
  const next = Math.floor((performance.now() - epoch) / BEAT)
  if (next !== beat) {
    beat = next
    for (const f of subs) f()
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

const subscribe = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}

export function useT(offset = 0): number {
  const b = useSyncExternalStore(subscribe, () => beat)
  const t = b * BEAT - INTRO
  return t < 0 ? 0 : (t + offset) % LOOP
}

export function at<T>(t: number, steps: readonly (readonly [number, T])[]): T {
  let value = (steps[0] as readonly [number, T])[1]
  for (const [time, v] of steps) if (t >= time) value = v
  return value
}

export const typed = (text: string, t: number, start: number, ms = 45): string =>
  text.slice(0, Math.max(0, Math.floor((t - start) / ms)))

// A tile's demo plays until the person presses or types in it, then the tile is theirs. The demo comes back once
// they have left it alone for `idle` ms and nothing in it holds focus.
export function useHeld(tile: RefObject<HTMLElement | null>, idle = 15000): boolean {
  const [held, setHeld] = useState(false)
  const timer = useRef(0)
  useEffect(() => {
    const el = tile.current
    if (!el) return
    const release = () => {
      if (el.contains(document.activeElement) && document.hasFocus()) timer.current = window.setTimeout(release, idle)
      else setHeld(false)
    }
    const take = () => {
      setHeld(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(release, idle)
    }
    el.addEventListener("pointerdown", take, true)
    el.addEventListener("keydown", take, true)
    return () => {
      el.removeEventListener("pointerdown", take, true)
      el.removeEventListener("keydown", take, true)
      window.clearTimeout(timer.current)
    }
  }, [tile, idle])
  return held
}
