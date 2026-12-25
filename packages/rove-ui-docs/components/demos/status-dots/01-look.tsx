import { type DotLook, StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"

const LOOKS: readonly DotLook[] = ["working", "waiting", "paused", "error", "done", "idle"]

export default function StatusDotsLook() {
  return (
    <div className="grid grid-cols-3 gap-x-8 gap-y-4 rounded-panel border-hairline border-border/60 bg-panel px-6 py-5">
      {LOOKS.map((look) => (
        <span key={look} className="flex items-center gap-2.5 text-meta text-muted-foreground">
          <StatusDots look={look} since={Date.now()} />
          {look}
        </span>
      ))}
    </div>
  )
}
