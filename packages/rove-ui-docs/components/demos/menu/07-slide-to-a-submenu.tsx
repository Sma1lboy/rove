import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

const run = () => {}
const BRANCHES = ["main", "fix/refund-rounding", "feat/export-csv", "chore/bump-deps", "docs/keybindings", "release/1.4"]
const EDITORS = ["Cursor", "VS Code", "Zed", "Terminal", "Finder"]

export default function MenuSlideToASubmenu() {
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
              { label: "Open in", children: EDITORS.map((label) => ({ label, run })) },
              { label: "Move to branch", children: BRANCHES.map((label) => ({ label, run })) },
              { label: "Rename", run },
              { label: "Duplicate", run },
              { label: "Copy path", run },
              { label: "Archive", section: "end", run },
            ],
          })
        }}
      >
        Slide down into a submenu
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
