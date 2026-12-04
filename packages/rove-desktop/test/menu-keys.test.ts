import { expect, test } from "bun:test"
import type { MenuItemConstructorOptions } from "electron"
import { fileMenu, viewMenu } from "../src/menu-keys"

const items = (menu: MenuItemConstructorOptions) => menu.submenu as MenuItemConstructorOptions[]

test("on macOS the menu leaves Command+W and Command+= to the page", () => {
  const all = [...items(fileMenu(true)), ...items(viewMenu(true, () => {}))]
  expect(all.filter((item) => item.role && /zoom/i.test(item.role))).toEqual([])
  expect(all.find((item) => item.role === "close")?.accelerator).toBe("Command+Shift+W")
  expect(all.flatMap((item) => item.accelerator ?? [])).toEqual(["Command+Shift+W"])
})
