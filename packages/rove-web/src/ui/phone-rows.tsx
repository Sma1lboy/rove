import { IconApps, IconClock, IconPlug, IconTerminal2 } from "@tabler/icons-react"
import { Chevron } from "./chevron.tsx"
import { CountBadge, GlassButton } from "./nav-button.tsx"

export { PhoneGroupHead, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"

export function ScriptMark() {
  return <IconTerminal2 className="block size-4.5 flex-none translate-y-px text-muted-foreground" aria-hidden="true" />
}

export function RoutinesButton(props: { label: string; count: number; onClick: () => void }) {
  return (
    <GlassButton kind="routines" label={props.label} onClick={props.onClick}>
      <IconClock className="size-5.5" aria-hidden="true" />
      {props.count > 0 && <CountBadge count={props.count} />}
    </GlassButton>
  )
}

export function ConnectorsButton(props: { label: string; onClick: () => void }) {
  return (
    <GlassButton kind="connectors" label={props.label} onClick={props.onClick}>
      <IconPlug className="size-5.5" aria-hidden="true" />
    </GlassButton>
  )
}

export function ExtensionsButton(props: { label: string; onClick: () => void }) {
  return (
    <GlassButton kind="extensions" label={props.label} onClick={props.onClick}>
      <IconApps className="size-5.5" aria-hidden="true" />
    </GlassButton>
  )
}

export function ComputerSwitch(props: { name: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ml-2.5 flex min-h-6 min-w-0 cursor-pointer touch:min-h-11 hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring items-center gap-1 border-none bg-transparent p-0 font-mono text-meta text-muted-foreground active:text-foreground"
      aria-label={props.label}
      data-computer-switch
      onClick={props.onClick}
    >
      <span className="truncate">{props.name}</span>
      <Chevron />
    </button>
  )
}
