import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuAlignRight() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <Button
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setMenu({
            x: box.left,
            y: box.bottom + 4,
            right: box.right,
            target: e.currentTarget,
            items: [
              { label: "Open in terminal", run: () => {} },
              { label: "Copy the path to this worktree", run: () => {} },
            ],
          })
        }}
      >
        Right edge
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
