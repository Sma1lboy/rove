import type { ReactNode } from "react"
import { cn } from "../cn"

const SIZE = {
  sm: {
    box: "flex-row items-center gap-2 px-2 py-2 text-left",
    plate: "size-7 rounded-item [&>svg]:size-4!",
    title: "text-body font-medium",
    note: "text-meta",
    actions: "ml-auto max-w-[60%]",
  },
  md: {
    box: "flex-col items-center gap-3 px-4 py-8 text-center",
    plate: "size-11 rounded-overlay [&>svg]:size-5.5!",
    title: "text-title font-semibold",
    note: "text-body",
    actions: "mt-1 justify-center",
  },
  lg: {
    box: "flex-col items-center gap-4 px-6 py-14 text-center",
    plate: "size-14 rounded-panel [&>svg]:size-7!",
    title: "text-display font-semibold",
    note: "text-title",
    actions: "mt-1 justify-center",
  },
} as const

export function EmptyState({
  icon,
  art,
  title,
  actions,
  size = "md",
  className,
  children,
}: {
  icon?: ReactNode
  art?: ReactNode
  title: ReactNode
  actions?: ReactNode
  size?: keyof typeof SIZE
  className?: string
  children?: ReactNode
}) {
  const look = SIZE[size]
  return (
    <div className={cn("flex w-full min-w-0 font-sans motion-safe:animate-fade-in", look.box, className)}>
      {art ??
        (icon && (
          <span
            aria-hidden="true"
            className={cn("grid flex-none place-items-center bg-control text-muted-foreground", look.plate)}
          >
            {icon}
          </span>
        ))}
      <div className={cn("flex min-w-0 flex-col gap-1", size !== "sm" && "items-center")}>
        <p className={cn("m-0 text-balance wrap-anywhere text-foreground", look.title)}>{title}</p>
        {children && (
          <p
            className={cn("m-0 max-w-[40ch] leading-body text-balance wrap-anywhere text-muted-foreground", look.note)}
          >
            {children}
          </p>
        )}
      </div>
      {actions && <div className={cn("flex flex-none flex-wrap items-center gap-2", look.actions)}>{actions}</div>}
    </div>
  )
}
