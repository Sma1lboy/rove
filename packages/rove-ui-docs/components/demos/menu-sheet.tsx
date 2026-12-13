import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuItem, MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { MenuSheet } from "@sma1lboy/rove-ui/menu-sheet.tsx"
import { useState } from "react"

const ITEMS: readonly MenuItem[] = [
  { label: "Rename", key: "r" },
  { label: "Open in terminal", key: "t" },
  { label: "Move to", children: [{ label: "rove" }, { label: "landing" }] },
  { label: "Delete worktree", danger: true, section: "Danger" },
]

export default function MenuSheetDemo() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <Button onClick={(e) => setMenu({ x: 0, y: 0, items: ITEMS, target: e.currentTarget })}>Open as a sheet</Button>
      {menu && <MenuSheet state={menu} onClose={() => setMenu(null)} />}
    </>
  )
}
