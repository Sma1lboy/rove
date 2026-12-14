import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { MenuSheet } from "@sma1lboy/rove-ui/menu-sheet.tsx"
import { useState } from "react"

export default function MenuSheetCustomLabels() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <Button onClick={() => setMenu({ x: 0, y: 0, items: [{ label: "Rename", run: () => {} }] })}>
        No anchor label
      </Button>
      {menu && <MenuSheet state={menu} moreLabel="Session actions" cancelLabel="Done" onClose={() => setMenu(null)} />}
    </>
  )
}
