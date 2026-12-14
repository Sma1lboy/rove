"use client"
import { AGENT_STATES, AgentGlyph } from "@sma1lboy/rove-ui/agent-status.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import Link from "next/link"

export const Planet = CelestialPlate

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
