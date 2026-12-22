import type { ComponentProps, MouseEvent, ReactNode } from "react"
import { Chevron } from "./chevron"
import { GLASS_HOVER, PRESS, SQUARE, SQUARE_BAR, glass } from "./glass"
import { haptic } from "./haptic"
import { Icon } from "./icon"

export function GlassButton(props: { label: string; onClick: () => void; kind?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`pointer-events-auto relative grid flex-none cursor-pointer place-items-center size-11 ${SQUARE} ${glass()} ${GLASS_HOVER} text-foreground ${PRESS}`}
      data-nav={props.kind}
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

const ICONS = { back: "chevron-left", close: "close" } as const

export function NavButton(props: { kind: keyof typeof ICONS; label: string; onClick: () => void }) {
  return (
    <GlassButton kind={props.kind} label={props.label} onClick={props.onClick}>
      <Icon name={ICONS[props.kind]} size="lg" />
    </GlassButton>
  )
}

const BAR = {
  pane: "flex items-center gap-2.5 px-1",
  screen: "flex flex-none items-center gap-3 px-3 py-2",
} as const
const CENTER_BAR =
  "@container grid grid-cols-[1fr_minmax(0,auto)_1fr] items-start gap-2.5 px-1 [--bar-side:2.75rem] has-[>:last-child>:nth-child(2)]:[--bar-side:6.125rem]"
const BAR_TITLE = {
  name: "min-w-0 flex-1 truncate font-sans text-body font-normal text-foreground",
  heading: "m-0 font-sans text-display font-semibold normal-nums text-foreground",
} as const

export function PhoneBar(props: {
  back: { label: string; onClick: () => void; kind?: "back" | "close" }
  frame?: keyof typeof BAR
  title?: string
  titleKind?: keyof typeof BAR_TITLE
  center?: ReactNode
  children?: ReactNode
}) {
  const kind = props.titleKind ?? "name"
  const back = <NavButton kind={props.back.kind ?? "back"} label={props.back.label} onClick={props.back.onClick} />
  if (props.center)
    return (
      <div className={CENTER_BAR}>
        <div className="flex h-14 items-center">{back}</div>
        <div className="flex max-w-[max(0px,calc(100cqw-2*var(--bar-side)-1.25rem))] min-w-0 justify-center">
          {props.center}
        </div>
        <div className="flex h-14 items-center justify-end gap-2.5">{props.children}</div>
      </div>
    )
  return (
    <div className={BAR[props.frame ?? "pane"]}>
      {back}
      {props.title &&
        (kind === "heading" ? (
          <h1 className={BAR_TITLE.heading}>{props.title}</h1>
        ) : (
          <span className={BAR_TITLE.name}>{props.title}</span>
        ))}
      {props.children}
    </div>
  )
}

export const PHONE_LIST = "flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto scrollbar-none px-3 pt-0 pb-8"

export function PhoneTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="m-0 px-0 pb-0.5 font-sans text-[28px] leading-[1.2] font-semibold normal-nums text-foreground">
      {children}
    </h1>
  )
}

export function PhoneGroup({
  label,
  inset,
  flush,
  children,
}: { label?: string; inset?: boolean; flush?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <p className={`m-0 pb-0 font-sans text-meta font-normal text-subtle-foreground ${flush ? "px-0" : "px-3"}`}>
          {label}
        </p>
      )}
      <div
        className={`flex flex-col overflow-hidden rounded-lg [&>*+*]:border-t-hairline [&>*+*]:border-t-border ${inset ? "bg-secondary" : "bg-card"}`}
      >
        {children}
      </div>
    </div>
  )
}

export const PHONE_ROW =
  "flex min-h-13 items-center gap-3 rounded-none px-3 py-1.25 text-left font-sans text-title text-foreground hover:bg-accent"

export interface PhoneAction {
  readonly label: string
  readonly tone?: "accent"
  readonly glyph?: ReactNode
  readonly disabled?: boolean
  readonly href?: string
  readonly onClick?: () => void
}

export function PhoneActions({ actions }: { actions: readonly PhoneAction[] }) {
  return (
    <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2.5" data-phone-actions>
      {actions.map((action) => {
        const cls = `grid h-13 cursor-pointer place-items-center px-2.5 font-sans text-body font-semibold no-underline disabled:opacity-50 ${SQUARE_BAR} ${GLASS_HOVER} ${PRESS} ${action.glyph ? "w-13 flex-none" : "min-w-0 flex-1"} ${action.tone === "accent" ? "border-hairline border-transparent bg-primary text-primary-foreground shadow-popover" : `${glass()} text-foreground`}`
        const content = action.glyph ?? <span className="max-w-full truncate">{action.label}</span>
        const press = () => {
          haptic()
          action.onClick?.()
        }
        if (action.href && !action.disabled)
          return (
            <a
              key={action.label}
              href={action.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={action.glyph ? action.label : undefined}
              className={cls}
              onClick={press}
            >
              {content}
            </a>
          )
        return (
          <button
            key={action.label}
            type="button"
            disabled={action.disabled}
            aria-label={action.glyph ? action.label : undefined}
            className={cls}
            onClick={press}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}

export function PhoneFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-13 items-center gap-4 px-3 py-2 font-sans text-body">
      <span className="flex-none text-muted-foreground">{label}</span>
      <span className="ml-auto line-clamp-2 min-w-0 text-right wrap-anywhere text-foreground">{children}</span>
    </div>
  )
}

export function PhoneListRow(props: {
  lead?: ReactNode
  title: string
  trailing?: ReactNode
  subtitle?: string
  onClick: () => void
  onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      className="flex min-h-13 w-full flex-col justify-center gap-0.5 px-3 py-2 text-left hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none"
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
    >
      <span className="flex w-full min-w-0 items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-sans text-body text-foreground">
          {props.lead}
          {props.title}
        </span>
        {props.trailing}
      </span>
      {props.subtitle && (
        <span className="w-full truncate font-sans text-meta text-muted-foreground">{props.subtitle}</span>
      )}
    </button>
  )
}

const ROW =
  "relative flex min-h-15 w-full items-center gap-3 rounded-sm px-3 py-2 text-left active:not-has-[[data-pr-chip]:active]:bg-accent focus-visible:bg-accent focus-visible:outline-none [&>svg]:translate-y-0"
const FLASH =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-accent animate-[fade-out_560ms_ease-in_forwards] motion-reduce:hidden"
const LINE2 = "flex min-w-0 items-center gap-1.5 font-sans text-meta leading-[1.3] text-muted-foreground empty:hidden"

export function PhoneStatusRow(
  props: Omit<ComponentProps<"button">, "className" | "type" | "title"> & {
    lead?: ReactNode
    mark: ReactNode
    title: ReactNode
    dim?: boolean
    flash?: number
    line2: ReactNode
    trail?: ReactNode
    status: ReactNode
  },
) {
  const { lead, mark, title, dim, flash, line2, trail, status, ...rest } = props
  return (
    <button type="button" className={`${ROW} hover:bg-accent data-menu-open:bg-accent`} data-phone-row {...rest}>
      {!!flash && <span key={flash} className={FLASH} aria-hidden="true" data-row-flash />}
      {lead}
      {mark}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={`row-title truncate font-sans text-title ${dim ? "text-muted-foreground" : "text-foreground"}`}
        >
          {title}
        </span>
        <span className={LINE2}>{line2}</span>
      </span>
      {trail}
      {status}
    </button>
  )
}

export function PhoneFoldRow(props: { label: string; a11y: string; expanded: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="-mt-2 flex min-h-11 w-full cursor-pointer items-center gap-1 rounded-sm border-none bg-transparent py-0 pr-3 pl-10.5 text-left font-sans text-meta text-muted-foreground select-none hover:bg-accent active:bg-accent"
      aria-label={props.a11y}
      aria-expanded={props.expanded}
      data-phone-fold
      onClick={props.onToggle}
    >
      <span className="truncate">{props.label}</span>
      <Chevron right={!props.expanded} className={props.expanded ? "rotate-180" : ""} />
    </button>
  )
}

const HEAD_BUTTON =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 pl-1 text-left text-inherit [font:inherit] hover:text-foreground"
const HEAD_ACTION =
  "grid size-11 flex-none cursor-pointer place-items-center border-none bg-transparent text-muted-foreground hover:text-foreground active:text-foreground"

export function PhoneGroupHead(props: {
  label: string
  collapsed: boolean
  onOpen?: (() => void) | undefined
  foldLabel: string
  onToggle: () => void
  view?: { label: string; onClick: (e: MouseEvent<HTMLButtonElement>) => void }
  add?: { label: string; onClick: () => void }
  addGroup?: { label: string; onClick: () => void } | undefined
}) {
  return (
    <>
      <button
        type="button"
        className={HEAD_BUTTON}
        onClick={props.onOpen ?? props.onToggle}
        aria-expanded={props.onOpen ? undefined : !props.collapsed}
        aria-label={props.onOpen ? undefined : props.foldLabel}
      >
        <span className="truncate tracking-[0.06em] uppercase">{props.label}</span>
        {!props.onOpen && props.collapsed && <Chevron right />}
      </button>
      {props.onOpen && (
        <button
          type="button"
          className={HEAD_ACTION}
          aria-expanded={!props.collapsed}
          aria-label={props.foldLabel}
          onClick={props.onToggle}
        >
          <Chevron right={props.collapsed} />
        </button>
      )}
      {(props.view || props.add || props.addGroup) && (
        <span className="-mr-2 flex flex-none items-center gap-2">
          {props.view && (
            <button
              type="button"
              className={HEAD_ACTION}
              aria-label={props.view.label}
              aria-haspopup="menu"
              data-group-view
              onClick={props.view.onClick}
            >
              <Icon name="filter" size="md" />
            </button>
          )}
          {props.addGroup && (
            <button
              type="button"
              className={HEAD_ACTION}
              aria-label={props.addGroup.label}
              aria-haspopup="dialog"
              data-group-add-group
              onClick={props.addGroup.onClick}
            >
              <Icon name="users-plus" size="md" />
            </button>
          )}
          {props.add && (
            <button
              type="button"
              className={HEAD_ACTION}
              aria-label={props.add.label}
              data-group-add
              onClick={props.add.onClick}
            >
              <Icon name="add" size="md" />
            </button>
          )}
        </span>
      )}
    </>
  )
}
