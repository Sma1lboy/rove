import { bindLayer, createTypeahead, isTypeaheadKey, keepFocus } from "@ui-sdk/core"
import { type CSSProperties, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Chevron } from "./chevron"
import { Mark } from "./glyph"
import { type MenuItem, type MenuState, menuKeyHit } from "./menu-items"
import { rowsIn } from "./motion"
import { ROW, RULE, SURFACE } from "./popover-recipes"

export * from "./menu-items"

export const menuClass = (sub = false): string =>
  `menu fixed z-40 flex max-h-[calc(100vh-16px)] max-w-[min(26rem,calc(100vw-16px))] ${sub ? "min-w-40" : "min-w-50"} origin-top-left flex-col gap-0.5 overflow-y-auto scrollbar-quiet p-edge-1 ${SURFACE} motion-safe:animate-menu-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-sink-out`

export const menuItemClass = (s: {
  selected?: boolean
  open?: boolean
  danger?: boolean
  off?: boolean
  checked?: boolean
}): string =>
  `${ROW} justify-between focus-visible:outline-none ${
    s.danger && s.selected ? "bg-destructive/10" : s.checked ? "bg-selected" : s.selected || s.open ? "bg-accent" : ""
  } ${s.off ? "cursor-default text-muted-foreground" : s.danger ? "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]" : "text-foreground"} ${s.selected ? "forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight] forced-colors:outline-solid" : ""}`

const MENU_META = "flex-none pl-4 font-mono text-meta font-normal normal-nums"
export const menuKeyClass = (s: { selected?: boolean; danger?: boolean }): string =>
  `${MENU_META} ${s.danger && s.selected ? "text-inherit" : "text-subtle-foreground"} touch:hidden!`
export const menuChevronClass = (lit: boolean): string => `ml-4 ${lit ? "text-foreground" : "text-subtle-foreground"}`
export const MENU_NOTE = "ml-auto flex-none pl-4 text-meta font-normal text-subtle-foreground tabular-nums"
export const MENU_CHECK = "flex-none pl-4 text-title leading-none text-primary"

export const MENU_WHY = "block text-meta font-normal text-subtle-foreground"

export const MENU_SEP = RULE

const SUB_OPEN_MS = 220
const AIM_CHECK_MS = 80
const AIM_MAX_MS = 1200
const SUB_GAP = 4
const SUB_RISE = 4
const SUB_FROM = { "--menu-from": "0.96 0.99" } as CSSProperties

type Spot = { readonly x: number; readonly y: number }
type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }

export function aimsAt(apex: Spot, at: Spot, parent: Box, sub: Box): boolean {
  const right = sub.left + sub.right > parent.left + parent.right
  const strip = Math.min(90, Math.max(56, (parent.right - parent.left) * 0.43))
  if (right ? at.x < parent.right - strip : at.x > parent.left + strip) return false
  const edge = right ? sub.left : sub.right
  const top = { x: edge, y: sub.top }
  const bottom = { x: edge, y: sub.bottom }
  const side = (a: Spot, b: Spot) => (at.x - b.x) * (a.y - b.y) - (a.x - b.x) * (at.y - b.y)
  const turns = [side(apex, top), side(top, bottom), side(bottom, apex)]
  return !(turns.some((v) => v < 0) && turns.some((v) => v > 0))
}

function flip(at: number, size: number, room: number, other = at - size): number {
  return at + size + 8 <= room ? at : Math.max(8, Math.min(other, room - size - 8))
}

function MenuRow(props: {
  item: MenuItem
  selected: boolean
  open?: boolean
  onEnter: () => void
  onLeave: () => void
  onPick: () => void
  rowRef?: (el: HTMLButtonElement | null) => void
}) {
  const { item } = props
  return (
    <button
      ref={props.rowRef}
      type="button"
      role={item.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={item.checked}
      aria-haspopup={item.children ? "menu" : undefined}
      aria-expanded={item.children ? Boolean(props.open) : undefined}
      aria-disabled={item.unavailable ? true : undefined}
      className={menuItemClass({
        selected: props.selected,
        open: props.open,
        danger: item.danger,
        off: Boolean(item.unavailable),
        checked: item.checked,
      })}
      onMouseEnter={props.onEnter}
      onMouseLeave={props.onLeave}
      onClick={props.onPick}
    >
      {item.unavailable ? (
        <span className="min-w-0">
          <span className="block truncate" data-tip={item.label} data-tip-cut="">
            {item.label}
          </span>
          <span className={MENU_WHY}>{item.unavailable}</span>
        </span>
      ) : (
        <span className="flex min-w-0 items-center gap-2">
          {item.icon}
          <span className="min-w-0 truncate" data-tip={item.label} data-tip-cut="">
            {item.label}
          </span>
        </span>
      )}
      {item.note && <span className={MENU_NOTE}>{item.note}</span>}
      {item.children ? (
        <Chevron right className={menuChevronClass(Boolean(props.selected || props.open))} />
      ) : item.checked ? (
        <span className={MENU_CHECK} aria-hidden>
          <Mark is="check" />
        </span>
      ) : (
        item.key &&
        !item.unavailable && (
          <span className={menuKeyClass({ selected: props.selected, danger: item.danger })}>{item.key}</span>
        )
      )}
    </button>
  )
}

type Beside = () => { outer: DOMRect; anchor: DOMRect } | null

export function Menu({ state, onClose }: { state: MenuState | null; onClose: () => void }) {
  const opener = useRef<Element | null>(null)
  const open = state !== null
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement
  }, [open])
  const done = useCallback(() => {
    const back = opener.current
    const now = document.activeElement
    if (back instanceof HTMLElement && back !== document.body && back.isConnected && now?.closest("[role=menu]"))
      back.focus({ preventScroll: true })
    onClose()
  }, [onClose])
  return <Level state={state} onClose={onClose} onDone={done} active />
}

function Level({
  state,
  onClose,
  onDone,
  active,
  beside,
  onTake,
  boxRef,
}: {
  state: MenuState | null
  onClose: () => void
  onDone: () => void
  active: boolean
  beside?: Beside
  onTake?: () => void
  boxRef?: { current: HTMLDivElement | null }
}) {
  const [index, setIndex] = useState(0)
  const [sub, setSub] = useState<number | null>(null)
  const [inSub, setInSub] = useState(false)
  const [subByKey, setSubByKey] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const rows = useRef<(HTMLButtonElement | null)[]>([])
  const byKey = useRef(false)
  const tookFocus = useRef(false)
  const [typeahead] = useState(() => createTypeahead())
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const timer = useRef<number | undefined>(undefined)
  const aim = useRef<number | undefined>(undefined)
  const trail = useRef<readonly [Spot, Spot] | null>(null)
  const subBox = useRef<HTMLDivElement | null>(null)
  const subNow = useRef(sub)
  subNow.current = sub
  const [pos, setPos] = useState({ x: 0, y: 0, from: "top left" })

  useLayoutEffect(() => {
    if (!state || !ref.current) return
    const usable = state.items.findIndex((item) => !item.unavailable)
    setIndex(state.start ?? (state.fromKeyboard ? Math.max(0, usable) : -1))
    setSub(null)
    setInSub(false)
    const { offsetWidth: width, offsetHeight: height } = ref.current
    const place = (x: number, y: number, rightX: number, downY: number) =>
      setPos({ x, y, from: `${y < downY ? "bottom" : "top"} ${x < rightX ? "right" : "left"}` })
    const by = beside?.()
    if (by) {
      const right = by.outer.right + SUB_GAP
      const down = by.anchor.top - SUB_RISE
      place(
        flip(right, width, window.innerWidth, by.outer.left - width - SUB_GAP),
        flip(down, height, window.innerHeight, by.anchor.bottom + SUB_RISE - height),
        right,
        down,
      )
    } else {
      const x = state.right === undefined ? state.x : Math.max(state.right - width, 0)
      const box = state.target?.getBoundingClientRect()
      const above = box && state.y >= box.bottom ? box.top - (state.y - box.bottom) - height : undefined
      const kept = state.right === undefined ? undefined : window.innerWidth - width - 8
      place(flip(x, width, window.innerWidth, kept), flip(state.y, height, window.innerHeight, above), state.x, state.y)
    }
    rowsIn(ref.current)
    const target = state.target
    target?.setAttribute("data-menu-open", "")
    byKey.current = Boolean(state.fromKeyboard)
    tookFocus.current = false
    typeahead.reset()
    const opener = document.activeElement
    const unbind = beside
      ? undefined
      : bindLayer(ref.current, {
          contains: (node) =>
            Boolean(
              (node instanceof Element ? node : node.parentElement)?.closest("[role=menu]") || target?.contains(node),
            ),
          onDismiss: () => onCloseRef.current(),
        })
    return () => {
      unbind?.()
      target?.removeAttribute("data-menu-open")
      if (tookFocus.current && opener instanceof HTMLElement) keepFocus(() => opener)
    }
  }, [state, beside, typeahead])

  useEffect(() => {
    if (!state || !byKey.current || inSub || !active) return
    const row = rows.current[index]
    if (!row) return
    tookFocus.current = true
    row.focus()
  }, [state, index, inSub, active])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      window.clearInterval(aim.current)
    },
    [],
  )

  const empty = state?.items.length === 0
  useEffect(() => {
    if (empty) onClose()
  }, [empty, onClose])

  useEffect(() => {
    if (!state) return
    const items = state.items
    const pick = (item: MenuItem | undefined) => {
      if (!item?.run) return
      onDone()
      item.run()
    }
    const onKey = (e: KeyboardEvent) => {
      byKey.current = true
      if (!active || inSub) return
      const k = e.key
      const last = items.length - 1
      const here = items[index]
      const openHere = () => {
        typeahead.reset()
        setSub(index)
        setSubByKey(true)
        setInSub(true)
      }
      const cycle = (step: 1 | -1) => setIndex((i) => (step === 1 ? (i >= last ? 0 : i + 1) : i <= 0 ? last : i - 1))
      const typeAhead = () => {
        if (!isTypeaheadKey(e) || (e.key === " " && !typeahead.active())) return false
        const shortcut = typeahead.active() ? null : menuKeyHit(items, e.key, index)
        if (shortcut && "run" in shortcut) {
          pick(shortcut.run)
          return true
        }
        const labels = items.map((item) => item.label)
        let hit = typeahead(e.key, labels, index)
        if (hit === -1) {
          typeahead.reset()
          hit = typeahead(e.key, labels, index)
        }
        if (hit === -1) return false
        setIndex(hit)
        return true
      }
      const own = k.length === 1 && !typeahead.active() ? items.find((item) => item.key === k && item.run) : undefined
      if (own) pick(own)
      else if (k === "Escape" || (beside && (k === "ArrowLeft" || k === "h"))) onClose()
      else if (k === "ArrowDown" || k === "j") cycle(1)
      else if (k === "ArrowUp" || k === "k") cycle(-1)
      else if (k === "Home") setIndex(0)
      else if (k === "End") setIndex(last)
      else if ((k === "ArrowRight" || k === "l") && here?.children) openHere()
      else if (k === "Enter") {
        if (here?.children) openHere()
        else pick(here)
      } else if (!typeAhead()) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener("keydown", onKey, true)
    if (beside) return () => window.removeEventListener("keydown", onKey, true)
    const onOpenerClick = (e: MouseEvent) => {
      if (!(e.target instanceof Node && state.target?.contains(e.target))) return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener("click", onOpenerClick, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("click", onOpenerClick, true)
    }
  }, [state, index, inSub, active, beside, onClose, onDone, typeahead])

  const children = state && sub !== null ? state.items[sub]?.children : undefined
  const subState = useMemo<MenuState | null>(
    () => (children ? { x: 0, y: 0, items: children, fromKeyboard: subByKey } : null),
    [children, subByKey],
  )
  const subBeside = useMemo<Beside>(
    () => () => {
      const row = sub === null ? null : rows.current[sub]
      return row && ref.current
        ? { outer: ref.current.getBoundingClientRect(), anchor: row.getBoundingClientRect() }
        : null
    },
    [sub],
  )
  const closeSub = useMemo(
    () => () => {
      setSub(null)
      setInSub(false)
    },
    [],
  )
  const takeSub = useMemo(() => () => setInSub(true), [])

  if (!state || empty) return null
  const openSub = (i: number) => {
    window.clearTimeout(timer.current)
    setSub(i)
    setSubByKey(false)
    setInSub(false)
  }
  const aiming = () => {
    const own = ref.current
    const box = subBox.current
    return Boolean(
      subNow.current !== null &&
        trail.current &&
        own &&
        box?.isConnected &&
        aimsAt(trail.current[0], trail.current[1], own.getBoundingClientRect(), box.getBoundingClientRect()),
    )
  }
  const settle = (i: number) => {
    setIndex(i)
    if (i === subNow.current) return
    timer.current = window.setTimeout(() => (state.items[i]?.children ? openSub(i) : setSub(null)), SUB_OPEN_MS)
  }
  return (
    <>
      <div
        ref={(el) => {
          ref.current = el
          if (boxRef) boxRef.current = el
        }}
        className={menuClass(Boolean(beside))}
        role="menu"
        style={{
          left: pos.x,
          top: pos.y,
          minWidth: state.minWidth,
          transformOrigin: pos.from,
          ...(beside && SUB_FROM),
        }}
        onPointerMove={(e) => {
          const at = { x: e.clientX, y: e.clientY }
          trail.current = [trail.current?.[1] ?? at, at]
        }}
      >
        {state.items.map((item, i) => (
          <Fragment key={item.label}>
            {i > 0 && item.section !== state.items[i - 1]?.section && <hr className={MENU_SEP} />}
            <MenuRow
              item={item}
              rowRef={(el) => {
                rows.current[i] = el
              }}
              selected={i === index}
              open={i === sub}
              onEnter={() => {
                byKey.current = false
                onTake?.()
                window.clearTimeout(timer.current)
                window.clearInterval(aim.current)
                if (i === sub || !aiming()) return settle(i)
                const since = performance.now()
                aim.current = window.setInterval(() => {
                  if (aiming() && performance.now() - since < AIM_MAX_MS) return
                  window.clearInterval(aim.current)
                  settle(i)
                }, AIM_CHECK_MS)
              }}
              onLeave={() => {
                window.clearTimeout(timer.current)
                window.clearInterval(aim.current)
                if (i !== sub) setIndex(-1)
              }}
              onPick={() => {
                if (item.children) openSub(i)
                else if (item.run) {
                  onDone()
                  item.run()
                }
              }}
            />
          </Fragment>
        ))}
      </div>
      {subState && (
        <Level
          state={subState}
          onClose={closeSub}
          onDone={onDone}
          active={inSub}
          beside={subBeside}
          onTake={takeSub}
          boxRef={subBox}
        />
      )}
    </>
  )
}
