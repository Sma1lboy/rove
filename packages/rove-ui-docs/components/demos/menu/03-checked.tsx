import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { useState } from "react"

export default function MenuChecked() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [sort, setSort] = useState("recent")
  const open = (anchor: HTMLElement, picked: string) => {
    const box = anchor.getBoundingClientRect()
    setMenu({
      x: box.left,
      y: box.bottom + 4,
      target: anchor,
      items: ["recent", "name", "branch"].map((id) => ({
        label: `Sort by ${id}`,
        checked: id === picked,
        run: () => setSort(id),
      })),
    })
  }
  return (
    <>
      <Button onClick={(e) => open(e.currentTarget, sort)}>Sort by {sort}</Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
