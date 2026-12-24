import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { Suspense, useEffect, useState } from "react"
import { useStore } from "../store.ts"
import { dialog, menu, toasts } from "../ui.ts"
import { scheduleIdle } from "./boot/boot-cache.ts"
import { useNarrow } from "./layout.ts"
import { QuoteSelection, ToastHost } from "./lazy-views.tsx"
import { MenuSheet } from "./menu-sheet.tsx"

const closeMenu = () => menu.set(null)

export function Overlays() {
  const current = useStore(dialog)
  const open = useStore(menu)
  const hasToasts = useStore(toasts).length > 0
  const [lateOn, setLateOn] = useState(hasToasts)
  const narrow = useNarrow()
  useEffect(() => {
    if (hasToasts && !lateOn) setLateOn(true)
  }, [hasToasts, lateOn])
  useEffect(() => {
    if (lateOn) return
    return scheduleIdle(() => setLateOn(true), 1500)
  }, [lateOn])
  return (
    <>
      {narrow && open ? <MenuSheet state={open} /> : <Menu state={open} onClose={closeMenu} />}
      <Suspense fallback={null}>{current}</Suspense>
      {lateOn && <QuoteSelection />}
      {lateOn && <ToastHost />}
    </>
  )
}
