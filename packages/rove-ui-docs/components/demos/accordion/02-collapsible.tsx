import { Collapsible } from "@sma1lboy/rove-ui/display/accordion.tsx"

export default function CollapsibleDemo() {
  return (
    <div className="w-full max-w-sm">
      <Collapsible
        title="Ran 3 commands"
        trailing={<span className="text-meta font-normal text-subtle-foreground">4.2s</span>}
      >
        <ul className="m-0 flex list-none flex-col gap-1 p-0 font-mono text-meta">
          <li>git fetch origin</li>
          <li>bun install</li>
          <li>bun run typecheck</li>
        </ul>
      </Collapsible>
    </div>
  )
}
