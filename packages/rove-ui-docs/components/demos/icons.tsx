import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"

export default function IconsDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col rounded-md border border-border bg-card p-1">
      <li className="flex items-center justify-between rounded-sm bg-accent px-2 py-1">
        Claude <Mark is="check" />
      </li>
      <li className="flex items-center justify-between px-2 py-1">Codex</li>
      <li className="flex items-center gap-1 px-2 py-1 text-muted-foreground">
        <Chevron right /> More engines
      </li>
    </ul>
  )
}
