import { afterAll, beforeEach, expect, test } from "bun:test"

const before = (["localStorage", "window"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
afterAll(() => {
  for (const [key, descriptor] of before) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
let phone = true
const left: string[] = []
const give = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
give("localStorage", { getItem: () => null, setItem() {}, removeItem() {} })
give("window", {
  innerWidth: 390,
  setTimeout,
  matchMedia: () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }),
  open: (url: string) => void left.push(url),
})
const { openTerminalLink } = await import("../src/terminal/xterm/term-open-link.ts")
const { closePanelColumn, panelShown, setActiveBrowserContext } = await import("../src/panels/panel-state.ts")
const { isLocalBrowserHref } = await import("../src/transcript/markdown/markdown-body.tsx")

beforeEach(() => {
  left.length = 0
  closePanelColumn("T", "browser")
  setActiveBrowserContext("T")
})

test("on a phone a link to the computer opens in Rove's Browser, other sites in the phone's browser", () => {
  phone = true
  for (const url of [
    "http://localhost:5173/app",
    "http://127.0.0.1:3000/",
    "http://0.0.0.0:8000/",
    "http://[::]:8000/",
  ]) {
    closePanelColumn("T", "browser")
    openTerminalLink(url)
    expect(panelShown("T")).toBe(true)
    expect(isLocalBrowserHref(url)).toBe(true)
  }
  expect(left).toEqual([])
  openTerminalLink("https://example.com/")
  expect(left).toEqual(["https://example.com/"])
})

test("on a desktop a link to the computer opens in Rove's Browser like one in the chat, other sites in a new tab", () => {
  phone = false
  openTerminalLink("http://localhost:5173/app")
  expect(left).toEqual([])
  expect(panelShown("T")).toBe(true)
  expect(isLocalBrowserHref("http://localhost:5173/app")).toBe(true)
  openTerminalLink("https://example.com/")
  expect(left).toEqual(["https://example.com/"])
})

test("a link printed on another computer opens in the panel, where it can reach that computer", () => {
  phone = false
  setActiveBrowserContext("T", "mac", "deck")
  openTerminalLink("http://localhost:5173/app")
  expect(left).toEqual([])
  expect(panelShown("T")).toBe(true)
  openTerminalLink("https://example.com/")
  expect(left).toEqual(["https://example.com/"])
})
