import { CelestialPlate as Planet } from "@sma1lboy/rove-ui/celestial.tsx"
import { useEffect, useRef } from "react"
import { STARLING_FRAME } from "../ui/pages/first-run.ts"
import { starlingPainter } from "./starling-paint.ts"
import type { SkyScene } from "./visits.ts"

const STILL_T = 8.7

function Starlings() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const render = starlingPainter(canvas)
    let visible = false
    let timer = 0
    let elapsed = 0
    let last = 0

    const draw = () => render(motion.matches ? STILL_T : elapsed)
    const tick = (now: number) => {
      timer = requestAnimationFrame(tick)
      if (now - last < 1000 / 24) return
      elapsed += (now - last) / 1000
      last = now
      draw()
    }
    const sync = () => {
      cancelAnimationFrame(timer)
      if (!visible || document.hidden) return
      draw()
      if (!motion.matches) {
        last = performance.now()
        timer = requestAnimationFrame(tick)
      }
    }
    const seen = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      sync()
    })
    seen.observe(canvas)
    const redraw = () => {
      if (visible && !document.hidden && motion.matches) draw()
    }
    const theme = new MutationObserver(redraw)
    const size = new ResizeObserver(redraw)
    size.observe(canvas)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] })
    motion.addEventListener("change", sync)
    document.addEventListener("visibilitychange", sync)
    return () => {
      cancelAnimationFrame(timer)
      seen.disconnect()
      size.disconnect()
      theme.disconnect()
      motion.removeEventListener("change", sync)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [])

  return (
    <div aria-hidden="true" className={STARLING_FRAME}>
      <canvas ref={ref} data-plate="starlings" className="absolute inset-0 block h-full w-full text-muted-foreground" />
    </div>
  )
}

export function CelestialPlate({ scene }: { scene: SkyScene }) {
  return scene === "starlings" ? <Starlings /> : <Planet scene={scene} className="mb-3 narrow:w-72" />
}
