import { IconCheck } from "@tabler/icons-react"
import type { ReactNode } from "react"
import type { DesktopBrowserImportSourceId } from "../desktop-browser.ts"
import { BrowserLogo } from "./browser-logo.tsx"
import { cn } from "./cn.ts"

export const BROWSER_PICK_LIST =
  "flex flex-col divide-y divide-border overflow-hidden rounded-sm border-hairline border-border bg-secondary"

export function BrowserPickerRow({
  sourceId,
  name,
  subtitle,
  checked,
  disabled,
  onToggle,
  right,
}: {
  readonly sourceId: DesktopBrowserImportSourceId
  readonly name: string
  readonly subtitle: string
  readonly checked: boolean
  readonly disabled?: boolean
  readonly onToggle: () => void
  readonly right?: ReactNode
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2.5 px-3 py-2.5 transition-colors",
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
        <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={onToggle} />
        <span
          aria-hidden="true"
          className={cn(
            "grid size-4 flex-none place-items-center rounded-sm border-hairline transition-colors peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
            checked && !disabled
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border-strong bg-card text-transparent",
          )}
        >
          <IconCheck className="size-3" stroke={3} aria-hidden="true" />
        </span>
        <BrowserLogo id={sourceId} size="md" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-sans text-body font-medium text-foreground">{name}</span>
          <span className="truncate font-sans text-meta text-muted-foreground">{subtitle}</span>
        </span>
      </label>
      {right && <div className="flex flex-none items-center gap-1.5">{right}</div>}
    </div>
  )
}
