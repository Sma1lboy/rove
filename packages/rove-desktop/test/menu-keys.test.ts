import { expect, test } from "bun:test"
import type { MenuItemConstructorOptions } from "electron"
import {
  accelerator,
  browserViewShortcut,
  chordSet,
  fileMenu,
  goMenu,
  pageOwns,
  viewMenu,
  windowMenu,
} from "../src/shell/menu-keys"

const items = (menu: MenuItemConstructorOptions) => menu.submenu as MenuItemConstructorOptions[]

test("on macOS the menu leaves Command+W to the page and zooms on the system's keys", () => {
  const all = [...items(fileMenu(true)), ...items(viewMenu(true, () => {}))]
  expect(all.filter((item) => item.role && /zoom/i.test(item.role))).toEqual([])
  expect(all.find((item) => item.role === "close")?.accelerator).toBe("Command+Shift+W")
  expect(all.flatMap((item) => item.accelerator ?? [])).toEqual([
    "Command+Shift+W",
    "Command+0",
    "Command+Plus",
    "Command+=",
    "Command+-",
  ])
})

test("a Rove action in the menu shows the key the page reports and runs that action when clicked", () => {
  const ran: string[] = []
  const keys = {
    "task.new.global": "cmd+n",
    "chat.tab.close": "cmd+w",
    "workspace.split.right": "cmd+\\",
    "help.open": "f1",
  }
  const run = (id: string) => ran.push(id)
  const all = [
    fileMenu(true, keys, run),
    viewMenu(true, () => {}, keys, run),
    goMenu(keys, run),
    windowMenu(keys, run),
  ].flatMap(items)
  const shown = Object.fromEntries(all.flatMap((item) => (item.label ? [[item.label, item.accelerator]] : [])))
  expect(shown).toMatchObject({
    "New Session": "Command+N",
    "Close Tab": "Command+W",
    "Split Right": "Command+\\",
    Inbox: undefined,
  })
  all.find((item) => item.label === "New Session")?.click?.({} as never, undefined, {} as never)
  expect(ran).toEqual(["task.new.global"])
})

test("a key with no modifier never becomes a menu shortcut, so the menu cannot eat typing", () => {
  expect(["n", "shift+g", "return", "cmd+hyper+x", undefined].map(accelerator)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ])
  expect(["f1", "cmd+,", "ctrl+pageup", "cmd+shift+tab"].map(accelerator)).toEqual([
    "F1",
    "Command+,",
    "Control+PageUp",
    "Command+Shift+Tab",
  ])
})

test("a press the page has a command for goes to the page, not to the menu", () => {
  const keys = { "task.new.global": "cmd+n", "terminal.scroll-up": "cmd+pageup" }
  const press = (key: string, meta = true) => ({ key, meta, control: false, alt: false, shift: false })
  expect(pageOwns(keys, press("n"))).toBe(true)
  expect(pageOwns(keys, press("PageUp"))).toBe(true)
  expect(pageOwns(keys, press("q"))).toBe(false)
  expect(pageOwns(keys, press("n", false))).toBe(false)
  const reset = { "terminal.reset": "cmd+alt+r", "workspace.split.down": "cmd+shift+d" }
  expect(pageOwns(reset, { key: "®", code: "KeyR", meta: true, control: false, alt: true, shift: false })).toBe(true)
  expect(pageOwns(reset, { key: "D", code: "KeyD", meta: true, control: false, alt: false, shift: true })).toBe(true)
  const precomputed = chordSet(reset)
  expect(pageOwns(precomputed, { key: "®", code: "KeyR", meta: true, control: false, alt: true, shift: false })).toBe(
    true,
  )
  expect(pageOwns(precomputed, press("q"))).toBe(false)
})

test("viewMenu routes Reload and Force Reload to custom handler when provided", () => {
  const calls: boolean[] = []
  const menu = items(
    viewMenu(
      true,
      () => {},
      {},
      () => {},
      (hard) => calls.push(hard),
    ),
  )
  const reload = menu.find((item) => item.label === "Reload")
  const forceReload = menu.find((item) => item.label === "Force Reload")
  expect(reload?.accelerator).toBe("CommandOrControl+R")
  expect(forceReload?.accelerator).toBe("Shift+CommandOrControl+R")
  reload?.click?.({} as never, undefined, {} as never)
  forceReload?.click?.({} as never, undefined, {} as never)
  expect(calls).toEqual([false, true])
})

test("browserViewShortcut matches Cmd+R/W/[/] on macOS and Ctrl+R/W/[/] elsewhere", () => {
  const base = { type: "keyDown", control: false, meta: false, alt: false, shift: false }
  expect(browserViewShortcut({ ...base, key: "r", meta: true }, true)).toBe("reload")
  expect(browserViewShortcut({ ...base, key: "R", meta: true, shift: true }, true)).toBe("force-reload")
  expect(browserViewShortcut({ ...base, key: "w", meta: true }, true)).toBe("close")
  expect(browserViewShortcut({ ...base, key: "[", meta: true }, true)).toBe("back")
  expect(browserViewShortcut({ ...base, key: "]", meta: true }, true)).toBe("forward")
  expect(browserViewShortcut({ ...base, key: "r", control: true }, false)).toBe("reload")
  expect(browserViewShortcut({ ...base, key: "w", control: true }, false)).toBe("close")
  expect(browserViewShortcut({ ...base, key: "w", meta: true }, false)).toBeNull()
  expect(browserViewShortcut({ ...base, key: "r", control: true }, true)).toBeNull()
  expect(browserViewShortcut({ ...base, type: "keyUp", key: "r", meta: true }, true)).toBeNull()
  expect(browserViewShortcut({ ...base, key: "w", meta: true, shift: true }, true)).toBeNull()
  expect(browserViewShortcut({ ...base, key: "r", meta: true, alt: true }, true)).toBeNull()
})
