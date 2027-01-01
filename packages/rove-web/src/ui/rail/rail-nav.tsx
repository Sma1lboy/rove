import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import type { ComponentProps } from "react"

export function RailNavRow(props: Omit<ComponentProps<typeof NavRow>, "className">) {
  return <NavRow {...props} className="rail-nav-row" />
}

export function NavDot({ label }: { label: string }) {
  return (
    <span
      className="ml-2 size-1.5 flex-none rounded-full bg-primary narrow:size-2"
      role="img"
      aria-label={label}
      data-nav-dot
    />
  )
}
