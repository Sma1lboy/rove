import { type Placement, autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom"
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { t } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import { useNarrow } from "./layout.ts"
import { type Choice, digitRow } from "./new-session.ts"
import { hideTip } from "./tooltip.ts"
import { reducedMotion } from "./ui.ts"
import { CHAT_CHIP, CHAT_CHIP_WRAP } from "./ui/chat-composer.tsx"
import {
  BRANCHES,
  CHECK,
  CHECK_AFTER,
  CLIP,
  CLIP_HEAD,
  type ChipYield,
  DIM,
  EMPTY_NOTE,
  FIELD,
  GROUP,
  HEADING,
  HINT,
  MENU,
  MENU_INPUT,
  NAME,
  ROWS,
  RULE,
  chipClass,
  chipWrap,
  popClass,
  rowClass,
} from "./ui/composer.ts"
import { Mark } from "./ui/glyph.tsx"
import { haptic } from "./ui/haptic.ts"
import { MenuBackRow } from "./ui/menu-back.tsx"
import { Sheet } from "./ui/sheet.tsx"
import { INPUT, KICKER } from "./ui/text.ts"

const POP_LEAVE_MS = 140
const POP_PAD = 8
const POP_GAP = 6

function clipRightEdge(el: HTMLElement): number {
  let edge = window.innerWidth - POP_PAD
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowX
    if (overflow === "hidden" || overflow === "clip" || overflow === "auto" || overflow === "scroll") {
      edge = Math.min(edge, node.getBoundingClientRect().right - POP_PAD)
    }
  }
  return edge
}

function preferredAlign(
  anchor: HTMLElement,
  width: number,
  align?: "start" | "end",
  yields?: ChipYield,
): "start" | "end" {
  if (align === "end" || yields === "trail") return "end"
  const box = anchor.getBoundingClientRect()
  const rightEdge = clipRightEdge(anchor)
  if (box.left + width > rightEdge && box.right - width >= POP_PAD) return "end"
  return align ?? "start"
}

export function ChipPopover(props: {
  label: ReactNode
  title: string
  field: string
  disabled?: boolean
  yields?: ChipYield
  align?: "start" | "end"
  sans?: boolean
  chat?: boolean
  onClose?: () => void
  children: (close: () => void) => ReactNode
}) {
  const [phase, setPhase] = useState<"closed" | "open" | "leaving">("closed")
  const [resolvedAlign, setResolvedAlign] = useState<"start" | "end">(
    props.align === "end" || props.yields === "trail" ? "end" : "start",
  )
  const open = phase === "open"
  const leaving = phase === "leaving"
  const narrow = useNarrow()
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose
  useEffect(() => {
    if (phase === "closed") onClose.current?.()
  }, [phase])
  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => setPhase("closed"), POP_LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const anchor = button.current
    const el = pop.current
    if (!open || narrow || !anchor || !el) return
    const side = preferredAlign(anchor, el.offsetWidth, props.align, props.yields)
    setResolvedAlign(side)
    const box = anchor.getBoundingClientRect()
    const rawX = side === "end" ? box.right - el.offsetWidth : box.left
    const x0 = Math.max(POP_PAD, Math.min(window.innerWidth - POP_PAD - el.offsetWidth, rawX))
    const rawY = box.top - POP_GAP - el.offsetHeight
    const y0 = rawY >= POP_PAD ? rawY : Math.min(window.innerHeight - POP_PAD - el.offsetHeight, box.bottom + POP_GAP)
    el.style.left = `${Math.round(x0)}px`
    el.style.top = `${Math.round(Math.max(POP_PAD, y0))}px`
    const placement: Placement = side === "end" ? "top-end" : "top-start"
    const fallbackPlacements: Placement[] =
      side === "end" ? ["top-start", "bottom-end", "bottom-start"] : ["top-end", "bottom-start", "bottom-end"]
    let live = true
    const update = () => {
      void computePosition(anchor, el, {
        strategy: "fixed",
        placement,
        middleware: [offset(POP_GAP), flip({ fallbackPlacements, padding: POP_PAD }), shift({ padding: POP_PAD })],
      }).then((pos) => {
        if (!live) return
        el.style.left = `${Math.round(pos.x)}px`
        el.style.top = `${Math.round(pos.y)}px`
        setResolvedAlign(pos.placement.endsWith("-end") ? "end" : "start")
      })
    }
    const stop = autoUpdate(anchor, el, update)
    return () => {
      live = false
      stop()
    }
  }, [open, narrow, props.align, props.yields])
  const dismiss = (refocus: boolean) => {
    if (narrow || reducedMotion()) setPhase("closed")
    else setPhase((now) => (now === "open" ? "leaving" : now))
    if (refocus) button.current?.focus()
  }
  const close = () => dismiss(true)
  useEffect(() => {
    if (!open || narrow) return
    const away = (e: MouseEvent) => {
      const target = e.target as Node
      if (!root.current?.contains(target) && !pop.current?.contains(target))
        setPhase((now) => (reducedMotion() ? "closed" : now === "open" ? "leaving" : now))
    }
    window.addEventListener("pointerdown", away, true)
    return () => window.removeEventListener("pointerdown", away, true)
  }, [open, narrow])
  return (
    <span
      ref={root}
      className={props.chat ? CHAT_CHIP_WRAP : chipWrap(props.yields)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <button
        ref={button}
        type="button"
        className={props.chat ? CHAT_CHIP : chipClass()}
        data-field={props.field}
        title={props.title}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={props.disabled}
        onClick={() => {
          if (open) return dismiss(false)
          hideTip()
          if (narrow) haptic()
          setPhase("open")
        }}
      >
        {typeof props.label === "string" ? <span className={CLIP}>{props.label}</span> : props.label}
      </button>
      {phase !== "closed" &&
        (narrow ? (
          <Sheet label={props.title} onClose={close}>
            {(slide) => <div className="flex min-h-0 flex-col px-1.5">{props.children(slide)}</div>}
          </Sheet>
        ) : (
          createPortal(
            <div
              ref={pop}
              className={popClass(leaving, { align: resolvedAlign, sans: props.sans })}
              inert={leaving || undefined}
              aria-hidden={leaving || undefined}
              onAnimationEnd={(e) => {
                if (leaving && e.target === e.currentTarget) setPhase("closed")
              }}
            >
              {props.children(close)}
            </div>,
            document.body,
          )
        ))}
    </span>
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll when the cursor or the list moves
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" })
  }, [at, props.rows])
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
        <span className={`${DIM} text-muted ${item.dimPath ? CLIP_HEAD : CLIP}`}>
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
        className={MENU_INPUT}
        // biome-ignore lint/a11y/noAutofocus: the popover's only field
        autoFocus
        spellCheck={false}
        placeholder={props.placeholder}
        value={props.query}
        onChange={(e) => {
          setCursor(0)
          props.onQuery(e.target.value)
        }}
        onKeyDown={(e) => {
          if (composing(e)) return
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
        {listed.length === 0 && <p className={`${EMPTY_NOTE} text-muted`}>{props.empty}</p>}
        {listed.map((item, i) => (
          <Fragment key={item.key}>
            {props.moreLabel && item === props.more?.[0] && <p className={`${GROUP} text-muted`}>{props.moreLabel}</p>}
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
      {props.hint && <p className={`${HINT} text-subtle touch:hidden`}>{props.hint}</p>}
    </div>
  )
}

type Option = Choice & {
  readonly mark?: ReactNode
  readonly dim?: boolean
  readonly disabled?: boolean
  readonly pinned?: boolean
  readonly note?: string
}

function OptionRow(props: {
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
      <span className={CLIP}>{props.option.label}</span>
      {props.option.note && <span className={`${DIM} ml-auto flex-none text-warning`}>{props.option.note}</span>}
      {props.checked ? (
        <span className={CHECK} aria-hidden="true">
          <Mark is="check" />
        </span>
      ) : (
        props.digit !== undefined &&
        !props.option.disabled && <span className={`${DIM} flex-none keys-only text-muted`}>{props.digit}</span>
      )}
    </button>
  )
}

export function ChoiceMenu(props: {
  heading: string
  options: readonly Option[]
  value: string
  values?: readonly string[]
  onPick: (id: string) => void
  digits?: boolean
  onBack?: () => void
  footer?: ReactNode
}) {
  const [cursor, setCursor] = useState(() =>
    Math.max(
      0,
      props.options.findIndex((o) => o.id === props.value),
    ),
  )
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])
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
        if (e.ctrlKey || e.metaKey || e.altKey || composing(e)) return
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
        <p className={`${HEADING} ${KICKER} text-muted`}>{props.heading}</p>
      )}
      <div className={`${ROWS} gap-1`}>{props.options.map((o, i) => !o.pinned && row(o, i))}</div>
      {pinned.length > 0 && <div className={RULE} />}
      {props.options.map((o, i) => o.pinned && row(o, i))}
      {props.footer}
    </div>
  )
}

export interface BranchRepo {
  readonly path: string
  readonly name: string
  readonly primary: boolean
  readonly branches: readonly string[]
  readonly current: string
  readonly base: string
}

export function BranchesMenu(props: {
  repos: readonly BranchRepo[]
  branch: string
  onBranch: (value: string) => void
  onBase: (path: string, ref: string) => void
}) {
  return (
    <div className={`${MENU} ${BRANCHES}`}>
      <p className={`${HEADING} ${KICKER} text-muted`}>{t("newSession.branches")}</p>
      <label className={FIELD}>
        <span className="text-muted">{t("newSession.branchName")}</span>
        <input
          className={INPUT}
          // biome-ignore lint/a11y/noAutofocus: the menu's first field
          autoFocus
          spellCheck={false}
          placeholder={t("newSession.branchNamePlaceholder")}
          value={props.branch}
          onChange={(e) => props.onBranch(e.target.value)}
        />
      </label>
      {props.repos.map((repo) => (
        <label key={repo.path} className={FIELD}>
          <span>
            {repo.name}
            {repo.primary && <span className="text-muted"> {t("newSession.primary")}</span>}
          </span>
          <select
            className={INPUT}
            aria-label={repo.name}
            value={repo.base || repo.current}
            onChange={(e) => props.onBase(repo.path, e.target.value)}
          >
            {(repo.branches.includes(repo.base || repo.current)
              ? repo.branches
              : [repo.base || repo.current, ...repo.branches]
            )
              .filter((name) => name !== "")
              .map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      ))}
    </div>
  )
}
