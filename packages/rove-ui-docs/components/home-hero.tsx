"use client"
import { ACCENT, COLS, ROWS, SUBTLE } from "@sma1lboy/rove-core/lib/celestial/grid.ts"
import { orbitFrame } from "@sma1lboy/rove-core/lib/celestial/orbit.ts"
import { AGENT_STATES, AgentGlyph } from "@sma1lboy/rove-ui/agent-status.tsx"
import Link from "next/link"
import { useEffect, useRef } from "react"

const PITCH = 3
const DOT = 2
const INK = ["", "--muted-foreground", "--muted-foreground", "--foreground", "--primary"]
const STILL = 7

export function Planet({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const cells = new Uint8Array(COLS * ROWS)
    const dpr = window.devicePixelRatio || 1
    canvas.width = COLS * PITCH * dpr
    canvas.height = ROWS * PITCH * dpr
    const draw = (t: number) => {
      orbitFrame(cells, t)
      const style = getComputedStyle(canvas)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, COLS * PITCH, ROWS * PITCH)
      for (let ink = SUBTLE; ink <= ACCENT; ink++) {
        ctx.fillStyle = style.getPropertyValue(INK[ink] ?? "").trim()
        ctx.globalAlpha = ink === SUBTLE ? 0.5 : 1
        ctx.beginPath()
        for (let i = 0; i < cells.length; i++)
          if (cells[i] === ink) ctx.rect((i % COLS) * PITCH, Math.floor(i / COLS) * PITCH, DOT, DOT)
        ctx.fill()
      }
    }
    draw(STILL)
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const theme = new MutationObserver(() => draw(STILL))
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
      return () => theme.disconnect()
    }
    let seen = true
    let last = 0
    let timer = requestAnimationFrame(function tick(now) {
      timer = requestAnimationFrame(tick)
      if (!seen || now - last < 1000 / 24) return
      last = now
      draw(STILL + now / 1000)
    })
    const watch = new IntersectionObserver(([entry]) => {
      seen = !!entry?.isIntersecting
    })
    watch.observe(canvas)
    return () => {
      cancelAnimationFrame(timer)
      watch.disconnect()
    }
  }, [])
  return (
    <div aria-hidden="true" className={className}>
      <canvas ref={ref} data-plate="orbit" className="block h-auto w-full" />
    </div>
  )
}

export function GlyphStrip() {
  return (
    <Link
      href="/components/agent-status"
      aria-label="AgentStatus: twelve glyphs for what an agent is doing"
      className="grid grid-cols-3 gap-y-4 border-fd-border border-y py-4 sm:grid-cols-6 lg:grid-cols-12"
    >
      {AGENT_STATES.map((state) => (
        <span key={state} className="flex flex-col items-center gap-2 font-mono text-fd-muted-foreground text-meta">
          <AgentGlyph state={state} className={state === "error" ? "size-6 text-destructive" : "size-6 text-primary"} />
          {state}
        </span>
      ))}
    </Link>
  )
}
