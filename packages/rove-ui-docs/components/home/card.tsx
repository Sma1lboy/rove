import type { CSSProperties, ReactNode } from "react"

export function Card({
  title,
  aside,
  className = "",
  fill = "bg-panel",
  style,
  children,
}: {
  title: string
  aside?: ReactNode
  className?: string
  fill?: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <section style={style} className={`flex min-w-0 flex-col rounded-panel p-4 text-foreground ${fill} ${className}`}>
      <div className="flex min-h-8 items-center justify-between gap-2 pb-3 pl-1">
        <h3 className="truncate font-semibold text-title">{title}</h3>
        {aside}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
    </section>
  )
}
