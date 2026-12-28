import { Command, CommandInput, CommandItem, CommandList } from "@ui-sdk/react/command"
import { Listbox, ListboxItem, ListboxSeparator, createListboxController } from "@ui-sdk/react/listbox"
import { Fragment, type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { Chevron } from "./chevron"
import { Mark } from "./glyph"
import { rowsIn } from "./motion"
import { usePhoneWide } from "./phone-wide"
import {
  CHECK,
  CHECK_AFTER,
  CLIP,
  CLIP_HEAD,
  DIM,
  GROUP,
  HEADING,
  HINT,
  MENU,
  MENU_INPUT,
  NAME,
  OPTION_DETAIL,
  OPTION_TEXT,
  ROW,
  ROWS,
  RULE,
  rowClass,
} from "./popover-recipes"

const RANGE_KEYS = new Set(["ArrowUp", "ArrowDown", "Home", "End", " ", "Enter"])
const digitRow = (key: string, count: number): number | null =>
  /^[1-9]$/.test(key) && Number(key) <= count ? Number(key) - 1 : null

const BACK_ROW = `group/back ${ROW} min-w-0 text-foreground w-narrow:font-semibold transition-[color,background-color,scale] duration-120 ease-out hover:bg-accent active:scale-97 active:bg-accent focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:active:scale-none`

const BACK_CHEVRON =
  "rotate-90 text-muted-foreground group-hover/back:-translate-x-0.5 group-hover/back:text-foreground motion-reduce:group-hover/back:translate-x-0"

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
      className={rowClass({ cursor: props.cursor, dim: props.option.dim, on: props.checked && !props.multi })}
      onMouseMove={props.onHover}
      onClick={props.onPick}
    >
      <OptionBody option={props.option} checked={props.checked} digit={props.digit} />
    </button>
  )
}

export interface PickRow {
  readonly key: string
  readonly text: string
  readonly detail?: string
  readonly dim?: string
  readonly title?: string
  readonly dimPath?: boolean
  readonly ruled?: boolean
  readonly checked?: boolean
}

const touchStillClicks = (e: PointerEvent) => {
  if (e.pointerType === "touch") e.stopPropagation()
}
const itemValue = (key: string) => `k${key}`
const withMods = (e: Event) =>
  e instanceof MouseEvent || e instanceof KeyboardEvent ? e.shiftKey || e.metaKey || e.ctrlKey : false
const ITEM = "data-disabled:cursor-default data-disabled:opacity-50"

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
  autoFocus?: boolean
  back?: { readonly label: string; readonly onClick: () => void }
  footer?: ReactNode
}) {
  const listed = [...(props.extra ? [props.extra] : []), ...props.rows, ...(props.more ?? [])]
  const phone = usePhoneWide()
  const oneFill = phone && listed.some((item) => item.checked)
  const row = (item: PickRow) => (
    <CommandItem
      key={item.key}
      value={itemValue(item.key)}
      label={item.text}
      title={item.title}
      aria-current={item.checked === true}
      className={(s) =>
        `${rowClass({ cursor: s.highlighted && (!oneFill || item.checked === true), on: item.checked })} ${ITEM}`
      }
      onSelect={(e) => props.onPick(item.key, withMods(e))}
    >
      {item.detail ? (
        <span className={OPTION_TEXT}>
          <span className={CLIP} data-tip={item.text} data-tip-cut="">
            {item.text}
          </span>
          <span className={OPTION_DETAIL}>{item.detail}</span>
        </span>
      ) : (
        <span
          className={item.dim ? `${NAME} max-w-[70%] overflow-hidden text-ellipsis` : CLIP}
          data-tip={item.text}
          data-tip-cut=""
        >
          {item.text}
        </span>
      )}
      {item.dim && (
        <span className={`${DIM} text-meta text-subtle-foreground ${item.dimPath ? CLIP_HEAD : CLIP}`}>
          {item.dimPath ? <bdi>{item.dim}</bdi> : item.dim}
        </span>
      )}
      {(item.checked || (item.dim && item.checked === false)) && (
        <span className={`${item.dim ? CHECK_AFTER : CHECK} ${item.checked ? "" : "invisible"}`} aria-hidden="true">
          <Mark is="check" />
        </span>
      )}
    </CommandItem>
  )
  return (
    <Command className={MENU} query={props.query} onQueryChange={(q) => props.onQuery(q)} filter={false}>
      {props.back && <MenuBackRow label={props.back.label} ruled={false} onClick={props.back.onClick} />}
      <CommandInput
        className={MENU_INPUT}
        autoFocus={props.autoFocus ?? true}
        spellCheck={false}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
      />
      <CommandList className="flex min-h-0 flex-col" onPointerDownCapture={touchStillClicks}>
        <div className={ROWS}>
          {listed.length === 0 && (
            <p className="m-0 px-3 py-5 text-center text-meta text-muted-foreground">{props.empty}</p>
          )}
          {listed.map((item, i) => (
            <Fragment key={item.key}>
              {props.moreLabel && item === props.more?.[0] && (
                <p className={`${GROUP} text-muted-foreground`}>{props.moreLabel}</p>
              )}
              {item.ruled && i > 0 && <div className={RULE} />}
              {row(item)}
            </Fragment>
          ))}
        </div>
        {props.pinned && (
          <>
            <div className={RULE} />
            {row(props.pinned)}
          </>
        )}
      </CommandList>
      {props.footer}
      {props.hint && <p className={`${HINT} text-subtle-foreground touch:hidden`}>{props.hint}</p>}
    </Command>
  )
}

function OptionBody(props: { option: Option; checked: boolean; digit?: number }) {
  return (
    <>
      {props.option.mark && <span className="flex-none">{props.option.mark}</span>}
      {props.option.detail ? (
        <span className={OPTION_TEXT}>
          <span className={CLIP} data-tip={props.option.label} data-tip-cut="">
            {props.option.label}
          </span>
          <span className={OPTION_DETAIL}>{props.option.detail}</span>
        </span>
      ) : (
        <span className={CLIP} data-tip={props.option.label} data-tip-cut="">
          {props.option.label}
        </span>
      )}
      {props.option.note && (
        <span
          className={`${DIM} max-w-[50%] min-w-0 flex-none truncate text-meta text-warning in-[.bg-selected]:text-[color-mix(in_oklab,var(--warning)_85%,var(--foreground))]`}
          data-tip={props.option.note}
          data-tip-cut=""
        >
          {props.option.note}
        </span>
      )}
      {props.checked ? (
        <span className={CHECK} aria-hidden="true">
          <Mark is="check" />
        </span>
      ) : (
        props.digit !== undefined &&
        !props.option.disabled && (
          <span className={`${DIM} flex-none font-mono text-meta text-subtle-foreground touch:hidden`}>
            {props.digit}
          </span>
        )
      )}
    </>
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
  autoFocus?: boolean
}) {
  const multi = props.values !== undefined
  const measured = usePhoneWide()
  const narrow = props.narrow ?? measured
  const head = useId()
  const [list] = useState(createListboxController<string>)
  const root = useRef<HTMLDivElement>(null)
  const checked = (o: Option) => (props.values ? props.values.includes(o.id) : o.id === props.value)
  const lit = narrow && !props.options.some(checked)
  const focus = props.autoFocus ?? true
  useEffect(() => {
    if (focus) list.focus()
    if (lit) list.highlight(null)
  }, [list, lit, focus])
  useLayoutEffect(() => rowsIn(root.current?.querySelector("[role=listbox]") ?? null), [])
  const pinned = props.options.filter((o) => o.pinned)
  const item = (option: Option, i: number) => (
    <ListboxItem
      key={option.id}
      value={option.id}
      disabled={option.disabled}
      className={(s) =>
        `${rowClass({ cursor: s.highlighted, dim: option.dim, on: !multi && checked(option) })} ${ITEM}`
      }
      onPointerMove={() => list.getHighlighted() !== option.id && list.highlight(option.id)}
      onClick={() => !multi && option.id === props.value && !option.disabled && props.onPick(option.id)}
    >
      <OptionBody option={option} checked={checked(option)} digit={props.digits && i < 9 ? i + 1 : undefined} />
    </ListboxItem>
  )
  return (
    <div
      ref={root}
      className={props.onBack ? `${MENU} motion-safe:animate-fade-in` : MENU}
      onKeyDownCapture={(e) => {
        if (!multi) return
        const all = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a"
        if (all || (e.shiftKey && RANGE_KEYS.has(e.key))) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || e.keyCode === 229) return
        if (props.onBack && (e.key === "Escape" || e.key === "ArrowLeft")) {
          e.preventDefault()
          e.stopPropagation()
          props.onBack()
          return
        }
        if ((e.key === "Enter" || e.key === " ") && !multi && list.getHighlighted() === props.value) {
          props.onPick(props.value)
          return
        }
        const digit = props.digits ? digitRow(e.key, props.options.length) : null
        const option = digit === null ? undefined : props.options[digit]
        if (!option || option.disabled) return
        e.preventDefault()
        props.onPick(option.id)
      }}
    >
      {props.onBack ? (
        <MenuBackRow label={props.heading} onHover={() => list.highlight(null)} onClick={props.onBack} />
      ) : (
        <p id={head} className={HEADING}>
          {props.heading}
        </p>
      )}
      <Listbox<string, boolean>
        controller={list}
        aria-label={props.onBack ? props.heading : undefined}
        aria-labelledby={props.onBack ? undefined : head}
        multiple={multi}
        activation="manual"
        virtualFocus
        value={(multi ? props.values : props.value) as string}
        onValueChange={(next, details) => {
          details.cancel()
          if (!multi) return next != null && props.onPick(next as string)
          const was = new Set(props.values)
          const now = new Set((next ?? []) as readonly string[])
          const flipped = props.options.filter((o) => was.has(o.id) !== now.has(o.id))
          if (flipped.length === 1) props.onPick(flipped[0].id)
        }}
        className="flex min-h-0 flex-col outline-none"
        onPointerDownCapture={touchStillClicks}
      >
        <div className={ROWS}>{props.options.map((o, i) => !o.pinned && item(o, i))}</div>
        {pinned.length > 0 && <ListboxSeparator className={RULE} />}
        {props.options.map((o, i) => o.pinned && item(o, i))}
      </Listbox>
      {props.footer}
    </div>
  )
}
