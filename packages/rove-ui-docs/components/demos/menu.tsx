import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuItem, MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

const ITEMS: readonly MenuItem[] = [
  { label: "Rename", key: "r" },
  { label: "Open in terminal", key: "t" },
  { label: "Move to", children: [{ label: "rove" }, { label: "landing" }] },
  { label: "Delete worktree", danger: true, section: "Danger" },
]

export default function MenuDemo() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <Button
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setMenu({ x: box.left, y: box.bottom + 4, items: ITEMS, target: e.currentTarget })
        }}
      >
        Session actions
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
