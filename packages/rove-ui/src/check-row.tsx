import { type ComponentProps, type ReactNode, useId } from "react"
import { cn } from "./cn"
import { Mark } from "./glyph"
import { tickBox } from "./task-box"

export interface PickProps {
  readonly name: string
  readonly subtitle?: string
  readonly checked: boolean
  readonly disabled?: boolean
  readonly onToggle: () => void
  readonly right?: ReactNode
  readonly quiet?: boolean
}

export function Checkbox({ checked, disabled, ...rest }: Omit<ComponentProps<"input">, "type" | "className">) {
  return (
    <span className={cn("relative grid flex-none", disabled && "opacity-50")}>
      <input
        type="checkbox"
        className="peer absolute inset-0 m-0 size-full cursor-[inherit] opacity-0"
        checked={checked}
        disabled={disabled}
        {...rest}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
          tickBox(checked === true),
        )}
      >
        <Mark is="check" />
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
  quiet,
}: PickProps & { icon: ReactNode }) {
  const box = useId()
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-item px-2 py-2 transition-colors duration-120 ease-out motion-reduce:transition-none",
        !disabled && (checked && !quiet ? "bg-primary-soft" : "hover:bg-accent"),
      )}
    >
      <label
        htmlFor={box}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 text-left",
          disabled ? "cursor-default *:not-first:opacity-60" : "cursor-pointer",
        )}
      >
        <Checkbox id={box} checked={checked} disabled={disabled} onChange={onToggle} />
        {icon}
        <span className="flex min-w-0 flex-col gap-1">
          <span className="truncate font-sans text-body font-medium text-foreground" data-tip={name} data-tip-cut="">
            {name}
          </span>
          {subtitle && (
            <span className="truncate font-sans text-meta text-subtle-foreground" data-tip={subtitle} data-tip-cut="">
              {subtitle}
            </span>
          )}
        </span>
      </label>
      {right && <div className="flex flex-none items-center gap-1">{right}</div>}
    </div>
  )
}
