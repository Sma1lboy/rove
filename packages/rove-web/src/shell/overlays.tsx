import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { Suspense } from "react"
import { useStore } from "../store.ts"
import { dialog, menu } from "../ui.ts"
import { ToastHost } from "../ui/toaster.tsx"
import { useNarrow } from "./layout.ts"
import { MenuSheet } from "./menu-sheet.tsx"

const closeMenu = () => menu.set(null)

export function Overlays() {
  const current = useStore(dialog)
  const open = useStore(menu)
  const narrow = useNarrow()
  return (
    <>
      {narrow && open ? <MenuSheet state={open} /> : <Menu state={open} onClose={closeMenu} />}
      <Suspense fallback={null}>{current}</Suspense>
      <ToastHost />
    </>
  )
}
