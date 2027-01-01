import type { ComponentProps, MouseEvent, ReactNode } from "react"
import { Chevron } from "./chevron"
import { Dots } from "./dots"
import { GLASS_HOVER, PRESS, SQUARE, SQUARE_BAR, glass } from "./glass"
import { haptic } from "./haptic"
import { Icon } from "./icon"
import { Swap } from "./motion"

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

const CENTER_BAR =
  "@container grid grid-cols-[1fr_minmax(0,auto)_1fr] items-start gap-2 px-1 [--bar-side:2.75rem] has-[>[data-bar-end]>button~button]:[--bar-side:6rem]"

const BACK_ROOM = "flex-none transition-[width,margin,opacity] duration-180 ease-snap motion-reduce:transition-none"

export function PhoneBar(props: {
  back: { label: string; onClick: () => void; kind?: "back" | "close"; away?: boolean }
  title?: string
  center?: ReactNode
  children?: ReactNode
}) {
  const back = <NavButton kind={props.back.kind ?? "back"} label={props.back.label} onClick={props.back.onClick} />
  if (props.center)
    return (
      <div className={CENTER_BAR}>
        <div className="flex h-14 items-center">{back}</div>
        <div className="flex max-w-[max(0px,calc(100cqw-2*var(--bar-side)-1rem))] min-w-0 justify-center">
          {props.center}
        </div>
        <div className="flex h-14 items-center justify-end gap-2" data-bar-end="">
          {props.children}
        </div>
      </div>
    )
  return (
    <div className="relative z-1 flex items-center gap-2 px-1">
      {props.back.away === undefined ? (
        back
      ) : (
        <div className={`${BACK_ROOM} ${props.back.away ? "-mr-2 w-0 opacity-0" : "w-11"}`} inert={props.back.away}>
          {back}
        </div>
      )}
      {props.title && (
        <span className="min-w-0 flex-1 truncate font-sans text-body font-medium text-foreground">{props.title}</span>
      )}
      {props.children}
    </div>
  )
}

const LIST_FRAME =
  "flex min-h-0 w-full flex-1 gap-5 overflow-y-auto scrollbar-none px-3 scroll-pt-(--head-h,0px) scroll-pb-(--tabs-h,0px)"
export const PHONE_LIST = `${LIST_FRAME} flex-col pt-(--head-h,0px) after:-mt-5 after:h-[calc(var(--list-end,2rem)+var(--tabs-h,0px))] after:flex-none after:content-['']`
export const PHONE_LIST_UP = `${LIST_FRAME} flex-col-reverse before:-mt-5 before:h-[calc(var(--list-end,2rem)+var(--tabs-h,0px))] before:flex-none before:content-['']`
export const PHONE_LIST_UP_HEAD = "order-1 mb-auto pt-(--head-h,0px)"

export function PhoneTitle({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <h1 className="m-0 min-w-0 flex-1 font-sans text-[30px] leading-[1.2] font-semibold tracking-tight normal-nums text-balance text-foreground">
        {children}
      </h1>
      {trailing}
    </div>
  )
}

const QUIET = "text-[color-mix(in_oklab,var(--muted-foreground)_85%,var(--foreground))]"
const GROUP_RULES =
  "[&>*+*]:relative [&>*+*]:before:pointer-events-none [&>*+*]:before:absolute [&>*+*]:before:top-0 [&>*+*]:before:right-0 [&>*+*]:before:left-[var(--rule-x,--spacing(4))] [&>*+*]:before:border-t-hairline [&>*+*]:before:border-t-border/60 [&>*:has([data-rule])]:before:hidden [&>*+*_[data-rule]]:border-t-hairline [&_[data-rule]]:border-t-border/60"

export function PhoneGroup({ label, inset, children }: { label?: string; inset?: boolean; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {label && <h2 className="m-0 px-4 font-sans text-meta font-medium text-subtle-foreground">{label}</h2>}
      <div
        className={`flex flex-col overflow-hidden ${GROUP_RULES} ${inset ? "rounded-overlay bg-control" : "rounded-panel outline-hairline outline-border bg-panel"}`}
      >
        {children}
      </div>
    </section>
  )
}

export const PHONE_ROW =
  "flex min-h-13 items-center gap-3 rounded-none px-4 py-1 text-left font-sans text-title text-foreground hover:bg-accent"

export interface PhoneAction {
  readonly id?: string
  readonly label: string
  readonly tone?: "accent"
  readonly glyph?: ReactNode
  readonly disabled?: boolean
  readonly busy?: boolean
  readonly href?: string
  readonly onClick?: () => void
}

export function PhoneActions({ actions }: { actions: readonly PhoneAction[] }) {
  return (
    <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2" data-phone-actions>
      {actions.map((action) => {
        const cls = `grid h-13 cursor-pointer place-items-center px-4 font-sans text-body font-medium no-underline not-aria-busy:disabled:opacity-50 ${SQUARE_BAR} ${GLASS_HOVER} ${PRESS} ${action.glyph ? "w-13 flex-none" : "min-w-0 flex-1"} ${action.tone === "accent" ? "border-hairline border-transparent bg-primary text-primary-foreground shadow-popover" : `${glass()} text-foreground`}`
        const content = action.glyph ?? (
          <Swap on={action.label} className="flex max-w-full min-w-0 items-center gap-2">
            <span className="truncate">{action.label}</span>
            {action.busy && <Dots />}
          </Swap>
        )
        const press = () => {
          haptic()
          action.onClick?.()
        }
        if (action.href && !action.disabled)
          return (
            <a
              key={action.id ?? action.label}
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
            key={action.id ?? action.label}
            type="button"
            aria-busy={action.busy || undefined}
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

const FACT = "flex min-h-13 items-center gap-4 px-4 py-2 font-sans text-body"

export function PhoneFact(props: { label: string; children: ReactNode; onClick?: () => void }) {
  const fact = (
    <>
      <span className={`flex-none ${QUIET}`}>{props.label}</span>
      <span className="ml-auto line-clamp-2 min-w-0 text-right wrap-anywhere text-foreground">{props.children}</span>
    </>
  )
  if (!props.onClick) return <div className={FACT}>{fact}</div>
  return (
    <button
      type="button"
      className={`${FACT} w-full cursor-pointer border-none bg-transparent text-left hover:bg-accent active:bg-accent`}
      onClick={props.onClick}
    >
      {fact}
      <Chevron right className="-ml-2 flex-none text-subtle-foreground" />
    </button>
  )
}

const LIST_ROW =
  "flex w-full cursor-pointer items-stretch border-none bg-transparent p-0 pl-4 text-left font-sans text-foreground transition-colors duration-120 hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none motion-reduce:transition-none"
const LIST_LEAD = "mr-3 grid flex-none items-center justify-items-start"
const LIST_BODY = "flex min-w-0 flex-1 pr-4"

export function PhoneListRow(props: {
  lead?: ReactNode
  unread?: string | false
  title: string
  trailing?: ReactNode
  subtitle?: ReactNode
  onClick: () => void
  onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      className={`${LIST_ROW} relative`}
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
    >
      {props.unread && (
        <span
          className="absolute inset-y-0 left-0 grid w-4 place-items-center"
          data-align-skip="hangs in the card's margin"
        >
          <span className="size-2 rounded-full bg-primary" data-unread />
          <span className="sr-only">{props.unread}</span>
        </span>
      )}
      {props.lead && <span className={`${LIST_LEAD} w-8`}>{props.lead}</span>}
      <span className={`${LIST_BODY} min-h-16 flex-col justify-center gap-1 py-2.5`} data-rule>
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="line-clamp-2 min-w-0 flex-1 text-title leading-[1.25] font-medium wrap-anywhere">
            {props.title}
          </span>
          {props.trailing}
        </span>
        {props.subtitle && <span className={`truncate text-meta leading-[1.3] ${QUIET}`}>{props.subtitle}</span>}
      </span>
    </button>
  )
}

export const PhoneChevron = () => (
  <Icon name="chevron-right" size="sm" className="flex-none text-subtle-foreground opacity-60" />
)

export function PhoneNavRow(
  props: Omit<ComponentProps<"button">, "className" | "type" | "children"> & {
    icon: ReactNode
    label: string
    note?: ReactNode
  },
) {
  const { icon, label, note, ...rest } = props
  return (
    <button type="button" className={LIST_ROW} {...rest}>
      <span className={`${LIST_LEAD} w-6 text-muted-foreground`}>{icon}</span>
      <span className={`${LIST_BODY} min-h-13 items-center gap-2 py-2`} data-rule>
        <span className="min-w-0 flex-1 text-title leading-[1.25] wrap-anywhere">{label}</span>
        {note}
        <PhoneChevron />
      </span>
    </button>
  )
}

const ROW = "relative flex min-h-16 w-full items-stretch gap-3 rounded-none px-4 text-left [&>svg]:translate-y-0"
const ROW_PRESS =
  "hover:bg-accent active:not-has-[[data-pr-chip]:active]:bg-accent focus-visible:bg-accent focus-visible:outline-none data-menu-open:bg-accent"
const FLASH =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-accent animate-[fade-out_560ms_ease-in_forwards] motion-reduce:hidden"
const LINE2 = `flex min-w-0 items-center gap-1 font-sans text-meta leading-[1.3] ${QUIET} empty:hidden`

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
    pressing?: string
  },
) {
  const { lead, mark, title, dim, flash, line2, trail, status, pressing, ...rest } = props
  const press = pressing ? { "data-pressing": pressing, "aria-busy": true } : {}
  const body = (
    <>
      {!!flash && <span key={flash} className={FLASH} aria-hidden="true" data-row-flash />}
      {lead}
      <span className="grid w-8 flex-none items-center justify-items-start self-center">{mark}</span>
      <span className="-mr-4 flex min-w-0 flex-1 items-stretch gap-3 pr-4" data-rule>
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-2">
          <span className={`row-title truncate font-sans text-title ${dim ? QUIET : "text-foreground"}`}>{title}</span>
          <span className={LINE2}>{line2}</span>
        </span>
        {(trail || status) && (
          <span className="flex flex-none items-center gap-3 self-center">
            {trail}
            {status}
          </span>
        )}
      </span>
    </>
  )
  return rest.onClick ? (
    <button type="button" className={`${ROW} ${ROW_PRESS}`} data-phone-row {...rest} {...press}>
      {body}
    </button>
  ) : (
    <div className={ROW} data-phone-row {...(rest as object)} {...press}>
      {body}
    </div>
  )
}

export function PhoneFoldRow(props: { label: string; a11y: string; expanded: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`flex min-h-11 w-full cursor-pointer items-center gap-1 rounded-none border-none bg-transparent py-0 pr-4 pl-15 text-left font-sans text-meta ${QUIET} select-none hover:bg-accent active:bg-accent`}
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
  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 text-left text-inherit [font:inherit] hover:text-foreground"
const HEAD_ACTION =
  "grid size-11 flex-none cursor-pointer place-items-center rounded-icon border-none bg-transparent text-muted-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground active:bg-accent active:text-foreground motion-reduce:transition-none"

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
        <span className="truncate">{props.label}</span>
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
