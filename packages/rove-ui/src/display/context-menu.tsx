import { type ComponentProps, type PointerEvent, type ReactNode, useRef, useState } from "react"
import { cn } from "../cn"
import { haptic } from "../haptic"
import { Menu, type MenuItem, type MenuState } from "../menu"
import { MenuSheet } from "../menu-sheet"
import { usePhoneWide } from "../phone-wide"

const HOLD_MS = 500
const HOLD_SLOP = 8

export function ContextMenu({
  items,
  disabled,
  className,
  children,
  ...rest
}: {
  items: readonly MenuItem[]
  disabled?: boolean
  children: ReactNode
} & Omit<ComponentProps<"div">, "onContextMenu" | "children">) {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const phone = usePhoneWide()
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null)
  const drop = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = null
  }
  const open = (target: HTMLElement, x: number, y: number, fromKeyboard: boolean) => {
    if (!disabled && items.length > 0) setMenu({ x, y, items, target, fromKeyboard })
  }
  const touch = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== "touch") return
      const { clientX: x, clientY: y, currentTarget } = e
      drop()
      hold.current = {
        x,
        y,
        timer: window.setTimeout(() => {
          hold.current = null
          haptic("medium")
          open(currentTarget, x, y, false)
        }, HOLD_MS),
      }
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const at = hold.current
      if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > HOLD_SLOP) drop()
    },
    onPointerUp: drop,
    onPointerCancel: drop,
  }
  return (
    <>
      <div
        className={cn("data-menu-open:bg-accent touch:select-none touch:[-webkit-touch-callout:none]", className)}
        {...rest}
        {...touch}
        onContextMenu={(e) => {
          if (disabled) return
          e.preventDefault()
          drop()
          if (menu) return
          const byKey = e.button !== 2 && e.clientX === 0 && e.clientY === 0
          const box = (e.target instanceof HTMLElement ? e.target : e.currentTarget).getBoundingClientRect()
          open(e.currentTarget, byKey ? box.left + 8 : e.clientX, byKey ? box.bottom - 4 : e.clientY, byKey)
        }}
      >
        {children}
      </div>
      {phone ? (
        menu && <MenuSheet state={menu} onClose={() => setMenu(null)} />
      ) : (
        <Menu state={menu} onClose={() => setMenu(null)} />
      )}
    </>
  )
}
