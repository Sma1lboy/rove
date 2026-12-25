import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuFromKeyboard() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <Button
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setMenu({
            x: box.left,
            y: box.bottom + 4,
            target: e.currentTarget,
            fromKeyboard: true,
            start: 1,
            items: [
              { label: "Rename", run: () => {} },
              { label: "Open in terminal", run: () => {} },
              { label: "Copy branch name", run: () => {} },
            ],
          })
        }}
      >
        Opens on the second row
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
