import { Fragment, useEffect, useState } from "react"
import { Chevron } from "./chevron"
import type { MenuItem, MenuState } from "./menu-items"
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
  useEffect(() => {
    setSub(null)
    const target = state.target
    target?.setAttribute("data-menu-open", "")
    return () => target?.removeAttribute("data-menu-open")
  }, [state])
  const items = sub?.children ?? state.items
  return (
    <Sheet
      label={sub?.label ?? (state.target?.getAttribute("aria-label") || state.target?.textContent?.trim() || moreLabel)}
      onClose={onClose}
    >
      {(close) => {
        const pick = (item: MenuItem) => {
          if (item.children) return setSub(item)
          close()
          item.run?.()
        }
        return (
          <div className={SHEET_LIST} role="menu">
            {sub && (
              <SheetRow tone="muted" onClick={() => setSub(null)}>
                <Chevron className="rotate-90" />
                <span className="min-w-0 truncate">{sub.label}</span>
              </SheetRow>
            )}
            {items.map((item, i) => (
              <Fragment key={item.label}>
                {(sub ? i === 0 : i > 0 && item.section !== items[i - 1]?.section) && <hr className={SHEET_SEP} />}
                <SheetRow
                  tone={item.danger ? "danger" : "ink"}
                  role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                  aria-checked={item.checked}
                  aria-haspopup={item.children ? "menu" : undefined}
                  onClick={() => pick(item)}
                >
                  <span className="min-w-0 truncate">{item.label}</span>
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
              {cancelLabel}
            </SheetRow>
          </div>
        )
      }}
    </Sheet>
  )
}
