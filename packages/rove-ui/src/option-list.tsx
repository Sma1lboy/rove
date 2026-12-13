import { Fragment, type ReactNode, useEffect, useRef, useState } from "react"
import { Chevron } from "./chevron"
import { Mark } from "./glyph"
import { usePhoneWide } from "./phone-wide"
import {
  CHECK,
  CHECK_AFTER,
  CLIP,
  CLIP_HEAD,
  DIM,
  EMPTY_NOTE,
  GROUP,
  HEADING,
  HINT,
  MENU,
  MENU_INPUT,
  NAME,
  OPTION_DETAIL,
  OPTION_TEXT,
  ROWS,
  RULE,
  rowClass,
} from "./popover-recipes"

const digitRow = (key: string, count: number): number | null =>
  /^[1-9]$/.test(key) && Number(key) <= count ? Number(key) - 1 : null

const BACK_ROW =
  "group/back flex w-full min-w-0 items-center gap-1.5 rounded-[calc(var(--radius)-6px)] px-2 py-1 text-left font-medium text-foreground touch:py-2.5 w-narrow:min-h-11 w-narrow:gap-2 w-narrow:rounded-sm w-narrow:py-2 w-narrow:font-sans w-narrow:text-body w-narrow:font-semibold transition-[color,background-color,scale] duration-120 ease-out hover:bg-accent active:scale-97 active:bg-accent focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:active:scale-none"

const BACK_CHEVRON =
  "rotate-90 -ml-0.75 text-muted-foreground group-hover/back:-translate-x-0.5 group-hover/back:text-foreground motion-reduce:group-hover/back:translate-x-0"

export function MenuBackRow(props: {
  readonly label: string
  readonly trail?: ReactNode
  readonly title?: string
  readonly ruled?: boolean
  readonly onHover?: () => void
  readonly onClick: () => void
}) {
  return (
    <>
      <button
        type="button"
        className={BACK_ROW}
        tabIndex={-1}
        title={props.title}
        onMouseMove={props.onHover}
        onClick={props.onClick}
      >
        <Chevron className={BACK_CHEVRON} />
        <span className={props.trail ? "flex-none whitespace-nowrap" : "min-w-0 truncate"}>{props.label}</span>
        {props.trail}
      </button>
      {props.ruled !== false && <div className={RULE} />}
    </>
  )
}

export type Option = {
  readonly id: string
  readonly label: string
  readonly mark?: ReactNode
  readonly dim?: boolean
  readonly disabled?: boolean
  readonly pinned?: boolean
  readonly note?: string
  readonly detail?: string
}

export function OptionRow(props: {
  option: Option
  checked: boolean
  multi: boolean
  cursor: boolean
  digit?: number
  onHover: () => void
  onPick: () => void
}) {
  return (
    <button
      type="button"
      role={props.multi ? "menuitemcheckbox" : "menuitemradio"}
      aria-checked={props.checked}
      tabIndex={-1}
      disabled={props.option.disabled}
      className={rowClass({ cursor: props.cursor, dim: props.option.dim })}
      onMouseMove={props.onHover}
      onClick={props.onPick}
    >
      {props.option.mark && <span className="flex-none self-center">{props.option.mark}</span>}
      {props.option.detail ? (
        <span className={OPTION_TEXT}>
          <span className={CLIP}>{props.option.label}</span>
          <span className={OPTION_DETAIL}>{props.option.detail}</span>
        </span>
      ) : (
        <span className={CLIP}>{props.option.label}</span>
      )}
      {props.option.note && <span className={`${DIM} ml-auto flex-none text-warning`}>{props.option.note}</span>}
      {props.checked ? (
        <span className={CHECK} aria-hidden="true">
          <Mark is="check" />
        </span>
      ) : (
        props.digit !== undefined &&
        !props.option.disabled && (
          <span className={`${DIM} flex-none text-muted-foreground touch:hidden`}>{props.digit}</span>
        )
      )}
    </button>
  )
}

export interface PickRow {
  readonly key: string
  readonly text: string
  readonly dim?: string
  readonly title?: string
  readonly dimPath?: boolean
  readonly ruled?: boolean
  readonly checked?: boolean
}

export function SearchList(props: {
  placeholder: string
  empty: string
  rows: readonly PickRow[]
  query: string
  onQuery: (value: string) => void
  extra?: PickRow | null
  more?: readonly PickRow[]
  moreLabel?: string
  pinned?: PickRow | null
  hint?: string
  onPick: (key: string, add: boolean) => void
}) {
  const [cursor, setCursor] = useState(0)
  const all = [
    ...(props.extra ? [props.extra] : []),
    ...props.rows,
    ...(props.more ?? []),
    ...(props.pinned ? [props.pinned] : []),
  ]
  const listed = props.pinned ? all.slice(0, -1) : all
  const at = Math.min(cursor, Math.max(0, all.length - 1))
  const active = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const rows = props.rows
  useEffect(() => {
    if (at >= 0 && rows) active.current?.scrollIntoView({ block: "nearest" })
  }, [at, rows])
  const row = (item: PickRow, i: number) => (
    <button
      type="button"
      aria-current={item.checked === true}
      ref={i === at ? active : undefined}
      tabIndex={-1}
      title={item.title}
      className={rowClass({ cursor: i === at })}
      onMouseMove={() => setCursor(i)}
      onClick={(e) => props.onPick(item.key, e.shiftKey || e.metaKey || e.ctrlKey)}
    >
      <span className={NAME}>{item.text}</span>
      {item.dim && (
        <span className={`${DIM} text-muted-foreground ${item.dimPath ? CLIP_HEAD : CLIP}`}>
          {item.dimPath ? <bdi>{item.dim}</bdi> : item.dim}
        </span>
      )}
      {item.checked && (
        <span className={item.dim ? CHECK_AFTER : CHECK} aria-hidden="true">
          <Mark is="check" />
        </span>
      )}
    </button>
  )
  return (
    <div className={MENU}>
      <input
        ref={field}
        className={MENU_INPUT}
        spellCheck={false}
        placeholder={props.placeholder}
        value={props.query}
        onChange={(e) => {
          setCursor(0)
          props.onQuery(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault()
            setCursor(Math.max(0, Math.min(all.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))))
          } else if (e.key === "Enter") {
            e.preventDefault()
            const row = all[at]
            if (row) props.onPick(row.key, e.shiftKey || e.metaKey || e.ctrlKey)
          }
        }}
      />
      <div className={ROWS}>
        {listed.length === 0 && <p className={`${EMPTY_NOTE} text-muted-foreground`}>{props.empty}</p>}
        {listed.map((item, i) => (
          <Fragment key={item.key}>
            {props.moreLabel && item === props.more?.[0] && (
              <p className={`${GROUP} text-muted-foreground`}>{props.moreLabel}</p>
            )}
            {item.ruled && i > 0 && <div className={RULE} />}
            {row(item, i)}
          </Fragment>
        ))}
      </div>
      {props.pinned && (
        <>
          <div className={RULE} />
          {row(props.pinned, all.length - 1)}
        </>
      )}
      {props.hint && <p className={`${HINT} text-subtle-foreground touch:hidden`}>{props.hint}</p>}
    </div>
  )
}

export function OptionList(props: {
  heading: string
  options: readonly Option[]
  value: string
  values?: readonly string[]
  onPick: (id: string) => void
  digits?: boolean
  onBack?: () => void
  footer?: ReactNode
  narrow?: boolean
}) {
  const measured = usePhoneWide()
  const narrow = props.narrow ?? measured
  const [cursor, setCursor] = useState(() => {
    const hit = props.options.findIndex((o) => o.id === props.value)
    return narrow ? hit : Math.max(0, hit)
  })
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])
  useEffect(() => {
    if (cursor >= 0)
      root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]')[cursor]?.scrollIntoView?.({ block: "nearest" })
  }, [cursor])
  const pinned = props.options.filter((o) => o.pinned)
  const row = (option: Option, i: number) => (
    <OptionRow
      key={option.id}
      option={option}
      checked={props.values ? props.values.includes(option.id) : option.id === props.value}
      multi={props.values !== undefined}
      cursor={i === cursor}
      digit={props.digits && i < 9 ? i + 1 : undefined}
      onHover={() => setCursor(i)}
      onPick={() => props.onPick(option.id)}
    />
  )
  return (
    <div
      ref={root}
      role="menu"
      tabIndex={-1}
      className={props.onBack ? `${MENU} motion-safe:animate-fade-in` : MENU}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          const last = Math.max(0, props.options.length - 1)
          const next =
            e.key === "ArrowDown"
              ? cursor < 0
                ? 0
                : Math.min(last, cursor + 1)
              : cursor < 0
                ? last
                : Math.max(0, cursor - 1)
          setCursor(next)
        } else if (e.key === "Enter") {
          e.preventDefault()
          const option = props.options[cursor]
          if (option && !option.disabled) props.onPick(option.id)
        } else if (props.onBack && (e.key === "Escape" || e.key === "ArrowLeft")) {
          e.preventDefault()
          e.stopPropagation()
          props.onBack()
        } else {
          const digit = props.digits ? digitRow(e.key, props.options.length) : null
          const option = digit === null ? undefined : props.options[digit]
          if (!option || option.disabled) return
          e.preventDefault()
          props.onPick(option.id)
        }
      }}
    >
      {props.onBack ? (
        <MenuBackRow label={props.heading} onHover={() => setCursor(-1)} onClick={props.onBack} />
      ) : (
        <p className={HEADING}>{props.heading}</p>
      )}
      <div className={`${ROWS} gap-1`}>{props.options.map((o, i) => !o.pinned && row(o, i))}</div>
      {pinned.length > 0 && <div className={RULE} />}
      {props.options.map((o, i) => o.pinned && row(o, i))}
      {props.footer}
    </div>
  )
}
