import { Legend } from "@sma1lboy/rove-ui/legend.tsx"

export default function LegendDemo() {
  return (
    <div className="w-full max-w-xs rounded-panel border border-border/60 bg-panel">
      <ul className="m-0 flex list-none flex-col gap-0.5 p-2.5">
        <li className="rounded-item bg-selected px-2.5 py-1.5">Claude</li>
        <li className="px-2.5 py-1.5">Codex</li>
        <li className="px-2.5 py-1.5">Antigravity</li>
      </ul>
      <div className="border-t border-border/60 px-5 py-2.5 text-meta text-subtle-foreground">
        <Legend text="↑↓ move · enter open · esc close" />
      </div>
    </div>
  )
}
