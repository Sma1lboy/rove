import type { ReactNode } from "react"

export function Card({
  title,
  aside,
  className = "",
  children,
}: {
  title: string
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`flex min-w-0 flex-col rounded-panel bg-panel p-4 text-foreground ${className}`}>
      <div className="flex min-h-8 items-center justify-between gap-2 pb-3 pl-1">
        <h3 className="truncate font-semibold text-title">{title}</h3>
        {aside}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">{children}</div>
    </section>
  )
}
