import type { ComponentProps, ReactNode } from "react"
import { cn } from "../cn"

const STACK =
  "w-narrow:block w-narrow:[&_thead]:sr-only w-narrow:[&_tbody]:flex w-narrow:[&_tbody]:flex-col w-narrow:[&_tbody]:gap-2 w-narrow:[&_tbody>tr]:grid w-narrow:[&_tbody>tr]:grid-cols-[minmax(0,1fr)] w-narrow:[&_tbody>tr]:gap-2 w-narrow:[&_tbody>tr]:rounded-item w-narrow:[&_tbody>tr]:bg-canvas w-narrow:[&_tbody>tr]:p-3 w-narrow:[&_tbody>tr[aria-selected=true]]:bg-selected w-narrow:[&_td]:flex w-narrow:[&_td]:wrap-anywhere w-narrow:[&_td>*]:min-w-0 w-narrow:[&_td]:h-auto! w-narrow:[&_td]:items-baseline w-narrow:[&_td]:justify-between w-narrow:[&_td]:gap-4 w-narrow:[&_td]:rounded-none! w-narrow:[&_td]:border-0! w-narrow:[&_td]:bg-transparent! w-narrow:[&_td]:p-0! w-narrow:[&_td]:text-right w-narrow:[&_td[data-label]]:before:flex-none w-narrow:[&_td[data-label]]:before:text-left w-narrow:[&_td[data-label]]:before:font-sans w-narrow:[&_td[data-label]]:before:text-meta w-narrow:[&_td[data-label]]:before:font-normal w-narrow:[&_td[data-label]]:before:text-subtle-foreground w-narrow:[&_td[data-label]]:before:content-[attr(data-label)] w-narrow:[&_tbody>tr]:relative w-narrow:[&_td[data-lead]]:justify-start w-narrow:[&_td[data-lead]]:text-left w-narrow:[&_td[data-lead]]:font-medium w-narrow:[&_td[data-lead]]:before:hidden w-narrow:[&_td[data-pick]]:absolute w-narrow:[&_td[data-pick]]:top-3 w-narrow:[&_td[data-pick]]:right-3 w-narrow:[&_td[data-pick]]:w-auto w-narrow:[&_tr:has(td[data-pick])_td[data-lead]]:pr-8!"
const DENSE = "[&_td]:h-8 [&_td]:py-1 [&_th]:h-8"
const STICKY = "[&_th]:sticky [&_th]:top-0 [&_th]:z-1 [&_th]:bg-(--table-surface,var(--panel))"

export const TABLE_SCROLL = "w-full min-w-0 overflow-auto scrollbar-quiet"
export const TABLE =
  "w-full border-separate border-spacing-0 font-sans text-body text-foreground [&_caption]:caption-bottom [&_caption]:pt-2 [&_caption]:text-meta [&_caption]:text-subtle-foreground [&_tfoot_td]:border-t-hairline [&_tfoot_td]:border-t-border/60 [&_tfoot_td]:font-medium"
export const TABLE_HEAD_CELL =
  "h-9 border-b-hairline border-b-border/60 px-3 align-middle text-meta font-medium whitespace-nowrap text-subtle-foreground w-narrow:px-2"
export const TABLE_ROW =
  "group/row [&>td]:border-t-hairline [&>td]:border-t-border/60 first:[&>td]:border-t-transparent hover:[&>td]:border-t-transparent [&:hover+tr>td]:border-t-transparent aria-selected:[&>td]:border-t-transparent [&[aria-selected=true]+tr>td]:border-t-transparent [&[aria-selected=true]+tr[aria-selected=true]>td]:rounded-t-none aria-selected:has-[+tr[aria-selected=true]]:[&>td]:rounded-b-none"
export const TABLE_CELL =
  "h-10 px-3 py-1 w-narrow:px-2 align-middle transition-[background-color] duration-120 ease-out group-hover/row:bg-accent group-hover/row:first:rounded-l-item group-hover/row:last:rounded-r-item group-aria-selected/row:bg-selected group-aria-selected/row:first:rounded-l-item group-aria-selected/row:last:rounded-r-item motion-reduce:transition-none touch:h-11"

export function Table({
  label,
  sticky,
  stack,
  dense,
  className,
  children,
  ...rest
}: {
  label: string
  sticky?: boolean
  stack?: boolean
  dense?: boolean
  className?: string
  children: ReactNode
} & Omit<ComponentProps<"div">, "children" | "className">) {
  return (
    <div className={cn(TABLE_SCROLL, className)} {...rest}>
      <table aria-label={label} className={cn(TABLE, sticky && STICKY, stack && STACK, dense && DENSE)}>
        {children}
      </table>
    </div>
  )
}

export function TableRow({ selected, className, children, ...rest }: { selected?: boolean } & ComponentProps<"tr">) {
  return (
    <tr aria-selected={selected} className={cn(TABLE_ROW, className)} {...rest}>
      {children}
    </tr>
  )
}

export function TableHeader({ end, className, children, ...rest }: { end?: boolean } & ComponentProps<"th">) {
  return (
    <th scope="col" className={cn(TABLE_HEAD_CELL, end ? "text-right" : "text-left", className)} {...rest}>
      {children}
    </th>
  )
}

export function TableCell({
  end,
  label,
  lead,
  className,
  children,
  ...rest
}: { end?: boolean; label?: string; lead?: boolean } & ComponentProps<"td">) {
  return (
    <td
      data-label={label}
      data-lead={lead ? "" : undefined}
      className={cn(TABLE_CELL, end && "text-right tabular-nums", className)}
      {...rest}
    >
      {children}
    </td>
  )
}
