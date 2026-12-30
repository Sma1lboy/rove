import { type KeyboardEvent, type ReactNode, useState } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Icon, type IconName } from "../icon"
import { Fold } from "../motion"
import { navRowClass } from "../nav-row"
import { iconButton } from "../recipes"

export interface SidebarLink {
  readonly id: string
  readonly label: string
  readonly count?: number
}
export interface SidebarItem extends SidebarLink {
  readonly icon: IconName
  readonly children?: readonly SidebarLink[]
}
export interface SidebarGroup {
  readonly title?: string
  readonly items: readonly SidebarItem[]
}

const EASE = "duration-220 ease-snap motion-reduce:transition-none"
const HIDE = `min-w-0 transition-[opacity] ${EASE} group-data-collapsed/side:pointer-events-none group-data-collapsed/side:opacity-0`
const COUNT = "ml-auto flex-none pl-2 text-meta font-normal text-subtle-foreground tabular-nums"

function move(e: KeyboardEvent<HTMLElement>) {
  const steps: Record<string, number | "first" | "last"> = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" }
  const step = steps[e.key]
  if (step === undefined) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-side-row]")].filter(
    (row) => !row.closest("[inert]"),
  )
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const next = step === "first" ? 0 : step === "last" ? rows.length - 1 : at + step
  const row = rows[Math.min(rows.length - 1, Math.max(0, next))]
  if (!row) return
  e.preventDefault()
  row.focus()
}

export function Sidebar({
  label,
  groups,
  value,
  onSelect,
  collapsed = false,
  onCollapse,
  fill,
  header,
  footer,
  className,
}: {
  label: string
  groups: readonly SidebarGroup[]
  value: string
  onSelect: (id: string) => void
  collapsed?: boolean
  onCollapse?: (collapsed: boolean) => void
  fill?: boolean
  header?: ReactNode
  footer?: ReactNode
  className?: string
}) {
  const holds = (item: SidebarItem) => Boolean(item.children?.some((child) => child.id === value))
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(groups.flatMap((group) => group.items.filter(holds).map((item) => item.id))),
  )
  const toggle = (id: string) => {
    const next = new Set(open)
    if (!next.delete(id)) next.add(id)
    setOpen(next)
  }
  return (
    <nav
      aria-label={label}
      data-collapsed={collapsed ? "" : undefined}
      className={cn(
        `group/side flex min-h-0 flex-none flex-col gap-1 overflow-hidden p-2 font-sans text-body transition-[width] ${EASE}`,
        collapsed ? "w-12 touch:w-14" : fill ? "w-full" : "w-60",
        className,
      )}
      onKeyDown={move}
    >
      {(header || onCollapse) && (
        <div className={cn("flex h-8 flex-none items-center touch:h-10", !collapsed && "gap-2")}>
          {header && (
            <div className={cn("flex min-w-0 items-center gap-2", HIDE, collapsed ? "w-0 flex-none" : "flex-1 pl-2")}>
              {header}
            </div>
          )}
          {onCollapse && (
            <button
              type="button"
              aria-label={collapsed ? "Open the sidebar" : "Close the sidebar"}
              aria-expanded={!collapsed}
              className={cn(
                iconButton({ small: true }),
                "ml-auto size-8! touch:size-10! focus-visible:outline-1 focus-visible:outline-ring",
              )}
              onClick={() => onCollapse(!collapsed)}
            >
              <Icon name="layout-sidebar" size="md" />
            </button>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto pb-3 [mask-image:linear-gradient(#000_calc(100%_-_0.75rem),transparent)] scrollbar-quiet">
        {groups.map((group, g) => (
          <div
            key={group.title ?? group.items[0]?.id}
            className={cn("flex flex-col gap-0.5", g > 0 && group.title && "mt-2")}
          >
            {group.title ? (
              <h3 className="relative m-0 flex h-7 flex-none items-center px-2 text-meta font-normal whitespace-nowrap text-subtle-foreground">
                <span className={`${HIDE} truncate`} data-tip={group.title} data-tip-cut="">
                  {group.title}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-2 top-1/2 h-(--hairline) bg-border/60 opacity-0 transition-[opacity] ${EASE} group-data-collapsed/side:opacity-100`}
                />
              </h3>
            ) : (
              g > 0 && <span aria-hidden="true" className="mx-2 my-2 h-(--hairline) flex-none bg-border/60" />
            )}
            {group.items.map((item) => {
              const kids = item.children
              const shown = Boolean(kids) && open.has(item.id) && !collapsed
              return (
                <div key={item.id} className="flex flex-col">
                  <button
                    type="button"
                    data-side-row=""
                    data-tip={collapsed ? item.label : undefined}
                    aria-current={!kids && value === item.id ? "page" : undefined}
                    aria-expanded={kids ? shown : undefined}
                    className={cn(
                      navRowClass(value === item.id || (holds(item) && !shown)),
                      "w-full flex-none font-medium whitespace-nowrap",
                    )}
                    onClick={() => {
                      if (!kids) return onSelect(item.id)
                      if (collapsed) onCollapse?.(false)
                      if (collapsed ? !open.has(item.id) : true) toggle(item.id)
                    }}
                  >
                    <Icon name={item.icon} size="md" className={cn("mr-2", collapsed && "touch:ml-1")} />
                    <span className={cn("flex-1 truncate", HIDE)} data-tip={item.label} data-tip-cut="">
                      {item.label}
                    </span>
                    {item.count !== undefined && <span className={cn(COUNT, HIDE)}>{item.count}</span>}
                    {kids && <Chevron right={!shown} className={cn("mr-1 ml-2 text-subtle-foreground", HIDE)} />}
                  </button>
                  {kids && (
                    <Fold open={shown}>
                      <div className="relative flex flex-col gap-0.5 pt-0.5 pl-6 before:absolute before:top-1.5 before:bottom-1 before:left-4 before:w-(--hairline) before:bg-border/60">
                        {kids.map((kid) => (
                          <button
                            key={kid.id}
                            type="button"
                            data-side-row=""
                            aria-current={value === kid.id ? "page" : undefined}
                            className={cn(navRowClass(value === kid.id), "w-full flex-none whitespace-nowrap")}
                            onClick={() => onSelect(kid.id)}
                          >
                            <span className="flex-1 truncate" data-tip={kid.label} data-tip-cut="">
                              {kid.label}
                            </span>
                            {kid.count !== undefined && <span className={COUNT}>{kid.count}</span>}
                          </button>
                        ))}
                      </div>
                    </Fold>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {footer && (
        <div className={cn("flex flex-none items-center gap-2 overflow-hidden pt-1", !collapsed && "px-1")}>
          {footer}
        </div>
      )}
    </nav>
  )
}
