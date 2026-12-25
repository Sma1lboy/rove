import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <>
      <div
        className="w-full max-w-xs rounded-panel border-hairline border-border/60 bg-panel px-4 py-3 font-medium"
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
              { label: "Rename", run: () => {} },
              { label: "Copy branch name", run: () => {} },
              { label: "Delete worktree", danger: true, section: "delete", run: () => {} },
            ],
          })
        }}
      >
        Right-click this session
      </div>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
