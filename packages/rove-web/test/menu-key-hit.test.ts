import { expect, test } from "bun:test"
import { type MenuItem, menuKeyHit } from "../src/ui.ts"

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
