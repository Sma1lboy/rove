import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { MenuSheet } from "@sma1lboy/rove-ui/menu-sheet.tsx"
import { useState } from "react"

export default function MenuSheetUnavailable() {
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
              { label: "Create pull request", run: () => {} },
              { label: "Merge into main", unavailable: "Two checks are still running" },
            ],
          })
        }
      >
        With a row you cannot pick
      </Button>
      {menu && <MenuSheet state={menu} onClose={() => setMenu(null)} />}
    </>
  )
}
