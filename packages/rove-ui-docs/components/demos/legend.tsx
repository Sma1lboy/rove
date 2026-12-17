import { Legend } from "@sma1lboy/rove-ui/legend.tsx"

export default function LegendDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col rounded-md border border-border bg-card">
      <ul className="m-0 flex list-none flex-col p-1">
        <li className="rounded-sm bg-accent px-2 py-1">Claude</li>
        <li className="px-2 py-1">Codex</li>
        <li className="px-2 py-1">Antigravity</li>
      </ul>
      <div className="border-t border-border px-3 py-1.5 font-mono text-meta text-muted-foreground">
        <Legend text="↑↓ move · enter open · esc close" />
      </div>
    </div>
  )
}
