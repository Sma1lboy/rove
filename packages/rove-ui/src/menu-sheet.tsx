import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Chevron } from "./chevron"
import { MENU_NOTE, MENU_WHY } from "./menu"
import type { MenuItem, MenuState } from "./menu-items"
import { rowsIn } from "./motion"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetCheck, SheetRow } from "./sheet"

export function MenuSheet({
  state,
  onClose,
  moreLabel = "More",
  cancelLabel = "Cancel",
}: {
  state: MenuState
  onClose: () => void
  moreLabel?: string
  cancelLabel?: string
}) {
  const [sub, setSub] = useState<MenuItem | null>(null)
  const [opened, setOpened] = useState({ state, count: 0 })
  if (opened.state !== state) setOpened({ state, count: opened.count + 1 })
  useEffect(() => {
    setSub(null)
    const target = state.target
    target?.setAttribute("data-menu-open", "")
    return () => target?.removeAttribute("data-menu-open")
  }, [state])
  const list = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a menu or a submenu opening is the trigger
  useLayoutEffect(() => rowsIn(list.current), [state, sub])
  const items = sub?.children ?? state.items
  return (
    <Sheet
      key={opened.count}
      label={sub?.label ?? (state.target?.getAttribute("aria-label") || state.target?.textContent?.trim() || moreLabel)}
      keepFocus={state.keepFocus}
      onClose={onClose}
    >
      {(close) => {
        const pick = (item: MenuItem) => {
          if (item.unavailable) return
          if (item.children) return setSub(item)
          close()
          item.run?.()
        }
        return (
          <div
            ref={list}
            className={SHEET_LIST}
            role="menu"
            onKeyDown={(e) => {
              const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("button")]
              const at = rows.indexOf(document.activeElement as HTMLElement)
              const last = rows.length - 1
              const to: Record<string, number> = {
                ArrowDown: at >= last ? 0 : at + 1,
                ArrowUp: at <= 0 ? last : at - 1,
                Home: 0,
                End: last,
              }
              const next = to[e.key]
              if (next === undefined) return
              e.preventDefault()
              rows[next]?.focus()
            }}
          >
            {sub && (
              <SheetRow tone="muted" onClick={() => setSub(null)}>
                <Chevron className="rotate-90" />
                <span className="min-w-0 truncate">{sub.label}</span>
              </SheetRow>
            )}
            {items.map((item, i) => (
              <Fragment key={`${i} ${item.label}`}>
                {(i === 0 ? !!sub : item.section !== items[i - 1]?.section) && <hr className={SHEET_SEP} />}
                <SheetRow
                  tone={item.unavailable ? "muted" : item.danger ? "danger" : "ink"}
                  aria-disabled={item.unavailable ? true : undefined}
                  role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                  aria-checked={item.checked}
                  aria-haspopup={item.children ? "menu" : undefined}
                  onClick={() => pick(item)}
                >
                  {item.icon && <span className="flex-none">{item.icon}</span>}
                  <span className={`min-w-0 truncate ${item.unavailable ? "py-2" : ""}`}>
                    {item.label}
                    {item.unavailable && <span className={`${MENU_WHY} whitespace-normal`}>{item.unavailable}</span>}
                  </span>
                  {item.note && <span className={MENU_NOTE}>{item.note}</span>}
                  {item.children ? (
                    <Chevron right className="ml-auto text-subtle-foreground" />
                  ) : (
                    item.checked && <SheetCheck />
                  )}
                </SheetRow>
              </Fragment>
            ))}
            <hr className={SHEET_SEP} />
            <SheetRow tone="cancel" onClick={close}>
              <span>{cancelLabel}</span>
            </SheetRow>
          </div>
        )
      }}
    </Sheet>
  )
}
