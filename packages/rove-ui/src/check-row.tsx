import type { ComponentProps, ReactNode } from "react"
import { cn } from "./cn"
import { Icon } from "./icon"

export interface PickProps {
  readonly name: string
  readonly subtitle?: string
  readonly checked: boolean
  readonly disabled?: boolean
  readonly onToggle: () => void
  readonly right?: ReactNode
}

export function Checkbox({ checked, disabled, ...rest }: Omit<ComponentProps<"input">, "type" | "className">) {
  return (
    <span className={cn("relative grid flex-none", disabled && "opacity-50")}>
      <input type="checkbox" className="peer absolute inset-0 m-0 size-full cursor-[inherit] opacity-0" checked={checked} disabled={disabled} {...rest} />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none grid size-4 flex-none place-items-center rounded-sm border-hairline transition-colors peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
          checked
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border-strong bg-card text-transparent",
        )}
      >
        <Icon name="check" size="xs" />
      </span>
    </span>
  )
}

export function CheckRow({
  icon,
  name,
  subtitle,
  checked,
  disabled,
  onToggle,
  right,
}: PickProps & { icon: ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-sm px-2 py-1.5 transition-colors",
        checked && !disabled && "bg-primary-soft",
        disabled && "opacity-65",
      )}
    >
      <label
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 text-left",
          disabled ? "cursor-default" : "cursor-pointer",
        )}
      >
        <Checkbox checked={checked && !disabled} disabled={disabled} onChange={onToggle} />
        {icon}
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-sans text-body font-medium text-foreground">{name}</span>
          {subtitle && <span className="truncate font-sans text-meta text-muted-foreground">{subtitle}</span>}
        </span>
      </label>
      {right && <div className="flex flex-none items-center gap-1.5">{right}</div>}
    </div>
  )
}
