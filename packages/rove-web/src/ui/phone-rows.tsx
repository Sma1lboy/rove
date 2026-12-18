import { Chevron } from "./chevron.tsx"
import { Icon } from "./icon.tsx"

export { PhoneGroupHead, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"

export function ScriptMark() {
  return <Icon name="terminal" size="md" className="block translate-y-px text-muted-foreground" />
}

export function ComputerSwitch(props: { name: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex min-h-6 min-w-0 cursor-pointer touch:min-h-11 hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring items-center gap-1 border-none bg-transparent p-0 font-mono text-meta text-muted-foreground active:text-foreground"
      aria-label={props.label}
      data-computer-switch
      onClick={props.onClick}
    >
      <span className="truncate">{props.name}</span>
      <Chevron />
    </button>
  )
}
