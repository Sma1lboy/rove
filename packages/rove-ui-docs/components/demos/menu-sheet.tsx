import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { MenuSheet } from "@sma1lboy/rove-ui/menu-sheet.tsx"
import { useState } from "react"

export default function MenuSheetDemo() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <Button
        onClick={(e) =>
          setMenu({
            x: 0,
            y: 0,
            target: e.currentTarget,
            items: [
              { label: "Rename", run: () => {} },
              { label: "Open in terminal", run: () => {} },
            ],
          })
        }
      >
        Open as a sheet
      </Button>
      {menu && <MenuSheet state={menu} onClose={() => setMenu(null)} />}
    </>
  )
}
