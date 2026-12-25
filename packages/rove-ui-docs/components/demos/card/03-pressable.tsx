import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"
import { cardClass } from "@sma1lboy/rove-ui/display/card.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

const ENGINES = [
  { name: "Claude Code", note: "Signed in", tone: "primary" },
  { name: "Codex", note: "Needs a login", tone: "info" },
] as const

export default function CardPressableDemo() {
  return (
    <div className="grid w-full max-w-md grid-cols-1 gap-3 rounded-overlay bg-canvas p-4 sm:grid-cols-2">
      {ENGINES.map((engine) => (
        <button key={engine.name} type="button" className={cardClass({ pad: "sm", press: true })}>
          <span className="flex w-full items-center gap-2.5">
            <Avatar name={engine.name} tone={engine.tone} square />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{engine.name}</span>
              <span className="truncate text-meta text-muted-foreground">{engine.note}</span>
            </span>
            <Icon name="chevron-right" className="text-subtle-foreground" />
          </span>
        </button>
      ))}
    </div>
  )
}
