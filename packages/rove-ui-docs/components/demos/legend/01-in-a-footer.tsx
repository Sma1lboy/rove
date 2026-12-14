import { Legend } from "@sma1lboy/rove-ui/legend.tsx"

export default function LegendInAFooter() {
  return (
    <div className="w-full max-w-sm rounded-md border border-border bg-card px-3 py-2 font-mono text-meta text-muted-foreground">
      <Legend text="enter attach · ⌘ N new session · ⌘ ⌫ delete worktree · esc close" />
    </div>
  )
}
