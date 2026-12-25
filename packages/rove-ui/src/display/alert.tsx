import {
  IconAlertCircleFilled,
  IconAlertTriangleFilled,
  IconCircleCheckFilled,
  IconInfoCircleFilled,
} from "@tabler/icons-react"
import { type ReactNode, useState } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Fold, reducedMotion } from "../motion"
import { iconButton } from "../recipes"

const TONE = {
  neutral: { box: "bg-control", mark: "text-muted-foreground", Glyph: IconInfoCircleFilled, role: "note" },
  info: {
    box: "bg-[color-mix(in_oklab,var(--info)_15%,var(--panel))]",
    mark: "text-info",
    Glyph: IconInfoCircleFilled,
    role: "note",
  },
  success: {
    box: "bg-[color-mix(in_oklab,var(--success)_16%,var(--panel))]",
    mark: "text-success",
    Glyph: IconCircleCheckFilled,
    role: "status",
  },
  warning: {
    box: "bg-[color-mix(in_oklab,oklch(from_var(--warning)_l_calc(c*2.2)_h)_15%,var(--panel))]",
    mark: "text-warning",
    Glyph: IconAlertTriangleFilled,
    role: "alert",
  },
  danger: {
    box: "bg-[color-mix(in_oklab,var(--destructive)_15%,var(--panel))]",
    mark: "text-destructive",
    Glyph: IconAlertCircleFilled,
    role: "alert",
  },
} as const

export type AlertTone = keyof typeof TONE

export function Alert({
  tone = "neutral",
  title,
  icon,
  actions,
  onDismiss,
  dismissLabel = "Dismiss",
  className,
  children,
}: {
  tone?: AlertTone
  title?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  onDismiss?: () => void
  dismissLabel?: string
  className?: string
  children?: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const look = TONE[tone]
  const box = (
    <div
      role={look.role}
      className={cn(
        "flex min-w-0 items-start gap-2 rounded-overlay p-3 font-sans text-body leading-body text-foreground",
        look.box,
        className,
      )}
    >
      <span className={cn("grid h-[1.4em] flex-none place-items-center [&>svg]:size-4.5", look.mark)}>
        {icon ?? <look.Glyph aria-hidden="true" />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title && <p className="m-0 font-semibold wrap-anywhere">{title}</p>}
        {children && (
          <div className="wrap-anywhere text-pretty text-[color-mix(in_oklab,var(--foreground)_80%,transparent)]">
            {children}
          </div>
        )}
        {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          aria-label={dismissLabel}
          className={cn(
            iconButton({ small: true }),
            "-m-1 focus-visible:outline-1 focus-visible:outline-ring touch:-m-2",
          )}
          onClick={() => {
            setOpen(false)
            if (reducedMotion()) onDismiss()
          }}
        >
          <Mark is="close" />
        </button>
      )}
    </div>
  )
  if (!onDismiss) return box
  return (
    <div
      onTransitionEnd={(e) => {
        if (!open && e.propertyName === "grid-template-rows") onDismiss()
      }}
    >
      <Fold open={open}>{box}</Fold>
    </div>
  )
}
