import { expect, test } from "bun:test"
import { type MenuItem, menu, menuKeyHit, tuckRare } from "../src/ui.ts"

const run = () => {}
const items: MenuItem[] = [
  { label: "New shell", run },
  { label: "Rename", key: "r", run },
  { label: "Remove session", key: "d", run },
  { label: "Pin", key: "P", run },
]

test("a menu's shown key runs its item; other letters walk the labels", () => {
  expect(menuKeyHit(items, "r", -1)).toEqual({ run: items[1]! })
  expect(menuKeyHit(items, "p", -1)).toEqual({ index: 3 })
  expect(menuKeyHit(items, "n", 0)).toEqual({ index: 0 })
  expect(menuKeyHit(items, "re", 1)).toEqual({ index: 1 })
  expect(menuKeyHit(items, "rem", 1)).toEqual({ index: 2 })
  expect(menuKeyHit(items, "x", 0)).toBeNull()
})

test("a rare item with its own choices sits under More and reopens the menu on them", () => {
  const choices: MenuItem[] = [{ label: "Done" }]
  const items = tuckRare([{ label: "Rename" }, { label: "Set status", rare: true, children: choices }], "More")
  expect(items.map((item) => item.label)).toEqual(["Rename", "More"])
  menu.set({ x: 3, y: 4, items })
  menu.set(null)
  items[1]?.children?.[0]?.run?.()
  expect(menu.get()).toEqual({ x: 3, y: 4, items: choices })
  menu.set(null)
})
