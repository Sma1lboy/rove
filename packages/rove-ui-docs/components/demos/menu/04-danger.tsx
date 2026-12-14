import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuDanger() {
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
            items: [
              { label: "Rename", run: () => {} },
              { label: "Archive", run: () => {} },
              { label: "Delete worktree", danger: true, section: "Danger", run: () => {} },
            ],
          })
        }}
      >
        With a danger section
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
