import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Chevron } from "./chevron"
import { Mark } from "./glyph"
import { type MenuItem, type MenuState, menuKeyHit } from "./menu-items"

export * from "./menu-items"

export const menuClass = (sub = false): string =>
  `menu fixed z-30 flex max-h-[calc(100vh-16px)] ${sub ? "min-w-40" : "min-w-50"} origin-top-left flex-col overflow-y-auto rounded-md border-hairline border-border bg-popover p-1 shadow-popover motion-safe:animate-menu-in [&.is-leaving]:pointer-events-none [&.is-leaving]:animate-sink-out`

export const menuItemClass = (s: { selected?: boolean; open?: boolean; danger?: boolean }): string =>
  `flex items-baseline justify-between gap-6 rounded-xs px-2.5 py-1.25 text-left text-body leading-[inherit] focus-visible:outline-none touch:py-2.5 ${
    s.danger && s.selected ? "bg-destructive text-background" : s.selected || s.open ? "bg-accent" : ""
  } ${s.danger && !s.selected ? "text-destructive" : ""} ${s.selected ? "forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight] forced-colors:outline-solid" : ""}`

const MENU_META = "font-mono text-meta normal-nums"
export const menuKeyClass = (s: { selected?: boolean; danger?: boolean }): string =>
  `${MENU_META} ${s.danger && s.selected ? "text-inherit" : s.selected ? "text-muted-foreground" : "text-subtle-foreground"} touch:hidden!`
export const menuChevronClass = (lit: boolean): string =>
  `${MENU_META} ${lit ? "text-foreground" : "text-subtle-foreground"}`
export const MENU_CHECK = `${MENU_META} text-primary`

export const MENU_SEP = "-mx-1 my-1 h-px flex-none border-none bg-border"

const SUB_OPEN_MS = 120
const TYPE_AHEAD_MS = 500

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
      className={menuItemClass({ selected: props.selected, open: props.open, danger: item.danger })}
      onMouseEnter={props.onEnter}
      onMouseLeave={props.onLeave}
      onClick={props.onPick}
    >
      <span>{item.label}</span>
      {item.children ? (
        <Chevron right className={menuChevronClass(Boolean(props.selected || props.open))} />
      ) : item.checked ? (
        <span className={MENU_CHECK} aria-hidden>
          <Mark is="check" />
        </span>
      ) : (
        item.key && <span className={menuKeyClass({ selected: props.selected, danger: item.danger })}>{item.key}</span>
      )}
    </button>
  )
}

export function Menu({ state, onClose }: { state: MenuState | null; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [sub, setSub] = useState<number | null>(null)
  const [subIndex, setSubIndex] = useState(-1)
  const [inSub, setInSub] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const subRef = useRef<HTMLDivElement>(null)
  const rows = useRef<(HTMLButtonElement | null)[]>([])
  const subRows = useRef<(HTMLButtonElement | null)[]>([])
  const byKey = useRef(false)
  const tookFocus = useRef(false)
  const typed = useRef({ text: "", at: 0 })
  const timer = useRef<number | undefined>(undefined)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [subPos, setSubPos] = useState({ x: 0, y: 0 })

  useLayoutEffect(() => {
    if (!state || !ref.current) return
    setIndex(state.start ?? (state.fromKeyboard ? 0 : -1))
    setSub(null)
    setInSub(false)
    const { width, height } = ref.current.getBoundingClientRect()
    const x = state.right === undefined ? state.x : Math.max(state.right - ref.current.offsetWidth, 0)
    const target = state.target
    const box = target?.getBoundingClientRect()
    const above = box && state.y >= box.bottom ? box.top - (state.y - box.bottom) - height : undefined
    setPos({ x: flip(x, width, window.innerWidth), y: flip(state.y, height, window.innerHeight, above) })
    target?.setAttribute("data-menu-open", "")
    byKey.current = Boolean(state.fromKeyboard)
    tookFocus.current = false
    typed.current.text = ""
    const opener = document.activeElement
    return () => {
      target?.removeAttribute("data-menu-open")
      const lost = document.activeElement === document.body || document.activeElement?.closest("[role=menu]")
      if (tookFocus.current && lost && opener instanceof HTMLElement) opener.focus()
    }
  }, [state])

  useEffect(() => {
    if (!state || !byKey.current) return
    const row = inSub ? subRows.current[subIndex] : rows.current[index]
    if (!row) return
    tookFocus.current = true
    row.focus()
  }, [state, index, subIndex, inSub])

  useLayoutEffect(() => {
    const row = sub === null ? null : rows.current[sub]
    if (!row || !ref.current || !subRef.current) return
    const outer = ref.current.getBoundingClientRect()
    const anchor = row.getBoundingClientRect()
    const { width, height } = subRef.current.getBoundingClientRect()
    setSubPos({
      x: flip(outer.right + 2, width, window.innerWidth, outer.left - width - 2),
      y: flip(anchor.top - 5, height, window.innerHeight, anchor.bottom + 5 - height),
    })
  }, [sub])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (!state) return
    const items = state.items
    const children = sub === null ? [] : (items[sub]?.children ?? [])
    const pick = (item: MenuItem | undefined) => {
      if (!item?.run) return
      onClose()
      item.run()
    }
    const cycle = (set: (f: (i: number) => number) => void, last: number, step: 1 | -1) =>
      set((i) => (step === 1 ? (i >= last ? 0 : i + 1) : i <= 0 ? last : i - 1))
    const typeAhead = (e: KeyboardEvent, list: readonly MenuItem[], at: number, set: (i: number) => void) => {
      if (e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey) return false
      const fresh = e.timeStamp - typed.current.at > TYPE_AHEAD_MS
      const grown = fresh ? null : menuKeyHit(list, typed.current.text + e.key, at)
      const text = grown ? typed.current.text + e.key : e.key
      const hit = grown ?? menuKeyHit(list, text, at)
      if (!hit) return false
      typed.current = { text, at: e.timeStamp }
      if ("run" in hit) pick(hit.run)
      else set(hit.index)
      return true
    }
    const onKey = (e: KeyboardEvent) => {
      const k = e.key
      byKey.current = true
      if (inSub && sub !== null) {
        const last = children.length - 1
        if (k === "Escape" || k === "ArrowLeft" || k === "h") {
          setSub(null)
          setInSub(false)
        } else if (k === "ArrowDown" || k === "j") cycle(setSubIndex, last, 1)
        else if (k === "ArrowUp" || k === "k") cycle(setSubIndex, last, -1)
        else if (k === "Home") setSubIndex(0)
        else if (k === "End") setSubIndex(last)
        else if (k === "Enter") pick(children[subIndex])
        else if (!typeAhead(e, children, subIndex, setSubIndex)) return
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const last = items.length - 1
      const here = items[index]
      const openHere = () => {
        setSub(index)
        setInSub(true)
        setSubIndex(0)
      }
      if (k === "Escape") onClose()
      else if (k === "ArrowDown" || k === "j") cycle(setIndex, last, 1)
      else if (k === "ArrowUp" || k === "k") cycle(setIndex, last, -1)
      else if (k === "Home") setIndex(0)
      else if (k === "End") setIndex(last)
      else if ((k === "ArrowRight" || k === "l") && here?.children) openHere()
      else if (k === "Enter") {
        if (here?.children) openHere()
        else pick(here)
      } else if (!typeAhead(e, items, index, setIndex)) return
      e.preventDefault()
      e.stopPropagation()
    }
    const onOpener = (e: Event) => e.target instanceof Node && Boolean(state.target?.contains(e.target))
    const onDown = (e: MouseEvent) => {
      const inside = e.target instanceof Node && (ref.current?.contains(e.target) || subRef.current?.contains(e.target))
      if (!inside && !onOpener(e)) onClose()
    }
    const onOpenerClick = (e: MouseEvent) => {
      if (!onOpener(e)) return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("click", onOpenerClick, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("click", onOpenerClick, true)
    }
  }, [state, index, sub, subIndex, inSub, onClose])

  if (!state) return null
  const children = sub === null ? null : state.items[sub]?.children
  const pick = (item: MenuItem) => {
    if (!item.run) return
    onClose()
    item.run()
  }
  const openSub = (i: number) => {
    window.clearTimeout(timer.current)
    setSub(i)
    setInSub(false)
    setSubIndex(-1)
  }
  return (
    <>
      <div ref={ref} className={menuClass()} role="menu" style={{ left: pos.x, top: pos.y, minWidth: state.minWidth }}>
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
                setIndex(i)
                window.clearTimeout(timer.current)
                if (item.children) timer.current = window.setTimeout(() => openSub(i), SUB_OPEN_MS)
                else setSub(null)
              }}
              onLeave={() => {
                window.clearTimeout(timer.current)
                if (i !== sub) setIndex(-1)
              }}
              onPick={() => (item.children ? openSub(i) : pick(item))}
            />
          </Fragment>
        ))}
      </div>
      {children && (
        <div ref={subRef} className={menuClass(true)} role="menu" style={{ left: subPos.x, top: subPos.y }}>
          {children.map((item, i) => (
            <MenuRow
              key={item.label}
              item={item}
              selected={i === subIndex}
              rowRef={(el) => {
                subRows.current[i] = el
              }}
              onEnter={() => {
                byKey.current = false
                setSubIndex(i)
                setInSub(true)
              }}
              onLeave={() => setSubIndex(-1)}
              onPick={() => pick(item)}
            />
          ))}
        </div>
      )}
    </>
  )
}
