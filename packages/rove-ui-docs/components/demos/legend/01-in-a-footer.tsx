import { Legend } from "@sma1lboy/rove-ui/legend.tsx"

export default function LegendInAFooter() {
  return (
    <div className="w-full max-w-xs rounded-overlay bg-secondary px-4 py-3 text-meta text-muted-foreground">
      <Legend text="enter attach · ⌘ N new session · ⌘ ⌫ delete worktree · esc close" />
    </div>
  )
}
