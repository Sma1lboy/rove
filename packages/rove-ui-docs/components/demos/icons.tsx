import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"

export default function IconsDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col gap-0.5 rounded-panel border-hairline border-border/60 bg-panel p-2 font-medium">
      <li className="flex min-h-9 items-center justify-between rounded-item bg-selected px-3">
        Claude <Mark is="check" />
      </li>
      <li className="flex min-h-9 items-center justify-between px-3">Codex</li>
      <li className="flex min-h-9 items-center gap-2 px-3 text-muted-foreground">
        <Chevron right /> More engines
      </li>
    </ul>
  )
}
