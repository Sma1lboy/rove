import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuUnavailable() {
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
              { label: "Create pull request", run: () => {} },
              { label: "Merge into main", unavailable: "Two checks are still running" },
              { label: "Copy branch name", run: () => {} },
            ],
          })
        }}
      >
        With an item you cannot pick
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
