import { type DotLook, StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"

const LOOKS: readonly DotLook[] = ["working", "waiting", "paused", "error", "done", "idle"]

export default function StatusDotsLook() {
  return (
    <>
      {LOOKS.map((look) => (
        <span key={look} className="flex items-center gap-2 font-mono text-meta text-muted-foreground">
          <StatusDots look={look} since={Date.now()} />
          {look}
        </span>
      ))}
    </>
  )
}
