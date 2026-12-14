// @vitest-environment jsdom
import { OptionList, SearchList } from "@sma1lboy/rove-ui/option-list.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { type ReactNode, act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
Element.prototype.scrollIntoView = () => {}
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
})

const mount = async (node: ReactNode) => {
  root = createRoot(container)
  await act(async () => root?.render(node))
}
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }))
  })
const text = (el: Element | null | undefined) => el?.textContent ?? ""
const lit = () => document.querySelector("[data-highlighted]")

const AGENTS = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "off", label: "Copilot", disabled: true },
  { id: "kimi", label: "Kimi" },
  { id: "add", label: "Add an agent…", pinned: true },
]

test("OptionList: typing jumps to an option, Enter picks it, digits pick once, disabled rows never pick", async () => {
  const picks: string[] = []
  await mount(<OptionList heading="Agent" options={AGENTS} value="claude" onPick={(id) => picks.push(id)} digits />)
  expect(document.activeElement?.getAttribute("role")).toBe("listbox")
  await key("k")
  expect(text(lit())).toContain("Kimi")
  await key("Enter")
  expect(picks).toEqual(["kimi"])
  await key("2")
  expect(picks).toEqual(["kimi", "codex"])
  await key("3")
  expect(picks).toEqual(["kimi", "codex"])
  await key("End")
  expect(text(lit())).toContain("Add an agent")
  await key("ArrowDown")
  expect(text(lit())).toContain("Claude Code")
})

test("OptionList: Enter or a press on the option already picked picks it again, so its popover closes", async () => {
  const picks: string[] = []
  await mount(<OptionList heading="Agent" options={AGENTS} value="claude" onPick={(id) => picks.push(id)} />)
  await key("Enter")
  expect(picks).toEqual(["claude"])
  await act(async () => (document.querySelector('[role="option"]') as HTMLElement).click())
  expect(picks).toEqual(["claude", "claude"])
})

test("OptionList: a multiple list hands one toggled option per key press to onPick and leaves the value to the parent", async () => {
  const picks: string[] = []
  await mount(
    <OptionList heading="Repos" options={AGENTS} value="" values={["claude"]} onPick={(id) => picks.push(id)} digits />,
  )
  expect(document.querySelector('[role="listbox"]')?.getAttribute("aria-multiselectable")).toBe("true")
  await key("ArrowDown")
  await key(" ")
  expect(picks).toEqual(["codex"])
  await key("1")
  expect(picks).toEqual(["codex", "claude"])
  expect(document.querySelectorAll('[role="option"][aria-selected="true"]')).toHaveLength(1)
  picks.length = 0
  // Each pick is an action (Mods), and the pinned row opens an editor: no press may pick several or reach it in passing.
  await key("a", { ctrlKey: true })
  await key("a", { metaKey: true })
  await key("ArrowDown", { shiftKey: true })
  await key("End", { shiftKey: true })
  await key(" ", { shiftKey: true })
  await key("Enter", { shiftKey: true })
  expect(picks).toEqual([])
  await key("End")
  await key("Enter")
  expect(picks).toEqual(["add"])
})

test("OptionList: Escape and ArrowLeft go back without reaching what holds the list", async () => {
  let back = 0
  let outer = 0
  await mount(
    <div onKeyDown={() => outer++}>
      <OptionList heading="Effort" options={AGENTS} value="claude" onPick={() => {}} onBack={() => back++} />
    </div>,
  )
  await key("Escape")
  await key("ArrowLeft")
  expect([back, outer]).toEqual([2, 0])
})

const ROWS = [
  { key: "", text: "Remote default", checked: true },
  { key: "main", text: "main" },
  { key: "next", text: "next" },
]

test("SearchList: arrows wrap, the field names the lit row, and Enter picks it, with Shift, ⌘ or Ctrl adding", async () => {
  const picks: [string, boolean][] = []
  await mount(
    <SearchList
      placeholder="Find"
      empty="None"
      rows={ROWS}
      query=""
      onQuery={() => {}}
      pinned={{ key: "open", text: "Open a folder…" }}
      onPick={(k, add) => picks.push([k, add])}
    />,
  )
  const input = document.activeElement as HTMLInputElement
  expect(input.tagName).toBe("INPUT")
  expect(text(lit())).toBe("Remote default")
  expect(lit()?.getAttribute("aria-current")).toBe("true")
  await key("ArrowUp")
  expect(text(lit())).toBe("Open a folder…")
  expect(document.getElementById(input.getAttribute("aria-activedescendant") ?? "")).toBe(lit())
  await key("ArrowDown")
  await key("Enter")
  await key("ArrowDown")
  await key("Enter", { shiftKey: true })
  await key("Enter", { metaKey: true })
  await key("Enter", { ctrlKey: true })
  expect(picks).toEqual([
    ["", false],
    ["main", true],
    ["main", true],
    ["main", true],
  ])
})

test("SearchList: Enter while an IME is composing picks nothing", async () => {
  const picks: string[] = []
  await mount(<SearchList placeholder="Find" empty="None" rows={ROWS} query="ma" onQuery={() => {}} onPick={(k) => picks.push(k)} />)
  await key("Enter", { isComposing: true })
  await key("Enter", { keyCode: 229 } as KeyboardEventInit)
  expect(picks).toEqual([])
})

test("Tabs: one tab stop, and the arrow keys move the selection through onChange", async () => {
  const seen: string[] = []
  const tabs = [
    { id: "a", label: "Terminal" },
    { id: "b", label: "Chat" },
  ] as const
  await mount(<Tabs tabs={tabs} value="a" onChange={(id) => seen.push(id)} />)
  const all = [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
  expect(all.map((t) => t.tabIndex)).toEqual([0, -1])
  all[0]?.focus()
  await key("ArrowRight")
  expect(seen).toEqual(["b"])
  expect(all[0]?.hasAttribute("aria-controls")).toBe(false)
})
