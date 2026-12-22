import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { Suspense, useEffect, useState } from "react"
import { useStore } from "../store.ts"
import { QuoteSelection } from "../transcript/quote-selection.tsx"
import { dialog, menu, toasts } from "../ui.ts"
import { scheduleIdle } from "./boot/boot-cache.ts"
import { useNarrow } from "./layout.ts"
import { ToastHost } from "./lazy-views.tsx"
import { MenuSheet } from "./menu-sheet.tsx"

const closeMenu = () => menu.set(null)

export function Overlays() {
  const current = useStore(dialog)
  const open = useStore(menu)
  const hasToasts = useStore(toasts).length > 0
  const [toasterOn, setToasterOn] = useState(hasToasts)
  const narrow = useNarrow()
  useEffect(() => {
    if (hasToasts && !toasterOn) setToasterOn(true)
  }, [hasToasts, toasterOn])
  useEffect(() => {
    if (toasterOn) return
    return scheduleIdle(() => setToasterOn(true), 1500)
  }, [toasterOn])
  return (
    <>
      {narrow && open ? <MenuSheet state={open} /> : <Menu state={open} onClose={closeMenu} />}
      <Suspense fallback={null}>{current}</Suspense>
      <QuoteSelection />
      {toasterOn && <ToastHost />}
    </>
  )
}
