import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuDemo() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <div className="flex w-full max-w-xs items-center justify-between gap-2 rounded-panel border-hairline border-border/60 bg-panel py-edge-2 pr-edge-2 pl-edge-4">
      <span className="min-w-0 truncate font-medium">Refunds round to the cent</span>
      <Button
        variant="icon"
        aria-label="Session actions"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setMenu({
            x: box.left,
            y: box.bottom + 4,
            target: e.currentTarget,
            items: [
              { label: "Rename", run: () => {} },
              { label: "Open in terminal", run: () => {} },
              { label: "Delete worktree", danger: true, section: "delete", run: () => {} },
            ],
          })
        }}
      >
        <Icon name="more" />
      </Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </div>
  )
}
